import { useEffect, useState } from 'react';
import { z } from 'zod';
import { bridge, errorMessage } from './bridge';
import { compare, definitions, reportSchema, runState, terminal, type Metric, type Report } from '../../../engines/browser/report-model';

const historySchema=z.object({reports:z.array(reportSchema.pick({id:true,mode:true,state:true,targetOrigin:true,startedAt:true,elapsedMs:true})).max(20),invalid:z.array(z.string()),hasMore:z.boolean(),policy:z.object({maxRuns:z.number(),maxBytes:z.number(),days:z.number()})});
type History=z.infer<typeof historySchema>;
const show=(v:number|null)=>v===null?'Not measured':Number.isInteger(v)?v.toLocaleString():v.toFixed(2);
const label=(key:string)=>key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
async function command(operation:string,args:Record<string,unknown>={}){return bridge.test('reports',{operation,...args});}

export function Reports({section}:{section:string}){
 const [history,setHistory]=useState<History|null>(null),[report,setReport]=useState<Report|null>(null),[other,setOther]=useState<Report|null>(null);
 const [error,setError]=useState(''),[savingError,setSavingError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [filter,setFilter]=useState({mode:'',state:'',target:'',from:'',to:'',offset:0});
 const [confirm,setConfirm]=useState<'delete'|'clear'|null>(null);
 const visible=section==='Reports'||section==='Performance';
 useEffect(()=>{let mounted=true;let timer:ReturnType<typeof setTimeout>;
  const poll=async()=>{try{await command('init');const status=z.object({error:z.string()}).parse(await command('status'));if(mounted)setSavingError(status.error);}catch(e){if(mounted)setSavingError(errorMessage(e));}if(mounted)timer=setTimeout(()=>{void poll();},5000);};void poll();return()=>{mounted=false;clearTimeout(timer);};
 },[]);
 useEffect(()=>{if(!visible)return;let mounted=true;let timer:ReturnType<typeof setTimeout>;
  const read=async()=>{try{const result=historySchema.parse(await command('list',{input:filter}));if(mounted){setHistory(result);setError('');}
   if(report&&!terminal(report.state)){const updated=reportSchema.parse(await command('get',{id:report.id}));if(mounted)setReport(updated);}
  }catch(e){if(mounted)setError(errorMessage(e));}if(mounted)timer=setTimeout(()=>{void read();},3000);};void read();return()=>{mounted=false;clearTimeout(timer);};
 },[visible,filter,revision,report?.id,report?.state]);
 const open=async(id:string,comparison=false)=>{setBusy(true);try{const r=reportSchema.parse(await command('get',{id}));if(comparison)setOther(r);else{setReport(r);setOther(null);}setError('');}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 const action=async(work:()=>Promise<unknown>,success:string)=>{setBusy(true);setError('');try{await work();setMessage(success);setRevision(v=>v+1);}catch(e){setError(errorMessage(e));}finally{setBusy(false);}};
 return <>
  {savingError&&<p role="alert" className="notice error">Reporting: {savingError} Execution controls remain available.</p>}
  {visible&&<section className="panel reports">
   <div className="panel-title"><h2>{section==='Performance'?'Saved performance history':'Test history'}</h2><button className="secondary" onClick={()=>setRevision(v=>v+1)}>Refresh history</button></div>
   <p>Saved observations from real execution. Active reports update about every two seconds. Select a run to inspect its coverage and outcomes.</p>
   <div className="report-filters">
    <label>Mode<select value={filter.mode} onChange={e=>setFilter({...filter,mode:e.target.value,offset:0})}><option value="">All modes</option><option value="independent">Independent HTTP</option><option value="mirror">Master Mirror</option><option value="guided">Guided Independent</option></select></label>
    <label>Status<select value={filter.state} onChange={e=>setFilter({...filter,state:e.target.value,offset:0})}><option value="">All statuses</option>{runState.options.map(s=><option key={s}>{s}</option>)}</select></label>
    <label>Target origin<input value={filter.target} maxLength={200} onChange={e=>setFilter({...filter,target:e.target.value,offset:0})}/></label>
    <label>From (UTC)<input type="date" value={filter.from} onChange={e=>setFilter({...filter,from:e.target.value,offset:0})}/></label>
    <label>Through (UTC)<input type="date" value={filter.to.slice(0,10)} onChange={e=>setFilter({...filter,to:e.target.value?e.target.value+'T23:59:59.999Z':'',offset:0})}/></label>
   </div>
   {error&&<p role="alert" className="notice error">{error}</p>}{message&&<p role="status">{message}</p>}
   {!history?<p role="status">Loading history…</p>:<>
    {history.invalid.length>0&&<p role="alert">{history.invalid.length} corrupt records could not be displayed. Valid reports remain available.</p>}
    {!history.reports.length?<p>No saved runs match these filters. Start an authorized test in New Test or Master Browser.</p>:<div className="table-scroll"><table><thead><tr><th>Started (UTC)</th><th>Mode</th><th>Target origin</th><th>Status</th><th>Report</th></tr></thead><tbody>{history.reports.map(r=><tr key={r.id}><td>{r.startedAt}</td><td>{r.mode}</td><td>{r.targetOrigin}</td><td>{r.state}</td><td><button disabled={busy} onClick={()=>void open(r.id)}>Open report</button>{report&&report.id!==r.id&&<button className="secondary" disabled={busy} onClick={()=>void open(r.id,true)}>Compare</button>}</td></tr>)}</tbody></table></div>}
    <div className="form-actions"><button className="secondary" disabled={!filter.offset} onClick={()=>setFilter({...filter,offset:Math.max(0,filter.offset-20)})}>Previous page</button><span>Page {filter.offset/20+1}</span><button className="secondary" disabled={!history.hasMore} onClick={()=>setFilter({...filter,offset:filter.offset+20})}>Next page</button><button className="secondary" disabled={busy} onClick={()=>setConfirm('clear')}>Clear completed history</button></div>
    <details><summary>Storage retention</summary><p>Active runs are protected. Limits apply to stored JSON; SQLite may retain reusable pages after deletion.</p><form onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void action(()=>command('policy',{input:{maxRuns:Number(data.get('maxRuns')),maxBytes:Number(data.get('maxBytes')),days:Number(data.get('days'))}}),'Retention policy saved.');}}><div className="report-filters"><label>Maximum runs<input name="maxRuns" type="number" min={2} max={1000} defaultValue={history.policy.maxRuns} required/></label><label>Maximum report bytes<input name="maxBytes" type="number" min={500000} max={100000000} defaultValue={history.policy.maxBytes} required/></label><label>Days retained<input name="days" type="number" min={1} max={3650} defaultValue={history.policy.days} required/></label></div><button disabled={busy}>Apply retention</button></form></details>
   </>}
   {confirm&&<div role="alertdialog" aria-labelledby="delete-title" className="notice"><h3 id="delete-title">{confirm==='clear'?'Delete all terminal reports?':'Delete this report?'}</h3><p>This removes local history permanently. Active runs are retained.</p><button autoFocus className="secondary" onClick={()=>setConfirm(null)}>Keep reports</button><button disabled={busy} onClick={()=>void action(async()=>{await command(confirm,{confirmed:true,...confirm==='delete'?{id:report?.id}:{}});setConfirm(null);setReport(null);setOther(null);},'History deleted.')}>Confirm deletion</button></div>}
   {report&&<>
    <ReportDetail report={report}/>
    <div className="form-actions">{(['json','csv','html'] as const).map(format=><button key={format} disabled={busy} onClick={()=>void action(async()=>{const saved=await bridge.exportReport(report.id,format);if(!saved)throw new Error('Export cancelled; no file was saved.');},`${format.toUpperCase()} export saved.`)}>Export {format.toUpperCase()}</button>)}<button className="secondary" disabled={busy||!terminal(report.state)} onClick={()=>setConfirm('delete')}>Delete report</button></div>
   </>}
   {report&&other&&<Comparison a={report} b={other}/>}
  </section>}
 </>;
}

export function ReportDetail({report:r}:{report:Report}){
 return <article aria-label="Test report"><h2>Report · {r.state}</h2><dl className="facts"><div><dt>Run</dt><dd>{r.id}</dd></div><div><dt>Mode</dt><dd>{r.mode}</dd></div><div><dt>Target origin</dt><dd>{r.targetOrigin}</dd></div><div><dt>Duration</dt><dd>{show(r.elapsedMs/1000)} s</dd></div><div><dt>Resource profile</dt><dd>{r.profile}</dd></div><div><dt>Last saved</dt><dd>{r.savedAt}</dd></div><div><dt>Stop reason</dt><dd>{r.stopReason||'Not terminal'}</dd></div></dl>
  <SampleChart report={r}/>
  <h3>Execution and performance</h3><div className="table-scroll"><table><thead><tr><th>Metric</th><th>Value</th><th>Definition</th></tr></thead><tbody>{(Object.keys(definitions) as Metric[]).map(k=><tr key={k}><th>{label(k)}</th><td>{show(r.metrics[k])}</td><td>{definitions[k]}</td></tr>)}</tbody></table></div>
  <h3>Failures</h3>{r.errors.length?r.errors.map(e=><p key={e}>{e}</p>):<p>No summarized errors at the last saved observation.</p>}
  <details><summary>HTTP status distribution</summary>{Object.keys(r.statusDistribution).length?<pre>{JSON.stringify(r.statusDistribution,null,2)}</pre>:<p>No HTTP status samples in this report.</p>}</details>
  <details><summary>Configuration and environment</summary><pre>{JSON.stringify({configuration:r.configuration,environment:r.environment},null,2)}</pre></details>
  <details><summary>Session / worker inspector ({r.inspectors.length} of {r.inspectorTotal})</summary><p>Only the first 100 summaries are retained. Paths and raw error messages are omitted for privacy.</p><div className="table-scroll"><table><thead><tr><th>ID</th><th>State</th><th>Completed</th><th>Failed</th><th>Duration ms</th><th>Error</th></tr></thead><tbody>{r.inspectors.map(w=><tr key={w.id}><td>{w.id}</td><td>{w.state}</td><td>{w.completed}</td><td>{show(w.failed)}</td><td>{show(w.elapsedMs)}</td><td>{w.error||'None reported'}</td></tr>)}</tbody></table></div></details>
  <h3>Measurement limitations</h3><ul>{r.limitations.map(v=><li key={v}>{v}</li>)}</ul><p>{r.discardedSamples} earlier samples discarded by retention.</p>
 </article>;
}
export function SampleChart({report}:{report:Report}){
 const [metric,setMetric]=useState<Metric>('active'),[range,setRange]=useState(0);
 const options:Metric[]=report.mode==='independent'?['active','rps','averageMs','p95Ms','httpErrors','memoryMiB','cpuPercent']:['active','completed','failed','completedWorkflows','failedWorkflows'];
 const samples=report.samples.filter(s=>!range||s.elapsedMs>=report.elapsedMs-range),values=samples.map(s=>s.metrics[metric]).filter((v):v is number=>v!==null);
 const min=samples[0]?.elapsedMs??0,max=samples.at(-1)?.elapsedMs??0,top=Math.max(1,...values);
 const unit=metric.endsWith('Ms')?'ms':metric.endsWith('MiB')?'MiB':metric==='cpuPercent'?'%':metric==='rps'?'attempts/s':'count';
 return <section aria-label="Sampled chart"><h3>Sampled history</h3><div className="report-filters"><label>Metric<select value={metric} onChange={e=>setMetric(e.target.value as Metric)}>{options.map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label><label>Time range<select value={range} onChange={e=>setRange(Number(e.target.value))}><option value={0}>All retained samples</option><option value={60000}>Last minute</option><option value={300000}>Last five minutes</option></select></label></div><p>Target interval: 2 s. Points show actual observations; missing samples are not connected or filled. {definitions[metric]}</p>
 {!values.length?<p>Not measured in this time range.</p>:<svg viewBox="0 0 640 230" role="img" aria-label={`${label(metric)} in ${unit} over elapsed seconds`} className="report-chart"><line x1="65" y1="20" x2="65" y2="190" stroke="currentColor"/><line x1="65" y1="190" x2="620" y2="190" stroke="currentColor"/><text x="5" y="20" fill="currentColor">{show(top)} {unit}</text><text x="35" y="190" fill="currentColor">0</text><text x="65" y="220" fill="currentColor">{show(min/1000)} s</text><text x="480" y="220" fill="currentColor">{show(max/1000)} s elapsed</text>{samples.map((s,i)=>s.metrics[metric]===null?null:<circle key={i} cx={65+(s.elapsedMs-min)/Math.max(1,max-min)*555} cy={190-s.metrics[metric]/top*160} r="3" fill="currentColor"><title>{show(s.elapsedMs/1000)} s: {show(s.metrics[metric])} {unit}</title></circle>)}</svg>}
 </section>;
}
function Comparison({a,b}:{a:Report;b:Report}){const result=compare(a,b);return <section aria-label="Run comparison"><h2>Comparison · second run minus first</h2><p>{a.id} → {b.id}</p><ul>{result.warnings.map(w=><li key={w}>{w}</li>)}</ul><div className="table-scroll"><table><thead><tr><th>Metric</th><th>First</th><th>Second</th><th>Difference</th><th>Difference %</th></tr></thead><tbody>{result.metrics.map(m=><tr key={m.key}><th>{label(m.key)}</th><td>{show(m.a)}</td><td>{show(m.b)}</td><td>{show(m.delta)}</td><td>{show(m.percent)}</td></tr>)}</tbody></table></div></section>;}
