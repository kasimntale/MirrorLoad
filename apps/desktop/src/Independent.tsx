import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { bridge, errorMessage } from './bridge';
import type { Settings } from './contracts';
import { configSchema, initialConfig, proofSchema, running, snapshotSchema, type Proof, type Snapshot, type TestConfig } from './execution';

export function Independent({ section, settings, onMaster, onGuided }: { section: string; settings: Settings | null; onMaster?: () => void; onGuided?: () => void }) {
  const [config, setConfig] = useState<TestConfig>(initialConfig);
  const [proof, setProof] = useState<Proof | null>(null);
  const [authorized, setAuthorized] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const startIntent = useRef(0);
  const [paths, setPaths] = useState('/');
  const [environment, setEnvironment] = useState('staging');
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Snapshot | null>(null);
  const subscription = useRef(0);
	const previousProgress = useRef<Snapshot | null>(null);
	const [currentRate,setCurrentRate] = useState<number | null>(null);
  useEffect(() => { if (settings) setConfig(c => ({ ...c, profile: settings.profile })); }, [settings]);
  const active = running(snapshot);
  useEffect(() => {
    if (!snapshot || !active) return;
    const generation = ++subscription.current;
    let sequence = snapshot.sequence;
    const subscribe = async () => {
      while (generation === subscription.current) {
        try {
          const next = snapshotSchema.parse(await bridge.test('events', { sequence }));
          if (generation !== subscription.current) return;
          sequence = next.sequence;
			const prior=previousProgress.current;
			if(prior?.id===next.id && next.elapsedMs>prior.elapsedMs) {
				const terminals=(s:Snapshot)=>s.metrics.success+s.metrics.failed+s.metrics.cancelled;
				setCurrentRate(Math.max(0,(terminals(next)-terminals(prior))*1000/(next.elapsedMs-prior.elapsedMs)));
			}
			previousProgress.current=next;
          setSnapshot(previous => previous && previous.id === next.id && previous.sequence > next.sequence ? previous : next);
          if (!running(next)) return;
        } catch (e) { if (generation === subscription.current) setError(`Progress connection lost. Use Stop or Refresh execution status. ${errorMessage(e)}`); return; }
      }
    };
    void subscribe();
    return () => { subscription.current++; };
  // A subscription belongs to a run, not to each snapshot update.
  }, [snapshot?.id, active]);
  const perform = async (action: () => Promise<void>) => { setBusy(true); setError(''); setMessage(''); try { await action(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); } };
  const stop = () => { startIntent.current++; void perform(async () => {
    try { const next = snapshotSchema.parse(await bridge.test('stop')); subscription.current++; setSnapshot(next); }
    catch (e) { if (!(starting && errorMessage(e).includes('no test created'))) throw e; }
  }); };
  const start = async () => {
    const intent = ++startIntent.current;
    setStarting(true);
    try {
      const valid = configSchema.parse(config);
      await bridge.test('validate', valid);
      if (intent !== startIntent.current) return;
      await bridge.test('create', valid);
      if (intent !== startIntent.current) { setSnapshot(snapshotSchema.parse(await bridge.test('stop'))); return; }
      setOffset(0); setPage(null);
      const next = snapshotSchema.parse(await bridge.test('start'));
		previousProgress.current=next;setCurrentRate(null);
      setSnapshot(intent === startIntent.current ? next : snapshotSchema.parse(await bridge.test('stop')));
    } catch (e) {
      // A lost start response must not hide an engine that is already running.
      try { setSnapshot(snapshotSchema.parse(await bridge.test('status', { offset: 0 }))); } catch { /* The original error remains actionable. */ }
      throw e;
    } finally { setStarting(false); }
  };
  const visible = ['New Test', 'Live Sessions', 'Performance'].includes(section);
  const update = <K extends keyof TestConfig>(key: K, value: TestConfig[K]) => setConfig(c => ({ ...c, [key]: value }));
  const numeric = (key: 'users' | 'durationSeconds' | 'paceMinMs' | 'paceMaxMs' | 'timeoutMs' | 'maxRps' | 'maxNavigations', label: string, min: number, max: number) => <label>{label}<input name={key} type="number" required min={min} max={max} step="1" value={Number.isNaN(config[key]) ? '' : config[key]} onChange={e => update(key, e.target.valueAsNumber)} /></label>;
  return <>
    {(active || starting) && <div className="run-banner" role="status"><span>{starting ? 'Preparing independent HTTP test…' : `Independent HTTP test · ${snapshot?.active} active / ${snapshot?.configured} requested`}</span><button className="stop-button" onClick={stop}>Stop test</button></div>}
    {visible && <div className="execution-workspace">
      {error && <p role="alert" className="notice error">{error}</p>}{message && <p role="status" className="notice">{message}</p>}
      {section === 'New Test' && <>
        <section className="panel"><h2>Authorize a target</h2><p>Use the bundled local website, or verify control of an HTTPS development or staging origin before sending traffic.</p>
          <button disabled={busy || active || starting} onClick={() => { void perform(async () => { const p = proofSchema.parse(await bridge.test('fixture')); setProof(p); setAuthorized(true); update('target', `${p.scope.origin}/`); setMessage('Local fixture started and scoped. Configure the test below.'); }); }}>Use local fixture</button>
          <details><summary>Authorize another website</summary><p>Enter the target URL below, list exact permitted paths, then create a challenge. Deploy the exact JSON at <code>/.well-known/mirrorload.json</code> on that origin. Verification makes one GET request; it never follows redirects. Only public HTTPS targets are supported here.</p>
            <label>Environment<select value={environment} disabled={active} onChange={e => setEnvironment(e.target.value)}><option value="staging">Staging</option><option value="development">Development</option></select></label>
            <label>Permitted paths (one per line)<textarea value={paths} disabled={active} onChange={e => setPaths(e.target.value)} /></label>
            <button disabled={busy || active || starting} onClick={() => { void perform(async () => { const target = new URL(config.target); const p = proofSchema.parse(await bridge.test('challenge', { origin: target.origin, environment, paths: paths.split('\n').map(p => p.trim()).filter(Boolean), maxUsers: config.users, maxRps: config.maxRps, expires: Math.floor(Date.now() / 1000) + 1800 })); setProof(p); setAuthorized(false); }); }}>Create authorization challenge</button>
            {proof && !authorized && <><pre aria-label="Authorization document">{JSON.stringify(proof, null, 2)}</pre><button disabled={busy || active || starting} onClick={() => { void perform(async () => { setProof(proofSchema.parse(await bridge.test('authorize'))); setAuthorized(true); setMessage('Target authorization verified.'); }); }}>Verify authorization document</button></>}
          </details>
          {authorized && proof && <p className="muted">Authorized: {proof.scope.origin} · {proof.scope.environment} · up to {proof.scope.maxUsers} users and {proof.scope.maxRps} requests/sec. Exact paths: {proof.scope.paths.join(', ')}. Expires {new Date(proof.scope.expires * 1000).toLocaleTimeString()}.</p>}
        </section>
        <form className="settings-form" onSubmit={e => { e.preventDefault(); void perform(start); }}>
          <fieldset disabled={busy || active || starting} className="panel"><legend>Independent user test</legend>
			<label>Session startup interval (ms)<input name="rampUpMs" type="number" min={50} max={60000} step="1" value={config.rampUpMs ?? 50} onChange={e => update('rampUpMs', e.target.valueAsNumber)} /></label>
            <label>Authorized target URL<input type="url" name="target" required value={config.target} placeholder="Use local fixture or enter an authorized HTTPS URL" onChange={e => update('target', e.target.value)} /></label>
            <div className="budget-fields"><label>Execution mode<select value={config.mode} onChange={e => {if(e.target.value==='master')onMaster?.();if(e.target.value==='guided')onGuided?.();}} ><option value="independent">Independent HTTP users</option><option value="master">Master Mirror Mode</option><option value="guided">Guided Independent Mode</option></select></label>{numeric('users', 'Virtual users', 1, 100000)}{numeric('durationSeconds', 'Session duration (seconds)', 1, 1800)}</div>
            <div className="budget-fields"><label>Navigation mode<select value={config.navigation} onChange={e => update('navigation', e.target.value === 'start' ? 'start' : 'discover')}><option value="discover">Safe discovered links</option><option value="start">Start page only</option></select></label><label>Resource profile<select value={config.profile} onChange={e => update('profile', configSchema.shape.profile.parse(e.target.value))}>{['eco', 'balanced', 'performance', 'custom'].map(p => <option key={p}>{p}</option>)}</select></label>{numeric('maxRps', 'Maximum requests per second', 1, 500)}</div>
            <details><summary>Timing and navigation limits</summary><div className="budget-fields">{numeric('paceMinMs', 'Minimum think time (ms)', 10, 60000)}{numeric('paceMaxMs', 'Maximum think time (ms)', 10, 60000)}{numeric('timeoutMs', 'Request timeout (ms)', 50, 30000)}{numeric('maxNavigations', 'Maximum navigations per user', 1, 10000)}</div></details>
            <p className="muted">Each user has independent cookies and navigation state. HTTP navigation does not render pages, execute JavaScript, click, scroll, or submit forms. Resource profiles use the budgets saved in Settings and fresh native memory measurements.</p>
          </fieldset>
          <div className="form-actions"><button type="submit" disabled={busy || active || starting || !authorized}>Start test</button><button type="button" className="secondary" disabled={busy || active || starting || !authorized} onClick={() => { void perform(async () => { const a = z.object({ maxUsers: z.number(), inFlight: z.number() }).parse(await bridge.test('validate', configSchema.parse(config))); setMessage(`Configuration valid. Current admission budget: ${a.maxUsers} users; at most ${a.inFlight} requests in flight.`); }); }}>Validate configuration</button></div>
        </form>
      </>}
      {snapshot ? <section className="panel" aria-label="Execution results"><div className="panel-title"><h2>Measured execution</h2><strong data-testid="run-state">{snapshot.state}</strong></div>
		<p>Resource profile: {snapshot.profile ?? config.profile}. Admitted users: {snapshot.started} of {snapshot.configured} requested. {snapshot.admissionPaused ? 'New admissions paused.' : ''}</p>
		{snapshot.resourceWarning && <p role="alert" className="notice error">{snapshot.resourceWarning}</p>}
		<p>Current requests/sec (latest progress interval): {active ? currentRate?.toFixed(2) ?? 'Waiting for samples' : '0.00'}</p>
		{snapshot.metrics.httpErrors !== undefined && <p>HTTP errors: {snapshot.metrics.httpErrors}; network failures: {snapshot.metrics.networkFailures}; timeouts: {snapshot.metrics.timeouts}; oversized responses: {snapshot.metrics.bodyFailures}. p99 histogram upper bound: {snapshot.metrics.samples ? `${snapshot.metrics.p99Ms} ms` : 'No samples'}.</p>}
		{snapshot.resources && <p>Application process tree: {snapshot.resources.applicationMiB} MiB resident memory (shared pages may be counted more than once), {snapshot.resources.cpuPercent.toFixed(1)}% CPU across logical processors. Available RAM: {snapshot.resources.availableMiB} MiB. {active ? 'Sampled approximately every two seconds.' : 'Last run sample.'}</p>}
        <dl className="metric-grid">{[
          ['Configured users', snapshot.configured], ['Started users', snapshot.started], ['Active users', snapshot.active], ['Peak active users', snapshot.peakActive], ['Completed users', snapshot.completed], ['Failed users', snapshot.failedUsers], ['Cancelled users', snapshot.cancelledUsers],
          ['Total requests', snapshot.metrics.total], ['Successful requests', snapshot.metrics.success], ['Failed requests', snapshot.metrics.failed], ['Cancelled requests', snapshot.metrics.cancelled], ['Requests/sec (run average)', snapshot.metrics.rps.toFixed(2)], ['In-flight requests', snapshot.metrics.inFlight],
          ['Average response (ms)', snapshot.metrics.samples ? snapshot.metrics.averageMs.toFixed(2) : 'No samples'], ['p50 upper bound (ms)', snapshot.metrics.samples ? snapshot.metrics.p50Ms : 'No samples'], ['p95 upper bound (ms)', snapshot.metrics.samples ? snapshot.metrics.p95Ms : 'No samples'], ['Elapsed (seconds)', (snapshot.elapsedMs / 1000).toFixed(1)],
        ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
        <p>HTTP status counts: {Object.entries(snapshot.metrics.status).map(([status, count]) => `${status}: ${count}`).join(' · ') || 'No responses yet'}</p>
        <p className="muted">Latency measures dispatch through body completion, including HTTP errors; timeouts and cancelled attempts are excluded from {snapshot.metrics.samples} samples. Percentiles use power-of-two millisecond histogram upper bounds. Redirect hops count as separate requests. A successful response does not prove rendering or business success.</p>
        <button className="secondary" disabled={busy} onClick={() => { void perform(async () => { setSnapshot(snapshotSchema.parse(await bridge.test('status', { offset: 0 }))); }); }}>Refresh execution status</button>
      </section> : section !== 'New Test' && <section className="panel"><h2>No test has started</h2><p>Open New Test, authorize the local fixture, and start independent HTTP sessions.</p></section>}
      {section === 'Live Sessions' && snapshot && <section className="panel"><h2>Session overview</h2><p>Showing up to 100 sessions. Only the latest path and bounded error summary are retained.</p><div className="table-scroll"><table><thead><tr><th>Session</th><th>State</th><th>Last path</th><th>Requests</th><th>Error</th></tr></thead><tbody>{(offset ? page?.sessions ?? [] : snapshot.sessions).map(s => <tr key={s.id}><td title={s.id}>{s.id.slice(0, 12)}</td><td>{s.state}</td><td>{s.path || '—'}</td><td>{s.requests}</td><td>{s.error || '—'}</td></tr>)}</tbody></table></div>
        <label>Session page<select value={offset} onChange={e => { const next = Number(e.target.value); setOffset(next); void perform(async () => { setPage(snapshotSchema.parse(await bridge.test('status', { offset: next }))); }); }}>{Array.from({ length: Math.ceil(snapshot.configured / 100) }, (_, i) => <option key={i} value={i * 100}>{i + 1}</option>)}</select></label>{offset > 0 && <button onClick={() => { void perform(async () => setPage(snapshotSchema.parse(await bridge.test('status', { offset })))); }}>Refresh session page</button>}
      </section>}
    </div>}
  </>;
}
