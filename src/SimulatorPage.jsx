import { useEffect, useMemo, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Clock3, Gauge,
  LineChart as LineChartIcon, Pause, Play, Radio, RotateCcw, Users, Waves,
} from 'lucide-react';
import {
  Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const DEFAULT_CONFIG = {
  deviceCount: 6,
  bandwidthMbps: 100,
  downloadPerDeviceMbps: 12,
  uploadPerDeviceMbps: 3,
  demandMultiplier: 1,
  latencyMs: 18,
  packetLossPct: 0.2,
};

const HISTORY_LIMIT = 48;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function makeSample(config, tick, previousQueueMs) {
  const wave = 1 + 0.14 * Math.sin(tick / 3.2) + 0.07 * Math.sin(tick / 1.4);
  const offeredDownload = Math.max(0, config.deviceCount * config.downloadPerDeviceMbps * config.demandMultiplier * wave);
  const offeredUpload = Math.max(0, config.deviceCount * config.uploadPerDeviceMbps * config.demandMultiplier * (1 + 0.1 * Math.cos(tick / 4.1)));
  const offered = offeredDownload + offeredUpload;
  const capacity = Math.max(1, config.bandwidthMbps);
  const overload = Math.max(0, offered - capacity);
  const queueTargetMs = overload * 8.5;
  const queueMs = clamp(previousQueueMs * 0.78 + queueTargetMs * 0.22, 0, 720);
  const utilization = clamp((offered / capacity) * 100, 0, 100);
  const servedRatio = offered > 0 ? Math.min(1, capacity / offered) * (queueMs > 0 ? 0.985 : 1) : 1;
  const download = offeredDownload * servedRatio;
  const upload = offeredUpload * servedRatio;
  const latency = Math.max(1, config.latencyMs + queueMs * 0.35 + Math.max(0, utilization - 80) * 0.7 + 2.5 * Math.sin(tick / 2.1));
  const loss = clamp(config.packetLossPct + (offered > 0 ? (overload / offered) * 16 : 0) + (queueMs >= 120 ? 0.6 : 0), 0, 100);
  const congested = utilization >= 88 || latency >= 150 || loss >= 2 || queueMs >= 120;
  const sample = {
    time: `T+${tick}s`,
    tick,
    download: round(download, 2),
    upload: round(upload, 2),
    offered: round(offered, 2),
    utilization: round(utilization, 1),
    queueMs: round(queueMs, 0),
    latency: round(latency, 1),
    loss: round(loss, 2),
    congested,
  };
  return { sample, queueMs };
}

function initialSimulation(config) {
  const { sample, queueMs } = makeSample(config, 0, 0);
  return { tick: 0, queueMs, history: [sample], latest: sample };
}

function advanceSimulation(state, config) {
  const tick = state.tick + 1;
  const { sample, queueMs } = makeSample(config, tick, state.queueMs);
  return {
    tick,
    queueMs,
    latest: sample,
    history: [...state.history, sample].slice(-HISTORY_LIMIT),
  };
}

function statusFor(latest) {
  if (!latest) return { label: 'Awaiting model run', tone: 'muted', copy: 'Press Start to generate simulated samples.' };
  if (latest.congested) {
    const reason = latest.utilization >= 88
      ? 'Offered load exceeds the configured capacity.'
      : latest.latency >= 150
        ? 'Queue delay is pushing latency above the congestion threshold.'
        : latest.loss >= 2
          ? 'Overload is producing simulated packet loss.'
          : 'Queue pressure is above the congestion threshold.';
    return { label: 'Congested', tone: 'orange', copy: reason };
  }
  if (latest.utilization >= 70) {
    return { label: 'Approaching saturation', tone: 'cyan', copy: 'The model still has headroom, but small demand increases will create queueing.' };
  }
  return { label: 'Healthy headroom', tone: 'mint', copy: 'Offered load is below the configured capacity in this model run.' };
}

function RangeControl({ label, value, min, max, step, unit, onChange }) {
  return <label className="sim-control">
    <span>{label}<b>{value}{unit}</b></span>
    <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
  </label>;
}

function SimStat({ icon: Icon, label, value, detail, tone = 'cyan' }) {
  return <article className={`sim-stat tone-${tone}`}>
    <span className="sim-stat-icon"><Icon size={15} /></span>
    <span className="sim-stat-label">{label}</span>
    <strong>{value}</strong>
    <small>{detail}</small>
  </article>;
}

export default function SimulatorPage() {
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [simulation, setSimulation] = useState(() => initialSimulation(DEFAULT_CONFIG));
  const [running, setRunning] = useState(false);

  useEffect(() => {
    setSimulation(initialSimulation(config));
  }, [config.deviceCount, config.bandwidthMbps, config.downloadPerDeviceMbps, config.uploadPerDeviceMbps, config.demandMultiplier, config.latencyMs, config.packetLossPct]);

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      setSimulation((current) => advanceSimulation(current, config));
    }, 700);
    return () => window.clearInterval(timer);
  }, [running, config]);

  const latest = simulation.latest;
  const status = statusFor(latest);
  const totalThroughput = latest ? latest.download + latest.upload : 0;
  const recommendations = useMemo(() => {
    if (!latest) return ['Press Start to generate a model run.'];
    const list = [];
    if (latest.utilization >= 88) list.push('Reduce offered traffic, add devices only with more capacity, or raise available bandwidth.');
    if (latest.latency >= 150) list.push('Queue delay is the dominant latency source. Lower per-device download demand or increase capacity.');
    if (latest.loss >= 2) list.push('Simulated loss rises when offered load exceeds capacity. Check the demand multiplier and bandwidth inputs.');
    if (!list.length) list.push('The model is below congestion thresholds. Increase demand or lower capacity to test a stressed scenario.');
    list.push('The simulator is independent of Windows Mobile Hotspot. It does not measure, throttle, or change your real connection.');
    return list;
  }, [latest]);

  const update = (key) => (value) => setConfig((current) => ({ ...current, [key]: value }));

  return <div className="simulator-page">
    <div className="simulation-banner">
      <Radio size={16} />
      <div><b>SIMULATION ONLY · NO NETWORK TRAFFIC</b><span>This model does not read your hotspot and does not apply Windows QoS or firewall rules.</span></div>
      <span className="read-only-chip">MATHEMATICAL MODEL</span>
    </div>

    <div className="sim-layout">
      <aside className="ops-panel sim-config-panel">
        <div className="sim-config-head"><span className="ops-eyebrow">MODEL INPUTS</span><h2>Traffic scenario</h2><p>Adjust the workload and capacity. Changes reset the current run so the chart stays consistent.</p></div>
        <RangeControl label="Connected devices" value={config.deviceCount} min={1} max={24} step={1} unit=" devices" onChange={update('deviceCount')} />
        <RangeControl label="Available bandwidth" value={config.bandwidthMbps} min={5} max={1000} step={5} unit=" Mbps" onChange={update('bandwidthMbps')} />
        <RangeControl label="Download demand per device" value={config.downloadPerDeviceMbps} min={0.5} max={100} step={0.5} unit=" Mbps" onChange={update('downloadPerDeviceMbps')} />
        <RangeControl label="Upload demand per device" value={config.uploadPerDeviceMbps} min={0.1} max={50} step={0.1} unit=" Mbps" onChange={update('uploadPerDeviceMbps')} />
        <RangeControl label="Traffic demand multiplier" value={config.demandMultiplier} min={0.2} max={2.5} step={0.1} unit="×" onChange={update('demandMultiplier')} />
        <RangeControl label="Base latency" value={config.latencyMs} min={1} max={200} step={1} unit=" ms" onChange={update('latencyMs')} />
        <RangeControl label="Base packet loss" value={config.packetLossPct} min={0} max={10} step={0.1} unit="%" onChange={update('packetLossPct')} />
        <div className="sim-actions">
          <button className="ops-primary-button" disabled={running} onClick={() => setRunning(true)}><Play size={14} />Start</button>
          <button className="refresh-button" disabled={!running} onClick={() => setRunning(false)}><Pause size={14} />Pause</button>
          <button className="refresh-button" onClick={() => { setRunning(false); setSimulation(initialSimulation(config)); }}><RotateCcw size={14} />Reset</button>
        </div>
        <div className={`sim-run-state ${running ? 'sim-running' : ''}`}><span />{running ? 'Model running · one simulated second every 700 ms' : 'Model paused'}</div>
        <p className="ops-footnote">Offered load = devices × (download + upload demand) × demand multiplier. Queueing, latency, and loss are derived from offered load versus configured capacity.</p>
      </aside>

      <div className="sim-results">
        <section className={`sim-status-card sim-status-${status.tone}`}>
          <span className="sim-status-icon">{status.tone === 'orange' ? <AlertTriangle size={22} /> : status.tone === 'mint' ? <Gauge size={22} /> : <Waves size={22} />}</span>
          <div><span className="ops-eyebrow">MODEL ASSESSMENT</span><h2>{status.label}</h2><p>{status.copy}</p></div>
          <span className="read-only-chip">{running ? 'RUNNING' : 'PAUSED'}</span>
        </section>

        <div className="sim-stat-grid">
          <SimStat icon={ArrowDownToLine} label="SIMULATED DOWNLOAD" value={`${round(latest?.download || 0, 1)} Mbps`} detail={`${config.deviceCount} devices · ${config.downloadPerDeviceMbps} Mbps each`} tone="cyan" />
          <SimStat icon={ArrowUpFromLine} label="SIMULATED UPLOAD" value={`${round(latest?.upload || 0, 1)} Mbps`} detail={`${config.deviceCount} devices · ${config.uploadPerDeviceMbps} Mbps each`} tone="blue" />
          <SimStat icon={Activity} label="TOTAL THROUGHPUT" value={`${round(totalThroughput, 1)} Mbps`} detail={`Offered ${round(latest?.offered || 0, 1)} Mbps · capacity ${config.bandwidthMbps} Mbps`} tone="mint" />
          <SimStat icon={Users} label="OFFERED LOAD" value={`${round(latest?.offered || 0, 1)} Mbps`} detail={`${config.demandMultiplier}× demand multiplier`} tone="orange" />
          <SimStat icon={Gauge} label="CAPACITY USE" value={`${round(latest?.utilization || 0, 1)}%`} detail="Offered load ÷ available bandwidth" tone={latest?.utilization >= 88 ? 'orange' : 'cyan'} />
          <SimStat icon={Clock3} label="QUEUE DELAY" value={`${round(latest?.queueMs || 0, 0)} ms`} detail="Derived from sustained overload" tone={latest?.queueMs >= 120 ? 'orange' : 'blue'} />
          <SimStat icon={Clock3} label="SIMULATED LATENCY" value={`${round(latest?.latency || 0, 1)} ms`} detail={`Base ${config.latencyMs} ms + queueing`} tone={latest?.latency >= 150 ? 'orange' : 'cyan'} />
          <SimStat icon={AlertTriangle} label="SIMULATED LOSS" value={`${round(latest?.loss || 0, 2)}%`} detail={`Base ${config.packetLossPct}% + overload`} tone={latest?.loss >= 2 ? 'orange' : 'mint'} />
        </div>

        <section className="ops-panel sim-chart-panel">
          <div className="sim-chart-head"><div><span className="ops-eyebrow">SIMULATED THROUGHPUT</span><h3>Delivered versus offered load</h3></div><span className="sim-chart-window">Last {simulation.history.length} simulated seconds</span></div>
          <div className="ops-chart sim-chart" style={{ height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={simulation.history} margin={{ top: 10, right: 14, bottom: 0, left: -18 }}>
                <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
                <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={34} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit=" Mbps" />
                <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
                <Area type="monotone" dataKey="download" name="Delivered download (Mbps)" stroke="#45cfff" fill="rgba(69, 207, 255, .13)" strokeWidth={2} />
                <Area type="monotone" dataKey="upload" name="Delivered upload (Mbps)" stroke="#7c9aff" fill="rgba(124, 154, 255, .06)" strokeWidth={1.6} />
                <Line type="monotone" dataKey="offered" name="Offered load (Mbps)" stroke="#ffb26b" strokeWidth={1.6} strokeDasharray="5 4" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>

        <div className="sim-chart-grid">
          <section className="ops-panel sim-chart-panel">
            <div className="sim-chart-head"><div><span className="ops-eyebrow">SIMULATED LATENCY</span><h3>Queue delay impact</h3></div><LineChartIcon size={16} /></div>
            <div className="ops-chart sim-chart" style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={simulation.history} margin={{ top: 10, right: 14, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={34} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit=" ms" />
                  <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
                  <Area type="monotone" dataKey="queueMs" name="Queue delay (ms)" stroke="#6e9bff" fill="rgba(89, 130, 221, .12)" strokeWidth={1.5} />
                  <Line type="monotone" dataKey="latency" name="Latency (ms)" stroke="#45cfff" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className="ops-panel sim-chart-panel">
            <div className="sim-chart-head"><div><span className="ops-eyebrow">SIMULATED LOSS</span><h3>Overload impact</h3></div><AlertTriangle size={16} /></div>
            <div className="ops-chart sim-chart" style={{ height: 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={simulation.history} margin={{ top: 10, right: 14, bottom: 0, left: -18 }}>
                  <CartesianGrid stroke="#213342" strokeDasharray="3 5" vertical={false} />
                  <XAxis dataKey="time" tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} minTickGap={34} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: '#73899a', fontSize: 9 }} unit="%" />
                  <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 6, color: '#e5f1fb', fontSize: 11 }} labelStyle={{ color: '#9cb2c2' }} />
                  <Area type="monotone" dataKey="loss" name="Simulated loss (%)" stroke="#ff9d67" fill="rgba(255, 157, 103, .12)" strokeWidth={2} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>
        </div>

        <section className="ops-panel sim-recommendations">
          <div><span className="ops-eyebrow">WHAT-IF GUIDANCE</span><h3>Model observations</h3></div>
          <div className="signal-list signal-list-large">{recommendations.map((recommendation) => <span key={recommendation}><span className="sim-bullet" />{recommendation}</span>)}</div>
        </section>
      </div>
    </div>
  </div>;
}
