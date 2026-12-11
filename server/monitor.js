import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import dns from 'node:dns/promises';
import net from 'node:net';
import si from 'systeminformation';
import { inspectRouter, inspectSnmp } from './router.js';
import { inspectWindowsHotspot } from './windowsHotspot.ts';
import { EXAMPLE_DEVICES } from '../shared/demoData.js';

const execFileAsync = promisify(execFile);
const PING_INTERVAL_MS = 5000;
const DEVICE_INTERVAL_MS = 10000;
const ROUTER_INTERVAL_MS = 30000;
const SNMP_INTERVAL_MS = 5000;
const INTERNET_INTERVAL_MS = 30000;
const HOTSPOT_INTERVAL_MS = 4000;
function isPrivateIPv4(address) {
  if (net.isIP(address) !== 4) return false;
  const octets = address.split('.').map(Number);
  return octets[0] === 10
    || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31)
    || (octets[0] === 192 && octets[1] === 168)
    || (octets[0] === 169 && octets[1] === 254)
    || address === '127.0.0.1';
}

function parseArpOutput(output) {
  const rows = new Map();
  const patterns = [
    /^\s*((?:\d{1,3}\.){3}\d{1,3})\s+((?:[\da-f]{2}-){5}[\da-f]{2})\s+(?:dynamic|static)?/gim,
    /\(([\d.]+)\)\s+at\s+(([\da-f]{2}:){5}[\da-f]{2})/gim,
  ];
  for (const pattern of patterns) {
    for (const match of output.matchAll(pattern)) {
      const ip = match[1];
      const mac = match[2].replaceAll('-', ':').toLowerCase();
      const firstOctet = Number.parseInt(mac.slice(0, 2), 16);
      if (!isPrivateIPv4(ip) || (firstOctet & 1) === 1 || mac === '00:00:00:00:00:00') continue;
      rows.set(mac, {
        id: mac,
        name: null,
        ip,
        mac,
        status: 'Observed in ARP cache',
        source: 'Local ARP cache',
        connectionType: null,
        bandwidthMbps: null,
        lastSeen: new Date().toISOString(),
      });
    }
  }
  return [...rows.values()];
}

async function readArpCache() {
  const command = process.platform === 'win32' ? 'arp' : 'arp';
  const args = process.platform === 'win32' ? ['-a'] : ['-an'];
  const { stdout } = await execFileAsync(command, args, { timeout: 2500, windowsHide: true, maxBuffer: 256 * 1024 });
  return parseArpOutput(stdout);
}

async function pingGateway(gateway) {
  if (!gateway || !isPrivateIPv4(gateway)) return { reachable: null, latencyMs: null, packetLossPct: null, note: 'No private default gateway detected.' };
  const args = process.platform === 'win32'
    ? ['-n', '1', '-w', '900', gateway]
    : ['-c', '1', '-W', '1', gateway];
  try {
    const { stdout, stderr } = await execFileAsync('ping', args, { timeout: 1500, windowsHide: true, maxBuffer: 64 * 1024 });
    const output = `${stdout}\n${stderr}`;
    const timeMatch = output.match(/time[=<]\s*([\d.]+)\s*ms/i);
    const latencyMs = timeMatch ? Number(timeMatch[1]) : /ttl\s*=|bytes from/i.test(output) ? 1 : null;
    return {
      reachable: latencyMs !== null,
      latencyMs,
      packetLossPct: null,
      note: latencyMs === null ? 'Gateway did not reply; ICMP may be disabled.' : 'One low-rate gateway ping; collecting a sample window.',
    };
  } catch (error) {
    const output = `${error.stdout || ''}\n${error.stderr || ''}`;
    if (/ttl\s*=|bytes from/i.test(output)) {
      const timeMatch = output.match(/time[=<]\s*([\d.]+)\s*ms/i);
      return { reachable: true, latencyMs: timeMatch ? Number(timeMatch[1]) : 1, packetLossPct: null, note: 'One low-rate gateway ping; collecting a sample window.' };
    }
    return { reachable: false, latencyMs: null, packetLossPct: null, note: 'Gateway did not reply; this is not treated as measured packet loss.' };
  }
}

function makeDemoSnapshot(reason = 'Demo mode selected.') {
  const phase = Math.floor(Date.now() / 2000) % 12;
  const downloadMbps = Number((18 + Math.sin(phase / 2) * 5).toFixed(2));
  const uploadMbps = Number((4 + Math.cos(phase / 3) * 1.5).toFixed(2));
  const latencyMs = Math.round(34 + phase * 7);
  const packetLossPct = phase > 8 ? 1.2 : 0;
  const jitterMs = Number((4 + Math.abs(Math.sin(phase / 2)) * 8).toFixed(1));
  const utilizationPct = Math.min(100, Math.round((downloadMbps + uploadMbps) / 25 * 100));
  return {
    timestamp: new Date().toISOString(),
    mode: 'demo',
    source: 'DEMO MODE · generated sample values',
    note: reason,
    interfaceName: 'Demo Wi-Fi',
    internetStatus: 'Demo connected',
    routerStatus: 'Demo online',
    gateway: '192.168.1.1',
    connectedDevices: EXAMPLE_DEVICES.length,
    downloadMbps,
    uploadMbps,
    utilizationPct,
    capacityMbps: 25,
    latencyMs,
    jitterMs,
    packetLossPct,
    congestion: utilizationPct >= 85 || latencyMs >= 120 || packetLossPct >= 2 ? 'Congested' : 'Normal',
    congestionSignals: ['Sample network counters', 'Sample gateway latency'],
    hotspot: {
      state: 'DEMO MODE',
      available: false,
      isAdministrator: false,
      interfaceName: 'Demo Wi-Fi Direct adapter',
      connectedDeviceCount: EXAMPLE_DEVICES.length,
      downloadMbps,
      uploadMbps,
      totalBytes: null,
      downloadBytes: null,
      uploadBytes: null,
      usagePeriod: 'DEMO MODE · sample values',
      source: 'DEMO MODE · generated sample values',
      reason,
    },
  };
}

export function createMonitor(database) {
  let lastSnapshot = null;
  let lastDevices = [];
  let hotspotState = null;
  let lastHotspotAt = 0;
  let previousHotspotCounters = null;
  let hotspotDownloadMbps = null;
  let hotspotUploadMbps = null;
  let hotspotDownloadBytes = 0;
  let hotspotUploadBytes = 0;
  let hotspotMetrics = null;
  let lastSavedHotspotSample = null;
  let routerState = {
    openwrt: { configured: false, connected: false, platform: 'OpenWrt ubus', dhcpLeases: false, deviceAccessControl: false, reason: 'No router integration configured.' },
    snmp: { configured: false, connected: false, platform: 'SNMP v2c (read-only)', interfaceCounters: false, deviceAccessControl: false, reason: 'SNMP is not configured.' },
    deviceAccessControl: { supported: false, reason: 'No safe router access-control adapter is configured.' },
  };
  let previousCounters = null;
  let cachedArp = [];
  let lastArpAt = 0;
  let lastRouterAt = 0;
  let lastPingAt = 0;
  let gatewaySamples = [];
  let gatewayLatencySamples = [];
  let lastInternetAt = 0;
  let lastSnmpAt = 0;
  let previousSnmpCounters = null;
  let snmpRates = null;
  let gatewayProbe = { reachable: null, latencyMs: null, packetLossPct: null, note: 'Awaiting local gateway check.' };
  let internetStatus = 'Unknown';
  let localFailure = null;

  function updateHotspotCounters(hotspot, now) {
    const adapter = hotspot.adapter;
    const countersAvailable = Boolean(adapter && adapter.receivedBytes !== null && adapter.sentBytes !== null);
    if (countersAvailable) {
      if (previousHotspotCounters && now > previousHotspotCounters.at) {
        const elapsedSeconds = (now - previousHotspotCounters.at) / 1000;
        const receivedDelta = adapter.receivedBytes - previousHotspotCounters.receivedBytes;
        const sentDelta = adapter.sentBytes - previousHotspotCounters.sentBytes;
        if (receivedDelta >= 0 && sentDelta >= 0) {
          hotspotUploadMbps = Number((receivedDelta * 8 / elapsedSeconds / 1e6).toFixed(3));
          hotspotDownloadMbps = Number((sentDelta * 8 / elapsedSeconds / 1e6).toFixed(3));
          hotspotUploadBytes += receivedDelta;
          hotspotDownloadBytes += sentDelta;
        } else {
          hotspotDownloadMbps = null;
          hotspotUploadMbps = null;
        }
      } else {
        hotspotDownloadMbps = null;
        hotspotUploadMbps = null;
      }
      previousHotspotCounters = {
        receivedBytes: adapter.receivedBytes,
        sentBytes: adapter.sentBytes,
        at: now,
      };
    } else {
      previousHotspotCounters = null;
      hotspotDownloadMbps = null;
      hotspotUploadMbps = null;
    }

    return {
      state: hotspot.state,
      available: hotspot.available,
      isAdministrator: hotspot.isAdministrator,
      interfaceName: adapter?.name || null,
      interfaceDescription: adapter?.description || null,
      interfaceStatus: adapter?.status || null,
      connectedDeviceCount: hotspot.state === 'On' ? hotspot.clients.length : 0,
      downloadMbps: hotspotDownloadMbps,
      uploadMbps: hotspotUploadMbps,
      downloadBytes: countersAvailable ? hotspotDownloadBytes : null,
      uploadBytes: countersAvailable ? hotspotUploadBytes : null,
      totalBytes: countersAvailable ? hotspotDownloadBytes + hotspotUploadBytes : null,
      usagePeriod: countersAvailable ? 'Since the local collector started' : 'Hotspot adapter counters unavailable',
      source: hotspot.available
        ? adapter ? 'Windows Mobile Hotspot API + Wi-Fi Direct adapter counters' : 'Windows Mobile Hotspot API; no active Wi-Fi Direct adapter counters'
        : hotspot.reason,
      reason: hotspot.reason,
      sampledAt: new Date(now).toISOString(),
    };
  }

  function hotspotDevices() {
    if (!hotspotState) return [];
    const adapter = hotspotState.adapter;
    const neighborsByMac = new Map((adapter?.neighbors || []).map((neighbor) => [neighbor.mac, neighbor]));
    const confirmedMacs = new Set();
    const devices = hotspotState.clients.map((client) => {
      confirmedMacs.add(client.mac);
      const neighbor = neighborsByMac.get(client.mac);
      return {
        id: client.mac,
        name: client.name,
        ip: client.ip || neighbor?.ip || null,
        mac: client.mac,
        status: 'Connected · Windows Mobile Hotspot',
        source: 'Windows Mobile Hotspot API',
        connectionType: 'Wi-Fi hotspot',
        bandwidthMbps: null,
        lastSeen: new Date().toISOString(),
        confirmedHotspotClient: true,
      };
    });

    for (const neighbor of adapter?.neighbors || []) {
      if (confirmedMacs.has(neighbor.mac)) continue;
      devices.push({
        id: neighbor.mac,
        name: null,
        ip: neighbor.ip,
        mac: neighbor.mac,
        status: `Observed · ${neighbor.state} neighbor entry`,
        source: 'Windows hotspot neighbor cache',
        connectionType: 'Wi-Fi hotspot · association unconfirmed',
        bandwidthMbps: null,
        lastSeen: new Date().toISOString(),
        confirmedHotspotClient: false,
      });
    }
    return devices;
  }

  const addHistory = database.prepare(`
    INSERT INTO network_history (timestamp, mode, download_mbps, upload_mbps, utilization_pct, latency_ms, jitter_ms, packet_loss_pct, congestion)
    VALUES (@timestamp, @mode, @downloadMbps, @uploadMbps, @utilizationPct, @latencyMs, @jitterMs, @packetLossPct, @congestion)
  `);
  const addHotspotHistory = database.prepare(`
    INSERT INTO hotspot_history (timestamp, download_mbps, upload_mbps, total_bytes)
    VALUES (@timestamp, @downloadMbps, @uploadMbps, @totalBytes)
  `);

  async function collectLocalSnapshot() {
    const interfaces = await si.networkInterfaces();
    const usable = interfaces.filter((item) => !item.internal && item.ip4 && item.ip4 !== '127.0.0.1');
    const requestedInterface = process.env.NETFLOW_INTERFACE;
    const selected = (requestedInterface && usable.find((item) => item.iface === requestedInterface || item.ifaceName === requestedInterface))
      || usable.find((item) => item.default)
      || usable.find((item) => /wi-?fi|wireless|wlan/i.test(`${item.iface} ${item.ifaceName} ${item.type}`))
      || usable[0];
    if (!selected) throw new Error('No active local network interface was found.');

    const statsRows = await si.networkStats(selected.iface);
    const stats = statsRows?.[0];
    if (!stats) throw new Error('The local network interface did not return counters.');
    const now = Date.now();
    const rxBytes = Number(stats.rx_bytes);
    const txBytes = Number(stats.tx_bytes);
    let downloadMbps = Math.max(0, Number(stats.rx_sec || 0) * 8 / 1e6);
    let uploadMbps = Math.max(0, Number(stats.tx_sec || 0) * 8 / 1e6);
    if (previousCounters?.iface === selected.iface && now > previousCounters.at) {
      const elapsedSeconds = (now - previousCounters.at) / 1000;
      downloadMbps = Math.max(0, (rxBytes - previousCounters.rxBytes) * 8 / elapsedSeconds / 1e6);
      uploadMbps = Math.max(0, (txBytes - previousCounters.txBytes) * 8 / elapsedSeconds / 1e6);
    }
    previousCounters = { iface: selected.iface, rxBytes, txBytes, at: now };

    let gateway = await si.networkGatewayDefault();
    if (Array.isArray(gateway)) gateway = gateway[0];
    if (typeof gateway === 'object' && gateway) gateway = gateway.gateway || gateway.ip4 || null;
    if (now - lastPingAt >= PING_INTERVAL_MS) {
      gatewayProbe = await pingGateway(typeof gateway === 'string' ? gateway : null);
      if (gatewayProbe.reachable !== null) {
        gatewaySamples = [...gatewaySamples, gatewayProbe.reachable].slice(-10);
      }
      if (gatewayProbe.latencyMs !== null) {
        gatewayLatencySamples = [...gatewayLatencySamples, gatewayProbe.latencyMs].slice(-10);
      }
      lastPingAt = now;
    }
    if (now - lastInternetAt >= INTERNET_INTERVAL_MS) {
      try {
        await Promise.race([
          dns.lookup('example.com'),
          new Promise((_, reject) => setTimeout(() => reject(new Error('DNS check timed out')), 1800)),
        ]);
        internetStatus = 'DNS reachable';
      } catch {
        internetStatus = 'DNS unavailable';
      }
      lastInternetAt = now;
    }
    if (now - lastArpAt >= DEVICE_INTERVAL_MS) {
      try {
        cachedArp = await readArpCache();
      } catch {
        cachedArp = [];
      }
      lastArpAt = now;
    }
    if (now - lastRouterAt >= ROUTER_INTERVAL_MS) {
      routerState = await inspectRouter();
      lastRouterAt = now;
    }
    if (now - lastHotspotAt >= HOTSPOT_INTERVAL_MS) {
      try {
        hotspotState = await inspectWindowsHotspot();
      } catch (error) {
        hotspotState = {
          available: false,
          state: 'Unavailable',
          isAdministrator: false,
          adapter: null,
          clients: [],
          reason: error.message,
        };
      }
      hotspotMetrics = updateHotspotCounters(hotspotState, now);
      lastHotspotAt = now;
    }

    if (now - lastSnmpAt >= SNMP_INTERVAL_MS && process.env.NETFLOW_SNMP_HOST && process.env.NETFLOW_SNMP_COMMUNITY) {
      const snmpState = await inspectSnmp();
      routerState = { ...routerState, snmp: snmpState };
      if (snmpState.connected && snmpState.interfaceCounters
        && snmpState.inOctets !== null && snmpState.outOctets !== null
        && snmpState.capacityMbps !== null) {
        if (previousSnmpCounters?.interfaceIndex === snmpState.interfaceIndex && now > previousSnmpCounters.at) {
          const elapsedSeconds = (now - previousSnmpCounters.at) / 1000;
          const download = (snmpState.inOctets - previousSnmpCounters.inOctets) * 8 / elapsedSeconds / 1e6;
          const upload = (snmpState.outOctets - previousSnmpCounters.outOctets) * 8 / elapsedSeconds / 1e6;
          if (download >= 0 && upload >= 0) {
            snmpRates = { downloadMbps: download, uploadMbps: upload, capacityMbps: snmpState.capacityMbps, interfaceIndex: snmpState.interfaceIndex };
          }
        }
        previousSnmpCounters = {
          interfaceIndex: snmpState.interfaceIndex,
          inOctets: snmpState.inOctets,
          outOctets: snmpState.outOctets,
          at: now,
        };
      }
      lastSnmpAt = now;
    }

    const speed = Number(selected.speed);
    const localCapacityMbps = Number.isFinite(speed) && speed > 0 ? speed : null;
    const measured = snmpRates || { downloadMbps, uploadMbps, capacityMbps: localCapacityMbps };
    const utilizationPct = measured.capacityMbps ? Math.min(100, Number(((measured.downloadMbps + measured.uploadMbps) / measured.capacityMbps * 100).toFixed(1))) : null;
    const successfulPings = gatewaySamples.filter(Boolean).length;
    const packetLossPct = gatewaySamples.length >= 5 && successfulPings > 0
      ? Number((((gatewaySamples.length - successfulPings) / gatewaySamples.length) * 100).toFixed(1))
      : null;
    const latencyChanges = gatewayLatencySamples.slice(1).map((latency, index) => Math.abs(latency - gatewayLatencySamples[index]));
    const jitterMs = latencyChanges.length
      ? Number((latencyChanges.reduce((sum, value) => sum + value, 0) / latencyChanges.length).toFixed(1))
      : null;
    const pingNote = successfulPings === 0 && gatewaySamples.length >= 5
      ? 'No successful ICMP replies in the sample window; the gateway may block ICMP.'
      : packetLossPct !== null
        ? `Gateway ICMP probe loss over the last ${gatewaySamples.length} checks; not router-wide loss.`
        : gatewayProbe.note;
    const congestionSignals = [];
    if (utilizationPct !== null && utilizationPct >= 85) congestionSignals.push('Local interface utilization is at least 85%');
    if (gatewayProbe.latencyMs !== null && gatewayProbe.latencyMs >= 150) congestionSignals.push('Single gateway ping is at least 150 ms');
    if (jitterMs !== null && jitterMs >= 30) congestionSignals.push('Recent gateway latency jitter is at least 30 ms');
    if (packetLossPct !== null && packetLossPct >= 2) congestionSignals.push('Gateway ICMP probe loss is at least 2% in the sample window');
    const congestion = congestionSignals.length ? 'Possible congestion' : 'No local signal';
    const gatewayIp = typeof gateway === 'string' && isPrivateIPv4(gateway) ? gateway : null;
    const hotspot = hotspotMetrics;
    const clientArp = cachedArp.filter((device) => device.ip !== gatewayIp);
    const clientLeases = (routerState.devices || []).filter((device) => device.ip !== gatewayIp);

    return {
      timestamp: new Date().toISOString(),
      mode: 'real',
      source: snmpRates ? `SNMP IF-MIB counters · ${routerState.snmp.systemName} · interface ${snmpRates.interfaceIndex}` : `Local interface counters · ${selected.ifaceName || selected.iface}`,
      note: snmpRates ? 'Read-only router interface counters; this does not attribute usage to individual devices.' : 'Local computer measurements only; interface utilization is not the ISP plan utilization.',
      interfaceName: snmpRates ? `${routerState.snmp.systemName} · IF ${snmpRates.interfaceIndex}` : selected.ifaceName || selected.iface,
      internetStatus,
      routerStatus: gatewayProbe.reachable === true ? 'Gateway replied' : gatewayProbe.reachable === false ? 'Gateway did not reply' : 'Unknown',
      gateway: gatewayIp,
      connectedDevices: hotspot?.connectedDeviceCount ?? mergeDevices(clientArp, clientLeases).length,
      downloadMbps: Number(measured.downloadMbps.toFixed(3)),
      uploadMbps: Number(measured.uploadMbps.toFixed(3)),
      utilizationPct,
      capacityMbps: measured.capacityMbps,
      latencyMs: gatewayProbe.latencyMs,
      jitterMs,
      packetLossPct,
      pingNote,
      congestion,
      congestionSignals,
      hotspot,
    };
  }

  function mergeDevices(localDevices, leases) {
    const devices = new Map();
    for (const device of localDevices) devices.set(device.mac, device);
    for (const device of leases || []) {
      const current = devices.get(device.mac);
      devices.set(device.mac, { ...current, ...device, source: current ? 'OpenWrt DHCP + local ARP' : device.source });
    }
    return [...devices.values()];
  }

  async function poll() {
    const now = Date.now();
    if (process.env.NETFLOW_MODE === 'demo') {
      lastSnapshot = makeDemoSnapshot('DEMO MODE was selected in server configuration.');
      lastDevices = EXAMPLE_DEVICES;
    } else {
      try {
        lastSnapshot = await collectLocalSnapshot();
        lastDevices = process.platform === 'win32'
          ? hotspotDevices()
          : mergeDevices(
            cachedArp.filter((device) => device.ip !== lastSnapshot.gateway),
            (routerState.devices || []).filter((device) => device.ip !== lastSnapshot.gateway),
          );
        localFailure = null;
      } catch (error) {
        localFailure = error.message;
        lastSnapshot = makeDemoSnapshot(`Local monitoring unavailable: ${localFailure}`);
        lastDevices = EXAMPLE_DEVICES;
      }
    }
    addHistory.run({
      timestamp: lastSnapshot.timestamp,
      mode: lastSnapshot.mode,
      downloadMbps: lastSnapshot.downloadMbps,
      uploadMbps: lastSnapshot.uploadMbps,
      utilizationPct: lastSnapshot.utilizationPct,
      latencyMs: lastSnapshot.latencyMs,
      jitterMs: lastSnapshot.jitterMs,
      packetLossPct: lastSnapshot.packetLossPct,
      congestion: lastSnapshot.congestion,
    });
    if (lastSnapshot.mode === 'real'
      && hotspotState?.state === 'On'
      && hotspotMetrics?.sampledAt
      && hotspotMetrics.sampledAt !== lastSavedHotspotSample
      && hotspotMetrics.downloadMbps !== null
      && hotspotMetrics.uploadMbps !== null) {
      addHotspotHistory.run({
        timestamp: hotspotMetrics.sampledAt,
        downloadMbps: hotspotMetrics.downloadMbps,
        uploadMbps: hotspotMetrics.uploadMbps,
        totalBytes: hotspotMetrics.totalBytes,
      });
      lastSavedHotspotSample = hotspotMetrics.sampledAt;
    }
    return { ...lastSnapshot, collectedAt: now };
  }

  return {
    poll,
    snapshot: () => lastSnapshot || makeDemoSnapshot('Collector is starting.'),
    devices: () => lastDevices,
    capabilities: () => ({
      mode: lastSnapshot?.mode || 'starting',
      router: routerState,
      hotspot: lastSnapshot?.hotspot
        ? {
          state: lastSnapshot.hotspot.state,
          available: lastSnapshot.hotspot.available,
          interfaceName: lastSnapshot.hotspot.interfaceName,
          isAdministrator: lastSnapshot.hotspot.isAdministrator,
          reason: lastSnapshot.hotspot.reason,
        }
        : { state: 'Unknown', available: false, isAdministrator: false, reason: 'Waiting for Windows Mobile Hotspot inspection.' },
      deviceDiscovery: lastSnapshot?.mode === 'real' && process.platform === 'win32'
        ? { source: 'Windows Mobile Hotspot API + adapter neighbor cache', activeScan: false, note: 'Connected count uses Windows tethered clients. Neighbor-cache-only entries are marked unconfirmed and may be stale.' }
        : lastSnapshot?.mode === 'real'
          ? { source: 'Local ARP cache', activeScan: false, note: 'Only cached neighbors are listed. This is not a full Wi-Fi association list.' }
        : { source: 'DEMO MODE', activeScan: false, note: 'Sample devices are simulated.' },
      perDeviceBandwidth: {
        supported: process.platform === 'win32' && lastSnapshot?.mode === 'real',
        method: 'Windows QoS outbound throttle · client download direction only',
        reason: process.platform !== 'win32'
          ? 'Windows QoS policy control is available only on Windows.'
          : lastSnapshot?.mode !== 'real'
            ? 'Download throttling requires real Windows hotspot monitoring; it is unavailable in demo mode.'
            : 'Applying or removing a throttle may request Administrator approval. It limits traffic sent from this computer to the client IP; client upload, quotas, and per-client byte counters are unavailable.',
      },
      hotspotControl: {
        supported: process.platform === 'win32',
        reason: process.platform === 'win32'
          ? 'Uses the Windows Mobile Hotspot WinRT API. The command may still fail if Windows has no active Internet connection profile or the hotspot is not configured.'
          : 'Windows Mobile Hotspot control is available only on Windows.',
      },
      perDeviceAccounting: {
        supported: false,
        reason: 'Windows Mobile Hotspot exposes adapter totals, not per-client byte counters. Remaining data and quotas cannot be measured or enforced honestly.',
      },
      deviceAccessControl: {
        supported: lastSnapshot?.mode === 'real'
          && process.platform === 'win32'
          && Boolean(hotspotState?.adapter?.name),
        method: 'Windows Defender Firewall · current IPv4 only',
        reason: process.platform !== 'win32'
          ? 'Windows Mobile Hotspot firewall controls are available only on Windows.'
          : lastSnapshot?.mode !== 'real'
            ? 'Firewall controls require real Windows hotspot monitoring; they are unavailable in demo mode.'
            : !hotspotState?.adapter?.name
              ? 'Turn on Mobile Hotspot before applying an IP-based firewall rule.'
              : 'Windows may request Administrator approval for firewall rules. Rules affect the current IP only and do not disconnect Wi-Fi.',
      },
      localFailure,
    }),
    history: (limit = 120) => database.prepare('SELECT * FROM network_history ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(500, limit))).reverse(),
    hotspotHistory: (limit = 120) => database.prepare('SELECT * FROM hotspot_history ORDER BY id DESC LIMIT ?').all(Math.max(1, Math.min(500, limit))).reverse(),
    renameDevice: (mac, name) => {
      const cleanMac = String(mac).toLowerCase();
      const cleanName = String(name).trim().slice(0, 48);
      if (!lastDevices.some((device) => device.mac === cleanMac)) return false;
      database.prepare(`INSERT INTO device_aliases (mac, name, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(mac) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`)
        .run(cleanMac, cleanName, new Date().toISOString());
      lastDevices = lastDevices.map((device) => device.mac === cleanMac ? { ...device, name: cleanName } : device);
      return true;
    },
    findDevice: (mac) => lastDevices.find((device) => device.mac === String(mac).toLowerCase()) || null,
    hotspotControlContext: (mac) => ({
      device: lastDevices.find((device) => device.mac === String(mac).toLowerCase()) || null,
      interfaceAlias: hotspotState?.adapter?.name || null,
      isAdministrator: lastSnapshot?.mode === 'real'
        && hotspotState?.state === 'On'
        && hotspotState?.isAdministrator === true,
    }),
    isDemo: () => lastSnapshot?.mode !== 'real',
  };
}
