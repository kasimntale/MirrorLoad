import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import {binary} from './coordinator.mjs';

if(process.platform!=='win32') throw new Error('This measurement adapter requires Windows; other platforms remain unverified.');
const mode=process.argv[2]??'record';
if(!['record','mirror','desktop'].includes(mode)) throw new Error('Use record, mirror, or desktop.');
const workers=Number(process.argv[3]??1);
assert.ok(workers===1||workers===2);
const directory=resolve('artifacts/performance/browser-'+Date.now());
await mkdir(directory,{recursive:true});
const sample=async(pid)=>JSON.parse((await promisify(execFile)('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',resolve('scripts/sample-process-tree.ps1'),'-RootProcessId',String(pid)],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})).stdout);
const results=[];
const resources=()=>({cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:768});
let child,lines,command,app;
try {
 if(mode==='desktop') {
  process.env.MIRRORLOAD_NATIVE_ARTIFACTS=relative(process.cwd(),directory);
  const {launch}=await import('./native-driver.mjs');
  for(let cycle=0;cycle<3;cycle++) {
   const began=performance.now();app=await launch();const startupMs=performance.now()-began;
   const samples=[];const idleUntil=performance.now()+60000;while(performance.now()<idleUntil){samples.push(await sample(app.child.pid));await delay(2000);}
   const closing=performance.now();await app.close();app=null;
   results.push({cycle,startupMs,shutdownMs:performance.now()-closing,samples});
   console.log(JSON.stringify({mode,cycle,startupMs}));
  }
 } else {
  child=spawn(binary,['--browser-script',resolve('engines/browser/performance-driver.ts')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
  child.stderr.resume();const exit=once(child,'exit');lines=createInterface({input:child.stdout});
  const [line]=await Promise.race([once(lines,'line'),delay(15000).then(()=>{throw new Error('Coordinator startup timeout');})]);const bootstrap=JSON.parse(line);
  command=async(operation,payload={})=>{const response=await fetch(`http://${bootstrap.address}/v1/${operation}`,{method:'POST',headers:{Authorization:'Bearer '+bootstrap.token,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});const value=await response.json();assert.equal(response.status,200,JSON.stringify(value));return value;};
  const proof=await command('fixture');
  for(let cycle=0;cycle<3;cycle++) {
   const measured=resources();
   if(measured.availableMiB<measured.reserveMiB+512+workers*256) {results.push({cycle,skipped:'insufficient measured memory',resources:measured});break;}
   const idle=await sample(child.pid);
   const began=performance.now();let state=await command('browser-start',{target:proof.scope.origin+'/mirror',workers,timeoutMs:5000,maxRps:20,policy:'barrier',profile:'custom',channel:'msedge',resources:measured,...mode==='record'?{workflowDirectory:resolve(directory,'workflows'),guided:{kind:'record',ids:[],weights:[],distribution:'single',paceMinMs:100,paceMaxMs:700,durationSeconds:90,repeat:false,idleMs:1000,seed:1}}:{}});
   const deadline=performance.now()+60000;
   while(state.state==='starting'&&performance.now()<deadline)state=await command('browser-events',{sequence:state.sequence});
   assert.equal(state.state,'running',state.error);
   const startupMs=performance.now()-began;
   const samples=[];
   for(let i=0;i<5;i++){samples.push(await sample(child.pid));if(os.freemem()/1048576<measured.reserveMiB)throw new Error('Host reserve breached');await delay(2000);}
   const stopping=performance.now();const stopped=await command('browser-stop');const stopMs=performance.now()-stopping;
   assert.equal(stopped.contexts,0);assert.equal(stopped.cleanup,'complete');
   await delay(1000);const after=await sample(child.pid);
   const idleIds=new Set(idle.processes.map(p=>p.id));
   const survivors=after.processes.filter(p=>!idleIds.has(p.id));
   const timings=JSON.parse(await readFile(resolve(`artifacts/performance/context-timings-${state.pid}.json`),'utf8'));
   results.push({cycle,resources:measured,startupMs,engineStartupMs:state.startupMs,contexts:state.contexts,browserVersion:state.browserVersion,stopMs,idle,samples,after,timings});
   assert.deepEqual(survivors,[],'new browser processes survived Stop');
   console.log(JSON.stringify({mode,cycle,startupMs,contexts:state.contexts,stopMs,cleanup:'complete'}));
  }
  child.stdin.end();await exit;
 }
} catch(error) {results.push({error:String(error),stderr:error.stderr});process.exitCode=1;}
finally {
 if(app)await app.close().catch(()=>{});
 if(child&&child.exitCode===null){await command?.('browser-stop').catch(()=>{});child.stdin.end();}
 lines?.close();
 await writeFile(resolve(directory,'result.json'),JSON.stringify({mode,workers,os:os.release(),cpu:os.cpus()[0]?.model,totalMiB:os.totalmem()/1048576,sampling:mode==='desktop'?'60-second idle window, two-second delay plus collection time; CPU counters are cumulative seconds':'five samples, two-second delay plus collection time; CPU counters are cumulative seconds',memory:'private bytes and working set per process; aggregate working set can double-count shared pages',startup:'process-cold first launch with new benchmark storage; later launches warm; no OS cache flush',results},null,2));
 console.log(`Evidence: ${relative(process.cwd(),directory)}`);
}
