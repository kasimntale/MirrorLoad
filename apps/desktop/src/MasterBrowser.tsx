import { useEffect, useRef, useState } from 'react';
import { GuidedPanel, recordingConfig } from './Guided';
import type { Guided } from '../../../engines/browser/workflow';
import { bridge, errorMessage } from './bridge';
import type { Settings } from './contracts';
import { proofSchema, type Proof } from './execution';
import { browserActive, browserConfig, browserSnapshot, browserStopResult, type BrowserSnapshot } from './browser';

export function MasterBrowser({section,settings,requestedMode}:{section:string;settings:Settings|null;requestedMode?:'mirror'|'guided'}) {
 const [workflowDirty,setWorkflowDirty]=useState(false);
 const [mode,setMode]=useState<'mirror'|'guided'>(requestedMode??'mirror');
 useEffect(()=>{if(requestedMode&&!workflowDirty)setMode(requestedMode);},[requestedMode]);
 const [config,setConfig]=useState({target:'',workers:1,timeoutMs:5000,maxRps:10,policy:'barrier' as 'barrier'|'independent',profile:settings?.profile??'balanced',channel:'msedge' as 'msedge'|'chrome'|'chromium'});
 const [channels,setChannels]=useState<Awaited<ReturnType<typeof bridge.browserDiscovery>>>([]);
 const [discoveryError,setDiscoveryError]=useState('');
 useEffect(()=>{let disposed=false;void bridge.browserDiscovery().then(result=>{if(disposed)return;setChannels(result);const first=result.find(c=>c.status==='detected');if(first)setConfig(c=>({...c,channel:result.some(b=>b.channel===c.channel&&b.status==='detected')?c.channel:first.channel}));}).catch(()=>{if(!disposed)setDiscoveryError('Browser discovery unavailable. Availability will be checked at launch.');});return()=>{disposed=true;};},[]);
 const [proof,setProof]=useState<Proof|null>(null),[authorized,setAuthorized]=useState(false),[paths,setPaths]=useState('/'),[environment,setEnvironment]=useState('staging');
 const [snapshot,setSnapshot]=useState<BrowserSnapshot|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[starting,setStarting]=useState(false),[address,setAddress]=useState('');
 const generation=useRef(0),intent=useRef(0);const active=browserActive(snapshot);
 const [resources,setResources]=useState<Awaited<ReturnType<typeof bridge.browserResources>>|null>(null);
 useEffect(()=>{if(!active)return;let disposed=false;let timer:ReturnType<typeof setTimeout>;const sample=async()=>{try{const value=await bridge.browserResources();if(!disposed)setResources(value);}catch{if(!disposed)setResources(null);}if(!disposed)timer=setTimeout(()=>{void sample();},3000);};void sample();return()=>{disposed=true;clearTimeout(timer);};},[active]);
 useEffect(()=>{if(settings)setConfig(c=>({...c,profile:settings.profile}));},[settings]);
 useEffect(()=>{if(!active||!snapshot)return;const token=++generation.current;let sequence=snapshot.sequence;
  void(async()=>{while(token===generation.current){try{const next=browserSnapshot.parse(await bridge.test('browser-events',{sequence}));if(token!==generation.current)return;sequence=next.sequence;setSnapshot(old=>old&&old.id===next.id&&old.sequence>next.sequence?old:next);if(!browserActive(next))return;}catch(e){if(token===generation.current)setError('Browser progress unavailable. Use Stop or Refresh browser status. '+errorMessage(e));return;}}})();
  return()=>{generation.current++;};
 },[snapshot?.id,active]);
 const perform=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');try{await fn();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const stop=()=>{const attempt=intent.current;intent.current++;void perform(async()=>{const result=browserStopResult.parse(await bridge.test('browser-stop',{attempt}));if('cancelledAttempt' in result){if(result.cancelledAttempt!==attempt)throw new Error('Unexpected cancellation acknowledgement');}else setSnapshot(result);});};
 const start=async(guided?:Guided)=>{const token=++intent.current;setStarting(true);try{const next=browserSnapshot.parse(await bridge.test('browser-start',{...browserConfig.parse(config),...guided?{guided,workers:guided.kind==='validate'?1:config.workers}:{},attempt:token}));setSnapshot(token===intent.current?next:browserSnapshot.parse(await bridge.test('browser-stop',{attempt:token})));}catch(e){try{setSnapshot(browserSnapshot.parse(await bridge.test('browser-status')));}catch{/* Keep startup error. */}if(token===intent.current)throw e;}finally{setStarting(false);}};
 const command=(action:string,url='')=>{void perform(async()=>{await bridge.test('browser-command',{action,url});});};
 return <>
  {(active||starting)&&<div className="run-banner" role="status"><span>{mode==='guided'?'Guided Independent':'Master Mirror'} | {snapshot?.guided?.state??snapshot?.state??'preparing'} · {snapshot?.contexts??0} browser contexts</span><button className="stop-button" onClick={stop}>{mode==='guided'?'Emergency Stop':'Stop mirroring'}</button></div>}
  <div className="execution-workspace" hidden={section!=='Master Browser'}>
   <label>Browser operating mode<select value={mode} disabled={active||starting||workflowDirty} onChange={e=>setMode(e.target.value==='guided'?'guided':'mirror')}><option value="mirror">Master Mirror Mode</option><option value="guided">Guided Independent Mode</option></select></label>
   {mode==='guided'&&<GuidedPanel onDirty={setWorkflowDirty} snapshot={snapshot} busy={busy||starting} authorized={authorized} origin={proof?.scope.origin??''} launch={g=>perform(()=>start(g))} stop={async()=>{setSnapshot(browserSnapshot.parse(await bridge.test('browser-stop')));}} command={async a=>{await bridge.test('browser-command',{action:a,url:''});}} />}
   {error&&<p role="alert" className="notice error">{error}</p>}
   <details open={!active}><summary>Target and worker configuration</summary><section className="panel"><h2>Authorize browser testing</h2><p>A managed Chromium window is the interactive master. Workers execute in separate browser contexts. Only explicitly permitted GET requests can reach the target.</p>
    <button disabled={busy||active||starting} onClick={()=>{void perform(async()=>{const p=proofSchema.parse(await bridge.test('fixture'));setProof(p);setAuthorized(true);setConfig(c=>({...c,target:p.scope.origin+'/mirror'}));});}}>Use browser fixture</button>
    <details><summary>Authorize another website</summary><p>Deploy the exact challenge at <code>/.well-known/mirrorload.json</code> on a public HTTPS development or staging origin. Include every required document and asset path. Forms and transactions remain disabled.</p>
     <label>Browser environment<select value={environment} disabled={active} onChange={e=>setEnvironment(e.target.value)}><option value="staging">Staging</option><option value="development">Development</option></select></label>
     <label>Browser permitted paths<textarea value={paths} disabled={active} onChange={e=>setPaths(e.target.value)}/></label>
     <button disabled={busy||active||starting} onClick={()=>{void perform(async()=>{const p=proofSchema.parse(await bridge.test('challenge',{origin:new URL(config.target).origin,environment,paths:paths.split('\n').map(p=>p.trim()).filter(Boolean),maxUsers:config.workers+1,maxRps:config.maxRps,expires:Math.floor(Date.now()/1000)+1800}));setProof(p);setAuthorized(false);});}}>Create browser authorization challenge</button>
     {proof&&!authorized&&<><pre>{JSON.stringify(proof,null,2)}</pre><button disabled={busy||active||starting} onClick={()=>{void perform(async()=>{setProof(proofSchema.parse(await bridge.test('authorize')));setAuthorized(true);});}}>Verify browser authorization</button></>}
    </details>
    {authorized&&proof&&<p>Authorized: {proof.scope.origin} · {proof.scope.environment} · {proof.scope.maxUsers} contexts including master · {proof.scope.maxRps} requests/sec · expires {new Date(proof.scope.expires*1000).toLocaleTimeString()}</p>}
   </section>
   <form className="settings-form" onSubmit={e=>{e.preventDefault();void perform(()=>start(mode==='guided'?recordingConfig:undefined));}}><fieldset className="panel" disabled={busy||active||starting}><legend>{mode==='guided'?'Managed workflow recorder':'Master Mirror Mode'}</legend>
    <label>Browser target URL<input name="browser-target" type="url" required value={config.target} onChange={e=>setConfig({...config,target:e.target.value})}/></label>
    <div className="budget-fields"><label>Worker contexts<input name="browser-workers" type="number" min={1} required value={config.workers} onChange={e=>setConfig({...config,workers:e.target.valueAsNumber})}/></label><label>Browser resource profile<select value={config.profile} onChange={e=>setConfig({...config,profile:browserConfig.shape.profile.parse(e.target.value)})}>{['eco','balanced','performance','custom'].map(p=><option key={p}>{p}</option>)}</select></label></div>
    <details><summary>Browser runtime and synchronization</summary><div className="budget-fields">
     <label>Browser channel<select value={config.channel} onChange={e=>setConfig({...config,channel:browserConfig.shape.channel.parse(e.target.value)})}>{(['msedge','chrome','chromium'] as const).map(channel=>{const status=channels.find(c=>c.channel===channel)?.status;return <option key={channel} value={channel} disabled={status==='unsupported'||status==='unavailable'}>{{msedge:'Microsoft Edge',chrome:'Google Chrome',chromium:'Playwright Chromium'}[channel]} — {status??'not checked'}</option>;})}</select></label>
     <p>{discoveryError||'Detection checks the executable only. Version and sandbox-enabled launch are verified when a run starts. Browsers are never downloaded automatically.'}</p>
     <label>Synchronization<select value={config.policy} onChange={e=>setConfig({...config,policy:browserConfig.shape.policy.parse(e.target.value)})}><option value="barrier">Wait for workers per action</option><option value="independent">Independent bounded queues</option></select></label>
     <label>Action timeout (ms)<input type="number" min={500} max={15000} required value={config.timeoutMs} onChange={e=>setConfig({...config,timeoutMs:e.target.valueAsNumber})}/></label>
     <label>Browser requests per second<input type="number" min={1} max={500} required value={config.maxRps} onChange={e=>setConfig({...config,maxRps:e.target.valueAsNumber})}/></label>
    </div></details><p className="muted">Start with one worker. The master adds one context. Separate native memory and CPU admission limits apply. Windows 10 is experimentally tested with installed Edge, outside Playwright's official OS support.</p>
   </fieldset><button type="submit" disabled={busy||active||starting||!authorized}>{mode==='guided'?'Open managed recorder':'Start mirroring'}</button></form></details>
   {snapshot&&<>
    <section className="panel"><div className="panel-title"><h2>Master browser</h2><strong data-testid="browser-state">{snapshot.state}</strong></div>
     <p>Current URL: {snapshot.url||'Not loaded'} {snapshot.loading?' · Loading':''}</p>{snapshot.error&&<p role="alert">{snapshot.error}</p>}
     <form onSubmit={e=>{e.preventDefault();command('navigate',address);}}><label>Navigate master URL<input type="url" required value={address} onChange={e=>setAddress(e.target.value)}/></label><button disabled={busy||snapshot.state!=='running'}>Navigate</button></form>
     <div className="form-actions">{['back','forward','reload'].map(action=><button key={action} disabled={busy||snapshot.state!=='running'} onClick={()=>command(action)}>{action}</button>)}</div>
     <dl className="metric-grid">{[['Browser contexts',snapshot.contexts],['Requested workers',snapshot.configured],['Master actions',snapshot.observed],['Worker actions completed',snapshot.completed],['Worker actions failed',snapshot.failed],['Action timeouts',snapshot.timeouts],['Startup (ms)',snapshot.startupMs.toFixed(0)],['Target responses',snapshot.requests],['Cleanup',snapshot.cleanup]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
     <button className="secondary" onClick={()=>{void perform(async()=>setSnapshot(browserSnapshot.parse(await bridge.test('browser-status'))));}}>Refresh browser status</button>
     <p className="muted">Worker process tree (last sample, includes Node): {resources?`${(resources.memoryBytes/1048576).toFixed(0)} MiB · ${resources.cpuPercent.toFixed(1)}% total CPU · ${resources.processes} processes`:'Telemetry unavailable'}. Shared memory pages may be counted more than once.</p>
    </section>
    <section className="panel" hidden={mode==='guided'}><h2>Browser worker sessions</h2><div className="table-scroll"><table><thead><tr><th>Session</th><th>State</th><th>Completed</th><th>Failed</th><th>Error</th></tr></thead><tbody>{snapshot.workers.map(w=><tr key={w.id}><td title={w.id}>{w.id.slice(0,12)}</td><td>{w.state}</td><td>{w.completed}</td><td>{w.failed}</td><td>{w.error||'—'}</td></tr>)}</tbody></table></div></section>
    <section className="panel" hidden={mode==='guided'}><h2>Action execution</h2><p>Latest 100 actions. Durations are worker execution measurements, not page-load metrics. Input values are never included.</p><div className="table-scroll"><table><thead><tr><th>Sequence</th><th>Action</th><th>State</th><th>Completed / failed</th><th>Dispatch / completion (ms)</th><th>Error</th></tr></thead><tbody>{snapshot.actions.map(a=><tr key={a.id}><td>{a.sequence}</td><td>{a.type}</td><td>{a.state}</td><td>{a.completed} / {a.failed}</td><td>{a.dispatchMs.toFixed(0)} / {a.completionMs.toFixed(0)}</td><td>{a.error||'—'}</td></tr>)}</tbody></table></div></section>
   </>}
  </div>
 </>;
}
