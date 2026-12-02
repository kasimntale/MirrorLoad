import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
const artifacts=path.resolve('artifacts/native-reports',String(Date.now()));
process.env.MIRRORLOAD_NATIVE_ARTIFACTS=path.relative(process.cwd(),artifacts);
const {launch,until}=await import('./native-driver.mjs');
let app;const evidence={};
const invoke=(name,args={})=>app.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(name)},${JSON.stringify(args)})`);
const command=(operation,payload={})=>invoke('test_command',{operation,payload});
const reports=(operation,args={})=>command('reports',{operation,...args});
const nav=name=>app.evaluate(`Array.from(document.querySelectorAll('nav button')).find(b=>b.textContent.startsWith(${JSON.stringify(name)})).click()`);
const click=async name=>{await until(()=>app.evaluate(`Array.from(document.querySelectorAll('button')).some(b=>b.textContent===${JSON.stringify(name)}&&!b.matches(':disabled'))`),'enabled '+name);await app.evaluate(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(name)}&&!b.matches(':disabled')).click()`);};
try{
 app=await launch();await until(async()=>(await reports('init')).ready,'report recovery readiness');const settings=await invoke('load_settings');settings.profile='custom';settings.budgets.custom={cpuPercent:60,memoryPercent:30,reserveMiB:512};await invoke('save_settings',{settings});
 const proof=await command('fixture');const config={target:proof.scope.origin+'/a',mode:'independent',users:2,durationSeconds:20,paceMinMs:100,paceMaxMs:150,timeoutMs:1000,maxRps:10,maxNavigations:30,navigation:'start',profile:'custom'};
 const results=[];
 for(let trial=0;trial<2;trial++){
  const before=await command('fixture-stats');await command('create',config);let s=await command('start');
  await nav('Reports');await until(()=>app.evaluate("document.body.innerText.includes('Open report')"),'history during execution');
  if(trial===0){await click('Open report');await until(()=>app.evaluate("document.querySelector('article')?.innerText.includes('Report · running') && document.querySelectorAll('.report-chart circle').length>0"),'real live chart');await writeFile(path.join(artifacts,'live-report.png'),Buffer.from((await app.send('Page.captureScreenshot',{format:'png'})).data,'base64'));}
  await until(async()=>{s=await command('status',{offset:0});return s.state==='completed';},'native HTTP completion');
  const after=await command('fixture-stats');assert.equal(s.metrics.total,after.requests-before.requests);
  const r=await until(async()=>{const r=await reports('get',{id:s.id});return r.state==='completed'&&r;},'saved final report');assert.equal(r.metrics.dispatched,s.metrics.total);results.push(r);
 }
 await click('Refresh history');await until(()=>app.evaluate("document.querySelectorAll('.reports tbody tr').length>=2"),'history rows');await click('Open report');
 await until(()=>app.evaluate("!!document.querySelector('article[aria-label=\"Test report\"]')"),'report detail');
 await click('Compare');await until(()=>app.evaluate("!!document.querySelector('[aria-label=\"Run comparison\"]')"),'comparison');
 await writeFile(path.join(artifacts,'history-comparison.png'),Buffer.from((await app.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 const mirror=await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:1500,maxRps:10,policy:'barrier',profile:'custom',channel:'msedge'});
 const browserStartup=await until(async()=>{const s=await command('browser-status');evidence.browserStartup=s;return ['running','failed','stopped'].includes(s.state)&&s;},'comparison browser startup',60000);
 assert.equal(browserStartup.state,'running',JSON.stringify(browserStartup));await command('browser-stop');
 await until(async()=>['cancelled','completed','failed'].includes((await reports('get',{id:mirror.id})).state),'saved incompatible run');
 await click('Refresh history');await until(()=>app.evaluate("Array.from(document.querySelectorAll('.reports tbody tr')).some(r=>r.children[1]?.textContent==='mirror'&&r.querySelector('button')?.textContent==='Open report')"),'mirror history row');
 await app.evaluate("Array.from(document.querySelectorAll('.reports tbody tr')).find(r=>r.children[1]?.textContent==='mirror').querySelectorAll('button')[1].click()");
 await until(()=>app.evaluate("document.querySelector('[aria-label=\"Run comparison\"]')?.innerText.includes('mode differs')"),'incompatible comparison warning');
 evidence.incompatibleComparison=true;
 const id=results[1].id;
 for(const format of ['json','csv','html']){
  const destination=path.join(artifacts,`native-export.${format}`);
  await app.evaluate(`window.__exportResult=null;window.__TAURI_INTERNALS__.invoke('export_report',{id:${JSON.stringify(id)},format:${JSON.stringify(format)}}).then(saved=>window.__exportResult={saved}).catch(error=>window.__exportResult={error:String(error)});true`);
  const picker=spawn('powershell.exe',['-NoProfile','-File',path.resolve('scripts/save-report-dialog.ps1'),'-TestParentId',String(app.child.pid),'-Destination',destination],{windowsHide:true,stdio:['ignore','pipe','pipe']});let error='';picker.stderr.on('data',c=>error+=c);const [code]=await once(picker,'exit');assert.equal(code,0,error);
  const outcome=await until(()=>app.evaluate('window.__exportResult'),'native export result');assert.equal(outcome.saved,true,JSON.stringify(outcome));const text=await readFile(destination,'utf8');assert.ok(text.length>100);if(format==='json')assert.deepEqual(JSON.parse(text).report,results[1]);
  if(format==='csv')assert.ok(text.includes(`"operations","${results[1].metrics.operations}"`));if(format==='html')assert.ok(text.includes(`<td>operations</td><td>${results[1].metrics.operations}</td>`));
 }
 await app.close();app=await launch();await until(async()=>(await reports('init')).ready,'report restart readiness');const reopened=await reports('get',{id});assert.deepEqual(reopened,results[1]);evidence.persistedRun=id;
 await nav('Reports');await until(()=>app.evaluate("document.body.innerText.includes('Open report')"),'history after restart');await click('Open report');await click('Delete report');await until(()=>app.evaluate("!!document.querySelector('[role=alertdialog]')"),'delete confirmation');await click('Confirm deletion');await until(()=>app.evaluate("document.body.innerText.includes('History deleted.')"),'deletion persisted');
 const newProof=await command('fixture');await command('create',{...config,target:newProof.scope.origin+'/a',durationSeconds:30,maxNavigations:1000});const interrupted=await command('start');await until(async()=>(await reports('get',{id:interrupted.id})).state==='running','durable pre-crash record');
 const killed=spawnSync('powershell.exe',['-NoProfile','-Command',`Get-CimInstance Win32_Process -Filter "ParentProcessId=${app.child.pid}" | Where-Object { $_.Name -like 'mirrorload-coordinator*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`],{windowsHide:true,encoding:'utf8'});assert.equal(killed.status,0,killed.stderr);await app.close({expectCoordinatorShutdown:false});app=await launch();await until(async()=>(await reports('init')).ready,'report recovery readiness');const recovered=await reports('get',{id:interrupted.id});assert.equal(recovered.state,'interrupted');assert.equal(recovered.endedAt,null);evidence.interruptedRun=interrupted.id;
 await app.close();app=null;await writeFile(path.join(artifacts,'result.json'),JSON.stringify({status:'passed',...evidence,checks:['real native HTTP totals','live history','report details','comparison','native save dialogs JSON CSV HTML','restart values identical','confirmed delete','coordinator crash and native restart recovery'],at:new Date().toISOString()},null,2));console.log(JSON.stringify({status:'passed',artifacts,...evidence}));
}catch(error){await mkdir(artifacts,{recursive:true});await writeFile(path.join(artifacts,'failure.json'),JSON.stringify({error:String(error),...evidence,ui:app?await app.evaluate('document.body.innerText').catch(()=>null):null,logs:app?.logs()},null,2));throw error;}
finally{if(app)await app.close().catch(()=>app.child.kill());}
