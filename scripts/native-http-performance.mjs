import {launch,until} from './native-driver.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
let app;
const users=Number(process.argv[2]??100);
assert.ok(users===100||users===500,'Run 100 first; 500 requires a preceding successful local tier.');
const observations=[];
try {
 app=await launch();
 const settings=await app.evaluate("window.__TAURI_INTERNALS__.invoke('load_settings')");
 settings.profile='custom';settings.budgets.custom.cpuPercent=90;settings.budgets.custom.reserveMiB=768;
 await app.evaluate(`window.__TAURI_INTERNALS__.invoke('save_settings',{settings:${JSON.stringify(settings)}})`);
 await app.evaluate("Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.startsWith('New Test')).click()");
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Use local fixture').click()");
 await until(()=>app.evaluate("document.querySelector('input[name=target]')?.value.startsWith('http://127.0.0.1:')"),'fixture');
 await app.evaluate("(()=>{const form=document.querySelector('input[name=target]').closest('form');for(const [name,value] of Object.entries({users:100,durationSeconds:90,paceMinMs:250,paceMaxMs:500,maxRps:100,maxNavigations:10000})){const input=form.querySelector('[name='+name+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}const target=form.querySelector('[name=target]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(target,target.value+'a');target.dispatchEvent(new Event('input',{bubbles:true}));for(const select of form.querySelectorAll('select')){if(Array.from(select.options).some(o=>o.value==='custom')){Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'custom');select.dispatchEvent(new Event('change',{bubbles:true}));}if(Array.from(select.options).some(o=>o.value==='start')){Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(select,'start');select.dispatchEvent(new Event('change',{bubbles:true}));}}})()");
 if(users!==100)await app.evaluate(`(()=>{const input=document.querySelector('input[name=users]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${users});input.dispatchEvent(new Event('input',{bubbles:true}));})()`);
 await delay(200);
 await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Start test').click()");
 const status=()=>app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'status',payload:{offset:0}})");
 await until(async()=>{const s=await status().catch(()=>null);if(s?.state==='cancelled')throw new Error(s.resourceWarning);return s?.active===users&&s.resources;},`${users} native sessions with measured resource feedback`,45000);
 for(let i=0;i<15;i++) {
  const began=performance.now();
  const visible=await app.evaluate("({state:document.querySelector('[data-testid=run-state]')?.textContent,stop:Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Stop test'&&!b.disabled),telemetry:document.body.innerText.includes('Application process tree:')})");
  const uiRoundtripMs=performance.now()-began;
  const measured=await status();assert.equal(measured.active,users);assert.ok(visible.stop&&visible.telemetry);assert.equal(visible.state,'running');
  observations.push({uiRoundtripMs,active:measured.active,resources:measured.resources});await delay(1000);
 }
 await mkdir('artifacts/performance',{recursive:true});
 await app.evaluate("document.querySelector('[aria-label=\"Execution results\"]').scrollIntoView()");
 await writeFile(`artifacts/performance/native-http-${users}.png`,Buffer.from((await app.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 const stopping=performance.now();await app.evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Stop test').click()");
 const final=await until(async()=>{const s=await status();return s.active===0&&s.state==='cancelled'&&s;},'native Stop');
 const stopMs=performance.now()-stopping;
 const fixture=()=>app.evaluate("window.__TAURI_INTERNALS__.invoke('test_command',{operation:'fixture-stats',payload:{}})");
 const observed=await fixture();await delay(500);assert.equal((await fixture()).requests,observed.requests);
 assert.equal(final.metrics.total,final.metrics.success+final.metrics.failed+final.metrics.cancelled);
 assert.ok(final.metrics.total-observed.requests<=final.metrics.cancelled);assert.equal(final.metrics.failed,0);
 assert.ok(stopMs<5000);assert.ok(observations.every(s=>s.uiRoundtripMs<1000));
 await mkdir('artifacts/performance',{recursive:true});
 await writeFile(`artifacts/performance/native-http-${users}.json`,JSON.stringify({status:'passed',observations,stopMs,final,fixture:observed},null,2));
 console.log(JSON.stringify({status:'passed',users,requests:observed.requests,stopMs,peakUiRoundtripMs:Math.max(...observations.map(s=>s.uiRoundtripMs))}));
} finally {if(app)await app.close();}
