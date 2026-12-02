import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { binary } from './coordinator.mjs';
const directory=resolve('artifacts/guided/store-'+Date.now());
const child=spawn(binary,['--browser-script',resolve('engines/browser/worker.ts')],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,MIRRORLOAD_GUIDED_ACCEPTANCE:'1'}});const exit=once(child,'exit');child.stderr.resume();const lines=createInterface({input:child.stdout});
const until=async(fn,label,ms=90000)=>{const end=Date.now()+ms;while(Date.now()<end){const value=await fn();if(value)return value;await delay(150);}throw new Error(label+' timeout');};
try{
 const [line]=await once(lines,'line');const bootstrap=JSON.parse(line);
 const command=async(operation,payload={})=>{const r=await fetch(`http://${bootstrap.address}/v1/${operation}`,{method:'POST',headers:{Authorization:'Bearer '+bootstrap.token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
 const proof=await command('fixture');
 const base={target:proof.scope.origin+'/mirror',workers:1,timeoutMs:5000,maxRps:20,policy:'independent',profile:'custom',channel:'msedge',workflowDirectory:directory,resources:{cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:512}};
 const config={kind:'record',ids:[],weights:[],distribution:'single',paceMinMs:100,paceMaxMs:700,durationSeconds:90,repeat:false,idleMs:1000,seed:1};
 const status=()=>command('browser-status');const storage=(operation,extra={})=>command('workflow-storage',{directory,operation,...extra});
 const start=async(guided,workers=1)=>{await until(()=>os.freemem()/1048576>1400+(workers-1)*256,'memory admission headroom');base.resources.availableMiB=Math.floor(os.freemem()/1048576);const s=await command('browser-start',{...base,workers,guided});await until(async()=>{const v=await status();if(v.state==='failed')throw new Error(v.error);return v.state==='running'||v.state==='stopped';},'startup');return s.id;};
 const workflows=[];
 for(const seed of [1,2]){
  const id=await start({...config,seed});await command('browser-command',{action:'record',url:''});
  await until(async()=>{try{return JSON.parse(await readFile('artifacts/guided/recorded.json','utf8')).id===id;}catch{return false;}},'recording');
  await command('browser-command',{action:'pause-recording',url:''});await until(async()=>(await status()).guided.state==='Paused','pause');
  await command('browser-command',{action:'resume-recording',url:''});await command('browser-command',{action:'stop-recording',url:''});
  const state=await until(async()=>{const s=await status();return s.guided.state==='Recorded'&&s;},'recorded');
  assert.equal(state.completed,0,'Recording must not mirror actions');assert.equal(state.guided.draft.actions.filter(a=>a.type==='link').length,seed===1?1:0,'navigation deduplication');
  await command('browser-stop');const draft={...state.guided.draft,name:seed===1?'Products journey':'Categories journey',variables:[{name:'keyword',values:['worker-A','worker-B']}]};draft.actions=draft.actions.map(a=>a.type==='fill'?{...a,variable:'keyword'}:a);const w=await storage('save',{workflow:draft});workflows.push(w);
  await start({...config,kind:'validate',ids:[w.id]});const final=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'validation');assert.equal(final.guided.state,'Validated',JSON.stringify(final));
 }
 const saved=await storage('list');assert.equal(saved.workflows.length,2);assert.ok(saved.workflows.every(w=>w.validation.state==='validated'));
 const workers=os.freemem()/1048576>1800?2:1;
 const runId=await start({...config,kind:'execute',ids:workflows.map(w=>w.id),distribution:'equal'},workers);
 const state=await until(async()=>{const s=await status();if(s.guided?.workers.some(w=>w.state==='Failed'))throw new Error(JSON.stringify(s));return s.guided?.workers.length===workers&&s.guided.workers.every(w=>w.completedWorkflows===1)&&s;},'independent execution');
 const evidence=JSON.parse(await readFile('artifacts/guided/observations.json','utf8'));assert.equal(evidence.id,runId);
 const finalByWorker=Array.from({length:workers},(_,i)=>evidence.records.filter(r=>r.worker===i).at(-1));
 for(const [i,r] of finalByWorker.entries()){assert.equal(r.dom.value,i===0?'worker-A':'worker-B');assert.equal(r.dom.result,'1');assert.equal(r.dom.selection,'two');assert.equal(r.dom.checked,true);assert.ok(r.dom.delayed);}
 if(workers===2){const starts=Array.from({length:workers},(_,i)=>evidence.records.filter(r=>r.worker===i).map(r=>r.time));assert.notDeepEqual(starts[0].map(t=>Math.round(t-starts[0][0])),starts[1].map(t=>Math.round(t-starts[1][0])));assert.notEqual(state.guided.workers[0].workflow,state.guided.workers[1].workflow);}
 for(const key of ['local','session'])assert.equal(new Set(finalByWorker.map(r=>r.dom[key])).size,workers);
 assert.equal(new Set(finalByWorker.map(r=>r.cookies.find(c=>c.name==='fixture-session').value)).size,workers);
 const completed=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'normal 90-second session completion',100000);assert.equal(completed.guided.state,'Completed');assert.ok(completed.guided.workers.every(w=>w.elapsedMs>=89800));
 await start({...config,kind:'execute',ids:workflows.map(w=>w.id),distribution:'equal',seed:991},workers);await until(async()=>{const s=await status();return workers===2?s.guided?.workers.some(w=>w.failed===1)&&s.guided.workers.some(w=>w.completedWorkflows===1):s.guided?.workers.some(w=>w.completed>0);},'partial failure and unaffected peer before cancellation');await command('browser-stop');const terminal=await status();assert.equal(terminal.guided.state,'Cancelled');assert.equal(terminal.contexts,0);assert.equal(terminal.cleanup,'complete');
 const stats=await command('fixture-stats');assert.equal(stats.isolationErrors,0);assert.ok(stats.paths['/mirror/observe']>0);
 const failed=structuredClone(saved.workflows[0]);failed.id=crypto.randomUUID();failed.revision=1;failed.name='Missing selector';failed.actions.push({id:crypto.randomUUID(),type:'wait',page:failed.actions.at(-1).expectedPath,expectedPath:failed.actions.at(-1).expectedPath,target:{kind:'id',value:'missing-element'},timeoutMs:500});const bad=await storage('save',{workflow:failed});
 await start({...config,kind:'validate',ids:[bad.id]});const failure=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'failed validation');assert.equal(failure.guided.state,'Failed');assert.equal(failure.guided.workers[0].failed,1);assert.equal((await storage('list')).workflows.find(w=>w.id===bad.id).validation.state,'failed');
 const redirect=await storage('save',{workflow:{...saved.workflows[0],id:crypto.randomUUID(),revision:1,name:'Authorized redirect',actions:[{id:crypto.randomUUID(),type:'navigate',page:'/redirect',expectedPath:'/a',timeoutMs:5000}]}});
 await start({...config,kind:'validate',ids:[redirect.id]});const redirected=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'redirect validation');assert.equal(redirected.guided.state,'Validated');
 const cancellable=await storage('save',{workflow:{...redirect,id:crypto.randomUUID(),revision:1,name:'Cancelled validation',actions:[...redirect.actions,{id:crypto.randomUUID(),type:'wait',page:'/a',expectedPath:'/a',target:{kind:'id',value:'missing-element'},timeoutMs:15000}]}});
 await start({...config,kind:'validate',ids:[cancellable.id]});await until(async()=>(await status()).guided?.workers[0]?.currentAction===2,'validation waiting before Stop');await command('browser-stop');const cancelledValidation=(await storage('list')).workflows.find(w=>w.id===cancellable.id).validation;assert.equal(cancelledValidation.state,'cancelled');
 const finalStats=await command('fixture-stats');assert.equal(finalStats.isolationErrors,0);
 await mkdir('artifacts/guided',{recursive:true});await writeFile('artifacts/guided/result.json',JSON.stringify({status:'passed',workers,workflows:2,state,completed,terminal,stats:finalStats,observations:evidence,failure,redirected,cancelledValidation},null,2));console.log(JSON.stringify({status:'passed',workers,completedActions:state.completed,failedValidationActions:failure.failed,requests:finalStats.requests,cleanup:terminal.cleanup}));
 child.stdin.end();await exit;
}finally{lines.close();child.stdin.destroy();if(child.exitCode===null)child.kill();}
