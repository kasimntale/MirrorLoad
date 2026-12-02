// Exercise the installed production components through their normal authenticated
// protocol. No acceptance flags, source imports or debugging ports are enabled.
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
const install=path.resolve(process.argv[2]??'');
assert.ok(process.argv[2]&&!install.toLowerCase().startsWith(process.cwd().toLowerCase()),'Use the actual outside-repository installation');
const channel=process.argv.find(arg=>arg.startsWith('--channel='))?.split('=')[1]??'msedge';
assert.ok(channel==='msedge'||channel==='chrome','Select a detected stable channel');
const strictStop=process.argv.includes('--strict-stop');
const closureTimeout=process.argv.includes('--closure-timeout-only');
const forcedOnly=closureTimeout||process.argv.includes('--forced-only');
const artifact=path.resolve('artifacts/release-runtime',String(Date.now()));await mkdir(artifact,{recursive:true});
const storage=path.join(path.dirname(install),'runtime-test-data',path.basename(artifact));
const binary=path.join(install,'mirrorload-coordinator.exe'), script=path.join(install,'resources/workers/worker.js');
const shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
const env={...process.env,PATH:path.join(process.env.SystemRoot,'System32'),NODE_OPTIONS:'--require=NONEXISTENT_INJECTION_CANARY',NODE_PATH:'NONEXISTENT_PATH_CANARY',MIRRORLOAD_BROWSER_ACCEPTANCE:'1',MIRRORLOAD_GUIDED_ACCEPTANCE:'1',PWDEBUG:'1'};
const execute=promisify(execFile),results=[],exportSamples=[];
const until=async(fn,label,ms=30000)=>{const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await delay(150);}throw new Error(label+' deadline '+(last??''));};
let app,canary;
async function launch({expectLocked=false}={}){
 const began=performance.now(),child=spawn(binary,['--browser-script',script],{cwd:install,env,windowsHide:true,stdio:['pipe','pipe','pipe']}),lines=createInterface({input:child.stdout}),exit=once(child,'exit');let logs='',token='';child.stderr.on('data',b=>logs=(logs+b).slice(-8192));
 const safeLogs=()=>token?logs.replaceAll(token,'[redacted]'):logs;
 try{
 const [line]=await Promise.race([once(lines,'line'),exit.then(()=>{throw new Error('Coordinator exited before bootstrap');}),delay(15000,undefined,{ref:false}).then(()=>{throw new Error('Production bootstrap deadline')})]);const boot=JSON.parse(line);lines.close();
 assert.match(boot.address,/^127\.0\.0\.1:\d+$/);token=typeof boot.token==='string'?boot.token:'';assert.ok(/^[a-f0-9]{64}$/.test(token),'Invalid bootstrap token');
 const endpoint='http://'+boot.address+'/v1/';
 const auth={Authorization:'Bearer '+boot.token};
 const command=async(op,payload={},expected=200)=>{const r=await fetch(endpoint+op,{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});const v=await r.json();assert.ok([expected].flat().includes(r.status),op+': '+r.status+' '+JSON.stringify(v));return v;};
 assert.equal((await fetch(endpoint+'health',{signal:AbortSignal.timeout(5000)})).status,401);
 assert.equal((await fetch(endpoint+'health',{headers:{...auth,Origin:'https://untrusted.invalid'},signal:AbortSignal.timeout(5000)})).status,403);
 const reportBegan=performance.now();
 const init=await until(async()=>{if(child.exitCode!==null)throw new Error('Coordinator exited '+child.exitCode);const r=await command('reports',{operation:'init',directory:path.join(storage,'reports')},expectLocked?[200,400]:200);return (expectLocked?/Report storage initialization failed/.test(r.error??''):r.ready)&&r;},expectLocked?'Locked SQLite rejection':'SQLite initialization');
 assert.ok(!logs.includes(boot.token),'Credential appeared in coordinator logs');
 return {child,command,init,reportInitMs:performance.now()-reportBegan,startupMs:performance.now()-began,close:async()=>{const start=performance.now();child.stdin.end();await Promise.race([exit,delay(7000,undefined,{ref:false}).then(()=>{throw new Error('Coordinator close deadline')})]);assert.equal(child.exitCode,0,safeLogs());assert.ok(!logs.includes(token),'Credential appeared in coordinator logs');return performance.now()-start;},crash:async()=>{child.kill();await exit;assert.ok(!logs.includes(token),'Credential appeared in coordinator logs');}};
 }catch(error){child.stdin.end();await Promise.race([exit,delay(7000,undefined,{ref:false})]);if(child.exitCode===null)child.kill();throw new Error(String(error)+'; coordinator logs: '+safeLogs());}
 finally{lines.close();}
}
const resources=()=>({cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:512});
async function report(s,mode){
 const r=await until(async()=>{const r=await app.command('reports',{operation:'get',id:s.id});return ['completed','cancelled','failed'].includes(r.state)&&r;},'terminal report');
 assert.equal(r.mode,mode);assert.equal(r.metrics.completed,mode==='independent'?s.metrics.success:s.completed);assert.equal(r.metrics.failed,mode==='independent'?s.metrics.failed:s.failed);
 if(s.state==='failed')assert.equal(r.state,'failed');
 for(const format of ['json','csv','html']){const began=performance.now();const out=await app.command('reports',{operation:'export',id:s.id,format});exportSamples.push({mode,format,elapsedMs:performance.now()-began});await writeFile(path.join(artifact,s.id+'.'+format),out.content);if(format==='json')assert.deepEqual(JSON.parse(out.content).report,r);}
 return r;
}
async function tree(pid){return JSON.parse((await execute(shell,['-NoProfile','-File',path.resolve('scripts/sample-process-tree.ps1'),'-RootProcessId',String(pid)],{windowsHide:true,timeout:30000})).stdout);}
async function exited(sample){const file=path.join(artifact,'owned-'+sample.rootId+'-'+Date.now()+'.json');await writeFile(file,JSON.stringify(sample));await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-check-exits.ps1'),'-SnapshotPath',file],{windowsHide:true,timeout:60000});}
try{
 app=await launch();results.push({startupMs:app.startupMs,reportInitMs:app.reportInitMs});
 const denied=await app.command('browser-start',{},400);assert.match(denied.error,/authorize a target first/);
 const proof=await app.command('fixture');
 const config={target:proof.scope.origin+'/',mode:'independent',users:3,durationSeconds:10,paceMinMs:30,paceMaxMs:50,timeoutMs:1000,maxRps:20,navigation:'discover',maxNavigations:4,profile:'custom',resources:resources()};
 await app.command('create',config);let s=await app.command('start');s=await until(async()=>{const v=await app.command('status');return !['running','stopping'].includes(v.state)&&v;},'Independent completion');const stats=await app.command('fixture-stats');assert.equal(s.metrics.total,stats.requests);assert.equal(stats.isolationErrors,0);assert.equal(Object.keys(stats.sessions).length,3);const saved=await report(s,'independent');results.push({mode:'independent',requests:stats.requests,state:s.state,report:saved.state});
 if(strictStop){
  const before=(await app.command('fixture-stats')).requests;
  await app.command('create',{...config,target:proof.scope.origin+'/slow',timeoutMs:5000,maxNavigations:100});
  await app.command('start');await until(async()=>(await app.command('fixture-stats')).requests>before,'active Independent request');
  const statusMs=[];
  for(let i=0;i<3;i++){const requested=performance.now();await app.command('status');statusMs.push(performance.now()-requested);}
  const began=performance.now();const stopped=await app.command('stop');const stopMs=performance.now()-began;
  const persisted=await report(stopped,'independent');assert.equal(stopped.state,'cancelled');assert.equal(persisted.state,'cancelled');assert.ok(stopMs<3000);
  const traffic=(await app.command('fixture-stats')).requests;await delay(300);assert.equal((await app.command('fixture-stats')).requests,traffic);
  results.push({mode:'independent-normal-stop',stopMs,statusMs,state:stopped.state,report:persisted.state});
 }
 const base={target:proof.scope.origin+'/mirror',workers:1,timeoutMs:15000,maxRps:10,policy:'independent',profile:'custom',channel,workflowDirectory:path.join(storage,'workflows'),resources:resources()};
 if(strictStop){
  const traffic=(await app.command('fixture-stats')).requests;
  const lowMemory=await app.command('browser-start',{...base,resources:{...base.resources,availableMiB:700}},400);
  assert.match(lowMemory.error,/memory|capacity|resource/i);
  const outside=await app.command('browser-start',{...base,target:proof.scope.origin+'/unapproved'},400);
  assert.match(outside.error,/scope|approved/i);
  assert.equal((await app.command('fixture-stats')).requests,traffic);
  results.push({lowMemory:'rejected',outsideScope:'rejected',additionalRequests:0});
 }
 let lastStatus='';
 const status=async()=>{const s=await app.command('browser-status');const revision=s.id+':'+s.sequence;if(revision!==lastStatus){await writeFile(path.join(artifact,'browser-last.json'),JSON.stringify(s,null,2));lastStatus=revision;}return s;};
 async function start(extra={}){await app.command('browser-start',{...base,resources:resources(),...extra});return until(async()=>{const s=await status();if(s.state==='failed'&&s.guided?.state!=='Validated')throw new Error(s.error);return (s.state==='running'||s.cleanup==='complete')&&s;},'Browser startup',60000);}
 async function stop(mode){const sample=await tree((await status()).pid),begin=performance.now();const s=await app.command('browser-stop');const stopMs=performance.now()-begin;await writeFile(path.join(artifact,'stopped-'+s.id+'.json'),JSON.stringify({snapshot:s,stopMs},null,2));assert.equal(s.cleanup,'complete');assert.equal(s.contexts,0);assert.ok(stopMs<7000);await exited(sample);const r=await report(s,mode);return {s,r,stopMs,sample};}
 if(!process.argv.includes('--guided-only')){
 if(!forcedOnly){
 await start();
 if(strictStop){const audit=await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-process-audit.ps1'),'-RootProcessId',String(app.child.pid),'-InstallRoot',install,'-RequireManagedBrowser'],{windowsHide:true,timeout:30000});await writeFile(path.join(artifact,'browser-process-audit.json'),audit.stdout);}
 await app.command('browser-command',{action:'navigate',url:proof.scope.origin+'/mirror/next'});await until(async()=>(await status()).completed>=1,'real master navigation replay');const mirrored=await stop('mirror');results.push({mode:'mirror',browserVersion:mirrored.s.browserVersion,startupMs:mirrored.s.startupMs,completed:mirrored.s.completed,state:mirrored.s.state,report:mirrored.r.state,stopMs:mirrored.stopMs});
 // This machine has no Chromium revision required by the locked Playwright.
 await app.command('browser-start',{...base,channel:'chromium',resources:resources()});const missing=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'missing browser outcome');assert.equal(missing.state,'failed');assert.match(missing.error,/Compatible browser unavailable/);await report(missing,'mirror');results.push({missingBrowser:missing.error,cleanup:missing.cleanup});
 }
 // The sibling belongs to the test driver, outside the browser/coordinator Jobs.
 canary=spawn(path.join(install,'mirrorload-node.exe'),['-e','setInterval(()=>{},1000)'],{env:{...env,NODE_OPTIONS:''},cwd:install,windowsHide:true,stdio:'ignore'});
 await start();const owned=await tree((await status()).pid);const adapter=owned.processes.find(p=>p.name==='mirrorload-node');assert.ok(adapter,'owned browser adapter identity');
 // External PowerShell/Add-Type startup is instrumentation overhead, outside
 // the independently measured product Stop deadline below.
 const target=closureTimeout?owned.processes.find(p=>p.name===channel&&p.parentId===adapter.id):adapter;
 assert.ok(target,'owned fault target identity');
 const fault=await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-suspend-worker.ps1'),'-ProcessId',String(target.id),'-StartedAt',String(target.startedAt),'-InstallRoot',install,...closureTimeout?['-BrowserParentId',String(adapter.id)]:[]],{windowsHide:true,timeout:60000});
 await writeFile(path.join(artifact,'controlled-fault.json'),fault.stdout);
 const forced=await stop('mirror');assert.equal(forced.s.state,'failed');assert.match(forced.s.error,/forced termination/);assert.equal(forced.r.state,'failed');assert.equal(canary.exitCode,null,'unrelated sibling was terminated');canary.kill();canary=null;results.push({mode:'mirror-forced',fault:closureTimeout?'browser-root-suspended':'worker-suspended',state:forced.s.state,report:forced.r.state,stopMs:forced.stopMs,unrelatedSiblingSurvived:true});
 if(forcedOnly){const sample=await tree(app.child.pid);await app.close();await exited(sample);app=null;const scope=closureTimeout?'browser-closure-timeout':'independent-forced-mirror';await writeFile(path.join(artifact,'result.json'),JSON.stringify({status:'passed',scope,install,results},null,2));console.log(JSON.stringify({status:'passed',scope,artifact,results}));process.exit(0);}
 }
 const guided={kind:'record',ids:[],weights:[],distribution:'single',paceMinMs:50,paceMaxMs:100,durationSeconds:90,repeat:false,idleMs:1000,seed:1};
 await start({guided});await app.command('browser-command',{action:'record',url:''});await until(async()=>(await status()).guided?.state==='Recording','record command acknowledgment');await app.command('browser-command',{action:'navigate',url:proof.scope.origin+'/mirror/categories'});await until(async()=>(await status()).guided?.draft?.actions.length>=2,'real recorded navigation');await app.command('browser-command',{action:'stop-recording',url:''});s=await until(async()=>{const s=await status();return s.guided?.state==='Recorded'&&s;},'record stop');await stop('guided');
 const workflow=await app.command('workflow-storage',{operation:'save',directory:base.workflowDirectory,workflow:{...s.guided.draft,name:'Installed release navigation'}});
 await start({guided:{...guided,kind:'validate',ids:[workflow.id]}});s=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'workflow validation');assert.equal(s.guided.state,'Validated',JSON.stringify(s));await report(s,'guided');
 await start({guided:{...guided,kind:'execute',ids:[workflow.id]}});await until(async()=>(await status()).guided?.workers.every(w=>w.completedWorkflows>=1),'independent workflow playback');const played=await stop('guided');results.push({mode:'guided',workflow:workflow.id,browserVersion:played.s.browserVersion,startupMs:played.s.startupMs,completed:played.s.completed,state:played.s.state,report:played.r.state,stopMs:played.stopMs});
 const finalTree=await tree(app.child.pid),shutdownMs=await app.close();await exited(finalTree);app=await launch();assert.deepEqual((await app.command('reports',{operation:'get',id:saved.id})).metrics,saved.metrics);assert.ok((await app.command('workflow-storage',{operation:'list',directory:base.workflowDirectory})).workflows.some(w=>w.id===workflow.id));
 if(strictStop){
  const competing=await launch({expectLocked:true});
  try{await competing.command('fixture');const denied=await competing.command('create',config,400);assert.match(denied.error,/Report storage initialization failed/);}
  finally{await competing.close();}
  assert.deepEqual((await app.command('reports',{operation:'get',id:saved.id})).metrics,saved.metrics);
  results.push({lockedSqlite:'competing coordinator rejected; existing history intact'});
  const browserProof=await app.command('fixture');const target=browserProof.scope.origin+'/mirror';
  await start({target});const owned=await tree((await status()).pid);
  const worker=owned.processes.find(p=>p.name==='mirrorload-node');assert.ok(worker);
  await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-kill-adapter.ps1'),'-ProcessId',String(worker.id),'-StartedAt',String(worker.startedAt),'-InstallRoot',install],{windowsHide:true,timeout:60000});
  const crashed=await until(async()=>{const s=await status();return s.cleanup==='complete'&&s;},'browser worker crash cleanup');
  assert.equal(crashed.state,'failed');await exited(owned);assert.equal((await report(crashed,'mirror')).state,'failed');
  await start({target});const activeTree=await tree(app.child.pid);assert.ok(activeTree.processes.some(p=>p.name==='mirrorload-node'&&p.parentId!==app.child.pid));
  await app.crash();await exited(activeTree);app=await launch();
  results.push({browserWorkerCrash:'failed report and complete cleanup',coordinatorFailure:'active owned tree exited and coordinator restarted'});
 }
 // Crash recovery retains committed observations; it never invents final totals.
 const secondProof=await app.command('fixture');await app.command('create',{...config,target:secondProof.scope.origin+'/a',maxNavigations:1000,durationSeconds:30,resources:resources()});const running=await app.command('start');await until(async()=>{const r=await app.command('reports',{operation:'get',id:running.id});return r.state==='running'&&r;},'durable running observation');
 const beforeLoss=await tree(app.child.pid),reporter=beforeLoss.processes.find(p=>p.name==='mirrorload-node'&&p.parentId===app.child.pid);assert.ok(reporter);
 await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-kill-adapter.ps1'),'-ProcessId',String(reporter.id),'-StartedAt',String(reporter.startedAt),'-InstallRoot',install],{windowsHide:true,timeout:10000});
 const warning=await until(async()=>{const r=await app.command('reports',{operation:'status'});return r.error&&r.error;},'explicit adapter-loss warning');const stopBegan=performance.now();await app.command('stop');const lossStopMs=performance.now()-stopBegan;assert.ok(lossStopMs<3000);
 const readStored=await execute(path.join(install,'mirrorload-node.exe'),['--input-type=module','-e',`import{DatabaseSync}from'node:sqlite';const db=new DatabaseSync(process.argv[1],{readOnly:true});console.log(db.prepare('SELECT document FROM runs WHERE id=?').get(process.argv[2]).document);db.close();`,path.join(storage,'reports/reports.sqlite'),running.id],{windowsHide:true,env:{...env,NODE_OPTIONS:''},cwd:install,timeout:10000});const prior=JSON.parse(readStored.stdout);
 const crashTree=await tree(app.child.pid);await app.crash();await exited(crashTree);app=await launch();assert.ok(app.init.recovered>=1);const interrupted=await app.command('reports',{operation:'get',id:running.id});assert.equal(interrupted.state,'interrupted');assert.equal(interrupted.endedAt,null);assert.deepEqual(interrupted.metrics,prior.metrics);assert.deepEqual(interrupted.samples,prior.samples);results.push({adapterLoss:warning,lossStopMs,recovery:'interrupted',endedAt:null,metricsUnchanged:true,samplesUnchanged:true});
 const lastTree=await tree(app.child.pid);await app.close();await exited(lastTree);app=null;
 if(strictStop)for(const normal of results.filter(r=>r.mode==='mirror'||r.mode==='guided')){
  assert.equal(normal.state,'stopped',normal.mode+' normal Stop did not finish gracefully');
  assert.equal(normal.report,'cancelled',normal.mode+' normal Stop must persist cancellation');
 }
 const scope=process.argv.includes('--guided-only')?'independent-guided-recovery':'full';await writeFile(path.join(artifact,'result.json'),JSON.stringify({status:'passed',scope,install,channel,shutdownMs,results,exportSamples},null,2));console.log(JSON.stringify({status:'passed',scope,artifact,results}));
}catch(error){await writeFile(path.join(artifact,'failure.json'),JSON.stringify({error:String(error),helper:{code:error.code,killed:error.killed,stdout:error.stdout,stderr:error.stderr},results,exportSamples},null,2));throw error;}finally{if(app)await app.close().catch(()=>app.child.kill());if(canary)canary.kill();}
