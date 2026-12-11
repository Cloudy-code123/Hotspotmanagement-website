import { createRequire } from 'node:module';
import net from 'node:net';

const require = createRequire(import.meta.url);
const snmp = require('net-snmp');
const OPENWRT_TIMEOUT_MS = 2500;

function isPrivateIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const octets = address.split('.').map(Number);
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168)
    || (octets[0] === 169 && octets[1] === 254)
    || address === '127.0.0.1';
}

function parseUbusResult(response) {
  const result = response?.result;
  return Array.isArray(result) && result[0] === 0 ? result[1] : null;
}

function parseCounter(value) {
  if (Buffer.isBuffer(value) && value.length === 8) return Number(value.readBigUInt64BE());
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

async function callOpenWrt(method, object, args, sessionId) {
  const response = await fetch(`${process.env.NETFLOW_OPENWRT_URL.replace(/\/$/, '')}/ubus`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'call',
      params: [sessionId, object, method, args],
    }),
    signal: AbortSignal.timeout(OPENWRT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`OpenWrt returned HTTP ${response.status}`);
  return response.json();
}

async function inspectOpenWrt() {
  const configuredUrl = process.env.NETFLOW_OPENWRT_URL;
  const username = process.env.NETFLOW_OPENWRT_USERNAME;
  const password = process.env.NETFLOW_OPENWRT_PASSWORD;
  const result = {
    configured: Boolean(configuredUrl && username && password),
    connected: false,
    platform: 'OpenWrt ubus',
    dhcpLeases: false,
    deviceAccessControl: false,
    reason: 'Configure a read-only OpenWrt account to inspect router status and DHCP leases.',
  };
  if (!result.configured) return { capability: result, devices: [] };

  try {
    const parsedUrl = new URL(configuredUrl);
    if (parsedUrl.protocol !== 'https:' || !isPrivateIPv4(parsedUrl.hostname)) {
      result.reason = 'OpenWrt integration requires an HTTPS URL on a private IPv4 address.';
      return { capability: result, devices: [] };
    }

    const loginResponse = await fetch(`${configuredUrl.replace(/\/$/, '')}/ubus`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'call',
        params: ['00000000000000000000000000000000', 'session', 'login', {
          username,
          password,
          timeout: 60,
        }],
      }),
      signal: AbortSignal.timeout(OPENWRT_TIMEOUT_MS),
    });
    if (!loginResponse.ok) throw new Error(`OpenWrt returned HTTP ${loginResponse.status}`);
    const login = await loginResponse.json();
    const sessionId = parseUbusResult(login)?.ubus_rpc_session;
    if (!sessionId) throw new Error('OpenWrt authentication failed or ubus access is unavailable.');

    const boardResponse = await callOpenWrt('board', 'system', {}, sessionId);
    const board = parseUbusResult(boardResponse);
    if (!board) throw new Error('OpenWrt system information is unavailable to this account.');
    result.connected = true;
    result.reason = 'Read-only router status is available. Device access control is not enabled.';

    const leaseResponse = await callOpenWrt('ipv4leases', 'dhcp', {}, sessionId);
    const leaseData = parseUbusResult(leaseResponse);
    const leaseRows = Array.isArray(leaseData) ? leaseData : leaseData?.device || leaseData?.leases || [];
    const devices = Array.isArray(leaseRows) ? leaseRows.map((lease) => ({
      ip: lease.ipaddr || lease.ip || null,
      mac: String(lease.macaddr || lease.mac || '').toLowerCase(),
      hostname: lease.hostname || lease.name || null,
      source: 'OpenWrt DHCP lease',
      status: lease.expires === 0 ? 'Static lease' : 'Lease active',
      connectionType: lease.device || 'Router lease',
      bandwidthMbps: null,
    })).filter((device) => device.mac) : [];
    result.dhcpLeases = devices.length > 0 || Array.isArray(leaseRows);
    if (result.dhcpLeases) result.reason = 'OpenWrt status and DHCP leases are available. Pause/resume is unsupported by this read-only adapter.';
    return { capability: result, devices };
  } catch (error) {
    result.reason = error.name === 'TimeoutError'
      ? 'OpenWrt did not respond before the local request timeout.'
      : error.message;
    return { capability: result, devices: [] };
  }
}

export function inspectSnmp() {
  const host = process.env.NETFLOW_SNMP_HOST;
  const community = process.env.NETFLOW_SNMP_COMMUNITY;
  const result = {
    configured: Boolean(host && community),
    connected: false,
    platform: 'SNMP v2c (read-only)',
    interfaceCounters: false,
    deviceAccessControl: false,
    systemName: null,
    reason: 'SNMP is not configured. Only a read-only community is supported.',
  };
  if (!result.configured) return Promise.resolve(result);
  if (!isPrivateIPv4(host)) {
    result.reason = 'SNMP target must be a private IPv4 address on the authorized local network.';
    return Promise.resolve(result);
  }

  return new Promise((resolve) => {
    const interfaceIndex = Number(process.env.NETFLOW_SNMP_IFINDEX);
    const hasInterfaceIndex = Number.isInteger(interfaceIndex) && interfaceIndex > 0;
    const oids = ['1.3.6.1.2.1.1.5.0'];
    if (hasInterfaceIndex) {
      oids.push(
        `1.3.6.1.2.1.31.1.1.1.6.${interfaceIndex}`,
        `1.3.6.1.2.1.31.1.1.1.10.${interfaceIndex}`,
        `1.3.6.1.2.1.31.1.1.1.15.${interfaceIndex}`,
        `1.3.6.1.2.1.2.2.1.5.${interfaceIndex}`,
      );
    }
    const session = snmp.createSession(host, community, {
      version: snmp.Version2c,
      timeout: OPENWRT_TIMEOUT_MS,
      retries: 0,
    });
    session.get(oids, (error, varbinds) => {
      session.close();
      if (error || !varbinds?.[0] || snmp.isVarbindError(varbinds[0])) {
        result.reason = 'SNMP did not return system identity. Check the router address and read-only community.';
        resolve(result);
        return;
      }
      result.connected = true;
      result.systemName = String(varbinds[0].value);
      result.reason = 'Read-only SNMP identity is available. Configure an interface index to read counters.';
      if (hasInterfaceIndex && varbinds.length === 5 && varbinds.slice(1).every((item) => !snmp.isVarbindError(item))) {
        const highSpeedMbps = Number(varbinds[3].value);
        const speedBitsPerSecond = Number(varbinds[4].value);
        result.interfaceCounters = true;
        result.interfaceIndex = interfaceIndex;
        result.inOctets = parseCounter(varbinds[1].value);
        result.outOctets = parseCounter(varbinds[2].value);
        result.capacityMbps = highSpeedMbps > 0 ? highSpeedMbps : speedBitsPerSecond > 0 ? speedBitsPerSecond / 1e6 : null;
        result.reason = 'Read-only SNMP interface counters are available.';
      }
      resolve(result);
    });
    session.on('error', () => {
      session.close();
      result.reason = 'SNMP request failed; verify that the router allows read-only SNMP from this computer.';
      resolve(result);
    });
  });
}

export async function inspectRouter() {
  const [openwrt, snmpCapability] = await Promise.all([inspectOpenWrt(), inspectSnmp()]);
  return {
    openwrt: openwrt.capability,
    snmp: snmpCapability,
    devices: openwrt.devices,
    deviceAccessControl: {
      supported: false,
      reason: 'No safe router access-control adapter is configured. No device is paused or blocked.',
    },
  };
}
