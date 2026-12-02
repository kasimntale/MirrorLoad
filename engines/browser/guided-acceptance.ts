import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { MirrorEngine } from './engine.ts';

// Explicit local test hook. No product RPC can enable this or evaluate page scripts.
export function observeGuided(engine:MirrorEngine){
 const records:unknown[]=[];let serial=Promise.resolve();let ownedProcesses:Promise<number[]>|undefined;
 engine.onGuidedAction=async(page,action)=>{
  ownedProcesses??=(async()=>{const ids=new Set<number>();const browsers=new Set([engine.master!,...engine.workerPages()].map(p=>p.context().browser()!));for(const browser of browsers){const cdp=await browser.newBrowserCDPSession();try{const info=await cdp.send('SystemInfo.getProcessInfo');for(const p of info.processInfo)if(Number.isSafeInteger(p.id)&&p.id>0)ids.add(p.id);}finally{await cdp.detach();}}return [...ids];})();
  const processIds=await ownedProcesses;
  const evidence={worker:engine.workerPages().indexOf(page),type:action.type,step:action.id,time:performance.now(),latencyMs:performance.now()-action.received,url:page.url(),cookies:await page.context().cookies(),dom:await page.evaluate(()=>({value:(document.querySelector('#public-value') as HTMLInputElement|null)?.value,selection:(document.querySelector('#selection') as HTMLSelectElement|null)?.value,checked:(document.querySelector('#check') as HTMLInputElement|null)?.checked,result:document.querySelector('#result')?.textContent,delayed:document.querySelector('#delayed-result')?.getClientRects().length,local:localStorage.getItem('session'),session:sessionStorage.getItem('session')}))};
  const testConfig=engine.options.config.guided as {kind:string;seed:number};
  if(testConfig.kind==='execute'&&testConfig.seed===991&&evidence.worker===1&&action.type==='link'&&!action.target)await page.locator('#public-value').evaluate(e=>e.remove());
  records.push(evidence);if(records.length>200)records.shift();
  serial=serial.then(async()=>{await mkdir('artifacts/guided',{recursive:true});await writeFile('artifacts/guided/observations.json',JSON.stringify({id:engine.snapshot.id,processIds,records},null,2));});await serial;
 };
}
export async function demonstrateGuided(engine:MirrorEngine){
 const config=engine.options.config.guided as {kind:string;seed:number};if(config.kind!=='record')return;
 const deadline=Date.now()+120000;while(engine.snapshot.guided?.state!=='Recording'){if(Date.now()>deadline||engine.snapshot.state!=='running')return;await delay(100);}
 const p=engine.master!;p.setDefaultTimeout(15000);
 if(config.seed===1&&engine.options.config.target.endsWith('/mirror'))await p.locator('#next').click();
 await p.locator('#public-value').fill(config.seed===1?'product search':'category search');
 await p.locator('#check').check();
 await p.locator('#radio-b').check();
 await p.locator('#selection').focus();await p.keyboard.press('ArrowDown');await p.keyboard.press('Tab');
 await p.locator('#counter').click();await p.locator('#delayed').click();
 await p.locator('#delayed-result').waitFor({state:'visible'});
 await p.locator('#secret').fill('NEVER_PERSIST_THIS');
 if(config.seed===1)await p.locator('#spa').click();
 await delay(700);
 const draft=engine.snapshot.guided?.draft;assert.ok(draft);assert.ok(!JSON.stringify(draft).includes('NEVER_PERSIST_THIS'));
 await mkdir('artifacts/guided',{recursive:true});await writeFile('artifacts/guided/recorded.json',JSON.stringify({id:engine.snapshot.id,draft,secretExcluded:true},null,2));
}
