import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import { verifyNativeReport } from './verify-native-report.mjs';
import {setTimeout as delay} from 'node:timers/promises';
const artifacts='artifacts/native-browser/'+Date.now();
process.env.MIRRORLOAD_NATIVE_ARTIFACTS=artifacts;
process.env.MIRRORLOAD_BROWSER_ACCEPTANCE='1';
const {launch,until}=await import('./native-driver.mjs');
let app;
let forcedReport;
try{
 app=await launch();
 const settings=await app.evaluate("window.__TAURI_INTERNALS__.invoke('load_settings')");settings.profile='custom';settings.budgets.custom.reserveMiB=512;settings.budgets.custom.cpuPercent=60;
 await app.evaluate(`window.__TAURI_INTERNALS__.invoke('save_settings',{settings:${JSON.stringify(settings)}})`);
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Refresh status').click()");
 await until(()=>app.evaluate("document.body.innerText.includes('Coordinator ready') && !Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Refresh status').disabled"),'refreshed native settings');
 await app.evaluate("Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.startsWith('New Test')).click()");
 await until(()=>app.evaluate("!!document.querySelector('select option[value=master]')"),'mode selection');
 await app.evaluate("(()=>{const s=document.querySelector('select option[value=master]').parentElement;s.value='master';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
 await until(()=>app.evaluate("document.querySelector('h1').textContent==='Master Browser'"),'Master Browser section');
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Use browser fixture').click()");
 await until(()=>app.evaluate("document.querySelector('input[name=browser-target]')?.value.includes('/mirror')"),'browser fixture');
 await app.evaluate("(()=>{const s=Array.from(document.querySelectorAll('label')).find(l=>l.textContent.startsWith('Browser resource profile')).querySelector('select');s.value='custom';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
 const hardware=await app.evaluate("window.__TAURI_INTERNALS__.invoke('hardware_info')");
 const workers=hardware.availableMemory/1048576>1800?2:1;
 await app.evaluate(`(()=>{const i=document.querySelector('input[name=browser-workers]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${workers});i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Start mirroring').click()");
 await until(()=>app.evaluate("document.querySelector('[data-testid=browser-state]')?.textContent==='running'"),'real native browser startup',60000);
 const state=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'browser-status',payload:{}})");
 const resources=await app.evaluate("window.__TAURI_INTERNALS__.invoke('browser_resources')");
 const actions=await until(async()=>{const evidence=JSON.parse(await readFile(artifacts+'/actions.json','utf8'));return evidence.snapshot.id===state.id&&evidence;},'real master and worker actions',90000);
 assert.equal(actions.workers,workers);assert.equal(actions.snapshot.failed,1);assert.ok(actions.snapshot.completed>=9*workers);
 await until(()=>app.evaluate("document.querySelectorAll('tbody tr').length>=3"),'live browser action records');
 await writeFile(artifacts+'/mirroring.png',Buffer.from((await app.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Stop mirroring').click()");
 await until(()=>app.evaluate("['stopped','failed'].includes(document.querySelector('[data-testid=browser-state]')?.textContent)"),'native emergency stop');
 const final=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'browser-status',payload:{}})");assert.equal(final.contexts,0);assert.equal(final.cleanup,'complete');
 if(final.state==='failed')assert.match(final.error,/forced termination/,'A failed graceful shutdown must explicitly report forced cleanup');
 await verifyNativeReport(app,final,'mirror',artifacts);
 const stats=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'fixture-stats',payload:{}})");assert.equal(stats.isolationErrors,0);assert.equal(Object.keys(stats.sessions).length,workers+1);
 await delay(500);assert.equal((await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'fixture-stats',payload:{}})")).requests,stats.requests);
 await until(()=>{try{process.kill(state.pid,0);return false;}catch{return true;}},'owned browser worker root exit');
 await until(()=>actions.processIds.every(pid=>{try{process.kill(pid,0);return false;}catch(error){return error.code==='ESRCH';}}),'owned Chromium processes exit');
 if(process.argv.includes('--reporting')){
  await writeFile(artifacts+'/force-close','local controlled fault');
  await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Start mirroring').click()");
  const second=await until(async()=>{const s=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'browser-status',payload:{}})");return s.id!==state.id&&s.state==='running'&&s;},'second Mirror run ready',60000);
  await until(async()=>JSON.parse(await readFile(artifacts+'/force-close-ready.json','utf8')).id===second.id,'controlled close fault ready',90000);
  const began=performance.now();
  const stopped=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'browser-stop',payload:{}})");
  const stopMs=performance.now()-began;assert.ok(stopMs<7000,'Stop exceeded bounded cleanup plus IPC allowance');
  assert.equal(stopped.state,'failed');assert.equal(stopped.cleanup,'complete');assert.equal(stopped.contexts,0);assert.match(stopped.error,/forced termination/);
  forcedReport=await verifyNativeReport(app,stopped,'mirror',artifacts);assert.equal(forcedReport.state,'failed');
  const persistence=await app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'reports',payload:{operation:'status'}})");
  // A recovered late acknowledgment remains a warning, never a hidden success.
  // Exact durable totals and all exports above are still mandatory.
  assert.ok(!persistence.error||persistence.error.includes('REPORT_TIMEOUT:'),persistence.error);
  await writeFile(artifacts+'/forced-cleanup.json',JSON.stringify({status:'passed',snapshot:stopped,report:forcedReport,stopMs,persistenceWarning:persistence.error},null,2));
 }
 // Close the real application during another browser launch to exercise cancellation.
 await app.evaluate("(()=>{const i=document.querySelector('input[name=browser-workers]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,1);i.dispatchEvent(new Event('input',{bubbles:true}));})()");
 await until(async()=>{const h=await app.evaluate("window.__TAURI_INTERNALS__.invoke('hardware_info')");return h.availableMemory/1048576>1400;},'memory headroom before shutdown scenario');
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Start mirroring').click()");
 await until(()=>app.evaluate("!!document.querySelector('[data-testid=browser-state]')&&['starting','running'].includes(document.querySelector('[data-testid=browser-state]').textContent)"),'second browser launch');
 await app.close();app=null;
 await assert.rejects(fetch(state.url,{signal:AbortSignal.timeout(1000)}));
 await mkdir(artifacts,{recursive:true});await writeFile(artifacts+'/result.json',JSON.stringify({status:'passed',actions,forcedReport,resources,requests:stats.requests,isolationErrors:stats.isolationErrors,stopQuiet:true,shutdownDuringStartup:true},null,2));
 console.log(JSON.stringify({status:'passed',workers,requests:stats.requests,completed:final.completed,expectedFailures:final.failed,resources,cleanup:final.cleanup}));
}catch(error){if(app)await writeFile(artifacts+'/native-failure.json',JSON.stringify({error:String(error),ui:await app.evaluate('document.body.innerText').catch(()=>''),logs:app.logs()},null,2));throw error;}
finally{if(app)await app.close().catch(()=>app.child.kill());}
