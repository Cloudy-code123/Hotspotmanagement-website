import { useEffect, useMemo, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  Activity, ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3,
  Check, ChevronDown, CircleHelp, Clock3, Download, Gauge, GitBranch,
  Laptop, Layers3, Network, Pause, Play, RotateCcw, Router, Server,
  ShieldCheck, Signal, SlidersHorizontal, Sparkles, Wifi, Zap,
} from 'lucide-react';
import {
  CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

const BUFFER_SIZE = 24;
const BASE_BANDWIDTH = 15;
const SIM_TICKS = 30;
const SCENARIOS = [
  { id: 'original', label: 'Original network' },
  { id: 'qos', label: 'QoS enabled' },
  { id: 'bandwidth', label: 'Increased bandwidth' },
  { id: 'load-balance', label: 'Load balancing' },
];

function runModel({ intensity, bandwidth = BASE_BANDWIDTH, qos = false, ticks = SIM_TICKS }) {
  const servicePerTick = Math.max(1, Math.round(bandwidth / 2.5));
  const arrivalsPerTick = Math.round((intensity * 0.3) / 2.5);
  let queue = [];
  let sent = 0;
  let received = 0;
  let dropped = 0;
  let queueTotal = 0;
  let latencyTotal = 0;
  let priorityLatencyTotal = 0;
  let priorityReceived = 0;
  const history = [];

  for (let tick = 0; tick < ticks; tick += 1) {
    const arrivals = Array.from({ length: arrivalsPerTick }, (_, index) => ({
      high: index % 4 === 0,
      arrivedAt: tick,
    }));
    sent += arrivals.length;

    const orderedArrivals = qos
      ? [...arrivals.filter((packet) => packet.high), ...arrivals.filter((packet) => !packet.high)]
      : arrivals;

    for (const packet of orderedArrivals) {
      if (queue.length < BUFFER_SIZE) {
        queue.push(packet);
      } else if (qos && packet.high) {
        const lowPriorityIndex = queue.findLastIndex((queued) => !queued.high);
        if (lowPriorityIndex >= 0) {
          queue.splice(lowPriorityIndex, 1, packet);
          dropped += 1;
        } else {
          dropped += 1;
        }
      } else {
        dropped += 1;
      }
    }

    if (qos) queue.sort((left, right) => Number(right.high) - Number(left.high));
    const served = queue.splice(0, servicePerTick);
    received += served.length;
    for (const packet of served) {
      const latency = 20 + (tick - packet.arrivedAt) * 1000;
      latencyTotal += latency;
      if (packet.high) {
        priorityLatencyTotal += latency;
        priorityReceived += 1;
      }
    }
    queueTotal += queue.length;
    history.push({
      second: tick + 1,
      queue: queue.length,
      latency: served.length ? Math.round(served.reduce((sum, packet) => sum + 20 + (tick - packet.arrivedAt) * 1000, 0) / served.length) : 20,
      traffic: Math.min(100, Math.round((arrivalsPerTick * 2.5 / bandwidth) * 100)),
      dropped,
      sent,
      received,
    });
  }

  return {
    sent,
    received,
    dropped,
    queue: queue.length,
    avgQueue: Number((queueTotal / ticks).toFixed(1)),
    latency: received ? Math.round(latencyTotal / received) : 20,
    priorityLatency: priorityReceived ? Math.round(priorityLatencyTotal / priorityReceived) : 20,
    loss: sent ? Number(((dropped / sent) * 100).toFixed(1)) : 0,
    utilization: Math.min(100, Number(((received / (servicePerTick * ticks)) * 100).toFixed(1))),
    demand: Number((intensity * 0.3).toFixed(1)),
    bandwidth,
    history,
  };
}

function scenarioMetrics(id, intensity) {
  const bandwidth = id === 'bandwidth' ? 50 : BASE_BANDWIDTH;
  return runModel({ intensity, bandwidth, qos: id === 'qos' });
}

function SectionHeading({ eyebrow, title, copy, number }) {
  return (
    <div className="section-heading">
      <div className="section-heading-main">
        <div className="eyebrow"><span>{number}</span>{eyebrow}</div>
        <h2>{title}</h2>
      </div>
      {copy && <p>{copy}</p>}
    </div>
  );
}

function Brand({ compact = false }) {
  return <Link className={`brand ${compact ? 'brand-compact' : ''}`} to="/" aria-label="NetFlow home">
    <span className="brand-mark"><Network size={18} strokeWidth={2.2} /></span>
    <span>NET<span>FLOW</span></span>
  </Link>;
}

function Packet({ delay = 0, tone = 'cyan' }) {
  return <span className={`packet packet-${tone}`} style={{ '--delay': `${delay}s` }} />;
}

function Topology({ congested = false, animated = true, qos = false, loadBalanced = false, compact = false }) {
  const users = ['PC0', 'PC1', 'PC2', 'PC3'];
  return <div className={`topology ${compact ? 'topology-compact' : ''} ${congested ? 'is-congested' : ''} ${animated ? 'is-animated' : ''}`}>
    <div className="client-stack">
      {users.map((user, index) => <div className="topology-client" key={user}>
        <div className="device-icon"><Laptop size={compact ? 15 : 17} /></div>
        <span>{user}</span>
        <span className="client-wire" />
        {animated && <Packet delay={index * 0.42} tone={index % 2 ? 'blue' : 'cyan'} />}
      </div>)}
    </div>
    <div className="collector-wires"><i /><i /><i /><i /><span /></div>
    <div className="topology-node switch-node"><div className="node-icon"><Layers3 size={compact ? 17 : 20} /></div><span>Switch</span><small>L2 · 1 Gbps</small></div>
    <div className={`link-run ${congested ? 'link-hot' : ''}`}><span className="link-label">{qos ? 'Priority queue' : 'Shared link'}</span><div className="link-line" />
      {animated && <><Packet delay={0.1} /><Packet delay={1.2} tone="blue" /><Packet delay={2.2} tone="mint" /></>}
      {congested && <div className="link-queue">{Array.from({ length: 10 }, (_, index) => <b key={index} style={{ '--i': index }} />)}</div>}
    </div>
    <div className="topology-node router-node"><div className="node-icon"><Router size={compact ? 17 : 20} /></div><span>Router</span><small>Edge gateway</small></div>
    <div className="link-run server-link"><div className="link-line" />{animated && <Packet delay={0.8} tone="mint" />}</div>
    {loadBalanced ? <div className="server-group"><div className="loadbalancer"><GitBranch size={16} /><span>LB</span></div><div className="server-stack">{['S1', 'S2', 'S3'].map((server, index) => <div className="server-mini" key={server}><Server size={13} /><span>{server}</span>{animated && <Packet delay={index * 0.35} tone="mint" />}</div>)}</div></div> : <div className="topology-node server-node"><div className="node-icon"><Server size={compact ? 17 : 20} /></div><span>Server</span><small>Destination</small></div>}
  </div>;
}

function Metric({ icon: Icon, label, value, unit, hint, color = 'cyan', trend }) {
  return <div className="metric-card">
    <div className="metric-top"><span className={`metric-icon metric-${color}`}><Icon size={16} /></span><span className="metric-label">{label}</span>{trend !== undefined && <span className={`metric-trend ${trend > 0 ? 'trend-up' : 'trend-down'}`}>{trend > 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(trend)}%</span>}</div>
    <div className="metric-value">{value}<small>{unit}</small></div>
    <div className="metric-hint">{hint}</div>
  </div>;
}

function PerformanceChart({ data, compact = false, showQueue = false }) {
  return <div className={`chart-wrap ${compact ? 'chart-compact' : ''}`}>
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 7, bottom: 0, left: -20 }}>
        <CartesianGrid stroke="#203345" strokeDasharray="3 5" vertical={false} />
        <XAxis dataKey="second" tickLine={false} axisLine={false} tick={{ fill: '#70859a', fontSize: 10 }} tickFormatter={(value) => `${value}s`} interval="preserveStartEnd" />
        <YAxis yAxisId="left" tickLine={false} axisLine={false} tick={{ fill: '#70859a', fontSize: 10 }} />
        {showQueue && <YAxis yAxisId="right" orientation="right" domain={[0, BUFFER_SIZE]} tickLine={false} axisLine={false} tick={{ fill: '#70859a', fontSize: 10 }} />}
        <Tooltip contentStyle={{ background: '#101e2b', border: '1px solid #293d50', borderRadius: 8, color: '#e5f1fb', fontSize: 12 }} labelFormatter={(value) => `Second ${value}`} formatter={(value, name) => [name === 'latency' ? `${value} ms` : name === 'queue' ? `${value} packets` : `${value}%`, name === 'latency' ? 'Latency' : name === 'queue' ? 'Queue' : 'Utilization']} />
        <Line yAxisId="left" type="monotone" dataKey="latency" stroke="#45cfff" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
        {showQueue && <Line yAxisId="right" type="stepAfter" dataKey="queue" stroke="#ff9d67" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />}
      </LineChart>
    </ResponsiveContainer>
  </div>;
}

function StatCard({ label, value, note, icon: Icon, tone }) {
  return <div className="stat-card"><span className={`stat-icon ${tone}`}><Icon size={15} /></span><div><span className="stat-label">{label}</span><strong>{value}</strong><small>{note}</small></div></div>;
}

function App() {
  const [intensity, setIntensity] = useState(68);
  const [bandwidth, setBandwidth] = useState(BASE_BANDWIDTH);
  const [running, setRunning] = useState(true);
  const [tick, setTick] = useState(0);
  const [liveHistory, setLiveHistory] = useState(() => runModel({ intensity: 68, ticks: 1 }).history);
  const [scenario, setScenario] = useState('original');
  const [qosDemo, setQosDemo] = useState(false);
  const [bandwidthDemo, setBandwidthDemo] = useState(50);
  const [loadDemo, setLoadDemo] = useState(false);
  const location = useLocation();

  const liveModel = useMemo(() => runModel({
    intensity,
    bandwidth: scenario === 'bandwidth' ? Math.max(bandwidth, 50) : bandwidth,
    qos: scenario === 'qos',
    ticks: Math.max(tick, 1),
  }), [intensity, bandwidth, scenario, tick]);
  const isCongested = liveModel.demand > liveModel.bandwidth || liveModel.loss > 0;

  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setInterval(() => {
      setTick((current) => current + 1);
      setLiveHistory((current) => {
        const nextModel = runModel({ intensity, bandwidth: scenario === 'bandwidth' ? Math.max(bandwidth, 50) : bandwidth, qos: scenario === 'qos', ticks: Math.min(tick + 1, 60) });
        return nextModel.history.slice(-30);
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [running, intensity, bandwidth, scenario, tick]);

  useEffect(() => {
    window.scrollTo(0, 0);
    const pageTitle = {
      '/': 'Network Traffic Congestion',
      '/problem': 'Understand Congestion',
      '/simulator': 'Congestion Simulator',
      '/solutions': 'Network Solutions',
      '/compare': 'Compare Solutions',
      '/examples': 'Real-World Examples',
    }[location.pathname] ?? 'Network Traffic Congestion';
    document.title = `NetFlow | ${pageTitle}`;
  }, [location.pathname]);

  const resetSimulation = () => {
    setRunning(false);
    setIntensity(24);
    setBandwidth(BASE_BANDWIDTH);
    setScenario('original');
    setTick(0);
    setLiveHistory(runModel({ intensity: 24, ticks: 1 }).history);
  };

  const selectScenario = (id) => {
    setScenario(id);
    setTick(0);
    setLiveHistory(scenarioMetrics(id, intensity).history.slice(-30));
    if (id === 'bandwidth') setBandwidth(50);
    else setBandwidth(BASE_BANDWIDTH);
    setLoadDemo(id === 'load-balance');
  };

  const setTrafficByStep = (amount) => setIntensity((value) => Math.min(100, Math.max(1, value + amount)));
  const scenarioComparisons = useMemo(() => SCENARIOS.map((item) => ({ ...item, metrics: scenarioMetrics(item.id, intensity) })), [intensity]);
  const before = scenarioMetrics('original', intensity);
  const qosBefore = runModel({ intensity: 100, qos: false });
  const qosAfter = runModel({ intensity: 100, qos: true });
  const bwBefore = runModel({ intensity: 84, bandwidth: 10 });
  const bwAfter = runModel({ intensity: 84, bandwidth: bandwidthDemo });
  const loadServers = loadDemo ? [34, 33, 33] : [100, 0, 0];

  const downloadReport = () => {
    const rows = [['Metric', 'Simulated value'], ['Bandwidth', `${liveModel.bandwidth} Mbps`], ['Traffic demand', `${liveModel.demand} Mbps`], ['Utilization', `${liveModel.utilization}%`], ['Average latency', `${liveModel.latency} ms`], ['Packet loss', `${liveModel.loss}%`], ['Packets sent', liveModel.sent], ['Packets received', liveModel.received], ['Queue length', `${liveModel.queue} packets`]];
    const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'netflow-simulated-report.csv';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return <>
    <header className="topbar">
      <Brand />
      <nav className="main-nav" aria-label="Main navigation">
        {[
          ['/', 'Console'], ['/problem', 'Problem'], ['/simulator', 'Simulator'],
          ['/solutions', 'Solutions'], ['/compare', 'Compare'], ['/examples', 'Use cases'],
        ].map(([to, label]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => isActive ? 'nav-active' : ''}>{label}</NavLink>)}
      </nav>
      <Link className="topbar-cta" to="/simulator"><span className="live-dot" />Open simulator<ArrowRight size={14} /></Link>
    </header>

    <main id="top">
      {location.pathname === '/' && <section className="control-room-head shell">
        <div><div className="eyebrow"><span>NETFLOW / CONTROL ROOM</span> SIMULATED ENVIRONMENT</div><h1>Traffic congestion lab</h1><p>Adjust traffic, observe the bottleneck, and apply a fix.</p></div>
        <div className="control-room-status"><span className={`status-pill ${isCongested ? 'status-warning' : 'status-ok'}`}><span />{isCongested ? 'CONGESTED' : 'NORMAL'}</span><span className="console-chip">SIMULATED DATA</span></div>
        <div className="control-room-readout"><span>OFFERED LOAD <b>{liveModel.demand} Mbps</b></span><i /><span>LINK CAPACITY <b>{liveModel.bandwidth} Mbps</b></span><i /><span>BUFFER <b>{liveModel.queue}/{BUFFER_SIZE}</b></span></div>
      </section>}

      {location.pathname === '/problem' &&
      <section className="problem-section section shell" id="problem">
        <SectionHeading number="01" eyebrow="THE PROBLEM" title="When demand outruns capacity." copy="Every link has a service limit. When packet arrivals exceed that rate, a finite queue fills, waiting time climbs, and the overflow gets dropped." />
        <div className="problem-grid">
          <div className="problem-explainer">
            <div className="equation-panel"><div className="equation-caption"><Activity size={14} />THE CONGESTION CONDITION</div><div className="equation"><span>arrival rate</span><b>&gt;</b><span>service rate</span></div><p>When incoming traffic is greater than the link can forward, packets wait in a queue until there is room to send them.</p><div className="equation-rule"><span>IN</span><i /><span>QUEUE</span><i className="rule-hot" /><span>OUT</span></div></div>
            <div className="consequence-list">
              <div className="consequence"><span className="consequence-index">01</span><span className="consequence-icon tone-cyan"><Clock3 size={17} /></span><div><strong>High latency</strong><p>Packets spend longer waiting in a queue before transmission. Interactive apps feel sluggish.</p></div><span className="impact">WAIT ↑</span></div>
              <div className="consequence"><span className="consequence-index">02</span><span className="consequence-icon tone-orange"><ArrowDownRight size={17} /></span><div><strong>Packet loss</strong><p>A full buffer cannot accept new packets. Senders may retransmit, adding more traffic.</p></div><span className="impact impact-orange">DROP ↑</span></div>
              <div className="consequence"><span className="consequence-index">03</span><span className="consequence-icon tone-blue"><Gauge size={17} /></span><div><strong>Reduced performance</strong><p>Downloads slow down while calls, games, and streams become less stable.</p></div><span className="impact">QUALITY ↓</span></div>
            </div>
          </div>
          <div className="queue-visual panel"><div className="panel-header"><div><span className="panel-label">A PACKET'S JOURNEY</span><strong>Queue at the bottleneck</strong></div><span className="mini-tag">FINITE BUFFER · 8 SLOTS</span></div><div className="queue-path"><div className="queue-input"><span className="path-node"><Laptop size={17} /></span><small>Sources</small></div><div className="path-flow"><b /><b /><b /><b /></div><div className="queue-buffer"><span className="buffer-title">ROUTER BUFFER</span>{Array.from({ length: 8 }, (_, index) => <span className={`buffer-slot ${index < 6 ? 'filled' : ''} ${index > 3 && index < 6 ? 'slot-waiting' : ''}`} key={index}>{index < 6 && <i />}</span>)}<small>6 / 8 queued</small></div><div className="path-flow path-egress"><b /><b /></div><div className="queue-output"><span className="path-node output-node"><Server size={17} /></span><small>Destination</small></div><div className="dropped-packet"><span>×</span><small>overflow</small></div></div><div className="queue-legend"><span><i className="legend-dot dot-cyan" />Transmitting</span><span><i className="legend-dot dot-blue" />Waiting</span><span><i className="legend-dot dot-red" />Dropped when full</span></div><div className="queue-caption"><CircleHelp size={13} /><span>A queue smooths short bursts, not sustained overload. If arrivals keep exceeding service, the buffer eventually fills.</span></div></div>
        </div>
      </section>
      }

      {(location.pathname === '/' || location.pathname === '/simulator') &&
      <section className="simulator-section section" id="simulator">
        <div className="shell">{location.pathname === '/' ? <div className="console-section-heading"><div><span className="panel-label">LIVE NETWORK MODEL</span><h2>Traffic path & performance</h2></div><span className="console-subtitle">Packets update from one finite-buffer model</span></div> : <SectionHeading number="02" eyebrow="INTERACTIVE LAB" title="Make congestion happen." copy="Change traffic pressure and watch packets compete for a fixed-capacity link. Every metric below comes from the same finite-buffer simulation." />}
          <div className="simulator-layout">
            <div className="sim-main panel"><div className="sim-panel-head"><div><div className="panel-label">LIVE NETWORK SIMULATOR <span className="simulated-badge">SIMULATED DATA</span></div><strong>Campus edge network</strong></div><div className={`status-pill ${isCongested ? 'status-warning' : 'status-ok'}`}><span />{isCongested ? 'CONGESTED' : 'NORMAL'}</div></div>
              <div className="topology-stage"><Topology congested={liveModel.queue > 6 || liveModel.loss > 0} animated={running} qos={scenario === 'qos'} loadBalanced={scenario === 'load-balance'} /></div>
              <div className="queue-indicator"><div className="queue-indicator-head"><span><Layers3 size={13} />ROUTER EGRESS QUEUE</span><b>{liveModel.queue} <small>/ {BUFFER_SIZE} packets</small></b></div><div className="queue-track">{Array.from({ length: BUFFER_SIZE }, (_, index) => <i key={index} className={index < liveModel.queue ? (index > BUFFER_SIZE * 0.65 ? 'queue-hot' : 'queue-filled') : ''} />)}</div><div className="queue-track-caption"><span>EMPTY</span><span>BUFFER CAPACITY · {BUFFER_SIZE} PACKETS</span><span>FULL</span></div></div>
              <div className="sim-controls"><div className="transport-controls"><button className="control-button control-run" onClick={() => setRunning((value) => !value)} aria-label={running ? 'Pause simulation' : 'Start simulation'}>{running ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}{running ? 'Pause' : 'Start simulation'}</button><button className="control-button control-reset" onClick={resetSimulation} aria-label="Reset simulation"><RotateCcw size={15} />Reset</button></div><div className="traffic-adjust"><button className="round-control" onClick={() => setTrafficByStep(-5)} aria-label="Decrease traffic"><span>−</span></button><button className="round-control" onClick={() => setTrafficByStep(5)} aria-label="Increase traffic"><span>+</span></button><span>Adjust traffic</span></div></div>
              <label className="slider-field"><span><span>Traffic intensity</span><b>{intensity}<small>/100</small></b></span><input type="range" min="1" max="100" value={intensity} onChange={(event) => setIntensity(Number(event.target.value))} /><span className="slider-scale"><small>LIGHT</small><small>HEAVY</small></span></label>
              <div className="model-note"><CircleHelp size={13} /><span>Model: 2.5 Mbps per packet/tick · {liveModel.bandwidth} Mbps link · {BUFFER_SIZE}-packet buffer · 1 tick = 1 simulated second.</span></div>
            </div>
            <div className="sim-side"><div className="metric-grid"><Metric icon={Signal} label="LINK CAPACITY" value={liveModel.bandwidth} unit="Mbps" hint="Configured service rate" color="blue" /><Metric icon={Activity} label="TRAFFIC DEMAND" value={liveModel.demand} unit="Mbps" hint="From intensity setting" color="cyan" /><Metric icon={Gauge} label="LINK UTILIZATION" value={liveModel.utilization} unit="%" hint="Capacity used by delivered packets" color="mint" /><Metric icon={Clock3} label="AVERAGE LATENCY" value={liveModel.latency} unit="ms" hint="20 ms base + simulated queue wait" color="orange" /><Metric icon={ArrowDownRight} label="PACKET LOSS" value={liveModel.loss} unit="%" hint={`${liveModel.dropped} packets dropped at full buffer`} color="red" /><Metric icon={Layers3} label="QUEUE LENGTH" value={liveModel.queue} unit="pkts" hint={`Peak capacity: ${BUFFER_SIZE} packets`} color="orange" /></div>
                <div className="chart-panel panel"><div className="chart-title"><div><span className="panel-label">LAST 30 SIMULATED SECONDS</span><strong>Latency & queue depth</strong></div><span className="chart-legend"><i />Latency <i className="legend-queue" />Queue</span></div><PerformanceChart data={liveHistory} compact showQueue /></div>
                <div className="packet-counter"><div><span>PACKETS SENT</span><strong>{liveModel.sent.toLocaleString()}</strong></div><span className="counter-divider"><ArrowRight size={13} /></span><div><span>PACKETS RECEIVED</span><strong>{liveModel.received.toLocaleString()}</strong></div><button onClick={downloadReport} aria-label="Download simulation report as CSV" title="Download CSV"><Download size={15} /></button></div>
              </div>
            </div>
          </div>
      </section>
      }

      {location.pathname === '/' && <section className="quick-interventions shell" aria-labelledby="quick-interventions-title">
        <div className="quick-interventions-heading"><div><span className="panel-label">QUICK INTERVENTIONS</span><h2 id="quick-interventions-title">Apply a solution</h2></div><Link to="/solutions">Open solution details<ArrowRight size={14} /></Link></div>
        <div className="intervention-grid">
          <article className={`intervention-card ${scenario === 'qos' ? 'intervention-active' : ''}`}><span className="intervention-icon intervention-cyan"><ShieldCheck size={17} /></span><div><strong>Prioritize critical traffic</strong><p>Enable QoS so voice and classroom packets go first.</p></div><button onClick={() => selectScenario(scenario === 'qos' ? 'original' : 'qos')}>{scenario === 'qos' ? 'Disable QoS' : 'Apply QoS'}</button></article>
          <article className={`intervention-card ${scenario === 'bandwidth' ? 'intervention-active' : ''}`}><span className="intervention-icon intervention-mint"><Signal size={17} /></span><div><strong>Increase link capacity</strong><p>Raise service rate from {BASE_BANDWIDTH} to 50 Mbps.</p></div><button onClick={() => selectScenario(scenario === 'bandwidth' ? 'original' : 'bandwidth')}>{scenario === 'bandwidth' ? 'Restore baseline' : 'Increase bandwidth'}</button></article>
          <article className={`intervention-card ${scenario === 'load-balance' ? 'intervention-active' : ''}`}><span className="intervention-icon intervention-blue"><GitBranch size={17} /></span><div><strong>Distribute server requests</strong><p>Spread four requests across three servers.</p></div><button onClick={() => selectScenario(scenario === 'load-balance' ? 'original' : 'load-balance')}>{scenario === 'load-balance' ? 'Restore baseline' : 'Enable balancing'}</button></article>
        </div>
      </section>}

      {location.pathname === '/solutions' &&
      <section className="solutions-section section shell" id="solutions">
        <SectionHeading number="03" eyebrow="THREE PRACTICAL FIXES" title="Different problems. Different levers." copy="A good fix depends on where the bottleneck is. Traffic policy, link capacity, and server workload are related, but they are not interchangeable." />
        <div className="solutions-grid">
          <article className="solution-card panel qos-card"><div className="solution-card-head"><span className="solution-number">01</span><span className="solution-icon"><ShieldCheck size={19} /></span><span className="solution-label">TRAFFIC POLICY</span></div><h3>Prioritize important traffic.</h3><p>Quality of Service (QoS) assigns forwarding priority to selected traffic. Voice and classroom sessions can stay responsive while background transfers wait.</p><div className="priority-demo"><div className="priority-demo-head"><span>TRAFFIC CLASSES</span><span>{qosDemo ? 'QOS ENABLED' : 'DEFAULT QUEUE'}</span></div>{[['Video conferencing', 'HIGH', 'high'], ['Online classes', 'HIGH', 'high'], ['File downloads', 'NORMAL', 'normal'], ['Background updates', 'LOW', 'low']].map(([name, level, kind], index) => <div className="priority-row" key={name}><span className={`priority-mark priority-${kind}`}>{kind === 'high' ? '!' : kind === 'low' ? '·' : '='}</span><span>{name}</span><span className={`priority-level level-${kind}`}>{qosDemo && kind === 'high' ? 'FIRST' : level}</span><div className={`priority-track ${qosDemo && kind === 'high' ? 'priority-active' : ''}`}><i style={{ '--priority-delay': `${index * 0.18}s` }} /></div></div>)}</div><div className="solution-live-result"><span><Clock3 size={14} />Priority traffic latency</span><b>{qosDemo ? `${qosAfter.priorityLatency} ms` : `${qosBefore.priorityLatency} ms`}</b><small>{qosDemo ? 'High-priority packets served first' : 'Default first-in, first-out queue'}</small></div><button className="solution-toggle" onClick={() => setQosDemo((value) => !value)}><span className={`toggle-track ${qosDemo ? 'toggle-on' : ''}`}><i /></span>{qosDemo ? 'Disable QoS' : 'Enable QoS'}<ArrowRight size={14} /></button><div className="solution-footnote"><Zap size={13} />QoS reallocates existing capacity; it does not add bandwidth.</div></article>
          <article className="solution-card panel bandwidth-card"><div className="solution-card-head"><span className="solution-number">02</span><span className="solution-icon"><Signal size={19} /></span><span className="solution-label">LINK CAPACITY</span></div><h3>Increase network capacity.</h3><p>More available bandwidth lets a link serve more data per second. It is the direct lever when total demand consistently exceeds the link rate.</p><div className="bandwidth-compare"><div className="bandwidth-state"><span>BEFORE</span><strong>10<small> Mbps</small></strong><div className="bandwidth-meter"><i style={{ width: `${Math.min(100, (84 * 0.3 / 10) * 100)}%` }} /></div><small>25 Mbps demand</small></div><ArrowRight size={16} /><div className="bandwidth-state state-after"><span>AFTER</span><strong>{bandwidthDemo}<small> Mbps</small></strong><div className="bandwidth-meter"><i style={{ width: `${Math.min(100, (84 * 0.3 / bandwidthDemo) * 100)}%` }} /></div><small>Same 25 Mbps demand</small></div></div><label className="bandwidth-slider"><span>Upgrade link bandwidth</span><b>{bandwidthDemo} Mbps</b><input type="range" min="10" max="50" step="5" value={bandwidthDemo} onChange={(event) => setBandwidthDemo(Number(event.target.value))} /><span><small>10 Mbps</small><small>50 Mbps</small></span></label><div className="bandwidth-result"><div><span>QUEUE BEFORE → AFTER</span><b>{bwBefore.avgQueue} <ArrowRight size={12} /> {bwAfter.avgQueue} <small>pkts avg.</small></b></div><div><span>LOSS BEFORE → AFTER</span><b>{bwBefore.loss}% <ArrowRight size={12} /> {bwAfter.loss}%</b></div></div><div className="solution-footnote"><Signal size={13} />Capacity upgrades may require a faster service plan or hardware.</div></article>
          <article className="solution-card panel load-card"><div className="solution-card-head"><span className="solution-number">03</span><span className="solution-icon"><GitBranch size={19} /></span><span className="solution-label">SERVER WORKLOAD</span></div><h3>Distribute requests.</h3><p>A load balancer spreads incoming requests across a server pool, so a single host is less likely to become the processing bottleneck.</p><div className="load-demo"><div className="load-clients">{['PC0', 'PC1', 'PC2', 'PC3'].map((pc, index) => <div key={pc}><Laptop size={14} /><span>{pc}</span><i className={loadDemo ? `request-path path-${index + 1}` : 'request-path path-one'} /></div>)}</div><div className="load-router"><GitBranch size={18} /><small>LB</small></div><div className="load-servers">{loadServers.map((value, index) => <div className="load-server" key={index}><Server size={15} /><span>SERVER {index + 1}</span><div><i style={{ width: `${value}%` }} /></div><b>{value}%</b></div>)}</div></div><div className="load-summary"><span>TOTAL REQUESTS</span><b>4 <small>per cycle</small></b><span>AVG. SERVER UTILIZATION</span><b>{loadDemo ? '33' : '100'}<small>%</small></b></div><button className="solution-toggle" onClick={() => setLoadDemo((value) => !value)}><span className={`toggle-track ${loadDemo ? 'toggle-on' : ''}`}><i /></span>{loadDemo ? 'One server' : 'Distribute across 3'}<ArrowRight size={14} /></button><div className="solution-footnote"><CircleHelp size={13} />Balances server work; shared-link congestion may remain.</div></article>
        </div>
      </section>
      }

      {location.pathname === '/compare' &&
      <section className="comparison-section section" id="compare"><div className="shell"><SectionHeading number="04" eyebrow="SOLUTION SELECTOR" title="Choose the right intervention." copy="Preview how each option changes the same traffic pattern. Select a mode to apply its assumptions to the live simulator." />
        <div className="scenario-bar"><div><span className="panel-label">COMPARE NETWORK STATES</span><strong>Before & after</strong></div><div className="scenario-select-wrap"><SlidersHorizontal size={15} /><select value={scenario} onChange={(event) => { setScenario(event.target.value); setTick(0); setLiveHistory(scenarioMetrics(event.target.value, intensity).history.slice(-30)); }} aria-label="Select network scenario">{SCENARIOS.map((item) => <option value={item.id} key={item.id}>{item.label}</option>)}</select><ChevronDown size={13} /></div></div>
        <div className="comparison-grid">{scenarioComparisons.map(({ id, label, metrics }) => <button className={`comparison-card panel ${scenario === id ? 'comparison-active' : ''}`} key={id} onClick={() => { setScenario(id); setTick(0); setLiveHistory(metrics.history.slice(-30)); }}><div className="comparison-card-head"><span className="scenario-dot" />{label}{scenario === id && <Check size={15} />}</div><div className="comparison-mini-topology"><Topology compact animated={scenario === id} congested={metrics.loss > 0} qos={id === 'qos'} loadBalanced={id === 'load-balance'} /></div><div className="comparison-metrics"><div><span>LATENCY</span><b>{id === 'qos' ? metrics.priorityLatency : metrics.latency}<small>ms</small></b></div><div><span>LOSS</span><b>{metrics.loss}<small>%</small></b></div><div><span>UTILIZATION</span><b>{metrics.utilization}<small>%</small></b></div><div><span>AVG QUEUE</span><b>{metrics.avgQueue}<small>pkts</small></b></div></div><div className="comparison-insight">{id === 'original' ? 'Shared FIFO queue. No traffic class treatment.' : id === 'qos' ? 'Priority packets get better treatment; link capacity is unchanged.' : id === 'bandwidth' ? 'Higher link service rate lowers queue pressure and drops.' : 'Requests spread across hosts; shared link metrics stay unchanged.'}</div></button>)}</div>
        <div className="comparison-chart panel"><div className="comparison-chart-head"><div><span className="panel-label">MODEL OUTPUT · {intensity * 0.3} Mbps OFFERED LOAD</span><strong>Performance over time</strong></div><div className="chart-legend"><i />Latency <i className="legend-queue" />Queue depth</div></div><div className="comparison-chart-body"><PerformanceChart data={scenarioComparisons.find((item) => item.id === scenario)?.metrics.history ?? before.history} showQueue /></div></div>
        <div className="comparison-quick-cards"><div><span className="quick-icon"><ShieldCheck size={16} /></span><strong>QoS</strong><p>Prioritize critical packets through a busy link.</p><small>BEST FOR · REAL-TIME APPS</small></div><div><span className="quick-icon"><Signal size={16} /></span><strong>More bandwidth</strong><p>Increase the service rate when all traffic competes.</p><small>BEST FOR · SUSTAINED OVERLOAD</small></div><div><span className="quick-icon"><GitBranch size={16} /></span><strong>Load balancing</strong><p>Share request-processing work across servers.</p><small>BEST FOR · SERVER BOTTLENECKS</small></div></div>
        <div className="comparison-table-wrap"><table className="comparison-table"><thead><tr><th>SOLUTION</th><th>MAIN PURPOSE</th><th>HOW IT WORKS</th><th>TRADE-OFF</th><th>BEST USE CASE</th></tr></thead><tbody><tr><th><ShieldCheck size={15} />QoS</th><td>Protect selected traffic</td><td>Classifies and schedules packets by priority</td><td>Does not increase capacity; low-priority traffic may wait</td><td>Calls, classes, and other real-time apps</td></tr><tr><th><Signal size={15} />Bandwidth</th><td>Increase link capacity</td><td>Raises the link's service rate</td><td>Upgrade cost; cannot fix an overloaded server</td><td>Demand routinely exceeds link capacity</td></tr><tr><th><GitBranch size={15} />Load balancing</th><td>Spread server workload</td><td>Routes requests across a server pool</td><td>Does not remove a shared network-link bottleneck</td><td>Web services with overloaded hosts</td></tr></tbody></table></div>
      </div></section>
      }

      {location.pathname === '/examples' && <>
      <section className="examples-section section shell" id="examples"><SectionHeading number="05" eyebrow="IN THE REAL WORLD" title="Find the bottleneck first." copy="Symptoms can look similar to users, but the useful fix depends on whether the constraint is the access link, traffic policy, or destination servers." />
        <div className="examples-grid"><article className="example-card"><span className="example-icon"><Laptop size={19} /></span><span className="example-number">01 / CAMPUS</span><h3>University lecture hall</h3><p>Hundreds of devices join a live lecture and sync files at once. Video and audio stutter during peak class changes.</p><div><span>LIKELY FIX</span><b><ShieldCheck size={14} /> QoS + capacity planning</b></div></article><article className="example-card"><span className="example-icon"><Wifi size={19} /></span><span className="example-number">02 / OFFICE</span><h3>Shared office Wi-Fi</h3><p>Cloud backups and large downloads compete with voice calls over a shared uplink.</p><div><span>LIKELY FIX</span><b><ShieldCheck size={14} /> QoS for voice</b></div></article><article className="example-card"><span className="example-icon"><Zap size={19} /></span><span className="example-number">03 / GAMING</span><h3>Online gaming</h3><p>Bulk traffic fills a home router queue, adding delay before game packets get onto the uplink.</p><div><span>LIKELY FIX</span><b><Activity size={14} /> Queue management + QoS</b></div></article><article className="example-card"><span className="example-icon"><Server size={19} /></span><span className="example-number">04 / CLOUD</span><h3>Popular cloud service</h3><p>Request volume overwhelms a small server pool even though the network link has spare capacity.</p><div><span>LIKELY FIX</span><b><GitBranch size={14} /> Load balancing</b></div></article></div>
      </section>

      <section className="conclusion-section"><div className="shell conclusion-inner"><div><div className="eyebrow"><span>06</span>THE TAKEAWAY</div><h2>Build a more efficient network.</h2><p>Congestion happens when traffic outpaces available resources. Diagnose the constraint, then choose a response that addresses it.</p></div><div className="conclusion-points"><div><span>01</span><ShieldCheck size={18} /><p><b>QoS</b><small>Prioritize important traffic</small></p><ArrowRight size={15} /></div><div><span>02</span><Signal size={18} /><p><b>Bandwidth</b><small>Increase link capacity</small></p><ArrowRight size={15} /></div><div><span>03</span><GitBranch size={18} /><p><b>Load balancing</b><small>Distribute server requests</small></p><ArrowRight size={15} /></div></div></div><div className="shell closing-line"><span>AN EFFICIENT NETWORK REQUIRES PROPER TRAFFIC MANAGEMENT, SUFFICIENT BANDWIDTH, AND BALANCED WORKLOADS.</span><a href="#top">Back to top <ArrowUpRight size={13} /></a></div></section>
      </>}
    </main>

    <footer className="footer"><div className="shell footer-inner"><Brand compact /><span>NETFLOW NETWORKING LAB <i /> EDUCATIONAL SIMULATION</span><span>ALL METRICS ARE SIMULATED</span></div></footer>
  </>;
}

export default App;
