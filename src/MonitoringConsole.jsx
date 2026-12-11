import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, NavLink, useLocation } from 'react-router-dom';
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowRight, ArrowUpFromLine, Ban,
  BarChart3, Check, ChevronRight, CircleHelp, Clock3, Cpu, Database,
  Download, Gauge, GitBranch, Globe2, HardDrive, Laptop, LockKeyhole,
  Menu, Network, Pause, Pencil, Play, Power, Radio, RefreshCw, Router, Search, Server,
  Settings2, ShieldCheck, Signal, Trash2, Wifi, X,
} from 'lucide-react';
import {
  Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { useLiveMonitor } from './useLiveMonitor.ts';
import SimulatorPage from './SimulatorPage.jsx';
import { EXAMPLE_DEVICES, EXAMPLE_TRAFFIC } from '../shared/demoData.js';

const NAVIGATION = [
  { path: '/', label: 'Dashboard', icon: Gauge },
  { path: '/devices', label: 'Connected Devices', icon: Laptop },
  { path: '/traffic', label: 'Traffic Monitoring', icon: Activity },
  { path: '/management', label: 'Device Management', icon: Settings2 },
  { path: '/blocked', label: 'Blocked Devices', icon: Ban },
  { path: '/qos', label: 'QoS', icon: ShieldCheck },
  { path: '/congestion', label: 'Congestion Detection', icon: AlertTriangle },
  { path: '/simulator', label: 'Simulator', icon: Radio },
  { path: '/settings', label: 'Settings', icon: Settings2 },
];

const PAGE_INFO = {
  '/': ['Hotspot overview', 'Live status and observed traffic for Windows Mobile Hotspot on this PC.'],
  '/devices': ['Connected devices', 'Devices found in the Windows Mobile Hotspot API, OS neighbor cache, or router DHCP leases.'],
  '/traffic': ['Traffic monitoring', 'Inbound and outbound bytes measured at the selected computer interface.'],
  '/congestion': ['Congestion detection', 'Heuristics based only on measurements this local computer can observe.'],
  '/management': ['Device management', 'Rename hotspot clients and apply supported pause, block, and download-throttle controls.'],
  '/blocked': ['Blocked devices', 'Review current-IP Windows Firewall pauses and blocks; Wi-Fi association and reconnection are not prevented.'],
  '/qos': ['Quality of Service', 'Inspect whether this PC exposes real per-device hotspot prioritization controls.'],
  '/simulator': ['Congestion simulator', 'An independent mathematical model. It never sends traffic to your Wi-Fi.'],
  '/settings': ['Monitoring settings', 'Local collector status, data sources, and optional router integrations.'],
};

function formatRate(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/A';
  const number = Number(value);
  if (number >= 1000) return `${(number / 1000).toFixed(2)} Gbps`;
  if (number >= 100) return `${number.toFixed(0)} Mbps`;
  if (number >= 10) return `${number.toFixed(1)} Mbps`;
  return `${number.toFixed(2)} Mbps`;
}

function formatMetric(value, unit, decimals = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'N/A';
  return `${Number(value).toFixed(decimals)}${unit}`;
}

function formatData(bytes) {
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return 'N/A';
  const value = Number(bytes);
  return value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(2)} GB` : `${(value / 1024 ** 2).toFixed(1)} MB`;
}

function canBlockDevice(device) {
  return Boolean(device?.ip && (
    device.confirmedHotspotClient
    || device.source === 'Windows hotspot neighbor cache'
  ));
}

function timeLabel(value) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function chartRows(history) {
  return (history || []).map((row) => ({
    time: timeLabel(row.timestamp),
    download: row.download_mbps,
    upload: row.upload_mbps,
    utilization: row.utilization_pct,
    latency: row.latency_ms,
    loss: row.packet_loss_pct,
  }));
}

function hotspotChartRows(history) {
  return (history || []).map((row) => ({
    time: timeLabel(row.timestamp),
    download: row.download_mbps,
    upload: row.upload_mbps,
  }));
}

function Brand() {
  return <Link to="/" className="ops-brand"><span className="ops-brand-mark"><Network size={17} /></span><span>NET<span>FLOW</span></span><small>HOTSPOT MANAGER</small></Link>;
}

function StatusDot({ tone = 'muted' }) {
  return <i className={`ops-status-dot dot-${tone}`} />;
}

function MetricCard({ icon: Icon, label, value, detail, tone = 'cyan', status }) {
  return <article className="ops-metric-card">
    <div className="ops-metric-head"><span className={`ops-metric-icon tone-${tone}`}><Icon size={16} /></span><span>{label}</span>{status && <StatusDot tone={status} />}</div>
    <strong>{value}</strong>
    <small>{detail}</small>
  </article>;
}

function PanelTitle({ eyebrow, title, action }) {
  return <div className="ops-panel-title"><div><span className="ops-eyebrow">{eyebrow}</span><h2>{title}</h2></div>{action}</div>;
}

function EmptyPanel({ icon: Icon = CircleHelp, title, copy, action }) {
  return <div className="ops-empty"><Icon size={20} /><strong>{title}</strong><p>{copy}</p>{action}</div>;
}

function MonitorChart({ data, mode = 'traffic', compact = false }) {
  const chartHeight = compact ? 190 : 280;
  return <div className="ops-chart" style={{ height: chartHeight }}>
    <ResponsiveContainer width="100%" height="100%">
      {mode === 'latency' ? <LineChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: -19 }}>
        <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={30} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit=" ms" />
        <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
        <Line type="monotone" dataKey="latency" name="Gateway latency (ms)" stroke="#45cfff" strokeWidth={2} dot={false} connectNulls />
      </LineChart> : mode === 'loss' ? <LineChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: -19 }}>
        <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={30} />
        <YAxis domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit="%" />
        <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
        <Line type="monotone" dataKey="loss" name="Gateway ICMP probe loss (%)" stroke="#ff9d67" strokeWidth={2} dot={false} connectNulls />
      </LineChart> : mode === 'utilization' ? <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: -19 }}>
        <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={30} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit="%" />
        <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
        <Area type="monotone" dataKey="utilization" name="Interface utilization (%)" stroke="#6e9bff" fill="rgba(89, 130, 221, .15)" strokeWidth={2} connectNulls />
      </AreaChart> : <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: -19 }}>
        <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={30} />
        <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit=" Mbps" />
        <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
        <Area type="monotone" dataKey="download" name="Download (Mbps)" stroke="#45cfff" fill="rgba(69, 207, 255, .13)" strokeWidth={2} connectNulls />
        <Area type="monotone" dataKey="upload" name="Upload (Mbps)" stroke="#7c9aff" fill="rgba(124, 154, 255, .06)" strokeWidth={1.5} connectNulls />
      </AreaChart>}
    </ResponsiveContainer>
  </div>;
}

function SourceNotice({ snapshot }) {
  const mode = snapshot?.mode || 'offline';
  return <div className={`source-notice source-${mode}`}><span className="source-led" /><span>{mode === 'real' ? 'LIVE LOCAL MEASUREMENTS' : mode === 'demo' ? 'DEMO MODE · SAMPLE VALUES' : 'COLLECTOR OFFLINE'}</span><small>{snapshot?.source || 'Start the local NetFlow API to collect network measurements.'}</small></div>;
}

function DeviceTable({
  devices,
  capabilities,
  onRename,
  onSelect,
  onBlockDevice,
  onPauseDevice,
  onResumeDevice,
  selectedDeviceId,
  management = false,
  quickBlock = false,
  readOnly = false,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [editingDeviceId, setEditingDeviceId] = useState(null);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [accessBusyId, setAccessBusyId] = useState(null);
  const filtered = useMemo(() => (devices || []).filter((device) => {
    const haystack = `${device.name} ${device.ip} ${device.mac} ${device.source} ${device.connectionType}`.toLowerCase();
    const matchesText = haystack.includes(query.toLowerCase());
    const matchesFilter = filter === 'all' || (filter === 'demo' ? device.source === 'DEMO MODE' : device.source !== 'DEMO MODE');
    return matchesText && matchesFilter;
  }), [devices, filter, query]);

  const beginRename = (device) => {
    setEditingDeviceId(device.id);
    setDraft(device.name || '');
    setMessage('');
  };
  const saveRename = async (device) => {
    setSaving(true);
    try {
      await onRename(device.id, draft);
      setMessage('Device alias saved locally.');
      setEditingDeviceId(null);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  };
  const blockDevice = async (device) => {
    if (!onBlockDevice || !capabilities?.supported || readOnly || !canBlockDevice(device)) return;
    const neighborWarning = device.confirmedHotspotClient
      ? ''
      : '\n\nWindows has not confirmed this device is currently connected. Its hotspot neighbor-cache entry may be stale; continue only if the displayed IP and MAC belong to the device you intend to block.';
    const confirmed = window.confirm(
      `Add Windows Firewall rules for ${device.name} at ${device.ip}?\n\nThis targets the current IP only. It does not disconnect Wi-Fi or prevent reconnection, and the rule stops matching if the device changes IP.${neighborWarning}`,
    );
    if (!confirmed) return;
    setAccessBusyId(device.id);
    try {
      await onBlockDevice(device.id);
      setMessage(`Current-IP firewall block added for ${device.name}. Wi-Fi association is not blocked.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setAccessBusyId(null);
    }
  };

  const pauseDevice = async (device) => {
    if (!onPauseDevice || !device.ip) return;
    const confirmed = window.confirm(
      `Pause internet access for ${device.name} at ${device.ip}?\n\nThis adds current-IP Windows Firewall rules. It does not disconnect Wi-Fi or prevent reconnection, and a changed IP bypasses the rule.`,
    );
    if (!confirmed) return;
    setAccessBusyId(device.id);
    try {
      await onPauseDevice(device.id);
      setMessage(`Internet access paused for ${device.name}. Wi-Fi association is not blocked.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setAccessBusyId(null);
    }
  };

  const resumeDevice = async (device) => {
    if (!onResumeDevice) return;
    const confirmed = window.confirm(`Remove the current-IP firewall rule for ${device.name} and restore internet access?`);
    if (!confirmed) return;
    setAccessBusyId(device.id);
    try {
      await onResumeDevice(device.id);
      setMessage(`Firewall rule removed for ${device.name}.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setAccessBusyId(null);
    }
  };

  return <div className="ops-table-wrap">
    <div className="ops-table-tools"><label className="ops-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search device name or type" aria-label="Search devices" /></label><select value={filter} onChange={(event) => setFilter(event.target.value)} aria-label="Filter devices"><option value="all">All sources</option><option value="real">Observed devices</option><option value="demo">Demo devices</option></select><span className="ops-result-count">{filtered.length} devices</span></div>
    {message && <div className="ops-inline-message">{message}</div>}
    <div className="ops-table-scroll"><table className="ops-device-table"><thead><tr><th>DEVICE</th><th>IP ADDRESS</th><th>MAC ADDRESS</th><th>OBSERVATION</th><th>CONNECTION</th><th>DOWNLOAD</th><th>UPLOAD</th><th>TOTAL DATA</th><th>{management ? 'ACCESS' : quickBlock ? 'ACTIONS' : 'DETAILS'}</th></tr></thead><tbody>
      {filtered.map((device) => <tr key={device.id} className={selectedDeviceId === device.id ? 'device-row-selected' : ''} onClick={() => onSelect?.(device)}>
        <td><div className="table-device-name"><span className="device-table-icon"><Laptop size={15} /></span>{editingDeviceId === device.id ? <input autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onClick={(event) => event.stopPropagation()} aria-label="Device alias" /> : <span>{device.name || 'Unknown device'}{device.alias && <small>LOCAL ALIAS</small>}{device.accessState && <small className={`access-chip access-${device.accessState}`}>{device.accessState === 'paused' ? 'PAUSED' : 'BLOCKED'}</small>}</span>}</div></td>
        <td className="mono-cell">{device.addressHidden ? 'Hidden for privacy' : device.ip || 'N/A'}</td><td className="mono-cell">{device.addressHidden ? 'Hidden for privacy' : device.mac || 'N/A'}</td>
        <td><span className={`device-source-tag ${device.source === 'DEMO MODE' ? 'device-source-demo' : ''}`}><StatusDot tone={device.source === 'DEMO MODE' ? 'demo' : 'mint'} />{device.status || device.source}</span></td>
        <td>{device.connectionType || 'Not reported'}</td><td>{formatRate(device.downloadMbps)}</td><td>{formatRate(device.uploadMbps)}</td><td>{formatData(device.totalBytes)}</td>
        <td onClick={(event) => event.stopPropagation()}>{editingDeviceId === device.id ? <span className="table-actions"><button onClick={() => saveRename(device)} disabled={saving} title="Save alias" aria-label="Save device alias"><Check size={14} /></button><button onClick={() => setEditingDeviceId(null)} title="Cancel rename" aria-label="Cancel rename"><X size={14} /></button></span> : <span className="table-actions">
          {!readOnly && <button onClick={() => beginRename(device)} title="Rename local alias" aria-label={`Rename ${device.name || 'device'}`}><Pencil size={14} /></button>}
          {quickBlock && !device.accessState && <button className="access-button" disabled={readOnly || !capabilities?.supported || !canBlockDevice(device) || accessBusyId === device.id || !onBlockDevice} onClick={() => blockDevice(device)} title={!device.ip ? 'Cannot block without a current IP address' : !canBlockDevice(device) ? 'Only confirmed hotspot clients or hotspot-adapter neighbors can be blocked' : !device.confirmedHotspotClient ? 'Block this observed IP; the neighbor-cache entry may be stale' : capabilities?.supported ? 'Block internet access with current-IP Windows Firewall rules' : capabilities?.reason || 'Windows Firewall control is unavailable'} aria-label={`Block ${device.name || 'device'} by current IP`}><Ban size={14} /></button>}
          {management && (device.accessState ? <button className="access-button access-resume-button" disabled={accessBusyId === device.id || !onResumeDevice} onClick={() => resumeDevice(device)} title="Remove the current-IP firewall rule and restore access" aria-label={`Resume ${device.name || 'device'}`}><Play size={14} /></button> : <>
            <button className="access-button" disabled={!capabilities?.supported || !device.confirmedHotspotClient || !device.ip || accessBusyId === device.id || !onPauseDevice} onClick={() => pauseDevice(device)} title={capabilities?.supported ? 'Pause internet access with current-IP Windows Firewall rules' : capabilities?.reason || 'Windows Firewall control is unavailable'} aria-label={`Pause internet access for ${device.name || 'device'}`}><Pause size={14} /></button>
            <button className="access-button" disabled={!capabilities?.supported || !canBlockDevice(device) || accessBusyId === device.id || !onBlockDevice} onClick={() => blockDevice(device)} title={!canBlockDevice(device) ? 'Only confirmed hotspot clients or hotspot-adapter neighbors can be blocked' : !device.confirmedHotspotClient ? 'Block this observed IP; the neighbor-cache entry may be stale' : capabilities?.supported ? 'Block internet access with current-IP Windows Firewall rules' : capabilities?.reason || 'Windows Firewall control is unavailable'} aria-label={`Block ${device.name || 'device'} by current IP`}><Ban size={14} /></button>
          </>)}
          <button onClick={() => onSelect?.(device)} title="View device details" aria-label="View device details"><ChevronRight size={14} /></button>
        </span>}</td>
      </tr>)}
      {!filtered.length && <tr><td colSpan="9"><EmptyPanel icon={Search} title="No matching devices" copy="Turn on Windows Mobile Hotspot and connect a client, or check the source filter." /></td></tr>}
    </tbody></table></div>
    {management && <p className="ops-footnote"><LockKeyhole size={13} />Pause and block use IP-based Windows Firewall rules. They do not stop Wi-Fi association or prevent reconnection; a changed IP bypasses the rule. Unconfirmed hotspot-neighbor entries may be stale and require an extra confirmation to block. Download throttling is configured from Device Management.</p>}
  </div>;
}

function HotspotControl({ monitor }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const hotspot = monitor.snapshot?.hotspot;
  const control = monitor.capabilities?.hotspotControl;
  const isOn = hotspot?.state === 'On';
  const realMode = monitor.snapshot?.mode === 'real';
  const canControl = realMode && control?.supported === true;
  const detail = realMode
    ? control?.reason || 'Uses the Windows Mobile Hotspot WinRT API.'
    : 'Hotspot control is disabled while the collector is in DEMO MODE, offline, or starting.';

  const toggle = async () => {
    if (!canControl) return;
    const target = !isOn;
    if (!window.confirm(`${target ? 'Turn on' : 'Turn off'} Windows Mobile Hotspot? This changes the PC tethering state.`)) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await monitor.controlHotspot(target);
      setMessage(result.ok ? `Windows reports hotspot state: ${result.state}.` : result.reason);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  };

  return <section className="ops-panel hotspot-control-panel">
    <span className={`hotspot-control-orb ${isOn ? 'orb-on' : 'orb-off'}`}><Wifi size={22} /></span>
    <div className="hotspot-control-copy">
      <span className="ops-eyebrow">WINDOWS MOBILE HOTSPOT CONTROL</span>
      <h2>{hotspot?.state === 'On' ? 'Hotspot is broadcasting' : hotspot?.state === 'Off' ? 'Hotspot is off' : hotspot?.state || 'Hotspot status unavailable'}</h2>
      <p>{realMode && hotspot?.interfaceName ? `Adapter: ${hotspot.interfaceName}. ${detail}` : detail}</p>
    </div>
    <div className="hotspot-control-facts">
      <span><StatusDot tone={hotspot?.isAdministrator ? 'mint' : 'orange'} />{hotspot?.isAdministrator ? 'API elevated' : 'API not elevated'}</span>
      <span><StatusDot tone={hotspot?.available ? 'mint' : 'muted'} />{hotspot?.available ? 'WinRT API reachable' : 'WinRT API unavailable'}</span>
    </div>
    <button className={`hotspot-toggle-button ${isOn ? 'toggle-off' : ''}`} disabled={!canControl || busy} onClick={toggle} title={canControl ? `${isOn ? 'Turn off' : 'Turn on'} Windows Mobile Hotspot` : detail}>
      {busy ? <RefreshCw size={14} className="spin-icon" /> : <Power size={14} />}{busy ? 'Working…' : isOn ? 'Turn off hotspot' : 'Turn on hotspot'}
    </button>
    {message && <div className="hotspot-control-message">{message}</div>}
  </section>;
}

function DashboardPage({ monitor, setNotice }) {
  const { snapshot, devices, history, hotspotHistory, capabilities, connected } = monitor;
  const rows = chartRows(history);
  const hotspotRows = hotspotChartRows(hotspotHistory);
  const tone = snapshot?.congestion === 'Possible congestion' ? 'orange' : 'mint';
  const hotspot = snapshot?.hotspot;
  return <>
    <HotspotControl monitor={monitor} />
    <div className="ops-overview-grid">
      <MetricCard icon={Wifi} label="WINDOWS HOTSPOT" value={hotspot?.state || 'Checking'} detail={hotspot?.interfaceName || hotspot?.reason || 'Windows status unavailable'} tone={hotspot?.state === 'On' ? 'mint' : 'orange'} status={hotspot?.state === 'On' ? 'mint' : 'muted'} />
      <MetricCard icon={Laptop} label="CONNECTED HOTSPOT CLIENTS" value={hotspot?.connectedDeviceCount ?? '—'} detail={hotspot?.available ? 'Confirmed by Windows tethering API' : hotspot?.reason || 'Waiting for Windows telemetry'} tone="cyan" status="cyan" />
      <MetricCard icon={ArrowDownToLine} label="HOTSPOT DOWNLOAD" value={formatRate(hotspot?.downloadMbps)} detail="Wi-Fi Direct adapter transmit counters" tone="cyan" />
      <MetricCard icon={ArrowUpFromLine} label="HOTSPOT UPLOAD" value={formatRate(hotspot?.uploadMbps)} detail="Wi-Fi Direct adapter receive counters" tone="blue" />
      <MetricCard icon={Database} label="HOTSPOT DATA · THIS SESSION" value={formatData(hotspot?.totalBytes)} detail={hotspot?.usagePeriod || 'Unavailable'} tone="mint" />
      <MetricCard icon={Globe2} label="INTERNET" value={snapshot?.internetStatus || 'Checking'} detail={snapshot?.mode === 'real' ? 'DNS lookup from this computer' : 'No external link checks in demo'} tone={snapshot?.internetStatus?.includes('reachable') || snapshot?.mode === 'demo' ? 'mint' : 'orange'} status={snapshot?.internetStatus?.includes('reachable') || snapshot?.mode === 'demo' ? 'mint' : 'muted'} />
      <MetricCard icon={Router} label="DEFAULT GATEWAY" value={snapshot?.routerStatus || 'Checking'} detail={snapshot?.gatewayDetected ? 'Address hidden for privacy' : snapshot?.gateway || 'Address unavailable'} tone="blue" status={snapshot?.routerStatus === 'Gateway replied' || snapshot?.mode === 'demo' ? 'mint' : 'muted'} />
      <MetricCard icon={ArrowDownToLine} label="PC DOWNLOAD" value={formatRate(snapshot?.downloadMbps)} detail="Selected computer interface receive rate" tone="cyan" />
      <MetricCard icon={ArrowUpFromLine} label="PC UPLOAD" value={formatRate(snapshot?.uploadMbps)} detail="Selected computer interface transmit rate" tone="blue" />
      <MetricCard icon={Gauge} label="PC INTERFACE UTILIZATION" value={formatMetric(snapshot?.utilizationPct, '%', 1)} detail={snapshot?.capacityMbps ? `Reported link speed ${formatRate(snapshot.capacityMbps)}` : 'Link speed not reported'} tone="mint" />
      <MetricCard icon={Clock3} label="GATEWAY LATENCY" value={formatMetric(snapshot?.latencyMs, ' ms', 1)} detail={snapshot?.pingNote || 'One low-rate gateway ping'} tone="orange" />
      <MetricCard icon={Activity} label="PACKET LOSS" value={formatMetric(snapshot?.packetLossPct, '%', 1)} detail={snapshot?.packetLossPct === null || snapshot?.packetLossPct === undefined ? 'Not measured: no reply or no sample window' : 'Single gateway probe only'} tone="red" />
    </div>
    <div className="ops-content-grid dashboard-grid">
      <section className="ops-panel ops-chart-panel"><PanelTitle eyebrow="WINDOWS HOTSPOT · AGGREGATE" title="Hotspot traffic" action={<span className="ops-live-tag"><StatusDot tone={hotspot?.state === 'On' ? 'mint' : 'orange'} />{hotspot?.state || 'CHECKING'}</span>} /><div className="chart-legend-row"><span><i className="legend-download" />Download</span><span><i className="legend-upload" />Upload</span><span className="chart-interval">Wi-Fi Direct adapter counters</span></div>{hotspotRows.length ? <MonitorChart data={hotspotRows} compact /> : <EmptyPanel title="No hotspot traffic history" copy="Turn on Windows Mobile Hotspot and leave the collector running. No sample traffic is shown as real." />}</section>
      <section className="ops-panel ops-chart-panel"><PanelTitle eyebrow="THIS COMPUTER · AGGREGATE" title="PC interface traffic" /><div className="chart-legend-row"><span><i className="legend-download" />Download</span><span><i className="legend-upload" />Upload</span><span className="chart-interval">Local computer only</span></div>{rows.length ? <MonitorChart data={rows} compact /> : <EmptyPanel title="Waiting for measurements" copy="The local collector is starting or unavailable. No sample values are shown as real." />}</section>
      <section className="ops-panel congestion-summary"><PanelTitle eyebrow="CONGESTION STATUS" title="Local indicators" /><div className={`congestion-state state-${tone}`}><span>{snapshot?.congestion || 'Awaiting data'}</span><AlertTriangle size={17} /></div><p>{snapshot?.mode === 'real' ? 'This assessment uses the local interface link speed and one gateway latency sample. It cannot see traffic from every device or ISP capacity.' : snapshot?.note || 'No measurements are available.'}</p><div className="signal-list">{snapshot?.congestionSignals?.length ? snapshot.congestionSignals.map((signal) => <span key={signal}><StatusDot tone="orange" />{signal}</span>) : <span><StatusDot tone="mint" />No local congestion signal detected</span>}</div><Link className="ops-text-link" to="/congestion">View detection details<ArrowRight size={13} /></Link></section>
      <section className="ops-panel device-preview"><PanelTitle eyebrow="DEVICE DISCOVERY" title="Recently observed" action={<Link to="/devices">All devices<ArrowRight size={13} /></Link>} />{devices?.length ? <div className="mini-device-list">{devices.slice(0, 4).map((device) => <div key={device.id}><span className="device-table-icon"><Laptop size={14} /></span><span><b>{device.name || 'Local device'}</b><small>{device.addressHidden ? 'Address hidden' : device.ip || 'Address unavailable'} · {device.source}</small></span><StatusDot tone={device.source === 'DEMO MODE' ? 'demo' : 'mint'} /></div>)}</div> : <EmptyPanel title="No devices observed" copy="Only cached local neighbors and configured router leases are listed." />}</section>
    </div>
    {!connected && monitor.error && <div className="ops-warning"><AlertTriangle size={15} /><span><b>Local API unavailable.</b> {monitor.error} Start the backend with <code>npm run server</code>, or use <code>npm run dev:full</code>.</span></div>}
  </>;
}

function DevicesPage({ monitor, setSelectedDevice, selectedDevice }) {
  const [view, setView] = useState('live');
  const devices = view === 'examples' ? EXAMPLE_DEVICES : monitor.devices;
  const currentDevice = monitor.devices.find((device) => device.id === selectedDevice?.id) || selectedDevice;
  const viewToggle = <div className="ops-segmented" role="group" aria-label="Device data source"><button className={view === 'live' ? 'segment-active' : ''} onClick={() => { setView('live'); setSelectedDevice(null); }}>Live hotspot</button><button className={view === 'examples' ? 'segment-active' : ''} onClick={() => { setView('examples'); setSelectedDevice(null); }}>Demo examples</button></div>;
  const isDemo = view === 'examples' || monitor.snapshot?.mode === 'demo';
  return <div className="ops-page-stack"><section className="ops-panel table-panel"><PanelTitle eyebrow={view === 'examples' ? 'DEMO MODE · SAMPLE DEVICES' : 'WINDOWS MOBILE HOTSPOT'} title="Connected devices" action={viewToggle} /><div className={`example-data-notice ${!isDemo ? 'notice-live' : ''}`}><Radio size={14} /><span>{view === 'examples' ? 'These sample records are not devices on your network.' : monitor.capabilities?.deviceDiscovery?.note || 'Connected clients are read from Windows Mobile Hotspot when available.'}</span><b>{isDemo ? 'DEMO MODE' : 'REAL LOCAL DATA'}</b></div><DeviceTable devices={devices} capabilities={monitor.capabilities?.deviceAccessControl} onRename={monitor.renameDevice} onSelect={setSelectedDevice} onBlockDevice={monitor.blockDevice} selectedDeviceId={currentDevice?.id} quickBlock={!isDemo} readOnly={isDemo} /></section>{currentDevice && <DeviceDetails device={currentDevice} onClose={() => setSelectedDevice(null)} capabilities={monitor.capabilities} />}</div>;
}

function DeviceDetails({ device, onClose, capabilities }) {
  return <section className="ops-panel device-details"><PanelTitle eyebrow="DEVICE DETAILS" title={device.name || 'Observed device'} action={<button className="icon-button" onClick={onClose} aria-label="Close device details"><X size={15} /></button>} /><div className="detail-grid"><span>IP address</span><b>{device.addressHidden ? 'Hidden for privacy' : device.ip || 'Unavailable'}</b><span>MAC address</span><b>{device.addressHidden ? 'Hidden for privacy' : device.mac || 'Unavailable'}</b><span>Source</span><b>{device.source || 'Unknown'}</b><span>Status</span><b>{device.status || 'Observed'}</b><span>Connection type</span><b>{device.connectionType || 'Not reported by this source'}</b><span>Bandwidth</span><b>{device.bandwidthMbps == null ? 'Not supported by current source' : `${device.bandwidthMbps} Mbps`}</b><span>Firewall access</span><b>{device.accessState ? (device.accessState === 'paused' ? 'Paused at current IP' : 'Blocked at current IP') : 'No active rule'}</b><span>Download throttle</span><b>{device.downloadLimitMbps == null ? 'Not applied' : `${device.downloadLimitMbps} Mbps · Windows QoS`}</b></div><div className="ops-disabled-explainer"><LockKeyhole size={14} />{capabilities?.deviceAccessControl?.reason || 'No router access-control adapter detected.'}</div></section>;
}

function DownloadThrottleControl({ device, monitor }) {
  const capability = monitor.capabilities?.perDeviceBandwidth;
  const activeThrottle = (monitor.deviceThrottles || []).find((item) => item.mac === device.mac) || null;
  const [limit, setLimit] = useState(activeThrottle?.downloadLimitMbps ?? 5);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const supported = capability?.supported === true && device.confirmedHotspotClient && Boolean(device.ip);

  useEffect(() => {
    setLimit(activeThrottle?.downloadLimitMbps ?? 5);
    setMessage('');
  }, [device.id, activeThrottle?.downloadLimitMbps]);

  const apply = async () => {
    if (!supported) return;
    const value = Number(limit);
    if (!Number.isFinite(value) || value < 0.1 || value > 10000) {
      setMessage('Enter a download limit between 0.1 and 10000 Mbps.');
      return;
    }
    const confirmed = window.confirm(
      `Apply a Windows QoS outbound throttle of ${value} Mbps to ${device.name} at ${device.ip}?\n\nThis shapes traffic sent from this PC to the client (the client download direction). It does not limit client upload, is not a quota, and is removed on reboot.`,
    );
    if (!confirmed) return;
    setBusy('apply');
    setMessage('');
    try {
      await monitor.applyDownloadLimit(device.id, value);
      setMessage('Windows QoS policy applied. Outbound throttle is active until removed or reboot.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!activeThrottle) return;
    if (!window.confirm(`Remove the Windows QoS download throttle for ${device.name}?`)) return;
    setBusy('remove');
    setMessage('');
    try {
      await monitor.removeDownloadLimit(activeThrottle.id);
      setMessage('Windows QoS policy removed.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  return <div className="throttle-control">
    <div className="throttle-head">
      <div><span className="ops-eyebrow">WINDOWS QOS · DOWNLOAD DIRECTION</span><h3>Download throttle</h3></div>
      <span className={`read-only-chip ${activeThrottle ? 'chip-active' : ''}`}>{activeThrottle ? 'ACTIVE' : supported ? 'AVAILABLE' : 'UNAVAILABLE'}</span>
    </div>
    <p>Creates a Windows QoS policy for traffic sent from this PC to the client IPv4 address. This is the client download direction only.</p>
    <div className="throttle-form">
      <label>Limit <input type="number" min="0.1" max="10000" step="0.1" value={limit} disabled={!supported} onChange={(event) => setLimit(event.target.value)} /> <span>Mbps</span></label>
      <button className="ops-primary-button" disabled={!supported || Boolean(busy)} onClick={apply}>{busy === 'apply' ? 'Applying…' : activeThrottle ? 'Update throttle' : 'Apply throttle'}</button>
      {activeThrottle && <button className="refresh-button" disabled={Boolean(busy)} onClick={remove}>{busy === 'remove' ? 'Removing…' : 'Remove'}</button>}
    </div>
    {activeThrottle && <div className="throttle-active"><StatusDot tone="mint" />{activeThrottle.downloadLimitMbps} Mbps to {activeThrottle.ip} · applied {new Date(activeThrottle.appliedAt).toLocaleString()}</div>}
    {message && <div className="ops-inline-message">{message}</div>}
    <p className="ops-footnote"><CircleHelp size={13} />{capability?.reason || 'Download throttling requires an elevated local API and a current hotspot client.'}</p>
  </div>;
}

function ManagedDevicePanel({ device, monitor, onClose }) {
  const access = monitor.capabilities?.deviceAccessControl;
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  const canControl = access?.supported === true && device.confirmedHotspotClient && Boolean(device.ip);

  const pause = async () => {
    if (!canControl) return;
    if (!window.confirm(`Pause internet access for ${device.name} at ${device.ip}? This adds current-IP Windows Firewall rules and does not disconnect Wi-Fi.`)) return;
    setBusy('pause');
    setMessage('');
    try {
      await monitor.pauseDevice(device.id);
      setMessage('Internet access paused at the current IP.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  const resume = async () => {
    if (!canControl) return;
    if (!window.confirm(`Remove the firewall rule and restore internet access for ${device.name}?`)) return;
    setBusy('resume');
    setMessage('');
    try {
      await monitor.resumeDevice(device.id);
      setMessage('Firewall rule removed; internet access restored.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  const block = async () => {
    if (!canControl) return;
    if (!window.confirm(`Block internet access for ${device.name} at ${device.ip}? This does not disconnect Wi-Fi or prevent reconnection.`)) return;
    setBusy('block');
    setMessage('');
    try {
      await monitor.blockDevice(device.id);
      setMessage('Current-IP firewall block added.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy('');
    }
  };

  return <section className="ops-panel device-details managed-device-panel">
    <PanelTitle eyebrow="MANAGED DEVICE" title={device.name || 'Observed device'} action={<button className="icon-button" onClick={onClose} aria-label="Close device details"><X size={15} /></button>} />
    <div className="detail-grid"><span>IP address</span><b>{device.ip || 'Unavailable'}</b><span>MAC address</span><b>{device.mac || 'Unavailable'}</b><span>Connection type</span><b>{device.connectionType || 'Not reported'}</b><span>Status</span><b>{device.status || 'Observed'}</b><span>Firewall access</span><b>{device.accessState ? (device.accessState === 'paused' ? 'Paused at current IP' : 'Blocked at current IP') : 'No active rule'}</b><span>Download throttle</span><b>{device.downloadLimitMbps == null ? 'Not applied' : `${device.downloadLimitMbps} Mbps`}</b></div>
    <div className="management-control-block">
      <div><span className="ops-eyebrow">INTERNET ACCESS</span><h3>Pause, resume, or block</h3><p>These controls create IP-only Windows Firewall rules. They do not prevent the client from associating with Wi-Fi again, and a changed IP bypasses the rule.</p></div>
      <div className="access-action-row">
        {device.accessState
          ? <button className="refresh-button" disabled={!canControl || Boolean(busy)} onClick={resume}><Play size={14} />{busy === 'resume' ? 'Restoring…' : 'Resume internet'}</button>
          : <button className="refresh-button" disabled={!canControl || Boolean(busy)} onClick={pause}><Pause size={14} />{busy === 'pause' ? 'Pausing…' : 'Pause internet'}</button>}
        <button className="danger-button" disabled={!canControl || Boolean(device.accessState) || Boolean(busy)} onClick={block}><Ban size={14} />{busy === 'block' ? 'Blocking…' : 'Block internet'}</button>
      </div>
      {message && <div className="ops-inline-message">{message}</div>}
    </div>
    <DownloadThrottleControl device={device} monitor={monitor} />
    <div className="management-limitations">
      <div><ArrowUpFromLine size={16} /><span><b>Upload throttle</b><small>Not exposed by Windows Mobile Hotspot.</small></span></div>
      <div><Database size={16} /><span><b>Data quota + remaining data</b><small>Per-client byte counters are unavailable.</small></span></div>
      <div><BarChart3 size={16} /><span><b>Per-device traffic history</b><small>Only aggregate adapter counters are measured.</small></span></div>
    </div>
  </section>;
}

function AnalysisPage({ monitor }) {
  const rows = chartRows(monitor.history);
  const validLatency = rows.filter((row) => Number.isFinite(row.latency)).map((row) => row.latency);
  const validLoss = rows.filter((row) => Number.isFinite(row.loss));
  const averageLatency = validLatency.length ? validLatency.reduce((sum, value) => sum + value, 0) / validLatency.length : null;
  const peakDownload = rows.reduce((peak, row) => Math.max(peak, Number(row.download) || 0), 0);
  const validUtilization = rows.filter((row) => Number.isFinite(row.utilization)).map((row) => row.utilization);
  const maxUtilization = validUtilization.length ? Math.max(...validUtilization) : null;
  return <div className="ops-page-stack"><div className="ops-overview-grid analysis-metrics"><MetricCard icon={ArrowDownToLine} label="PEAK DOWNLOAD" value={formatRate(peakDownload)} detail="From retained local samples" tone="cyan" /><MetricCard icon={Clock3} label="MEAN GATEWAY LATENCY" value={formatMetric(averageLatency, ' ms', 1)} detail={`${validLatency.length} valid probes`} tone="orange" /><MetricCard icon={Gauge} label="MAX UTILIZATION" value={formatMetric(maxUtilization, '%', 1)} detail="Only when interface speed is known" tone="blue" /><MetricCard icon={Database} label="HISTORY SAMPLES" value={monitor.history?.length ?? 0} detail="Stored locally in SQLite" tone="mint" /></div><section className="ops-panel ops-chart-panel"><PanelTitle eyebrow="HISTORICAL LOCAL INTERFACE DATA" title="Download and upload throughput" /><div className="chart-legend-row"><span><i className="legend-download" />Download</span><span><i className="legend-upload" />Upload</span><span className="chart-interval">Recent persisted samples</span></div>{rows.length ? <MonitorChart data={rows} /> : <EmptyPanel icon={Database} title="No history yet" copy="History appears as the local collector records snapshots." />}</section><section className="ops-panel ops-chart-panel"><PanelTitle eyebrow="GATEWAY PROBES" title="Latency over time" /><p className="ops-panel-copy">A single ping runs every five seconds. Missing replies are not counted as packet loss because gateways may block ICMP.</p>{validLatency.length ? <MonitorChart data={rows} mode="latency" compact /> : <EmptyPanel title="No valid latency samples" copy="Check whether the gateway responds to ICMP; blocked pings remain unavailable." />}</section><section className="ops-panel ops-chart-panel"><PanelTitle eyebrow="GATEWAY PROBES" title="Packet loss sample" /><p className="ops-panel-copy">Uses a rolling 10-probe gateway sample. This is not router-wide packet loss.</p>{validLoss.length ? <MonitorChart data={rows} mode="loss" compact /> : <EmptyPanel icon={Activity} title="Packet loss unavailable" copy="At least five gateway checks and one successful ICMP reply are required. If the gateway blocks ICMP, this remains unavailable." />}</section></div>;
}

function TrafficPage({ monitor }) {
  const [view, setView] = useState('live');
  const hotspotRows = hotspotChartRows(monitor.hotspotHistory);
  const snapshot = monitor.snapshot;
  const hotspot = snapshot?.hotspot;
  const exampleTotal = EXAMPLE_TRAFFIC.reduce((total, flow) => total + flow.rateMbps, 0);
  const viewToggle = <div className="ops-segmented" role="group" aria-label="Traffic data source"><button className={view === 'live' ? 'segment-active' : ''} onClick={() => setView('live')}>Live hotspot</button><button className={view === 'examples' ? 'segment-active' : ''} onClick={() => setView('examples')}>Demo examples</button></div>;
  return <div className="ops-page-stack">
    {view === 'examples' ? <div className="ops-overview-grid traffic-metrics"><MetricCard icon={Activity} label="DEMO FLOWS" value="10" detail="Sample records, not your traffic" tone="cyan" /><MetricCard icon={ArrowDownToLine} label="SUM OF SAMPLE RATES" value={formatRate(exampleTotal)} detail="Illustrative values only" tone="blue" /><MetricCard icon={ShieldCheck} label="PRIORITY CLASSES" value="3" detail="Examples only · not applied to Windows" tone="mint" /></div> : <div className="ops-overview-grid traffic-metrics"><MetricCard icon={ArrowDownToLine} label="HOTSPOT DOWNLOAD" value={formatRate(hotspot?.downloadMbps)} detail={hotspot?.interfaceName || 'Wi-Fi Direct adapter unavailable'} tone="cyan" /><MetricCard icon={ArrowUpFromLine} label="HOTSPOT UPLOAD" value={formatRate(hotspot?.uploadMbps)} detail={hotspot?.interfaceName || 'Wi-Fi Direct adapter unavailable'} tone="blue" /><MetricCard icon={Database} label="HOTSPOT DATA · THIS SESSION" value={formatData(hotspot?.totalBytes)} detail={hotspot?.usagePeriod || 'Unavailable'} tone="mint" /></div>}
    <section className="ops-panel ops-chart-panel"><PanelTitle eyebrow={view === 'examples' ? 'DEMO MODE · SAMPLE DATA' : 'WINDOWS HOTSPOT · PERSISTED COUNTERS'} title="Traffic monitoring" action={viewToggle} />
      {view === 'examples' ? <><div className="example-data-notice"><Radio size={14} /><span>These sample traffic records are illustrative only. They are not collected from your hotspot or computer.</span><b>DEMO MODE</b></div><div className="ops-table-scroll example-traffic-scroll"><table className="ops-device-table example-traffic-table"><thead><tr><th>DEVICE</th><th>SOURCE IP</th><th>DESTINATION</th><th>APPLICATION</th><th>DIRECTION</th><th>RATE</th><th>PRIORITY</th></tr></thead><tbody>{EXAMPLE_TRAFFIC.map((flow) => <tr key={flow.id}><td>{flow.device}</td><td className="mono-cell">{flow.sourceIp}</td><td className="mono-cell">{flow.destination}</td><td>{flow.application}<small>{flow.protocol}</small></td><td>{flow.direction}</td><td className="example-rate">{formatRate(flow.rateMbps)}</td><td><span className={`priority-chip priority-${flow.priority.toLowerCase()}`}>{flow.priority}</span></td></tr>)}</tbody></table></div></> : <>{hotspotRows.length ? <MonitorChart data={hotspotRows} /> : <EmptyPanel icon={Activity} title="No hotspot traffic history yet" copy="Turn on Windows Mobile Hotspot and keep NetFlow running. Samples are stored only while Windows reports the hotspot as On." />}<div className="ops-warning"><CircleHelp size={15} /><span>Rates and history are aggregate Wi-Fi Direct adapter counters. Windows does not expose per-device traffic, quotas, or individual traffic history through this integration.</span></div></>}
    </section>
  </div>;
}

function CongestionPage({ monitor }) {
  const snapshot = monitor.snapshot;
  const signals = snapshot?.congestionSignals || [];
  const status = snapshot?.congestion || 'Awaiting data';
  const recommendations = [];
  if (signals.some((signal) => signal.includes('utilization'))) recommendations.push('Reduce simultaneous large transfers or improve the PC-to-router connection; the measured link is heavily used.');
  if (signals.some((signal) => signal.includes('latency') || signal.includes('jitter') || signal.includes('loss'))) recommendations.push('Check Wi-Fi signal and gateway responsiveness. ICMP results describe this PC’s gateway probes, not every hotspot client or the ISP path.');
  if (!recommendations.length) recommendations.push('No local threshold is currently crossed. This does not rule out congestion on a hotspot client, another network segment, or the ISP.');
  return <div className="ops-page-stack"><section className={`ops-panel congestion-hero ${status === 'Possible congestion' ? 'congestion-alert' : ''}`}><div><span className="ops-eyebrow">LOCAL PC + GATEWAY HEURISTICS</span><h2>{status}</h2><p>{snapshot?.mode === 'real' ? 'Uses this PC’s interface counters and periodic gateway ICMP samples. It cannot diagnose every hotspot client or the ISP.' : snapshot?.note}</p></div><span className="congestion-big-icon"><AlertTriangle size={24} /></span></section><div className="ops-overview-grid analysis-metrics"><MetricCard icon={Gauge} label="PC INTERFACE USE" value={formatMetric(snapshot?.utilizationPct, '%', 1)} detail="Only if link speed is reported" tone="blue" /><MetricCard icon={Clock3} label="GATEWAY LATENCY" value={formatMetric(snapshot?.latencyMs, ' ms', 1)} detail="Single recent ICMP response" tone="orange" /><MetricCard icon={Activity} label="GATEWAY JITTER" value={formatMetric(snapshot?.jitterMs, ' ms', 1)} detail="Mean change across recent successful probes" tone="cyan" /><MetricCard icon={Signal} label="GATEWAY PROBE LOSS" value={formatMetric(snapshot?.packetLossPct, '%', 1)} detail={snapshot?.pingNote || 'Not measured'} tone="red" /></div><div className="ops-content-grid two-col"><section className="ops-panel"><PanelTitle eyebrow="SIGNALS" title="What the collector observed" />{signals.length ? <div className="signal-list signal-list-large">{signals.map((signal) => <span key={signal}><StatusDot tone="orange" />{signal}</span>)}</div> : <EmptyPanel icon={Check} title="No congestion indicators" copy="No current local threshold is crossed." />}</section><section className="ops-panel"><PanelTitle eyebrow="RECOMMENDATIONS" title="Suggested next steps" /><div className="signal-list signal-list-large">{recommendations.map((recommendation) => <span key={recommendation}><StatusDot tone="cyan" />{recommendation}</span>)}</div></section></div><section className="ops-panel"><PanelTitle eyebrow="THRESHOLDS + SCOPE" title="How this indicator works" /><div className="detail-grid"><span>Interface utilization</span><b>Signal at ≥85% when the OS reports link speed</b><span>Gateway latency</span><b>Signal at ≥150 ms from a successful probe</b><span>Gateway jitter</span><b>Signal at ≥30 ms mean change across recent replies</b><span>Gateway packet loss</span><b>Rolling ICMP sample only; unavailable if all replies fail</b><span>Per-device hotspot congestion</span><b>Unavailable without per-client Windows counters</b></div></section><section className="ops-panel"><PanelTitle eyebrow="SAFE SIMULATION" title="Try a separate model" action={<Link className="ops-primary-link" to="/simulator">Open simulator<ArrowRight size={14} /></Link>} /><p className="ops-panel-copy">The simulator runs only a mathematical model in the browser. It never sends traffic to your Wi-Fi.</p></section></div>;
}

function ManagementPage({ monitor, setSelectedDevice, selectedDevice }) {
  const access = monitor.capabilities?.deviceAccessControl;
  const currentDevice = monitor.devices.find((device) => device.id === selectedDevice?.id) || selectedDevice;
  return <div className="ops-page-stack">
    <div className="ops-warning"><LockKeyhole size={15} /><span>Confirmed Windows Mobile Hotspot clients can be controlled. A hotspot-adapter neighbor entry can also be blocked by its current IP after an extra warning; neighbor entries may be stale. Rules do not disconnect Wi-Fi or prevent reconnection.</span></div>
    <section className="ops-panel table-panel">
      <PanelTitle eyebrow="WINDOWS HOTSPOT CLIENTS" title="Device management" action={<span className="read-only-chip">{access?.supported ? 'FIREWALL READY' : 'LIMITED'}</span>} />
      <DeviceTable
        devices={monitor.devices}
        capabilities={access}
        onRename={monitor.renameDevice}
        onBlockDevice={monitor.blockDevice}
        onPauseDevice={monitor.pauseDevice}
        onResumeDevice={monitor.resumeDevice}
        onSelect={setSelectedDevice}
        selectedDeviceId={currentDevice?.id}
        management
      />
    </section>
    <section className="ops-panel">
      <PanelTitle eyebrow="WINDOWS ACCESS CONTROL" title="Current-IP firewall rules" />
      <div className="access-capability"><span className="capability-lock"><LockKeyhole size={17} /></span><div><strong>{access?.supported ? 'Available for confirmed clients' : 'Unavailable'}</strong><p>{access?.reason || 'Checking Windows Firewall capabilities.'}</p></div><span className="read-only-chip">{access?.supported ? 'AVAILABLE' : 'NOT AVAILABLE'}</span></div>
      <p className="ops-footnote">Windows supports a download-direction QoS throttle from this PC to the client, but not per-client upload shaping, data quotas, per-client byte counters, or priority scheduling. Device names are local aliases only.</p>
    </section>
    {currentDevice && <ManagedDevicePanel device={currentDevice} monitor={monitor} onClose={() => setSelectedDevice(null)} />}
  </div>;
}

function BlockedDevicesPage({ monitor }) {
  const [busyId, setBusyId] = useState(null);
  const [message, setMessage] = useState('');
  const removeRule = async (device) => {
    const action = device.policy === 'paused' ? 'resume' : 'unblock';
    if (!window.confirm(`Remove the Windows Firewall rules and ${action} ${device.name} (${device.ip})?`)) return;
    setBusyId(device.id);
    setMessage('');
    try {
      await monitor.unblockDevice(device.id);
      setMessage(`Firewall rules removed for ${device.name}. Access restored at the current IP.`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusyId(null);
    }
  };
  const blockedDevices = monitor.blockedDevices || [];
  return <div className="ops-page-stack text-slate-300"><section className="ops-panel table-panel"><PanelTitle eyebrow="WINDOWS DEFENDER FIREWALL" title="Paused and blocked devices" action={<span className="read-only-chip">{blockedDevices.length} RULES</span>} /><div className="ops-warning"><Ban size={15} /><span>These rules match the saved IPv4 address on the hotspot interface. They do not disconnect a device from Wi-Fi or prevent it from reconnecting; a changed IP will no longer match. If the API is not elevated, Windows will request Administrator approval when you remove a rule.</span></div>{message && <div className="ops-inline-message">{message}</div>}{blockedDevices.length ? <div className="ops-table-scroll"><table className="ops-device-table"><thead><tr><th>DEVICE</th><th>IP ADDRESS</th><th>MAC ADDRESS</th><th>INTERFACE</th><th>MODE / SCOPE</th><th>ADDED</th><th>ACTION</th></tr></thead><tbody>{blockedDevices.map((device) => <tr key={device.id}><td>{device.name}</td><td className="mono-cell">{device.ip}</td><td className="mono-cell">{device.mac}</td><td>{device.interfaceAlias}</td><td><span className={`access-chip access-${device.policy}`}>{device.policy === 'paused' ? 'PAUSED' : 'BLOCKED'}</span>{device.scope}</td><td>{new Date(device.blockedAt).toLocaleString()}</td><td><button className="refresh-button transition-colors" disabled={busyId === device.id} onClick={() => removeRule(device)}>{busyId === device.id ? 'Removing…' : device.policy === 'paused' ? 'Resume IP' : 'Unblock IP'}</button></td></tr>)}</tbody></table></div> : <EmptyPanel icon={Ban} title="No firewall rules recorded" copy="Pause or block a currently confirmed hotspot client from Device Management. Firewall changes require an elevated local API." />}</section></div>;
}

function QosPage({ monitor }) {
  const router = monitor.capabilities?.router;
  const openwrt = router?.openwrt;
  return <div className="ops-page-stack text-slate-300"><div className="ops-content-grid qos-layout"><section className="ops-panel qos-explainer"><PanelTitle eyebrow="WINDOWS HOTSPOT LIMITATION" title="Quality of Service" /><p className="ops-prose">Windows Mobile Hotspot does not expose a supported per-client API for High, Normal, or Low priority. No priority is assigned or applied by this page.</p><div className="ops-warning"><CircleHelp size={15} /><span>QoS depends on traffic scheduling support at the access point. Windows hotspot currently provides no supported control for applying per-client priorities from this local API.</span></div><Link className="ops-primary-link" to="/simulator">Demonstrate QoS in simulator<ArrowRight size={14} /></Link></section><section className="ops-panel"><PanelTitle eyebrow="DETECTED CAPABILITIES" title="Priority control status" /><div className="capability-line"><StatusDot tone="muted" /><span>Per-device priority control</span><b>Not supported</b></div><div className="capability-line"><StatusDot tone={openwrt?.connected ? 'mint' : 'orange'} /><span>Optional OpenWrt read-only connection</span><b>{openwrt?.connected ? 'Connected · read only' : 'Not connected'}</b></div><p className="ops-panel-copy">{openwrt?.reason || 'This integration does not write priority QoS to any router or hotspot. Download throttling, when available, is managed from Device Management.'}</p><Link className="ops-text-link" to="/management">Open device management<ArrowRight size={13} /></Link></section></div><section className="ops-panel"><PanelTitle eyebrow="QOS CONCEPTS · NOT APPLIED" title="Example priority classes" /><div className="qos-priority-table"><div><span className="priority-priority high-priority">1</span><b>Voice / video calls</b><small>High · example only</small></div><div><span className="priority-priority normal-priority">2</span><b>Interactive work</b><small>Normal · example only</small></div><div><span className="priority-priority low-priority">3</span><b>Background transfers</b><small>Low · example only</small></div></div></section></div>;
}

function SettingsPage({ monitor, refresh }) {
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState('');
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
      setMessage('Measurements refreshed.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setRefreshing(false);
    }
  };
  const capabilities = monitor.capabilities;
  return <div className="ops-page-stack"><section className="ops-panel settings-source-panel"><PanelTitle eyebrow="COLLECTOR" title="Local monitoring status" action={<button className="refresh-button" onClick={handleRefresh} disabled={refreshing}><RefreshCw size={14} className={refreshing ? 'spin-icon' : ''} />Refresh now</button>} /><SourceNotice snapshot={monitor.snapshot} />{message && <div className="ops-inline-message">{message}</div>}<div className="detail-grid settings-detail"><span>WebSocket</span><b>{monitor.connected ? 'Connected' : 'Reconnecting / offline'}</b><span>Windows hotspot</span><b>{monitor.snapshot?.hotspot?.state || 'Unavailable'}</b><span>Hotspot adapter</span><b>{monitor.snapshot?.hotspot?.interfaceName || 'Not detected'}</b><span>Measurement mode</span><b>{monitor.snapshot?.mode === 'real' ? 'Real local counters' : monitor.snapshot?.mode === 'demo' ? 'DEMO MODE' : 'Offline'}</b><span>Snapshot history</span><b>SQLite · {monitor.history?.length ?? 0} computer samples + {monitor.hotspotHistory?.length ?? 0} hotspot samples</b><span>API binding</span><b>Loopback only · 127.0.0.1</b></div></section><div className="ops-content-grid two-col"><section className="ops-panel"><PanelTitle eyebrow="WINDOWS CAPABILITIES" title="Hotspot controls" /><div className="capability-line"><StatusDot tone={capabilities?.hotspot?.available ? 'mint' : 'orange'} /><span>Windows Mobile Hotspot API</span><b>{capabilities?.hotspot?.state || 'Checking'}</b></div><div className="capability-line"><StatusDot tone={capabilities?.deviceAccessControl?.supported ? 'mint' : 'orange'} /><span>Current-IP firewall block</span><b>{capabilities?.deviceAccessControl?.supported ? 'Available' : 'Unavailable'}</b></div><p className="ops-panel-copy">{capabilities?.deviceAccessControl?.reason || 'Windows control status is loading.'}</p><div className="capability-line"><StatusDot tone={capabilities?.perDeviceBandwidth?.supported ? 'mint' : 'orange'} /><span>Download throttle (Windows QoS)</span><b>{capabilities?.perDeviceBandwidth?.supported ? 'Available' : 'Unavailable'}</b></div><div className="capability-line"><StatusDot tone="muted" /><span>Upload shaping, quotas, priority QoS</span><b>Not supported</b></div><p className="ops-panel-copy">{capabilities?.perDeviceBandwidth?.reason}</p></section><section className="ops-panel"><PanelTitle eyebrow="OPTIONAL ROUTER READ-ONLY" title="Detected router capabilities" /><CapabilityStatus name="OpenWrt ubus" capability={capabilities?.router?.openwrt} /><CapabilityStatus name="SNMP v2c read-only" capability={capabilities?.router?.snmp} /><p className="ops-prose">Router credentials stay in backend environment variables and are never sent to the browser.</p><a className="ops-text-link" href="/README.md" target="_blank" rel="noreferrer">Read setup and measurement notes<ArrowRight size={13} /></a></section></div><section className="ops-panel"><PanelTitle eyebrow="SECURITY BOUNDARY" title="Local-only by design" /><div className="security-list"><span><Check size={14} />API bound to 127.0.0.1</span><span><Check size={14} />HttpOnly SameSite local session</span><span><Check size={14} />No active subnet scan</span><span><Check size={14} />Firewall actions require confirmation and elevation</span><span><Check size={14} />Simulator sends no network traffic</span></div></section></div>;
}

function CapabilityStatus({ name, capability }) {
  const configured = capability?.configured;
  const connected = capability?.connected;
  return <div className="capability-row"><div><span className={`capability-indicator ${connected ? 'capability-on' : configured ? 'capability-warn' : ''}`} /><span><b>{name}</b><small>{capability?.reason || 'Checking…'}</small></span></div><strong>{connected ? 'Connected' : configured ? 'Configured' : 'Not configured'}</strong></div>;
}

function DashboardShell({ monitor, children }) {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [device, setDevice] = useState(null);
  const titleAndCopy = PAGE_INFO[location.pathname] || PAGE_INFO['/'];
  const activePage = NAVIGATION.find((item) => item.path === location.pathname) || NAVIGATION[0];
  const removedPage = location.pathname === '/network-map' || location.pathname === '/bandwidth';

  useEffect(() => {
    document.title = `NetFlow Hotspot Manager | ${titleAndCopy[0]}`;
    window.scrollTo(0, 0);
  }, [location.pathname, titleAndCopy]);

  if (removedPage) return <Navigate to="/" replace />;

  return <div className="ops-shell">
    <aside className={`ops-sidebar ${mobileOpen ? 'sidebar-mobile-open' : ''}`}>
      <div className="ops-sidebar-brand"><Brand /><button className="sidebar-close icon-button" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={17} /></button></div>
      <div className="sidebar-section-label">MONITORING</div>
      <nav className="ops-navigation" aria-label="Network monitoring navigation">
        {NAVIGATION.slice(0, 3).map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end={path === '/'} onClick={() => setMobileOpen(false)} className={({ isActive }) => `ops-nav-link ${isActive ? 'ops-nav-active' : ''}`}><Icon size={16} /><span>{label}</span></NavLink>)}
      </nav>
      <div className="sidebar-section-label sidebar-control-label">CONTROL</div>
      <nav className="ops-navigation" aria-label="Network controls navigation">
        {NAVIGATION.slice(4).map(({ path, label, icon: Icon }) => <NavLink key={path} to={path} end onClick={() => setMobileOpen(false)} className={({ isActive }) => `ops-nav-link ${isActive ? 'ops-nav-active' : ''}`}><Icon size={16} /><span>{label}</span></NavLink>)}
      </nav>
      <div className="sidebar-bottom"><span className={`collector-indicator ${monitor.connected ? 'collector-live' : ''}`} /><span><b>{monitor.connected ? 'Collector connected' : 'Collector reconnecting'}</b><small>LOCAL NETWORK ONLY</small></span></div>
    </aside>
    {mobileOpen && <button className="sidebar-backdrop" onClick={() => setMobileOpen(false)} aria-label="Close navigation menu" />}
    <div className="ops-main-column">
      <header className="ops-topbar"><button className="mobile-menu-button icon-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={18} /></button><div className="ops-breadcrumb"><span>NETFLOW</span><ChevronRight size={13} /><b>{activePage.label}</b></div><div className="ops-topbar-right"><span className={`connection-pill ${monitor.connected ? 'connection-live' : ''}`}><StatusDot tone={monitor.connected ? 'mint' : 'orange'} />{monitor.connected ? 'LIVE' : 'OFFLINE'}</span><span className={`mode-pill mode-${monitor.snapshot?.mode || 'offline'}`}>{monitor.snapshot?.mode === 'real' ? 'REAL LOCAL DATA' : monitor.snapshot?.mode === 'demo' ? 'DEMO MODE' : 'NO DATA'}</span></div></header>
      <main className="ops-content">
        <div className="ops-page-heading"><div><span className="ops-eyebrow">{activePage.label.toUpperCase()}</span><h1>{titleAndCopy[0]}</h1><p>{titleAndCopy[1]}</p></div><span className="ops-time"><Clock3 size={13} />{monitor.snapshot ? new Date(monitor.snapshot.timestamp).toLocaleTimeString() : 'Awaiting sample'}</span></div>
        {monitor.error && <div className="ops-api-error"><AlertTriangle size={15} /><span><b>Local API unavailable.</b> {monitor.error} Start it with <code>npm run server</code>.</span></div>}
        {location.pathname === '/' && <DashboardPage monitor={monitor} setNotice={() => {}} />}
        {location.pathname === '/devices' && <DevicesPage monitor={monitor} selectedDevice={device} setSelectedDevice={setDevice} />}
        {location.pathname === '/traffic' && <TrafficPage monitor={monitor} />}
        {location.pathname === '/congestion' && <CongestionPage monitor={monitor} />}
        {location.pathname === '/management' && <ManagementPage monitor={monitor} selectedDevice={device} setSelectedDevice={setDevice} />}
        {location.pathname === '/blocked' && <BlockedDevicesPage monitor={monitor} />}
        {location.pathname === '/qos' && <QosPage monitor={monitor} />}
        {location.pathname === '/simulator' && <SimulatorPage />}
        {location.pathname === '/settings' && <SettingsPage monitor={monitor} refresh={monitor.refresh} />}
        <footer className="ops-footer"><span>NETFLOW HOTSPOT MANAGER · LOCAL NETWORK MONITOR</span><span>{monitor.snapshot?.mode === 'real' ? monitor.snapshot.source : 'Measurements are explicitly labeled DEMO MODE'}</span></footer>
      </main>
    </div>
  </div>;
}

export default function MonitoringConsole() {
  const monitor = useLiveMonitor();
  return <DashboardShell monitor={monitor} />;
}
