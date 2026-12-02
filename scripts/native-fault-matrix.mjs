import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {ReportStore} from '../engines/browser/report-store.ts';
import {unvalidated} from '../engines/browser/workflow.ts';
const directory=path.resolve('artifacts/native-faults',String(Date.now()));await mkdir(directory,{recursive:true});
process.env.MIRRORLOAD_NATIVE_ARTIFACTS=path.relative(process.cwd(),directory);
const {launch,until}=await import('./native-driver.mjs');
const execute=promisify(execFile);
const ps=(script,args)=>execute('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.resolve('scripts',path.basename(script)),...args],{windowsHide:true,timeout:30000});
const results=[];
for(const scenario of (process.argv[2]?process.argv[2].split(','):['fresh','populated','interrupted','unavailable-storage','locked-storage','reporter-exit','browser-exit','headroom-denial','shutdown-initializing','host-termination','cancel-startup'])){
 const profile=path.join(directory,scenario);await mkdir(profile,{recursive:true});let app,lock;let observed,sampleIndex=0;
 const result={scenario,at:new Date().toISOString(),status:'failed'};
 const command=(operation,payload={})=>app.evaluate(`window.__TAURI_INTERNALS__.invoke('test_command',${JSON.stringify({operation,payload})})`);
 const init=()=>command('reports',{operation:'init'});
 const snapshot=async()=>{observed=path.join(profile,`owned-${++sampleIndex}.json`);const sample=await ps('scripts/sample-process-tree.ps1',['-RootProcessId',String(app.child.pid)]);await writeFile(observed,sample.stdout);};
 try{
  if(scenario==='unavailable-storage')await writeFile(path.join(profile,'reports'),'intentional test obstruction');
  if(scenario==='locked-storage')lock=new ReportStore(path.join(profile,'reports'));
  const extraEnv={};
  if(['reporter-exit','browser-exit','shutdown-initializing'].includes(scenario)){
   const preload=path.join(profile,'fault.cjs');
   const target=scenario==='browser-exit'?'worker.ts':'report-worker.ts';
   await writeFile(preload,`if(require('node:path').basename(process.argv[1]||'')===${JSON.stringify(target)}){${scenario==='shutdown-initializing'?"require('node:fs').writeFileSync("+JSON.stringify(path.join(profile,'entered'))+",'yes');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);":'process.exit(23);'}}`);
   extraEnv.NODE_OPTIONS='--require '+JSON.stringify(preload);
  }
  app=await launch({profileDirectory:profile,webviewDirectory:path.join(profile,'webview'),artifactDirectory:path.join(profile,'initial-launch'),extraEnv,startupTimeout:60000});
  if(['unavailable-storage','locked-storage','reporter-exit'].includes(scenario)){
   await until(async()=>{try{await init();return false;}catch(e){return /initialization failed/.test(String(e));}},'explicit reporting initialization failure',35000);
   const began=performance.now();await command('stop').catch(()=>{});result.stopMs=performance.now()-began;
   if(scenario==='locked-storage'){
    await snapshot();await app.close();app=null;await ps('check-owned-exits.ps1',['-SnapshotPath',observed]);lock.close();lock=null;
    app=await launch({profileDirectory:profile,webviewDirectory:path.join(profile,'webview'),artifactDirectory:path.join(profile,'restart'),startupTimeout:60000});await until(async()=>(await init()).ready,'storage available after lock release and restart');result.recoveredAfterRestart=true;
   }
  }else if(scenario==='shutdown-initializing'){
   await init();await until(async()=>{const {access}=await import('node:fs/promises');try{await access(path.join(profile,'entered'));return true;}catch{return false;}},'injected initialization entered');
  }else{
   await until(async()=>(await init()).ready,'report readiness',35000);
   const settings=await app.evaluate("window.__TAURI_INTERNALS__.invoke('load_settings')");settings.profile='custom';settings.budgets.custom={cpuPercent:60,memoryPercent:30,reserveMiB:scenario==='headroom-denial'?65536:512};
   await app.evaluate(`window.__TAURI_INTERNALS__.invoke('save_settings',{settings:${JSON.stringify(settings)}})`);
   const proof=await command('fixture');
   const config={target:proof.scope.origin+'/a',mode:'independent',users:1,durationSeconds:30,paceMinMs:100,paceMaxMs:150,timeoutMs:1000,maxRps:5,maxNavigations:scenario==='interrupted'?1000:2,navigation:'start',profile:'custom'};
   if(scenario==='headroom-denial'){await assert.rejects(command('create',config),/budget|memory|resource|reserve|capacity/i);assert.equal((await command('fixture-stats')).requests,0);}
   else if(scenario==='browser-exit'){
    await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:1000,maxRps:5,policy:'barrier',profile:'custom',channel:'msedge'});
    const state=await until(async()=>{const s=await command('browser-status');return s.cleanup==='complete'&&s;},'browser early exit');assert.match(state.error,/exit code 23/);assert.equal((await command('fixture-stats')).requests,0);
   }else if(['coordinator-browser-crash','host-browser-crash'].includes(scenario)){
    await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:5000,maxRps:5,policy:'barrier',profile:'custom',channel:'msedge'});
    const state=await until(async()=>{const s=await command('browser-status');return ['running','failed'].includes(s.state)&&s;},'browser ready before parent crash',60000);assert.equal(state.state,'running',state.error);
   }else if(scenario==='cancel-startup'){
    await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:1000,maxRps:5,policy:'barrier',profile:'custom',channel:'msedge'});
    await snapshot();const began=performance.now();await command('browser-stop');result.stopMs=performance.now()-began;
    const stopped=await command('browser-status');assert.equal(stopped.contexts,0);assert.equal(stopped.cleanup,'complete');
   }else if(scenario==='populated'||scenario==='interrupted'){
    await command('create',config);const running=await command('start');
    if(scenario==='populated'){
     await until(async()=>(await command('status',{offset:0})).state==='completed','HTTP completion');
     const w={schemaVersion:1,id:randomUUID(),name:'Fault matrix workflow',description:'',origin:proof.scope.origin,paths:['/mirror'],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:1,actions:[{id:randomUUID(),type:'navigate',page:'/mirror',expectedPath:'/mirror',timeoutMs:1000}],variables:[],validation:unvalidated()};
     await command('workflow-storage',{operation:'save',workflow:w});
    }
    await until(async()=>{const r=await command('reports',{operation:'get',id:running.id});return r.state===(scenario==='interrupted'?'running':'completed');},'durable report');
    await snapshot();
    if(scenario==='interrupted')await ps('terminate-owned-test-process.ps1',['-SnapshotPath',observed,'-Role','coordinator']);
    await app.close({expectCoordinatorShutdown:scenario!=='interrupted'});app=null;
    await ps('check-owned-exits.ps1',['-SnapshotPath',observed]);
    app=await launch({profileDirectory:profile,webviewDirectory:path.join(profile,'webview'),artifactDirectory:path.join(profile,'restart'),startupTimeout:60000});await until(async()=>(await init()).ready,'restart recovery');
    const report=await command('reports',{operation:'get',id:running.id});assert.equal(report.state,scenario==='interrupted'?'interrupted':'completed');
    if(scenario==='populated'){const library=await command('workflow-storage',{operation:'list'});assert.ok(JSON.stringify(library).includes('Fault matrix workflow'));assert.equal(report.metrics.dispatched,2);}
   }
  }
  await snapshot();const closing=performance.now();
  if(scenario==='host-termination'||scenario==='host-browser-crash'){const exited=once(app.child,'exit');app.child.kill();await exited;}
  else if(scenario==='coordinator-browser-crash'){await ps('terminate-owned-test-process.ps1',['-SnapshotPath',observed,'-Role','coordinator']);await app.close({expectCoordinatorShutdown:false});}
  else await app.close();
  app=null;result.shutdownMs=performance.now()-closing;
  await ps('check-owned-exits.ps1',['-SnapshotPath',observed]);result.observedTreeExited=true;result.status='passed';
 }catch(error){result.stage=String(error);result.cleanupOutput=error.stdout??null;}
 finally{if(app)await app.close().catch(()=>app.child.kill());lock?.close();results.push(result);await writeFile(path.join(directory,'result.json'),JSON.stringify({results,limits:['debug native execution','headroom denial uses a real oversized reserve, not host memory exhaustion','observed process identities only']},null,2));console.log(JSON.stringify(result));}
}
if(results.some(r=>r.status!=='passed'))process.exitCode=1;
