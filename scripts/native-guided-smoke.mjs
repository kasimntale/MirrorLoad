import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import { verifyNativeReport } from './verify-native-report.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const artifacts='artifacts/native-guided/'+Date.now();
await mkdir(artifacts,{recursive:true});
process.env.MIRRORLOAD_NATIVE_ARTIFACTS=artifacts;
process.env.MIRRORLOAD_GUIDED_ACCEPTANCE='1';
const {launch,until}=await import('./native-driver.mjs');
let app;let runState;const timings=[];
const click=async text=>{await until(()=>app.evaluate(`(()=>{const b=Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)});return b&&!b.matches(':disabled');})()`),'enabled '+text);await app.evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()===${JSON.stringify(text)}).click()`);};
const input=async(selector,value)=>app.evaluate(`(()=>{const i=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const field=async(label,value)=>app.evaluate(`(()=>{const i=Array.from(document.querySelectorAll('label')).find(l=>l.firstChild.textContent.trim()===${JSON.stringify(label)}).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(value)});i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
const command=(operation,payload={})=>app.evaluate(`window.__TAURI_INTERNALS__.invoke('test_command',{operation:${JSON.stringify(operation)},payload:${JSON.stringify(payload)}})`);
const status=()=>command('browser-status');
const library=()=>command('workflow-storage',{operation:'list'});
async function enter(){await click('New Test›');await until(()=>app.evaluate("!!document.querySelector('select option[value=guided]')"),'guided mode option');await app.evaluate("(()=>{const s=document.querySelector('select option[value=guided]').parentElement;s.value='guided';s.dispatchEvent(new Event('change',{bubbles:true}));})()");await until(()=>app.evaluate("document.querySelector('h1').textContent==='Master Browser'"),'guided workspace');}
async function record(name,path='/mirror'){
 await app.evaluate("(()=>{const s=Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('Browser resource profile')).querySelector('select');s.value='custom';s.dispatchEvent(new Event('change',{bubbles:true}));})()");const proof=await command('fixture');await input('input[name=browser-target]',proof.scope.origin+path);
 // Phase 5 recording uses one context. Keep the same conservative margin as
 // one-worker validation; native admission and live pressure checks still apply.
 await until(async()=>{const h=await app.evaluate("window.__TAURI_INTERNALS__.invoke('hardware_info')");return h.availableMemory/1048576>1450;},'recording memory headroom',90000);
 await click('Open managed recorder');runState=await until(async()=>{const s=await status();if(s.state==='failed')throw new Error(s.error);return s.state==='running'&&s;},'recorder startup',60000);timings.push({operation:'record',startupMs:runState.startupMs});
 await click('Start Recording');await until(async()=>{try{const r=JSON.parse(await readFile('artifacts/guided/recorded.json','utf8'));return r.id===runState.id&&r;}catch{return false;}},'real recorded actions',60000);
 await click('Pause Recording');await until(async()=>(await status()).guided.state==='Paused','paused');await click('Resume Recording');await click('Stop Recording');await until(async()=>(await status()).guided.state==='Recorded','recorded');
 await until(()=>app.evaluate("Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Save Workflow'&&!b.matches(':disabled'))"),'editor enabled after recording');await field('Workflow name',name);await click('Save Workflow');await until(()=>app.evaluate("document.body.innerText.includes('Workflow saved. Validate this revision before execution.')"),'desktop save confirmation');assert.ok((await library()).workflows.some(w=>w.name===name),'saved workflow must exist in SQLite');await until(async()=>(await status()).cleanup==='complete','recorder cleanup');
}
async function validate(){await until(async()=>{const h=await app.evaluate("window.__TAURI_INTERNALS__.invoke('hardware_info')");return h.availableMemory/1048576>1450;},'validation memory headroom',90000);await click('Validate workflow');const result=await until(async()=>{const s=await status();return s.guided?.state==='Validated'&&s.cleanup==='complete'&&s;},'real validation',90000);timings.push({operation:'validate',startupMs:result.startupMs,durationMs:result.guided.workers[0].elapsedMs,actions:result.completed});await click('Refresh workflows');}
try{
 app=await launch();const settings=await app.evaluate("window.__TAURI_INTERNALS__.invoke('load_settings')");settings.profile='custom';settings.budgets.custom.reserveMiB=512;settings.budgets.custom.cpuPercent=60;await app.evaluate(`window.__TAURI_INTERNALS__.invoke('save_settings',{settings:${JSON.stringify(settings)}})`);await click('Refresh status');await enter();await click('Use browser fixture');
 await record('Native Products');let saved=(await library()).workflows.find(w=>w.name==='Native Products');assert.ok(saved);assert.ok(!JSON.stringify(saved).includes('NEVER_PERSIST_THIS'));
 await app.close();app=await launch();await enter();await until(()=>app.evaluate("document.body.innerText.includes('Edit Native Products')"),'workflow survived native restart');assert.equal((await library()).workflows.find(w=>w.id===saved.id).name,'Native Products');
 await click('Use browser fixture');await click('Edit Native Products');await click('Use currently authorized origin and require revalidation');await click('Save Workflow');await validate();
 await record('Native Categories','/mirror/categories');await validate();
 let h=await app.evaluate("window.__TAURI_INTERNALS__.invoke('hardware_info')");const workers=h.availableMemory/1048576>2200?2:1;await input('input[name=browser-workers]',workers);
 for(const name of ['Native Products','Native Categories']){
  const selector=`Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith(${JSON.stringify(name)}+' ')).querySelector('input')`;
  await until(()=>app.evaluate(`!${selector}.matches(':disabled')`),'workflow selection enabled');
  await app.evaluate(`${selector}.click()`);await until(()=>app.evaluate(`${selector}.checked`),'workflow selected '+name);
 }
 await app.evaluate("(()=>{const s=Array.from(document.querySelectorAll('select')).find(s=>Array.from(s.options).some(o=>o.value==='equal'));s.value='equal';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await field('Minimum action delay (ms)',100);await field('Maximum action delay (ms)',1500);
 await click('Start independent execution');const executed=await until(async()=>{const s=await status();if(s.guided?.workers.some(w=>w.state==='Failed'))throw new Error(JSON.stringify(s));return s.state==='running'&&s.guided?.state==='Executing'&&s.guided.workers.length===workers&&s.guided.workers.every(w=>w.completedWorkflows===1)&&s;},'actual independent workflows',90000);
 const resources=await app.evaluate("window.__TAURI_INTERNALS__.invoke('browser_resources')");const observations=JSON.parse(await readFile('artifacts/guided/observations.json','utf8'));assert.equal(observations.id,executed.id);
 const final=Array.from({length:workers},(_,i)=>observations.records.filter(r=>r.worker===i).at(-1));for(const r of final){assert.equal(r.dom.result,'1');assert.equal(r.dom.selection,'two');assert.equal(r.dom.checked,true);assert.ok(r.dom.delayed);}
 for(const key of ['local','session'])assert.equal(new Set(final.map(r=>r.dom[key])).size,workers);assert.equal(new Set(final.map(r=>r.cookies.find(c=>c.name==='fixture-session').value)).size,workers);
 await writeFile(artifacts+'/execution.png',Buffer.from((await app.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await click('Emergency Stop');await until(async()=>(await status()).cleanup==='complete','stop cleanup');const terminal=await status();assert.equal(terminal.contexts,0);
 await verifyNativeReport(app,terminal,'guided',artifacts);
 const stats=await command('fixture-stats');assert.equal(stats.isolationErrors,0);await delay(500);assert.equal((await command('fixture-stats')).requests,stats.requests);await until(()=>{try{process.kill(executed.pid,0);return false;}catch{return true;}},'owned browser worker root exit');
 assert.ok(observations.processIds.length>0);await until(()=>observations.processIds.every(pid=>{try{process.kill(pid,0);return false;}catch(e){return e.code==='ESRCH';}}),'owned Chromium process exit');
 const logs=app.logs();await app.close();app=null;
 await mkdir(artifacts,{recursive:true});const result={status:'passed',workers,restartPersistence:true,timings,executed,terminal,resources,stats,observations,logs};await writeFile(artifacts+'/result.json',JSON.stringify(result,null,2));console.log(JSON.stringify({status:'passed',artifacts,workers,completedActions:executed.completed,failedActions:executed.failed,requests:stats.requests,resources,timings}));
}catch(e){if(app)await writeFile(artifacts+'/failure.json',JSON.stringify({error:String(e),ui:await app.evaluate('document.body.innerText').catch(()=>''),controls:await app.evaluate("Array.from(document.querySelectorAll('input,select,button')).map(e=>({label:e.textContent||e.name,value:e.value,checked:e.checked,disabled:e.matches(':disabled')}))").catch(()=>[]),state:await status().catch(()=>null),logs:app.logs()},null,2));throw e;}
finally{if(app)await app.close().catch(()=>app.child.kill());}
