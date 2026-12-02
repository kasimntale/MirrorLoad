// Real-browser failure injection, selected only by the local test harness.
import { createInterface } from 'node:readline';
import { mkdir, writeFile } from 'node:fs/promises';
import { writeFileSync,appendFileSync,existsSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { MirrorEngine } from './engine.ts';
import { startSchema } from './contracts.ts';
const input=createInterface({input:process.stdin});
const options=startSchema.parse(JSON.parse(await new Promise<string>(resolve=>input.once('line',resolve))));
process.env['MIRRORLOAD_DIAGNOSTIC_RUN_ID']=options.id;
const scenario=process.env['MIRRORLOAD_LIFECYCLE_SCENARIO'];
const directory=process.env['MIRRORLOAD_LIFECYCLE_DIRECTORY']!;
const file=(name:string)=>path.join(directory,name);
let eventCount=0;
const event=(event:string,identity=process.pid)=>{if(eventCount++<512)appendFileSync(file('driver-events.jsonl'),JSON.stringify({run:options.id,elapsedMs:performance.now(),event,identity})+'\n');};
if(!['startup','crash','order','queue','ingress','normal','navigation','dom','slow-close','cancel','worker-exit','lost-ack'].includes(scenario??''))throw new Error('Unknown lifecycle scenario');
if(scenario==='startup')options.config.target=options.scope.origin+'/slow';
if(scenario==='ingress')options.config.policy='barrier';
const engine=new MirrorEngine(options,s=>{writeFileSync(file('state.json'),JSON.stringify({id:options.id,at:Date.now(),state:s.state,cleanup:s.cleanup,contexts:s.contexts}));if(!(scenario==='lost-ack'&&s.cleanup==='complete'))process.stdout.write(JSON.stringify(s)+'\n');},e=>appendFileSync(file('engine-events.jsonl'),JSON.stringify(e)+'\n'));
input.on('close',()=>{event('ipc-input-closed');void engine.stop();});
process.on('exit',code=>writeFileSync(file('exit.json'),JSON.stringify({id:options.id,code,state:engine.snapshot.state,cleanup:engine.snapshot.cleanup})));
const wait=async(check:()=>boolean)=>{const deadline=Date.now()+15000;while(!check()){if(Date.now()>deadline)throw new Error('Lifecycle condition timeout');await delay(50);}};
try{
 await engine.start();
 if(scenario==='startup'){assert.equal(engine.snapshot.state,'failed');assert.equal(engine.snapshot.cleanup,'complete');}
 else {
  assert.equal(engine.snapshot.state,'running');
  for(const browser of new Set([engine.master!.context().browser()!,...engine.workerPages().map(p=>p.context().browser()!)])){
   const session=await browser.newBrowserCDPSession();event('cdp-session-created');const info=await session.send('SystemInfo.getProcessInfo');const root=info.processInfo.find(p=>p.type==='browser');if(root)event('browser-root-identity',root.id);await session.detach();event('cdp-session-detached');
  }
  event('ready-for-process-sample');await wait(()=>existsSync(file('release')));event('sample-acknowledged');
  if(scenario==='slow-close'){const browser=engine.master!.context().browser()!;browser.close=()=>new Promise<void>(()=>{});event('close-hang-injected');}
  if(scenario==='worker-exit'){event('worker-exit-injected');process.exit(23);}
  if(scenario==='cancel'){await wait(()=>engine.snapshot.cleanup==='complete');}
  if(scenario==='navigation'){const pending=engine.master!.goto(options.scope.origin+'/slow').catch(()=>{});await delay(100);await engine.stop();await pending;}
  if(scenario==='dom'){const pending=engine.workerPages()[0]!.locator('#intentionally-missing').fill('fixture').catch(()=>{});await delay(100);await engine.stop();await pending;}
  if(scenario==='crash'){
   const session=await engine.workerPages()[0]!.context().browser()!.newBrowserCDPSession();
   const info=await session.send('SystemInfo.getProcessInfo');const root=info.processInfo.find(p=>p.type==='browser');
   assert.ok(root&&Number.isSafeInteger(root.id)&&root.id>0&&root.id!==process.pid);
   // Abruptly terminate only the root identified by this owned browser's CDP
   // connection. This avoids relying on an experimental Browser.crash RPC.
   process.kill(root.id,'SIGKILL');await wait(()=>engine.snapshot.state==='failed'&&engine.snapshot.cleanup==='complete');
  }else if(scenario==='order'){
   for(const [i,value] of ['first','second','third'].entries()){await engine.master!.locator('#public-value').fill(value);await engine.master!.evaluate(()=>dispatchEvent(new Event('__mirrorloadFlush')));await wait(()=>engine.snapshot.observed===i+1);}
   await wait(()=>engine.snapshot.completed===3);assert.equal(await engine.workerPages()[0]!.locator('#public-value').inputValue(),'third');assert.equal(engine.snapshot.workers[0]!.lastSequence,3);assert.equal(engine.snapshot.failed,0);
  }else if(scenario==='queue'||scenario==='ingress'){
   await engine.workerPages()[0]!.locator('#public-value').evaluate(e=>e.remove());
   const count=scenario==='ingress'?40:20;
   await engine.master!.evaluate(count=>{const send=(window as unknown as {__mirrorloadCapture:(v:unknown)=>Promise<void>}).__mirrorloadCapture;(document.querySelector('#public-value') as HTMLInputElement).value='queue-test';for(let i=0;i<count;i++)void send({type:'fill',page:location.href,target:{kind:'id',value:'public-value'},value:'queue-test'}).catch(()=>{});},count).catch(()=>{});
   if(scenario==='ingress')await wait(()=>engine.snapshot.state==='failed'&&/Master action queue|Capture validation queue/.test(engine.snapshot.error));
   else await wait(()=>engine.snapshot.actions.some(a=>a.error==='Worker queue limit reached'));
  }
 }
 await engine.stop();assert.equal(engine.snapshot.contexts,0);assert.equal(engine.snapshot.cleanup,'complete');
 await writeFile(file('result.json'),JSON.stringify({status:'passed',id:options.id,scenario,state:engine.snapshot.state,cleanup:engine.snapshot.cleanup},null,2));
 if(scenario==='lost-ack'){event('ack-withheld');await new Promise(()=>{setInterval(()=>{},1000);});}
}catch{event('assertion-or-operation-failed');await engine.stop();await writeFile(file('result.json'),JSON.stringify({status:'failed',id:options.id,stage:'driver-assertion-or-operation'}));}
finally{input.close();process.stdin.destroy();}
