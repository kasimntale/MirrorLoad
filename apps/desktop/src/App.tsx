import { useEffect, useRef, useState } from 'react';
import { bridge, errorMessage } from './bridge';
import { MasterBrowser } from './MasterBrowser';
import { Reports } from './Reports';
import { Independent } from './Independent';
import { defaults, memoryBudget, memoryLabel, settingsSchema, type Hardware, type Health, type Profile, type Settings } from './contracts';

const sections = ['Dashboard', 'New Test', 'Master Browser', 'Live Sessions', 'Performance', 'Reports', 'Settings'] as const;
type Section = typeof sections[number];
const pending: Partial<Record<Section, { phase: string; description: string }>> = {
};

/** Desktop navigation and real native-service state; browser previews never fake it. */
export function App() {
  const [browserMode,setBrowserMode]=useState<'mirror'|'guided'>('mirror');
  const [section, setSection] = useState<Section>('Dashboard');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hardware, setHardware] = useState<Hardware | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [section]);
  useEffect(() => {
    let mounted = true;
    setLoading(true);
    const read = async () => {
      const results = await Promise.allSettled([bridge.settings(), bridge.hardware(), bridge.health().then(value=>{if(mounted)setHealth(value);return value;})]);
      if (!mounted) return;
      const [s, h, c] = results;
      const next: Record<string, string> = {};
      if (s.status === 'fulfilled') setSettings(s.value); else { setSettings(null); next['Settings'] = errorMessage(s.reason); }
      if (h.status === 'fulfilled') setHardware(h.value); else { setHardware(null); next['Hardware'] = errorMessage(h.reason); }
      if (c.status === 'fulfilled') setHealth(c.value); else { setHealth(null); next['Coordinator'] = errorMessage(c.reason); }
      setErrors(next); setLoading(false);
    };
    void read();
    return () => { mounted = false; };
  }, [revision]);
  useEffect(() => {
    document.documentElement.dataset['theme'] = settings?.appearance ?? 'system';
  }, [settings]);
  const unavailable = pending[section];
  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to content</a>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark" aria-hidden="true">M</span><span>MirrorLoad<small>Local testing workspace</small></span></div>
      <nav aria-label="Main navigation">{sections.map((name) => <button key={name} aria-current={section === name ? 'page' : undefined} onClick={() => setSection(name)}>{name}<span aria-hidden="true">{name === 'Settings' ? '⚙' : '›'}</span></button>)}</nav>
      <div className="sidebar-note"><strong>Independent HTTP users</strong><p>Authorized, scoped HTTP testing. Managed browser mirroring is available in Master Browser.</p></div>
    </aside>
    <div className="workspace">
      <header className="topbar"><span>Workspace / {section}</span><span className="status-pill">{health ? 'Coordinator ready' : loading ? 'Connecting…' : 'Coordinator unavailable'}</span></header>
      <main id="main" tabIndex={-1}>
        <div className="page-heading"><div><h1 ref={heading} tabIndex={-1}>{section}</h1><p>{section === 'Dashboard' ? 'Your machine, configuration, and local service status.' : section === 'Settings' ? 'Set resource budgets and appearance for this device.' : ['New Test', 'Live Sessions', 'Performance'].includes(section) ? 'Independent HTTP sessions and measured network activity.' : section === 'Master Browser' ? 'Real browser contexts and measured action outcomes.' : 'Saved local results, measurement coverage and exports.'}</p></div>
          <button className="secondary" disabled={loading} onClick={() => setRevision((r) => r + 1)}>Refresh status</button></div>
        {loading && <p role="status">Reading local services…</p>}
        {Object.keys(errors).length > 0 && <div className="notice error" role="alert"><strong>Some local services are unavailable</strong>{Object.entries(errors).map(([name, message]) => <p key={name}>{name}: {message}</p>)}</div>}
        <Independent section={section} settings={settings} onMaster={()=>{setBrowserMode('mirror');setSection('Master Browser');}} onGuided={()=>{setBrowserMode('guided');setSection('Master Browser');}} />
        <MasterBrowser section={section} settings={settings} requestedMode={browserMode} />
        <Reports section={section}/>
        {section === 'Dashboard' && <>
          <section className="intro-panel"><div><span className="phase-badge">Phase 6</span><h2>Authorized HTTP and browser testing</h2><p>Authorize a test target, choose a resource profile, and inspect measured results in Reports.</p><button onClick={() => setSection('Settings')}>Configure resources</button></div><div className="intro-detail"><strong>Local by design</strong><p>Settings and reports stay on this device.<br />No cloud service is required.</p></div></section>
          <div className="dashboard-grid">
            <section className="panel"><div className="panel-title"><h2>Hardware snapshot</h2><span>Client machine</span></div>
              {hardware ? <dl className="facts"><div><dt>Operating system</dt><dd>{hardware.os}</dd></div><div><dt>Architecture</dt><dd>{hardware.arch}</dd></div><div><dt>Logical processors</dt><dd>{hardware.logicalProcessors}</dd></div><div><dt>Total memory</dt><dd>{memoryLabel(hardware.totalMemory)}</dd></div><div><dt>Available memory</dt><dd>{memoryLabel(hardware.availableMemory)}</dd></div><div><dt>Application process tree</dt><dd>{memoryLabel(hardware.applicationMemory)}</dd></div></dl> : <p>Hardware information is {loading ? 'loading' : 'unavailable'}.</p>}
              <p className="muted">Snapshot on refresh. Application memory includes owned child processes; shared pages may be counted more than once.</p>
            </section>
            <section className="panel"><div className="panel-title"><h2>Workspace readiness</h2></div><dl className="facts"><div><dt>Local coordinator</dt><dd>{health ? 'Ready · protocol 1' : 'Unavailable'}</dd></div><div><dt>Resource profile</dt><dd>{settings ? settings.profile : 'Unavailable'}</dd></div><div><dt>Memory budget estimate</dt><dd>{settings && hardware ? memoryLabel(memoryBudget(settings, hardware)) : 'Unavailable'}</dd></div><div><dt>Execution engine</dt><dd>Independent HTTP users</dd></div></dl><p className="muted">Resource budgets govern admission and bounded concurrency. Native resource feedback can pause admission or cancel execution under pressure.</p></section>
          </div>
        </>}
        {section === 'Settings' && (settings ? <SettingsForm key={revision} value={settings} saved={setSettings} /> : <section className="panel"><h2>Settings could not be loaded</h2><p>Refresh after resolving the native-service error. Existing settings will not be overwritten with defaults.</p></section>)}
        {unavailable && <section className="empty-panel"><span className="phase-badge">{unavailable.phase}</span><h2>{section} is not available yet</h2><p>{unavailable.description}</p><p className="muted">This milestone provides the desktop shell, hardware information, settings, and local coordinator communication.</p><button className="secondary" onClick={() => setSection('Dashboard')}>Back to dashboard</button></section>}
      </main>
      <footer>MirrorLoad 0.1.0 <span>Independent HTTP testing · Authorized targets only</span></footer>
    </div>
  </div>;
}

/** Edit all profile budgets locally; preserve the form if persistence fails. */
function SettingsForm({ value, saved }: { value: Settings; saved: (value: Settings) => void }) {
  const [draft, setDraft] = useState(() => structuredClone(value));
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const budget = draft.budgets[draft.profile];
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setFailure(''); setMessage(''); setBusy(true);
    try { const result = await bridge.save(settingsSchema.parse(draft)); setDraft(result); saved(result); setMessage('Settings saved on this device.'); }
    catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  };
  return <form className="settings-form" onSubmit={(event) => { void submit(event); }}>
    <fieldset disabled={busy} className="panel"><legend>Resource profile</legend><p>Choose a profile, then adjust its budgets. These settings do not start a test.</p>
      <div className="profile-options">{(['eco', 'balanced', 'performance', 'custom'] as Profile[]).map((profile) => <label key={profile} className={profile === draft.profile ? 'selected' : ''}><input type="radio" name="profile" value={profile} checked={draft.profile === profile} onChange={() => setDraft({ ...draft, profile })} /><strong>{profile}</strong><small>{profile === 'eco' ? 'Lower resource use' : profile === 'balanced' ? 'Everyday default' : profile === 'performance' ? 'Larger budgets' : 'Your own limits'}</small></label>)}</div>
      <div className="budget-fields">{([
        ['cpuPercent', 'CPU budget (%)', 10, 90], ['memoryPercent', 'Memory budget (% of total)', 10, 70], ['reserveMiB', 'Keep available (MiB)', 256, 65536],
      ] as const).map(([key, label, min, max]) => <label key={key}>{label}<input type="number" required min={min} max={max} step="1" value={Number.isNaN(budget[key]) ? '' : budget[key]} onChange={(event) => setDraft({ ...draft, budgets: { ...draft.budgets, [draft.profile]: { ...budget, [key]: event.target.valueAsNumber } } })} /><small>{min}–{max}</small></label>)}</div>
      <p className="muted">The estimate respects available memory and your reserve. It is not a promised user capacity. Native feedback enforces these budgets during HTTP execution.</p>
    </fieldset>
    <fieldset disabled={busy} className="panel"><legend>Appearance</legend><label className="appearance-label">Theme<select value={draft.appearance} onChange={(event) => setDraft({ ...draft, appearance: settingsSchema.shape.appearance.parse(event.target.value) })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label></fieldset>
    {failure && <p role="alert" className="notice error">{failure}</p>}{message && <p role="status" className="notice">{message}</p>}
    <div className="form-actions"><button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</button><button type="button" className="secondary" disabled={busy} onClick={() => { setDraft(structuredClone(defaults)); setMessage('Defaults restored in the form. Save to apply.'); }}>Restore defaults in form</button></div>
  </form>;
}
