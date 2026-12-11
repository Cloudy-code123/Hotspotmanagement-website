import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import Database from 'better-sqlite3';
import { WebSocketServer, WebSocket } from 'ws';
import { createMonitor } from './monitor.js';
import {
  addHotspotIpFirewallBlock,
  applyHotspotDownloadThrottle,
  removeHotspotDownloadThrottle,
  removeHotspotIpFirewallBlock,
  setWindowsHotspotState,
} from './windowsHotspot.ts';

const HOST = '127.0.0.1';
const PORT = Number(process.env.NETFLOW_API_PORT || 3001);
const SESSION_COOKIE = 'netflow_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map();
const deviceIdSecret = crypto.randomBytes(32);
const deviceIdToMac = new Map();
const blockedDeviceIdToMac = new Map();
const throttleIdToMac = new Map();
const dataDir = path.resolve(process.env.NETFLOW_DATA_DIR || './data');
fs.mkdirSync(dataDir, { recursive: true });

const database = new Database(path.join(dataDir, 'netflow.sqlite'));
database.pragma('journal_mode = WAL');
database.pragma('busy_timeout = 1500');
database.exec(`
  CREATE TABLE IF NOT EXISTS network_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    mode TEXT NOT NULL,
    download_mbps REAL,
    upload_mbps REAL,
    utilization_pct REAL,
    latency_ms REAL,
    jitter_ms REAL,
    packet_loss_pct REAL,
    congestion TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_network_history_timestamp ON network_history(timestamp);
  CREATE TABLE IF NOT EXISTS hotspot_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    download_mbps REAL,
    upload_mbps REAL,
    total_bytes INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_hotspot_history_timestamp ON hotspot_history(timestamp);
  CREATE TABLE IF NOT EXISTS device_aliases (
    mac TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS blocked_devices (
    mac TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ip TEXT NOT NULL,
    interface_alias TEXT NOT NULL,
    rule_token TEXT NOT NULL UNIQUE,
    blocked_at TEXT NOT NULL,
    policy TEXT NOT NULL DEFAULT 'blocked'
  );
  CREATE TABLE IF NOT EXISTS device_throttles (
    mac TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    ip TEXT NOT NULL,
    download_limit_mbps REAL NOT NULL,
    rule_token TEXT NOT NULL UNIQUE,
    applied_at TEXT NOT NULL
  );
`);
const networkHistoryColumns = new Set(database.pragma('table_info(network_history)').map((column) => column.name));
if (!networkHistoryColumns.has('jitter_ms')) database.exec('ALTER TABLE network_history ADD COLUMN jitter_ms REAL');
const blockedDeviceColumns = new Set(database.pragma('table_info(blocked_devices)').map((column) => column.name));
if (!blockedDeviceColumns.has('policy')) database.exec("ALTER TABLE blocked_devices ADD COLUMN policy TEXT NOT NULL DEFAULT 'blocked'");

const monitor = createMonitor(database);
const app = express();
const server = http.createServer(app);
const websocketServer = new WebSocketServer({ noServer: true, maxPayload: 1024 });
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

function isLoopbackAddress(address) {
  return address === '127.0.0.1'
    || address === '::1'
    || address?.startsWith('::ffff:127.');
}

function isLoopbackRequest(req) {
  return isLoopbackAddress(req.socket.remoteAddress);
}

function readCookie(req, name) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

function sessionIsValid(token) {
  const expiresAt = sessions.get(token);
  if (!expiresAt || expiresAt <= Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function requireLoopback(req, res, next) {
  if (!isLoopbackRequest(req)) return res.status(403).json({ error: 'NetFlow API is available only on this computer.' });
  next();
}

function requireSession(req, res, next) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token || !sessionIsValid(token)) return res.status(401).json({ error: 'Local session expired. Refresh the dashboard.' });
  next();
}

function requireSameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    const hostname = new URL(origin).hostname;
    if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) {
      return res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
    }
  } catch {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
  next();
}

function publicBlockedId(mac) {
  return `blocked-${crypto.createHmac('sha256', deviceIdSecret).update(mac).digest('hex').slice(0, 16)}`;
}

function publicThrottleId(mac) {
  return `throttle-${crypto.createHmac('sha256', deviceIdSecret).update(`qos:${mac}`).digest('hex').slice(0, 16)}`;
}

function devicePayload() {
  const aliases = new Map(database.prepare('SELECT mac, name FROM device_aliases').all().map((row) => [row.mac, row.name]));
  const accessRules = new Map(database.prepare('SELECT mac, policy FROM blocked_devices').all().map((row) => [row.mac, row.policy]));
  const throttles = new Map(database.prepare('SELECT mac, ip, download_limit_mbps FROM device_throttles').all()
    .map((row) => [row.mac, row]));
  deviceIdToMac.clear();
  return monitor.devices().map((device, index) => {
    const id = `device-${crypto.createHmac('sha256', deviceIdSecret).update(device.mac).digest('hex').slice(0, 16)}`;
    deviceIdToMac.set(id, device.mac);
    const alias = aliases.get(device.mac) || null;
    const accessState = accessRules.get(device.mac) || null;
    const throttle = throttles.get(device.mac) || null;
    return {
      id,
      name: alias || device.name || `Hotspot client ${String(index + 1).padStart(2, '0')}`,
      ip: device.ip || null,
      mac: device.mac,
      addressHidden: false,
      alias,
      status: device.status,
      source: device.source,
      connectionType: device.connectionType,
      bandwidthMbps: device.bandwidthMbps,
      lastSeen: device.lastSeen,
      confirmedHotspotClient: device.confirmedHotspotClient === true,
      accessState,
      accessId: accessState ? publicBlockedId(device.mac) : null,
      downloadLimitMbps: throttle ? throttle.download_limit_mbps : null,
      throttleIp: throttle ? throttle.ip : null,
    };
  });
}

function blockedDevicePayload() {
  blockedDeviceIdToMac.clear();
  return database.prepare('SELECT mac, name, ip, interface_alias, rule_token, blocked_at, policy FROM blocked_devices ORDER BY blocked_at DESC')
    .all()
    .map((device) => {
      const id = publicBlockedId(device.mac);
      blockedDeviceIdToMac.set(id, device.mac);
      return {
        id,
        name: device.name,
        ip: device.ip,
        mac: device.mac,
        interfaceAlias: device.interface_alias,
        blockedAt: device.blocked_at,
        policy: device.policy === 'paused' ? 'paused' : 'blocked',
        scope: device.policy === 'paused'
          ? 'Temporary internet pause · IP-only Windows Firewall rule'
          : 'IP-only Windows Firewall rule',
      };
    });
}

function throttlePayload() {
  throttleIdToMac.clear();
  return database.prepare('SELECT mac, name, ip, download_limit_mbps, applied_at FROM device_throttles ORDER BY applied_at DESC')
    .all()
    .map((row) => {
      const id = publicThrottleId(row.mac);
      throttleIdToMac.set(id, row.mac);
      return {
        id,
        mac: row.mac,
        name: row.name,
        ip: row.ip,
        downloadLimitMbps: row.download_limit_mbps,
        appliedAt: row.applied_at,
        scope: 'Windows QoS outbound throttle · client download direction only',
      };
    });
}

function statePayload() {
  const snapshot = monitor.snapshot();
  return {
    snapshot: {
      ...snapshot,
      source: snapshot.mode === 'real' ? 'Local network measurements' : snapshot.source,
      interfaceName: snapshot.mode === 'real' ? 'Local network interface' : snapshot.interfaceName,
      gatewayDetected: Boolean(snapshot.gateway),
      gateway: null,
    },
    devices: devicePayload(),
    blockedDevices: blockedDevicePayload(),
    deviceThrottles: throttlePayload(),
    capabilities: monitor.capabilities(),
    history: monitor.history(180),
    hotspotHistory: monitor.hotspotHistory(180),
  };
}

app.get('/api/session', requireLoopback, (req, res) => {
  let token = readCookie(req, SESSION_COOKIE);
  if (!token || !sessionIsValid(token)) {
    token = crypto.randomBytes(32).toString('base64url');
    sessions.set(token, Date.now() + SESSION_TTL_MS);
  }
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`);
  res.json({ authenticated: true, localOnly: true, expiresInSeconds: SESSION_TTL_MS / 1000 });
});

app.get('/api/state', requireLoopback, requireSession, (req, res) => res.json(statePayload()));
app.get('/api/history', requireLoopback, requireSession, (req, res) => {
  const limit = Number.parseInt(req.query.limit, 10) || 120;
  res.json({ history: monitor.history(limit) });
});
app.get('/api/capabilities', requireLoopback, requireSession, (req, res) => res.json(monitor.capabilities()));
app.post('/api/refresh', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  try {
    await monitor.poll();
    res.json(statePayload());
  } catch (error) {
    next(error);
  }
});

app.post('/api/hotspot/control', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before changing the Windows Mobile Hotspot.' });
  if (typeof req.body?.enabled !== 'boolean') return res.status(400).json({ error: 'Hotspot control requires an enabled boolean value.' });
  try {
    const result = await setWindowsHotspotState(req.body.enabled);
    if (!result.ok) {
      return res.status(409).json({ error: result.reason, result });
    }
    await monitor.poll();
    const payload = statePayload();
    broadcastState();
    res.json({ result, state: payload });
  } catch (error) {
    next(error);
  }
});

app.patch('/api/devices/:deviceId', requireLoopback, requireSession, requireSameOrigin, (req, res) => {
  const deviceId = String(req.params.deviceId);
  const mac = deviceIdToMac.get(deviceId);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!mac) return res.status(404).json({ error: 'Device is no longer in the current inventory.' });
  if (!name || name.length > 48) return res.status(400).json({ error: 'Enter a device name between 1 and 48 characters.' });
  if (!monitor.renameDevice(mac, name)) return res.status(404).json({ error: 'Device is not present in the current inventory.' });
  res.json({ device: devicePayload().find((device) => device.id === deviceId) });
});

async function createFirewallAccessRule(req, res, next, policy) {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before creating Windows Firewall rules.' });
  const mac = deviceIdToMac.get(String(req.params.deviceId));
  if (!mac) return res.status(404).json({ error: 'Device is no longer in the current inventory.' });
  const context = monitor.hotspotControlContext(mac);
  const isConfirmedClient = context.device?.confirmedHotspotClient === true;
  const isHotspotNeighbor = policy === 'blocked'
    && context.device?.source === 'Windows hotspot neighbor cache'
    && Boolean(context.device.ip);
  if (!isConfirmedClient && !isHotspotNeighbor) {
    return res.status(409).json({
      error: policy === 'blocked'
        ? 'Only a confirmed hotspot client or a hotspot-adapter neighbor with a current IP can be blocked.'
        : 'Only a currently confirmed Windows Mobile Hotspot client can be paused.',
    });
  }
  if (!context.device.ip) return res.status(409).json({ error: 'Windows has not provided a current IPv4 address for this hotspot client.' });
  if (!context.interfaceAlias) return res.status(409).json({ error: 'The active Windows hotspot interface was not detected.' });
  if (database.prepare('SELECT policy FROM blocked_devices WHERE mac = ?').get(mac)) {
    return res.status(409).json({ error: 'A firewall access rule is already recorded for this device. Resume or unblock it before creating another.' });
  }

  const ruleToken = crypto.createHmac('sha256', deviceIdSecret).update(`hotspot-firewall:${mac}:${Date.now()}`).digest('hex').slice(0, 32);
  try {
    await addHotspotIpFirewallBlock(context.device.ip, context.interfaceAlias, ruleToken);
    database.prepare(`
      INSERT INTO blocked_devices (mac, name, ip, interface_alias, rule_token, blocked_at, policy)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      mac,
      context.device.name || 'Hotspot client',
      context.device.ip,
      context.interfaceAlias,
      ruleToken,
      new Date().toISOString(),
      policy,
    );
    res.json({
      state: statePayload(),
      scope: policy === 'paused'
        ? 'Temporary internet pause via IP-only firewall rule'
        : 'IP-only Windows Firewall rule',
    });
  } catch (error) {
    next(error);
  }
}

app.post('/api/devices/:deviceId/block', requireLoopback, requireSession, requireSameOrigin, (req, res, next) => (
  createFirewallAccessRule(req, res, next, 'blocked')
));

app.post('/api/devices/:deviceId/pause', requireLoopback, requireSession, requireSameOrigin, (req, res, next) => (
  createFirewallAccessRule(req, res, next, 'paused')
));

app.post('/api/devices/:deviceId/resume', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before removing Windows Firewall rules.' });
  const mac = deviceIdToMac.get(String(req.params.deviceId));
  if (!mac) return res.status(404).json({ error: 'Device is no longer in the current inventory.' });
  const record = database.prepare('SELECT rule_token FROM blocked_devices WHERE mac = ?').get(mac);
  if (!record) return res.status(404).json({ error: 'No active firewall access rule exists for this device.' });

  try {
    await removeHotspotIpFirewallBlock(record.rule_token);
    database.prepare('DELETE FROM blocked_devices WHERE mac = ?').run(mac);
    res.json({ state: statePayload() });
  } catch (error) {
    next(error);
  }
});

app.get('/api/blocked-devices', requireLoopback, requireSession, (req, res) => {
  res.json({ blockedDevices: blockedDevicePayload() });
});

app.delete('/api/blocked-devices/:deviceId', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before removing Windows Firewall rules.' });
  const mac = blockedDeviceIdToMac.get(String(req.params.deviceId));
  if (!mac) return res.status(404).json({ error: 'Blocked device is no longer in the saved list.' });
  const record = database.prepare('SELECT rule_token FROM blocked_devices WHERE mac = ?').get(mac);
  if (!record) return res.status(404).json({ error: 'No saved firewall block exists for this device.' });

  try {
    await removeHotspotIpFirewallBlock(record.rule_token);
    database.prepare('DELETE FROM blocked_devices WHERE mac = ?').run(mac);
    res.json({ state: statePayload() });
  } catch (error) {
    next(error);
  }
});

app.post('/api/devices/:deviceId/throttle', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before creating Windows QoS policies.' });
  const mac = deviceIdToMac.get(String(req.params.deviceId));
  if (!mac) return res.status(404).json({ error: 'Device is no longer in the current inventory.' });
  const context = monitor.hotspotControlContext(mac);
  if (!context.device?.confirmedHotspotClient) return res.status(409).json({ error: 'Only a currently confirmed Windows Mobile Hotspot client can receive a download throttle.' });
  if (!context.device.ip) return res.status(409).json({ error: 'Windows has not provided a current IPv4 address for this hotspot client.' });
  const downloadMbps = Number(req.body?.downloadMbps);
  if (!Number.isFinite(downloadMbps) || downloadMbps < 0.1 || downloadMbps > 10000) {
    return res.status(400).json({ error: 'Download limit must be between 0.1 and 10000 Mbps.' });
  }

  const existing = database.prepare('SELECT rule_token FROM device_throttles WHERE mac = ?').get(mac);
  const ruleToken = existing?.rule_token
    || crypto.createHmac('sha256', deviceIdSecret).update(`hotspot-qos:${mac}`).digest('hex').slice(0, 32);
  const normalizedMbps = Number(downloadMbps.toFixed(2));
  try {
    await applyHotspotDownloadThrottle(context.device.ip, normalizedMbps, ruleToken);
    database.prepare(`
      INSERT INTO device_throttles (mac, name, ip, download_limit_mbps, rule_token, applied_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(mac) DO UPDATE SET
        name = excluded.name,
        ip = excluded.ip,
        download_limit_mbps = excluded.download_limit_mbps,
        rule_token = excluded.rule_token,
        applied_at = excluded.applied_at
    `).run(
      mac,
      context.device.name || 'Hotspot client',
      context.device.ip,
      normalizedMbps,
      ruleToken,
      new Date().toISOString(),
    );
    res.json({
      state: statePayload(),
      scope: 'Windows QoS outbound throttle · client download direction only · removed on reboot or removal',
    });
  } catch (error) {
    next(error);
  }
});

app.delete('/api/device-throttles/:throttleId', requireLoopback, requireSession, requireSameOrigin, async (req, res, next) => {
  if (req.body?.confirmed !== true) return res.status(400).json({ error: 'Explicit confirmation is required before removing Windows QoS policies.' });
  const mac = throttleIdToMac.get(String(req.params.throttleId));
  if (!mac) return res.status(404).json({ error: 'Active throttle is no longer in the saved list.' });
  const record = database.prepare('SELECT rule_token FROM device_throttles WHERE mac = ?').get(mac);
  if (!record) return res.status(404).json({ error: 'No saved Windows QoS policy exists for this device.' });

  try {
    await removeHotspotDownloadThrottle(record.rule_token);
    database.prepare('DELETE FROM device_throttles WHERE mac = ?').run(mac);
    res.json({ state: statePayload() });
  } catch (error) {
    next(error);
  }
});

app.get('/api/health', requireLoopback, (req, res) => res.json({ status: 'ok', localOnly: true, mode: monitor.snapshot().mode }));
app.use('/api', (error, req, res, next) => {
  const message = error instanceof Error ? error.message : 'Unexpected local API error.';
  console.error('NetFlow API request failed:', message);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: message });
});

function broadcastState() {
  const payload = JSON.stringify({ type: 'state', data: statePayload() });
  for (const client of websocketServer.clients) {
    if (client.readyState === WebSocket.OPEN) client.send(payload);
  }
}

function websocketHasSession(req) {
  if (!isLoopbackAddress(req.socket.remoteAddress)) return false;
  const token = readCookie(req, SESSION_COOKIE);
  return Boolean(token && sessionIsValid(token));
}

server.on('upgrade', (req, socket, head) => {
  const requestUrl = new URL(req.url, `http://${HOST}`);
  if (requestUrl.pathname !== '/api/live' || !websocketHasSession(req)) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  websocketServer.handleUpgrade(req, socket, head, (websocket) => {
    websocketServer.emit('connection', websocket, req);
  });
});

websocketServer.on('connection', (websocket) => {
  websocket.send(JSON.stringify({ type: 'state', data: statePayload() }));
  websocket.on('message', () => websocket.close(1008, 'This WebSocket is read-only.'));
});

let polling = false;
async function pollAndBroadcast() {
  if (polling) return;
  polling = true;
  try {
    await monitor.poll();
    broadcastState();
  } catch (error) {
    console.error('NetFlow collector failed:', error.message);
  } finally {
    polling = false;
  }
}

await pollAndBroadcast();
const pollTimer = setInterval(pollAndBroadcast, 2000);
server.listen(PORT, HOST, () => {
  console.log(`NetFlow local API listening at http://${HOST}:${PORT}`);
  console.log('API is bound to loopback only; router secrets remain in backend environment variables.');
});

function shutdown() {
  clearInterval(pollTimer);
  websocketServer.close();
  server.close(() => {
    database.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
