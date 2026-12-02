import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {readFile,mkdir,writeFile,appendFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import os from 'node:os';
import assert from 'node:assert/strict';
import {binary} from './coordinator.mjs';
const execute=promisify(execFile);
const root=path.resolve('artifacts/browser-lifecycle',Date.now()+'-'+randomUUID());await mkdir(root,{recursive:true});
const powershell=(script,args)=>execute('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.resolve(script),...args],{windowsHide:true,timeout:30000});
for(const scenario of (process.argv[2]?process.argv[2].split(','):['normal','navigation','dom','startup','crash','order','queue','ingress','cancel','slow-close','lost-ack','worker-exit'])){
 const directory=path.join(root,scenario+'-'+randomUUID());await mkdir(directory,{recursive:true});const began=performance.now();let state,owned=false;
 const event=async(event,extra={})=>appendFile(path.join(directory,'coordinator-events.jsonl'),JSON.stringify({at:new Date().toISOString(),elapsedMs:performance.now()-began,event,...extra})+'\n');
 const memoryDeadline=Date.now()+60000;while(os.freemem()/1048576<1400&&Date.now()<memoryDeadline)await delay(1000);assert.ok(os.freemem()/1048576>=1400,'Not enough free memory for a conservative one-worker browser test');
 const child=spawn(binary,['--browser-script',fileURLToPath(new URL('../engines/browser/lifecycle-entry.mjs',import.meta.url))],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,MIRRORLOAD_LIFECYCLE_SCENARIO:scenario,MIRRORLOAD_LIFECYCLE_DIRECTORY:directory}});child.stderr.resume();const exit=once(child,'exit'),lines=createInterface({input:child.stdout});
 try{
  const[line]=await Promise.race([once(lines,'line'),exit.then(()=>{throw new Error('Coordinator exited before bootstrap');}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Coordinator bootstrap deadline')),15000);timer.unref();})]);const b=JSON.parse(line);
  const command=async(op,payload={})=>{const r=await fetch(`http://${b.address}/v1/${op}`,{method:'POST',headers:{Authorization:`Bearer ${b.token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
  const reporting=['slow-close','lost-ack'].includes(scenario);
  if(reporting){let ready=false;const until=Date.now()+30000;while(!ready&&Date.now()<until){ready=(await command('reports',{operation:'init',directory:path.join(directory,'reports')})).ready;if(!ready)await delay(100);}assert.ok(ready,'Reporting initialization did not complete');}
  const proof=await command('fixture');state=await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:scenario==='startup'?500:5000,maxRps:10,policy:'independent',profile:'custom',channel:'msedge',resources:{cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:512}});
  await event('run-start',{run:state.id,worker:state.pid});
  const deadline=Date.now()+60000;while(state.cleanup!=='complete'&&Date.now()<deadline){
   if(scenario==='startup'){
    const sample=JSON.parse((await powershell('scripts/sample-process-tree.ps1',['-RootProcessId',String(child.pid)])).stdout);
    const previous=owned?JSON.parse(await readFile(path.join(directory,'owned.json'),'utf8')):{processes:[]};
    const identities=new Map([...previous.processes,...sample.processes].map(p=>[p.id+':'+p.startedAt,p]));
    assert.ok(identities.size>0,'Startup process sample is empty');
    await writeFile(path.join(directory,'owned.json'),JSON.stringify({...sample,processes:[...identities.values()]}));owned=true;
   }
   if(state.state==='running'&&!owned){const sample=await powershell('scripts/sample-process-tree.ps1',['-RootProcessId',String(child.pid)]);await writeFile(path.join(directory,'owned.json'),sample.stdout);owned=true;await writeFile(path.join(directory,'release'),'ready');if(scenario==='cancel'){await event('coordinator-cancel-request');state=await command('browser-stop');continue;}}
   state=await command('browser-events',{sequence:state.sequence});await event('snapshot',{run:state.id,state:state.state,cleanup:state.cleanup,contexts:state.contexts});
  }
  assert.equal(state.cleanup,'complete',JSON.stringify(state));await delay(300);
  console.log(JSON.stringify({scenario,state:state.state,cleanup:state.cleanup,error:state.error}));
  if(['slow-close','lost-ack'].includes(scenario)){assert.ok(owned,'Injected shutdown case never reached sampled browser readiness');assert.match(state.error,/forced termination/);}
  else if(scenario==='worker-exit')assert.match(state.error,/exit code 23/);
  else {let evidence;const evidenceDeadline=Date.now()+10000;while(Date.now()<evidenceDeadline){try{const value=JSON.parse(await readFile(path.join(directory,'result.json'),'utf8'));if(value.id===state.id){evidence=value;break;}}catch{}await delay(100);}assert.ok(evidence,'Current lifecycle run did not finish its assertions');assert.equal(evidence.status,'passed',evidence.stage);}
  const count=(await command('fixture-stats')).requests;await delay(300);assert.equal((await command('fixture-stats')).requests,count);
  if(reporting){let report;const until=Date.now()+10000;while(Date.now()<until){report=await command('reports',{operation:'get',id:state.id});if(report.state==='failed')break;await delay(100);}assert.equal(report.state,'failed');assert.equal(report.metrics.completed,state.completed);assert.equal(report.metrics.failed,state.failed);assert.equal((await command('reports',{operation:'status'})).error,'');for(const format of ['json','csv','html']){const exported=await command('reports',{operation:'export',id:state.id,format});await writeFile(path.join(directory,'report.'+format),exported.content);}await writeFile(path.join(directory,'report-outcome.json'),JSON.stringify({status:'passed',state:report.state,completed:report.metrics.completed,failed:report.metrics.failed}));}
  child.stdin.end();await exit;if(owned)await powershell('scripts/check-owned-exits.ps1',['-SnapshotPath',path.join(directory,'owned.json')]);
  await writeFile(path.join(directory,'outcome.json'),JSON.stringify({status:'passed',run:state.id,scenario,requests:count,observedTreeExited:owned,error:state.error}));console.log(`PASS: real browser ${scenario}, cleanup and quiet fixture (${count} requests)`);
 }catch(error){await writeFile(path.join(directory,'outcome.json'),JSON.stringify({status:'failed',scenario,run:state?.id,state:state?.state,workerError:state?.error,assertion:error.message,cleanupOutput:error.stdout??null}));console.log('FAIL evidence: '+path.relative(process.cwd(),directory));throw error;}
 finally{lines.close();child.stdin.end();if(child.exitCode===null){await Promise.race([exit,delay(7000)]);if(child.exitCode===null)child.kill();}} 
}
