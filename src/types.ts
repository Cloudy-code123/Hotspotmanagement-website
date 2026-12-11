export interface HotspotTelemetry {
  state: string;
  available: boolean;
  isAdministrator: boolean;
  interfaceName: string | null;
  interfaceDescription?: string | null;
  interfaceStatus?: string | null;
  connectedDeviceCount: number;
  downloadMbps: number | null;
  uploadMbps: number | null;
  downloadBytes: number | null;
  uploadBytes: number | null;
  totalBytes: number | null;
  usagePeriod: string;
  source: string;
  reason: string;
}

export interface NetworkSnapshot {
  timestamp: string;
  mode: 'real' | 'demo' | 'starting' | 'offline';
  source: string;
  note?: string;
  interfaceName: string | null;
  internetStatus: string;
  routerStatus: string;
  connectedDevices: number;
  downloadMbps: number | null;
  uploadMbps: number | null;
  utilizationPct: number | null;
  capacityMbps: number | null;
  latencyMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  congestion: string;
  congestionSignals: string[];
  hotspot: HotspotTelemetry | null;
  gatewayDetected?: boolean;
  gateway?: string | null;
  pingNote?: string;
}

export interface NetworkDevice {
  id: string;
  name: string;
  ip: string | null;
  mac: string;
  addressHidden: boolean;
  alias: string | null;
  status: string;
  source: string;
  connectionType: string | null;
  bandwidthMbps: number | null;
  downloadMbps?: number | null;
  uploadMbps?: number | null;
  totalBytes?: number | null;
  lastSeen?: string;
  confirmedHotspotClient: boolean;
  accessState: 'blocked' | 'paused' | null;
  accessId: string | null;
  downloadLimitMbps: number | null;
  throttleIp: string | null;
}

export interface BlockedDevice {
  id: string;
  name: string;
  ip: string;
  mac: string;
  interfaceAlias: string;
  blockedAt: string;
  policy: 'blocked' | 'paused';
  scope: string;
}

export interface DeviceThrottle {
  id: string;
  mac: string;
  name: string;
  ip: string;
  downloadLimitMbps: number;
  appliedAt: string;
  scope: string;
}

export interface NetworkHistoryRow {
  timestamp: string;
  mode: string;
  download_mbps: number | null;
  upload_mbps: number | null;
  utilization_pct: number | null;
  latency_ms: number | null;
  packet_loss_pct: number | null;
  jitter_ms: number | null;
  congestion: string;
}

export interface HotspotHistoryRow {
  timestamp: string;
  download_mbps: number | null;
  upload_mbps: number | null;
  total_bytes: number | null;
}

export interface MonitorCapabilities {
  mode: string;
  router: {
    openwrt?: { configured: boolean; connected: boolean; reason: string };
    snmp?: { configured: boolean; connected: boolean; reason: string };
  };
  hotspot: {
    state: string;
    available: boolean;
    interfaceName: string | null;
    isAdministrator: boolean;
    reason: string;
  };
  deviceDiscovery: { source: string; activeScan: boolean; note: string };
  perDeviceBandwidth: { supported: boolean; method?: string; reason: string };
  deviceAccessControl: { supported: boolean; method?: string; reason: string };
  hotspotControl?: { supported: boolean; reason: string };
  perDeviceAccounting?: { supported: boolean; reason: string };
  localFailure?: string | null;
}

export interface MonitorState {
  snapshot: NetworkSnapshot | null;
  devices: NetworkDevice[];
  blockedDevices: BlockedDevice[];
  deviceThrottles: DeviceThrottle[];
  capabilities: MonitorCapabilities | null;
  history: NetworkHistoryRow[];
  hotspotHistory: HotspotHistoryRow[];
}
