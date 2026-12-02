import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { bridge, errorMessage } from './bridge';
import { browserActive, type BrowserSnapshot } from './browser';
import { guidedSchema, workflowSchema, unvalidated, type Guided, type Workflow } from '../../../engines/browser/workflow';
export const recordingConfig:Guided={kind:'record',ids:[],weights:[],distribution:'single',paceMinMs:250,paceMaxMs:1000,durationSeconds:90,repeat:false,idleMs:1000,seed:1};
const librarySchema=z.object({workflows:z.array(workflowSchema),invalid:z.array(z.string())});
export function GuidedPanel({snapshot,busy,authorized,origin,launch,stop,command,onDirty}:{onDirty?:(dirty:boolean)=>void;snapshot:BrowserSnapshot|null;busy:boolean;authorized:boolean;origin:string;launch:(g:Guided)=>Promise<void>;stop:()=>Promise<void>;command:(action:string)=>Promise<void>}){
 const [library,setLibrary]=useState<Workflow[]>([]),[draft,setDraft]=useState<Workflow|null>(null),[dirty,setDirty]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[working,setWorking]=useState(false),[confirmDelete,setConfirmDelete]=useState(false),[selected,setSelected]=useState<string[]>([]),[weights,setWeights]=useState<Record<string,number>>({}),[timing,setTiming]=useState(recordingConfig),[variables,setVariables]=useState('[]');
 useEffect(()=>{onDirty?.(dirty);},[dirty,onDirty]);
 const captured=useRef('');const active=browserActive(snapshot),g=snapshot?.guided,disabled=busy||working;
 const storage=async(operation:string,extra:Record<string,unknown>={})=>bridge.test('workflow-storage',{operation,...extra});
 const refresh=async()=>{const result=librarySchema.parse(await storage('list'));setLibrary(result.workflows);setDraft(current=>current&&!dirty?result.workflows.find(w=>w.id===current.id)??current:current);if(result.invalid.length)setMessage(`${result.invalid.length} malformed record(s) excluded. Database preserved for recovery.`);};
 const perform=async(fn:()=>Promise<void>)=>{setWorking(true);setError('');try{await fn();}catch(e){setError(errorMessage(e));}finally{setWorking(false);}};
 useEffect(()=>{void perform(refresh);},[]);
 useEffect(()=>{if(g?.draft){const parsed=workflowSchema.safeParse(g.draft);const key=JSON.stringify(g.draft);if(parsed.success&&key!==captured.current){captured.current=key;setDraft(parsed.data);setVariables(JSON.stringify(parsed.data.variables,null,2));setDirty(true);}}},[g?.draft]);
 useEffect(()=>{if(!active&&snapshot?.guided&&!working)void perform(refresh);},[active]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue='';}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 useEffect(()=>{if(g?.state==='Validated')setMessage('Validation passed for the saved revision.');if(g?.state==='Executing')setMessage('Independent workflows are executing.');if(g?.state==='Completed')setMessage('Browser sessions completed.');if(g?.state==='Cancelled')setMessage('Execution cancelled.');},[g?.state]);
 const edit=(next:Workflow)=>{setDraft({...next,validation:unvalidated()});setDirty(true);};
 const select=(w:Workflow)=>{setDraft(structuredClone(w));setVariables(JSON.stringify(w.variables,null,2));setDirty(false);setConfirmDelete(false);};
 const save=async()=>{if(!draft)return;const parsed=workflowSchema.parse({...draft,variables:JSON.parse(variables)});if(active)await stop();const saved=workflowSchema.parse(await storage('save',{workflow:parsed}));select(saved);await refresh();setMessage('Workflow saved. Validate this revision before execution.');};
 return <section className="execution-workspace" aria-label="Guided Independent Mode">
  <div className="panel"><div className="panel-title"><h2>Workflow library</h2><strong role="status">{g?.state??'Not Recording'}</strong></div>
   <p>Record public test interactions in the managed browser, save them locally, then validate before independent playback. Submitted forms, sensitive fields and transactions are disabled.</p>
   {error&&<p role="alert" className="notice error">{error}</p>}{message&&<p role="status">{message}</p>}{g?.error&&<p role="alert">{g.error}</p>}
   <button disabled={disabled} onClick={()=>void perform(refresh)}>Refresh workflows</button>
   {!library.length&&<p>No saved workflows.</p>}
   <ul>{library.map(w=><li key={w.id}><label><input type="checkbox" checked={selected.includes(w.id)} disabled={active} onChange={e=>setSelected(ids=>e.target.checked?[...ids,w.id]:ids.filter(id=>id!==w.id))}/>{w.name} · {w.validation.state}</label><button disabled={dirty||disabled||active} onClick={()=>select(w)}>Edit {w.name}</button>{timing.distribution==='weighted'&&<label>Weight for {w.name}<input type="number" min={1} max={1000} value={weights[w.id]??1} onChange={e=>setWeights({...weights,[w.id]:e.target.valueAsNumber})}/></label>}</li>)}</ul>
   {dirty&&<p className="notice">Unsaved changes. Save or discard them before opening another workflow.</p>}
   <div className="form-actions">{[['record','Start Recording',!g||g.state!=='Not Recording'||dirty],['pause-recording','Pause Recording',g?.state!=='Recording'],['resume-recording','Resume Recording',g?.state!=='Paused'],['stop-recording','Stop Recording',!['Recording','Paused'].includes(g?.state??'')],['discard-recording','Discard Recording',!['Recording','Paused','Recorded'].includes(g?.state??'')]].map(([action,label,blocked])=><button key={String(action)} disabled={disabled||!active||Boolean(blocked)} onClick={()=>void perform(async()=>{await command(String(action));if(action==='discard-recording'){setDraft(null);setDirty(false);captured.current='';}})}>{label}</button>)}</div>
  </div>
  {g&&<section className="panel"><h2>Workflow progress</h2><p>Active browser users: {g.workers.filter(w=>['Executing','Ready'].includes(w.state)).length}</p><div className="table-scroll"><table><thead><tr><th>User / workflow</th><th>State / step</th><th>Actions completed / failed</th><th>Workflows completed / failed</th><th>Elapsed</th><th>Error</th></tr></thead><tbody>{g.workers.map(w=><tr key={w.id}><td>{w.id} / {w.workflow}</td><td>{w.state} / {w.currentAction}</td><td>{w.completed} / {w.failed}</td><td>{w.completedWorkflows} / {w.failedWorkflows}</td><td>{(w.elapsedMs/1000).toFixed(1)}s</td><td>{w.error}</td></tr>)}</tbody></table></div></section>}
  {draft&&<section className="panel"><h2>Workflow editor</h2><fieldset disabled={disabled||active&&g?.state!=='Recorded'}>
   <label>Workflow name<input value={draft.name} maxLength={100} onChange={e=>edit({...draft,name:e.target.value})}/></label>
   <label>Description<textarea value={draft.description} onChange={e=>edit({...draft,description:e.target.value})}/></label>
   <p>Origin: {draft.origin} · Revision {draft.revision} · {draft.validation.state}</p>
   {origin&&origin!==draft.origin&&<button onClick={()=>edit({...draft,origin})}>Use currently authorized origin and require revalidation</button>}
   <ol>{draft.actions.map((a,i)=><li key={a.id}><strong>{a.type} · {a.page}</strong>
    <div className="budget-fields"><label>Timeout for step {i+1} (ms)<input type="number" min={500} max={15000} value={a.timeoutMs} onChange={e=>edit({...draft,actions:draft.actions.map(s=>s.id===a.id?{...s,timeoutMs:e.target.valueAsNumber}:s)})}/></label>
    {a.target&&<label>Locator for step {i+1} ({a.target.kind})<input value={a.target.value} onChange={e=>edit({...draft,actions:draft.actions.map(s=>s.id===a.id?{...s,target:{...a.target!,value:e.target.value}}:s)})}/></label>}
    {['fill','select'].includes(a.type)&&<><label>Public value for step {i+1}<input value={a.value??''} onChange={e=>edit({...draft,actions:draft.actions.map(s=>s.id===a.id?{...s,value:e.target.value}:s)})}/></label><label>Variable for step {i+1}<select value={a.variable??''} onChange={e=>{const next={...a};delete next.variable;if(e.target.value)next.variable=e.target.value;edit({...draft,actions:draft.actions.map(s=>s.id===a.id?next:s)});}}><option value="">Use public value</option>{draft.variables.map(v=><option key={v.name}>{v.name}</option>)}</select></label></>}
    </div>
    <button disabled={i<2||a.type==='navigate'||draft.actions[i-1]?.expectedPath!==a.page||draft.actions[i-1]?.page!==a.page||draft.actions[i-1]?.type==='navigate'||a.expectedPath!==a.page} onClick={()=>{const actions=[...draft.actions];[actions[i-1],actions[i]]=[actions[i]!,actions[i-1]!];edit({...draft,actions});}}>Move step {i+1} up</button>
    <button disabled={i===0} onClick={()=>edit({...draft,actions:draft.actions.filter(s=>s.id!==a.id)})}>Remove step {i+1}</button>
    {a.target&&<button onClick={()=>edit({...draft,actions:[...draft.actions.slice(0,i+1),{id:crypto.randomUUID(),type:'wait',page:a.expectedPath,expectedPath:a.expectedPath,target:a.target!,timeoutMs:5000},...draft.actions.slice(i+1)]})}>Add readiness wait after step {i+1}</button>}
   </li>)}</ol>
   <label>Public test variables (JSON: name and values)<textarea value={variables} onChange={e=>{setVariables(e.target.value);setDirty(true);}}/></label>
   <button onClick={()=>void perform(async()=>{const parsed=workflowSchema.parse({...draft,variables:JSON.parse(variables)});edit(parsed);})}>Apply variable definitions</button>
   <p>Use one value for all workers, or one per worker in assignment order. Credentials and sensitive data are unsupported.</p>
   <div className="form-actions"><button onClick={()=>void perform(save)}>Save Workflow</button><button onClick={()=>{setDraft(null);setDirty(false);}}>Discard editor changes</button>
   <button disabled={dirty||active} onClick={()=>void perform(async()=>{select(workflowSchema.parse(await storage('duplicate',{id:draft.id})));await refresh();})}>Duplicate workflow</button>
   <button disabled={dirty||active} onClick={()=>setConfirmDelete(true)}>Delete workflow</button>
   <button disabled={dirty||active||!authorized} onClick={()=>void perform(()=>launch({...timing,kind:'validate',ids:[draft.id],weights:[],distribution:'single'}))}>Validate workflow</button></div>
   {confirmDelete&&<div role="alert"><p>Delete {draft.name} permanently?</p><button onClick={()=>void perform(async()=>{await storage('delete',{id:draft.id});setDraft(null);setDirty(false);setConfirmDelete(false);await refresh();})}>Confirm delete</button><button onClick={()=>setConfirmDelete(false)}>Keep workflow</button></div>}
   {draft.validation.error&&<p role="alert">Step {draft.validation.failedStep}: {draft.validation.error}</p>}
  </fieldset></section>}
  <section className="panel"><h2>Independent execution</h2><fieldset disabled={disabled||active}><p>Choose saved, validated workflows above. Configure browser workers and resource profile below. Workers use fresh cookies and browser storage.</p>
   <label>Workflow distribution<select value={timing.distribution} onChange={e=>setTiming({...timing,distribution:guidedSchema.shape.distribution.parse(e.target.value)})}><option value="single">One selected workflow</option><option value="equal">Equal distribution</option><option value="weighted">Weighted selection</option></select></label>
   <div className="budget-fields">{([['paceMinMs','Minimum action delay (ms)',0,60000],['paceMaxMs','Maximum action delay (ms)',0,60000],['durationSeconds','Browser session duration (seconds)',90,1800],['idleMs','Idle between repetitions (ms)',0,60000],['seed','Timing seed',1,2147483647]] as const).map(([key,label,min,max])=><label key={key}>{label}<input type="number" min={min} max={max} value={timing[key]} onChange={e=>setTiming({...timing,[key]:e.target.valueAsNumber})}/></label>)}</div>
   <label><input type="checkbox" checked={timing.repeat} onChange={e=>setTiming({...timing,repeat:e.target.checked})}/>Repeat workflows until session deadline</label>
   <p>Without repetition, completed users remain idle until their session ends. Timing varies independently by worker.</p>
   <button disabled={!authorized||!selected.length||dirty||selected.some(id=>library.find(w=>w.id===id)?.validation.state!=='validated')} onClick={()=>void perform(()=>launch(guidedSchema.parse({...timing,kind:'execute',ids:selected,weights:selected.map(id=>weights[id]??1)})))}>Start independent execution</button>
  </fieldset></section>

 </section>;
}
