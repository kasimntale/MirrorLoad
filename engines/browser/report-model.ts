import { z } from 'zod';

const count = z.number().finite().nonnegative();
export const runState = z.enum(['preparing', 'running', 'stopping', 'completed', 'failed', 'cancelled', 'interrupted']);
export const terminal = (state: string) => ['completed', 'failed', 'cancelled', 'interrupted'].includes(state);
export const definitions = {
  requested: 'Configured HTTP sessions or browser workers; browser master is excluded.',
  admitted: 'HTTP sessions actually started; browser workers observed ready. Not configured capacity.',
  active: 'HTTP sessions running including pacing waits; browser contexts includes master.',
  peakActive: 'HTTP engine peak; browser maximum sampled contexts, including master, may miss short peaks.',
  completedSessions: 'HTTP sessions that completed their configured work; not a request count.',
  failedSessions: 'HTTP sessions whose final lifecycle is failed.',
  cancelledSessions: 'HTTP sessions whose final lifecycle is cancelled, including pending admissions cancelled before start.',
  dispatched: 'HTTP network attempts dispatched. Browser action dispatch is not measured.',
  operations: 'HTTP terminal attempts including failures/cancellations; browser completed plus failed worker actions.',
  completed: 'HTTP successful responses; browser successful worker actions. Neither proves full frontend rendering.',
  failed: 'HTTP errors, network, timeout and body failures; browser failed worker actions.',
  errorPercent: 'Failed / (completed + failed) operations times 100; cancellations excluded. Null when no outcomes exist.',
  workflowCompletionPercent: 'Completed / (completed + failed) guided workflow executions times 100; cancelled/in-progress workflows excluded.',
  cancelled: 'HTTP cancelled attempts; browser cancellation count is not measured.',
  httpErrors: 'HTTP status >=400; separate from network failures and timeouts.',
  networkFailures: 'HTTP transport failure excluding timeout and cancellation.',
  timeouts: 'HTTP request timeouts or mirror action timeouts; guided action timeout count not instrumented.',
  bodyFailures: 'HTTP response read or size-limit failure.',
  rps: 'Cumulative terminal HTTP attempts / engine monotonic elapsed seconds, including cancellations; not interval RPS.',
  averageMs: 'Mean HTTP dispatch-to-response-body handling duration for responses without read errors or cancellation, including HTTP error statuses; excludes rate-slot wait.',
  p50Ms: 'Approximate HTTP histogram bucket upper bound in milliseconds.',
  p95Ms: 'Approximate HTTP histogram bucket upper bound in milliseconds.',
  p99Ms: 'Approximate HTTP histogram bucket upper bound in milliseconds; overflow bucket is not a strict bound.',
  latencySamples: 'Number of HTTP attempts represented in the latency histogram.',
  memoryMiB: 'Native application process-tree memory in MiB; shared pages may be counted more than once.',
  cpuPercent: 'Native application process-tree CPU normalized across logical processors.',
  availableMiB: 'Available host memory in MiB; not target-server memory.',
  startupMs: 'Browser launch-to-ready duration; distinct from action or workflow duration.',
  observedActions: 'Master actions observed before per-worker dispatch; not the number of worker executions. Not measured for guided playback.',
  ignoredActions: 'Mirror actions intentionally ignored or unsupported by capture; not successful actions.',
  completedWorkflows: 'Guided workflow executions with all required actions completed.',
  failedWorkflows: 'Guided workflow executions reported failed.',
  responseBytes: 'Not measured by the current engine.',
} as const;
export type Metric = keyof typeof definitions;
const keys = Object.keys(definitions) as Metric[];
export const metricsSchema = z.record(z.enum(keys as [Metric, ...Metric[]]), count.nullable());
const safeText = z.string().max(256);
export const reportSchema = z.object({
  schemaVersion: z.literal(1), applicationVersion: z.literal('0.1.0'), id: z.string().regex(/^[a-f0-9]{32}$/),
  mode: z.enum(['independent', 'mirror', 'guided']), targetOrigin: z.string().max(2048), targetIdentifier: safeText,
  startedAt: z.iso.datetime(), endedAt: z.iso.datetime().nullable(), savedAt: z.iso.datetime(), elapsedMs: count,
  state: runState, stopReason: safeText, profile: z.enum(['eco','balanced','performance','custom']),
  configuration: z.record(z.string().max(64), z.union([z.string().max(256), count, z.boolean()])),
  environment: z.object({os: safeText, arch: safeText, runtime: safeText, cpus: count, totalMiB: count}),
  metrics: metricsSchema, statusDistribution: z.record(z.string().regex(/^\d{3}$/),count),
  samples: z.array(z.object({elapsedMs: count, metrics: metricsSchema})).max(120), discardedSamples: count,
  inspectors: z.array(z.object({id:safeText,state:safeText,completed:count,failed:count.nullable(),elapsedMs:count.nullable(),error:safeText})).max(100),
  inspectorTotal:count, errors:z.array(safeText).max(20), limitations:z.array(z.string().max(512)).max(20),
}).strict();
export type Report = z.infer<typeof reportSchema>;
type ObjectValue = Record<string, unknown>;
const object = (v: unknown): ObjectValue => v && typeof v === 'object' && !Array.isArray(v) ? v as ObjectValue : {};
const number = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const n = (v:unknown) => number(v) ?? 0;
const safeState = (v:unknown) => typeof v==='string' && /^[a-z -]{1,40}$/i.test(v) ? v : 'unknown';
const safeID = (v:unknown) => typeof v==='string' && /^(?:[a-f0-9]{32}|[a-f0-9-]{36}|[0-9]{1,6})$/i.test(v) ? v : '[redacted]';
// Deliberately do not retain arbitrary errors, paths, selectors, variable values or action payloads.
export function originOnly(value: unknown): string {
  try { const u = new URL(String(value)); return ['http:','https:'].includes(u.protocol) ? u.origin : '[redacted]'; } catch { return '[redacted]'; }
}
export function project(input: unknown, previous?: Report): Report {
  const q=object(input), s=object(q['snapshot']), c=object(q['configuration']), env=object(q['environment']);
  const mode=q['mode'] as Report['mode'];
  const http=mode==='independent', guided=object(s['guided']);
  const rawWorkers = http ? s['sessions'] : mode==='guided' ? guided['workers'] : s['workers'];
  const workers=Array.isArray(rawWorkers)?rawWorkers.map(object):[];
  const m=object(s['metrics']), resources=object(s['resources']);
  const metrics=Object.fromEntries(keys.map(k=>[k,null])) as Report['metrics'];
  metrics.requested=n(s['configured']); metrics.admitted=http?n(s['started']):Math.max(previous?.metrics.admitted??0,workers.filter(w=>!['pending','starting'].includes(String(w['state']))).length);
  metrics.active=http?n(s['active']):n(s['contexts']); metrics.peakActive=http?n(s['peakActive']):Math.max(previous?.metrics.peakActive??0,metrics.active);
  if(http){
    metrics.completedSessions=number(s['completed']);metrics.failedSessions=number(s['failedUsers']);metrics.cancelledSessions=number(s['cancelledUsers']);
    for(const key of ['httpErrors','networkFailures','timeouts','bodyFailures','cancelled','rps','averageMs','p50Ms','p95Ms','p99Ms'] as const)metrics[key]=number(m[key]);
    metrics.dispatched=number(m['total']); metrics.completed=number(m['success']); metrics.failed=number(m['failed']);
    metrics.operations=n(m['success'])+n(m['failed'])+n(m['cancelled']); metrics.latencySamples=number(m['samples']);
    if(!metrics.latencySamples)for(const key of ['averageMs','p50Ms','p95Ms','p99Ms'] as const)metrics[key]=null;
    metrics.memoryMiB=number(resources['applicationMiB']);metrics.cpuPercent=number(resources['cpuPercent']);metrics.availableMiB=number(resources['availableMiB']);
  }else{
    metrics.completed=n(s['completed']);metrics.failed=n(s['failed']);metrics.operations=metrics.completed+metrics.failed;
    metrics.startupMs=n(s['startupMs'])>0?number(s['startupMs']):null;metrics.timeouts=mode==='mirror'?number(s['timeouts']):null;
    metrics.observedActions=mode==='mirror'?number(s['observed']):null;metrics.ignoredActions=mode==='mirror'?number(s['ignored']):null;
    if(mode==='guided'){metrics.completedWorkflows=workers.reduce((sum,w)=>sum+n(w['completedWorkflows']),0);metrics.failedWorkflows=workers.reduce((sum,w)=>sum+n(w['failedWorkflows']),0);}
  }
  const rawState=String(s['state']);
  let state:Report['state']=rawState==='ready'||rawState==='starting'?'preparing':rawState==='stopped'?'cancelled':runState.parse(rawState);
  if(mode==='guided'&&rawState==='stopped'&&workers.length&&workers.every(w=>String(w['state']).toLowerCase()==='completed'))state='completed';
  if(mode==='guided'&&rawState==='stopped'&&(metrics.failedWorkflows??0)>0)state='failed';
  const now=new Date().toISOString(), elapsedMs=http?n(s['elapsedMs']):n(q['elapsedMs']);
  const outcomes=(metrics.completed??0)+(metrics.failed??0);
  metrics.errorPercent=outcomes?(metrics.failed??0)/outcomes*100:null;
  const workflowOutcomes=(metrics.completedWorkflows??0)+(metrics.failedWorkflows??0);
  metrics.workflowCompletionPercent=workflowOutcomes?(metrics.completedWorkflows??0)/workflowOutcomes*100:null;
  const configuration:Report['configuration']={};
  for(const key of ['users','workers','durationSeconds','paceMinMs','paceMaxMs','timeoutMs','maxRps','maxNavigations','rampUpMs','navigation','policy','channel']){
    const v=c[key];if(typeof v==='number'&&number(v)!==null)configuration[key]=v;
    else if(typeof v==='string'&&/^[a-z-]{1,40}$/.test(v))configuration[key]=v;
  }
  const budgets=object(c['resources']);for(const key of ['cpuPercent','memoryPercent','reserveMiB'])if(number(budgets[key])!==null)configuration['budget.'+key]=n(budgets[key]);
  const guidedConfig=object(c['guided']);
  for(const key of ['kind','durationSeconds','paceMinMs','paceMaxMs','idleMs','repeat','seed','distribution']){const v=guidedConfig[key];if(typeof v==='boolean'||(typeof v==='number'&&number(v)!==null)||(typeof v==='string'&&/^[a-z-]{1,40}$/.test(v)))configuration['guided.'+key]=v;}
  if(Array.isArray(guidedConfig['ids']))configuration['guided.workflowCount']=guidedConfig['ids'].length;
  const samples=[...(previous?.samples??[])];
  if(!samples.length||elapsedMs>(samples.at(-1)?.elapsedMs??0))samples.push({elapsedMs,metrics});
  const discardedSamples=(previous?.discardedSamples??0)+Math.max(0,samples.length-120);
  const errors:string[]=[];
  if(s['error'])errors.push('Engine reported an error; raw message omitted for privacy.');
  if(s['resourceWarning'])errors.push('Resource safeguard reported pressure or missing telemetry.');
  if((metrics.failed??0)>0)errors.push('Failed operations recorded; see categorized counters.');
  const statuses:Record<string,number>={};if(http)for(const [k,v] of Object.entries(object(m['status'])))if(/^\d{3}$/.test(k)&&number(v)!==null)statuses[k]=n(v);
  return reportSchema.parse({schemaVersion:1,applicationVersion:'0.1.0',id:s['id'],mode,targetOrigin:originOnly(c['target']),targetIdentifier:originOnly(c['target']),startedAt:s['startedAt']??previous?.startedAt??q['startedAt']??now,endedAt:state==='interrupted'?null:terminal(state)?s['endedAt']??now:null,savedAt:now,elapsedMs,state,stopReason:state==='cancelled'?'Execution cancelled or stopped':state==='failed'?'Engine or workflow failure':state==='completed'?'Execution completed':'',profile:c['profile'],configuration,environment:{os:env['os'],arch:env['arch'],runtime:env['runtime'],cpus:n(env['cpus']),totalMiB:n(env['totalMiB'])},metrics,statusDistribution:statuses,samples:samples.slice(-120),discardedSamples,inspectors:workers.slice(0,100).map((w,i)=>({id:safeID(w['id']),state:safeState(w['state']),completed:n(http?w['requests']:w['completed']),failed:http?null:number(w['failed']),elapsedMs:number(w['elapsedMs']),error:w['error']?'Execution error (details redacted)':''})),inspectorTotal:http?n(s['configured']):workers.length,errors,limitations:[
    'Samples target a 2-second interval; gaps are missing observations, not zero. Only the latest 120 samples and 100 inspectors are retained.',
    'A crash can lose activity since the last successful save. Interrupted reports contain last-observed totals, not inferred final totals.',
    'Targets retain origin only; paths, queries, credentials, workflow variables, raw actions and arbitrary errors are omitted.',
    'HTTP and browser measurements have different units and coverage. Browser context peaks are sampled and include the master.',
    'Missing metrics are null (Not measured). HTTP rate is cumulative; latency excludes rate-slot waiting. Histogram percentiles are approximate.',
    'Browser resource history, received bytes, per-session failure counts/durations and browser dispatch/cancellation counts are not measured.',
    'Workload paths and guided variables are omitted, so identical exported configurations do not prove identical workloads.',
  ]});
}

export function compare(a:Report,b:Report){
  const warnings:string[]=[];
  for(const key of ['mode','targetOrigin','profile'] as const)if(a[key]!==b[key])warnings.push(`${key} differs`);
  if(JSON.stringify(a.environment)!==JSON.stringify(b.environment))warnings.push('Hardware or runtime differs');
  if(JSON.stringify(a.configuration)!==JSON.stringify(b.configuration))warnings.push('Workload configuration or rate ceiling differs');
  if(a.elapsedMs!==b.elapsedMs)warnings.push('Duration differs');
  if(a.state!==b.state||a.state==='interrupted'||b.state==='interrupted')warnings.push('Outcome or measurement completeness differs');
  warnings.push('Redacted workload details cannot be compared; these results alone do not establish website speed changes.');
  return {warnings,metrics:keys.map(key=>{const x=a.metrics[key],y=b.metrics[key];const compatible=a.mode===b.mode&&x!==null&&y!==null;return {key,a:x,b:y,delta:compatible?y-x:null,percent:compatible&&x!==0?(y-x)/x*100:null};})};
}
const csv=(v:unknown)=>{let s=v===null?'Not measured':String(v);if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
const html=(v:unknown)=>String(v??'Not measured').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function exportReport(input:unknown,format:'json'|'csv'|'html'):string{
  const r=reportSchema.parse(input),generatedAt=new Date().toISOString();
  if(format==='json')return JSON.stringify({exportVersion:1,generatedAt,metricDefinitions:definitions,report:r},null,2);
  if(format==='csv'){
    const rows:unknown[][]=[['record_type','run_id','elapsed_ms','metric','value','definition'],...Object.entries({mode:r.mode,targetOrigin:r.targetOrigin,state:r.state,stopReason:r.stopReason,startedAt:r.startedAt,endedAt:r.endedAt}).map(([k,v])=>['metadata',r.id,r.elapsedMs,k,v,'']),...keys.map(k=>['summary',r.id,r.elapsedMs,k,r.metrics[k],definitions[k]]),...r.samples.flatMap(s=>keys.filter(k=>s.metrics[k]!==null).map(k=>['sample',r.id,s.elapsedMs,k,s.metrics[k],'']))];
    return rows.map(row=>row.map(csv).join(',')).join('\r\n');
  }
  const table=(rows:unknown[][])=>'<table>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+html(v)+'</td>').join('')+'</tr>').join('')+'</table>';
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>MirrorLoad report</title><style>body{font:16px system-ui;max-width:1100px;margin:2rem auto;padding:1rem}table{border-collapse:collapse;width:100%;margin:1rem 0}td{border:1px solid #888;padding:.5rem;overflow-wrap:anywhere}h2{margin-top:2rem}</style><h1>MirrorLoad report</h1>'+table([['Run',r.id],['Mode',r.mode],['Target origin',r.targetOrigin],['Status',r.state],['Started',r.startedAt],['Ended',r.endedAt],['Elapsed (ms)',r.elapsedMs],['Generated',generatedAt]])+'<h2>Configuration</h2>'+table(Object.entries(r.configuration))+'<h2>Metrics and definitions</h2>'+table(keys.map(k=>[k,r.metrics[k],definitions[k]]))+'<h2>Environment</h2>'+table(Object.entries(r.environment))+'<h2>Failures</h2>'+table(r.errors.map(e=>[e]))+'<h2>Limitations</h2>'+table(r.limitations.map(e=>[e]))+'<h2>Sampled history</h2>'+table([['Elapsed ms','Active sessions / contexts','Cumulative HTTP attempts/s','Mean HTTP ms','Memory MiB'],...r.samples.map(s=>[s.elapsedMs,s.metrics.active,s.metrics.rps,s.metrics.averageMs,s.metrics.memoryMiB])])+'</html>';
}
