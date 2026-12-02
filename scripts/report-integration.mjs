import { DatabaseSync } from 'node:sqlite';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const directory=path.join(root,'artifacts/report-integration',String(Date.now()));await mkdir(directory,{recursive:true});
const binary=path.join(root,'apps/desktop/src-tauri/binaries/mirrorload-coordinator-dev'+(process.platform==='win32'?'.exe':''));
const resources=()=>{const r={cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:55,memoryPercent:30,reserveMiB:512};if(r.availableMiB<768)throw new Error('Insufficient host reserve for bounded reporting test');return r;};
async function launch(){
 const child=spawn(binary,['--browser-script',path.join(root,'engines/browser/worker.ts')],{windowsHide:true,stdio:['pipe','pipe','pipe']});const exit=once(child,'exit');let logs='';child.stderr.on('data',c=>logs=(logs+c).slice(-4096));
 const boot=await new Promise((resolve,reject)=>{let text='';const timer=setTimeout(()=>reject(new Error('bootstrap timeout')),10000);child.stdout.on('data',c=>{text+=c;if(text.includes('\n')){clearTimeout(timer);resolve(JSON.parse(text.split('\n')[0]));}});child.once('error',reject);});
 const command=async(operation,payload={})=>{const r=await fetch(`http://${boot.address}/v1/${operation}`,{method:'POST',headers:{Authorization:`Bearer ${boot.token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});const v=await r.json();assert.equal(r.status,200,JSON.stringify(v));return v;};
 return {command,child,close:async()=>{child.stdin.end();await exit;assert.equal(child.exitCode,0,logs);},crash:async()=>{child.kill();await exit;}};
}
async function until(f){const end=Date.now()+35000;while(Date.now()<end){const r=await f();if(r)return r;await delay(100);}throw new Error('report observation timed out');}
async function sample(pid){if(process.platform!=='win32')return null;const result=await promisify(execFile)('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/sample-process-tree.ps1'),'-RootProcessId',String(pid)],{windowsHide:true,timeout:30000,maxBuffer:1048576});return JSON.parse(result.stdout);}
function resourceDelta(before,after){if(!before||!after)return null;const cpuSeconds=after.processes.reduce((sum,p)=>{const old=before.processes.find(o=>o.id===p.id&&o.startedAt===p.startedAt);return sum+Math.max(0,p.cpuSeconds-(old?.cpuSeconds??0));},0);return {intervalMs:after.at-before.at,cpuSeconds,normalizedCpuPercent:cpuSeconds*1000/(after.at-before.at)/os.availableParallelism()*100,afterPrivateBytes:after.processes.reduce((n,p)=>n+p.privateBytes,0),afterWorkingSetBytes:after.processes.reduce((n,p)=>n+p.workingSetBytes,0),processes:after.processes.length};}
let app;const trials=[];
try{
 for(const reporting of [false,true,false,true,false,true]){
  app=await launch();if(reporting)await until(async()=>{const r=await app.command('reports',{operation:'init',directory});return r.ready&&r;});
  const proof=await app.command('fixture');const config={target:proof.scope.origin+'/a',mode:'independent',users:5,durationSeconds:15,paceMinMs:100,paceMaxMs:150,timeoutMs:1000,maxRps:20,maxNavigations:20,navigation:'start',profile:'balanced',resources:resources()};
  const beforeResources=await sample(app.child.pid);await app.command('create',config);let snapshot=await app.command('start');const began=performance.now();while(['running','stopping'].includes(snapshot.state))snapshot=await app.command('events',{sequence:snapshot.sequence});const elapsed=performance.now()-began;
  const fixture=await app.command('fixture-stats');assert.equal(snapshot.metrics.total,fixture.requests);
  let report;if(reporting){report=await until(async()=>{const r=await app.command('reports',{operation:'get',id:snapshot.id});return r.state==='completed'?r:null;});assert.equal(report.metrics.operations,fixture.requests);assert.equal(report.metrics.dispatched,snapshot.metrics.total);
   for(const format of ['json','csv','html']){const output=await app.command('reports',{operation:'export',id:snapshot.id,format});await writeFile(path.join(directory,`${snapshot.id}.${format}`),output.content);if(format==='json')assert.equal(JSON.parse(output.content).report.metrics.operations,fixture.requests);}
  }
  const afterResources=await sample(app.child.pid);trials.push({reporting,elapsedMs:elapsed,requests:fixture.requests,rps:snapshot.metrics.rps,reportId:report?.id,resources:resourceDelta(beforeResources,afterResources)});await app.close();app=null;
 }
 app=await launch();await until(async()=>{const r=await app.command('reports',{operation:'init',directory});return r.ready&&r;});const saved=trials.find(t=>t.reportId);assert.equal((await app.command('reports',{operation:'get',id:saved.reportId})).metrics.operations,saved.requests);
 const proof=await app.command('fixture');const config={target:proof.scope.origin+'/a',mode:'independent',users:2,durationSeconds:20,paceMinMs:100,paceMaxMs:150,timeoutMs:1000,maxRps:10,maxNavigations:1000,navigation:'start',profile:'balanced',resources:resources()};
 await app.command('create',config);const running=await app.command('start');await until(async()=>{const r=await app.command('reports',{operation:'get',id:running.id});return r.state==='running';});await app.crash();app=null;
 app=await launch();const recovery=await until(async()=>{const r=await app.command('reports',{operation:'init',directory});return r.ready&&r;});assert.ok(recovery.recovered>=1);const interrupted=await app.command('reports',{operation:'get',id:running.id});assert.equal(interrupted.state,'interrupted');assert.equal(interrupted.endedAt,null);
 await app.command('reports',{operation:'delete',id:running.id,confirmed:true});
 const faultProof=await app.command('fixture');await app.command('create',{...config,target:faultProof.scope.origin+'/a'});
 const faultDB=new DatabaseSync(path.join(directory,'reports.sqlite'),{timeout:1000});
 try{
  faultDB.exec("CREATE TRIGGER injected_failure BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT,'controlled write failure'); END;");
  await app.command('start');await until(async()=>(await app.command('reports',{operation:'status'})).error.includes('could not be saved'));
  const began=performance.now();await app.command('stop');const stopMs=performance.now()-began;assert.ok(stopMs<2000,'report failure delayed Stop');
  const stopped=await app.command('fixture-stats');await delay(400);assert.equal((await app.command('fixture-stats')).requests,stopped.requests);
  await writeFile(path.join(directory,'write-failure.json'),JSON.stringify({simulatedTransactionFailure:true,explicitError:true,stopMs,requests:stopped.requests},null,2));
 }finally{faultDB.exec('DROP TRIGGER IF EXISTS injected_failure');faultDB.close();}
 await app.close();app=null;
 await writeFile(path.join(directory,'result.json'),JSON.stringify({status:'passed',trials,recovery,checks:['real HTTP fixture counter reconciliation','three alternating bounded overhead trials','JSON CSV HTML generation','restart persistence','coordinator crash interruption recovery','confirmed deletion'],testedAt:new Date().toISOString()},null,2));console.log(JSON.stringify({directory,trials,recovery}));
}finally{if(app)await app.close();}
