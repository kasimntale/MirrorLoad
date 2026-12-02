import { exercise } from './acceptance.ts';
// Test-only entry point selected by the integration harness, never by the desktop.
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { MirrorEngine } from './engine.ts';
import { startSchema } from './contracts.ts';

const input=createInterface({input:process.stdin});
const line=await new Promise<string>(resolve=>input.once('line',resolve));
const options=startSchema.parse(JSON.parse(line));
const engine=new MirrorEngine(options,s=>process.stdout.write(JSON.stringify(s)+'\n'));
input.on('close',()=>{void engine.stop();});
try{await engine.start();const evidence=await exercise(engine);await engine.stop();assert.equal(engine.snapshot.contexts,0);assert.equal(engine.snapshot.cleanup,'complete');evidence.checks.push('browser cleanup');await mkdir('artifacts/browser-integration',{recursive:true});await writeFile('artifacts/browser-integration/result.json',JSON.stringify(evidence,null,2));
}catch(error){await mkdir('artifacts/browser-integration',{recursive:true});await writeFile('artifacts/browser-integration/failure.txt',error instanceof Error?error.stack??error.message:String(error));await writeFile('artifacts/browser-integration/failure-state.json',JSON.stringify({snapshot:engine.snapshot,pages:await Promise.all(engine.workerPages().map(async p=>({url:p.url(),closed:p.isClosed(),inputs:await p.locator('#public-value').count().catch(()=>-1)})))},null,2));await engine.master?.screenshot({path:'artifacts/browser-integration/failure.png',timeout:5000}).catch(()=>{});engine.snapshot.state='failed';engine.snapshot.error=error instanceof Error?error.message.slice(0,256):'Integration failed';await engine.stop();process.stdout.write(JSON.stringify(engine.snapshot)+'\n');}
finally{input.close();process.stdin.destroy();}
