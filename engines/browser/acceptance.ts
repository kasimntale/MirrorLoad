import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { MirrorEngine } from './engine.ts';


export async function exercise(engine:MirrorEngine){
const checks:string[]=[];
async function until(check:()=>Promise<boolean>|boolean,label:string){const end=Date.now()+20000;while(Date.now()<end){try{if(await check()){checks.push(label);return;}}catch(error){if(!(error instanceof Error)||!/Execution context was destroyed|Cannot find context with specified id/.test(error.message))throw error;}await delay(100);}throw new Error(label);}
assert.equal(engine.snapshot.state,'running');
 const master=engine.master!,workers=engine.workerPages(); master.setDefaultTimeout(15000);
 assert.equal(workers.length,engine.options.config.workers);
 const pages=[master,...workers];
 const states=await Promise.all(pages.map(async p=>({cookies:await p.context().cookies(),storage:await p.evaluate(()=>({local:localStorage.getItem('session'),session:sessionStorage.getItem('session')}))})));
 assert.ok(states.every(s=>s.storage.local&&s.storage.session&&s.cookies.some(c=>c.name==='fixture-session'&&c.value)));
 for(const kind of ['local','session'] as const)assert.equal(new Set(states.map(s=>s.storage[kind])).size,pages.length);
 assert.equal(new Set(states.map(s=>s.cookies.find(c=>c.name==='fixture-session')?.value)).size,pages.length);
 checks.push('cookies, localStorage and sessionStorage isolated');
 const denied=engine.snapshot.blockedRequests;
 await master.evaluate(async()=>{
  const frame=document.createElement('iframe');frame.src='/mirror/observe';document.body.append(frame);
  window.open('/mirror/observe','blocked-popup');
  await Promise.allSettled([fetch('/not-authorized'),fetch('/mirror/observe',{method:'POST'})]);
 });
 await until(()=>engine.snapshot.blockedRequests>denied,'outbound scope and non-GET denial');
 await until(()=>master.context().pages().length===1,'popup closed');
 await master.locator('#next').click();await until(()=>Promise.all(workers.map(p=>p.url().endsWith('/mirror/next'))).then(v=>v.every(Boolean)),'link navigation');
 await master.locator('#public-value').fill('public-test');await until(()=>Promise.all(workers.map(p=>p.locator('#public-value').inputValue())).then(v=>v.every(s=>s==='public-test')),'text input');
 await master.locator('#check').check();await until(()=>Promise.all(workers.map(p=>p.locator('#check').isChecked())).then(v=>v.every(Boolean)),'checkbox');
 await master.locator('#radio-b').check();await until(()=>Promise.all(workers.map(p=>p.locator('#radio-b').isChecked())).then(v=>v.every(Boolean)),'radio');
 await master.locator('#selection').focus();await master.keyboard.press('ArrowDown');await master.keyboard.press('Tab');
 await until(()=>Promise.all(workers.map(p=>p.locator('#selection').inputValue())).then(v=>v.every(s=>s==='two')),'dropdown');
 await master.locator('#counter').click();await until(()=>Promise.all(workers.map(p=>p.locator('#result').textContent())).then(v=>v.every(s=>s==='1')),'button postcondition');
 await master.locator('#delayed').click();await until(()=>Promise.all(workers.map(p=>p.locator('#delayed-result').isVisible())).then(v=>v.every(Boolean)),'asynchronous DOM');
 await master.mouse.move(500,400);await master.mouse.wheel(0,600);await until(()=>Promise.all(workers.map(p=>p.evaluate(()=>scrollY))).then(v=>v.every(y=>y>100)),'scroll');
 await master.locator('#secret').fill('never-record-this');await delay(400);for(const p of workers)assert.equal(await p.locator('#secret').inputValue(),'');
 assert.ok(!JSON.stringify(engine.snapshot).includes('never-record-this'));checks.push('sensitive value excluded');
 await master.locator('#spa').click();await until(()=>workers.every(p=>p.url().endsWith('/mirror/spa')),'client navigation');
 await until(()=>engine.snapshot.actions.every(a=>a.state==='completed'),'actual completion records');
 assert.equal(engine.snapshot.actions.filter(a=>a.type==='link').length,1,'link navigation was duplicated');checks.push('link navigation deduplicated');
 await engine.command('navigate',engine.options.scope.origin+'/redirect');
 await until(()=>workers.every(p=>p.url().endsWith('/a')),'authorized redirect navigation');
 await engine.command('back');await until(()=>workers.every(p=>p.url().endsWith('/mirror/spa')),'back navigation');
 await engine.command('reload');await until(()=>workers.every(p=>p.url().endsWith('/mirror/spa'))&&!engine.snapshot.loading,'reload navigation');
 // Explicitly ensure no queued navigation remains before the failure scenario.
 await delay(500);await until(()=>engine.snapshot.actions.every(a=>a.state==='completed'),'navigation completion records');
 const documents=await Promise.all(workers.map(p=>p.evaluate(()=>document.documentElement.dataset.document)));
 await master.reload({waitUntil:'domcontentloaded'});
 await until(async()=>{const current=await Promise.all(workers.map(p=>p.evaluate(()=>document.documentElement.dataset.document)));return current.every((value,i)=>!!value&&value!==documents[i]);},'managed browser reload');
 await until(()=>engine.snapshot.actions.every(a=>a.state==='completed'),'managed reload completion records');
 const completed=engine.snapshot.completed;
 // Remove one worker element: only that worker fails, while its peer executes.
 await workers[0]!.locator('#public-value').evaluate(e=>e.remove());
 await master.locator('#public-value').fill('missing-locator');
 await until(()=>engine.snapshot.failed===1&&engine.snapshot.timeouts===1,'missing locator timeout');
 if(workers.length>1){assert.equal(await workers[1]!.locator('#public-value').inputValue(),'missing-locator');checks.push('partial failure does not block peer');}
 else checks.push('failed worker retires');
 const processIds:number[]=[];
 for(const browser of [master.context().browser()!,workers[workers.length-1]!.context().browser()!]){
  const session=await browser.newBrowserCDPSession();try{const info=await session.send('SystemInfo.getProcessInfo');processIds.push(...info.processInfo.map(p=>p.id));}finally{await session.detach();}
 }
 const evidence={status:'passed',checks,contexts:pages.length,workers:workers.length,browser:engine.snapshot.browserVersion,startupMs:engine.snapshot.startupMs,completedBeforeFailure:completed,processIds:[...new Set(processIds)],snapshot:structuredClone(engine.snapshot)};
 return evidence;
}
