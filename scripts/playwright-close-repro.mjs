// Standalone fixture: no Tauri, coordinator API, target server or traffic.
// Run through --supervise-browser-worker for bounded Windows job containment.
import childProcess from 'node:child_process';
import {mkdirSync,appendFileSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
const run=randomUUID(), started=performance.now();
const directory=path.resolve('artifacts/playwright-close',Date.now()+'-'+run);
mkdirSync(directory,{recursive:true});
let count=0;const children=[];
const event=(stage,extra={})=>{if(count++<256)appendFileSync(path.join(directory,'events.jsonl'),JSON.stringify({run,ms:performance.now()-started,stage,...extra})+'\n');};
const spawn=childProcess.spawn;
childProcess.spawn=function(...args){const child=spawn.apply(this,args);children.push(child);event('process-created',{pid:child.pid});child.once('exit',(code,signal)=>event('process-exit',{pid:child.pid,code,signal}));child.once('close',()=>event('process-stdio-closed',{pid:child.pid}));return child;};
const scenario=process.env.MIRRORLOAD_CLOSE_CASE??'empty';
if(!['empty','page','contexts','ordered','crash','disconnect'].includes(scenario))throw new Error('Unknown fixture case');
const timeout=setTimeout(()=>{event('overall-timeout');process.exit(2);},45000);
let phase='launch';
try{
 const {chromium}=await import('playwright-core');
 const browser=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true,timeout:15000});
 event('browser-ready',{version:browser.version(),node:process.version,scenario});
 phase='fixture';
 browser.on('disconnected',()=>event('protocol-disconnected'));
 if(scenario!=='empty'){
  const context=await browser.newContext();const page=await context.newPage();
  await page.setContent('<input aria-label="Fixture">');
  if(scenario==='contexts'){const second=await browser.newContext();await second.newPage();}
  if(scenario==='ordered')for(const value of ['first','second','third'])await page.getByLabel('Fixture').fill(value);
 }
 if(scenario==='crash'){const exit=once(children[0],'exit');event('owned-browser-kill');children[0].kill();await exit;}
 if(scenario==='disconnect'){event('owned-transport-disruption');children[0].stdio[3]?.destroy();children[0].stdio[4]?.destroy();}
 event('browser-close-invoked');
 phase='close';
 let timer;
 const result=await Promise.race([browser.close().then(()=> 'settled',()=> 'rejected'),new Promise(resolve=>{timer=setTimeout(()=>resolve('timeout'),4000);})]);
 clearTimeout(timer);event('browser-close-'+result);
 writeFileSync(path.join(directory,'result.json'),JSON.stringify({run,scenario,result,processExitObserved:children.every(c=>c.exitCode!==null||c.signalCode!==null)}));
 console.log(JSON.stringify({run,scenario,result,artifact:path.relative(process.cwd(),directory)}));
 if(result!=='settled')process.exit(2);
}catch(error){const kind=error?.name==='TimeoutError'?'timeout':'operation-failed';event('fixture-failed',{phase,kind});writeFileSync(path.join(directory,'result.json'),JSON.stringify({run,scenario,result:'failed',phase,kind}));process.exitCode=1;}
finally{clearTimeout(timeout);}
