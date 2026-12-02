import {test} from 'node:test';
import assert from 'node:assert/strict';
import {MirrorEngine} from './engine.ts';
import type {Start} from './contracts.ts';
import {chromium,type Browser} from 'playwright-core';
const options={id:'unit-shutdown',config:{workers:1}} as Start;
test('Stop publishes its promise before synchronous observer reentry',async()=>{
 let reentered:Promise<void>|undefined;
 let engine:MirrorEngine;
 engine=new MirrorEngine(options,s=>{if(s.state==='stopping')reentered=engine.stop();});
 const first=engine.stop();assert.equal(first,reentered);await first;
 assert.equal(engine.snapshot.cleanup,'complete');assert.equal(engine.stop(),first);
});
test('diagnostic observer failure cannot prevent shutdown',async()=>{
 const engine=new MirrorEngine(options,()=>{},()=>{throw new Error('diagnostic sink failed');});
 await engine.stop();assert.equal(engine.snapshot.cleanup,'complete');
});

test('Stop waits for an in-flight launch and closes the resulting browser once',async t=>{
 let finishLaunch!:(browser:Browser)=>void;
 const launched=new Promise<Browser>(resolve=>{finishLaunch=resolve;});
 t.mock.method(chromium,'launch',()=>launched);
 const close=t.mock.fn(async()=>{});
 const engine=new MirrorEngine(options,()=>{});
 const launch:Promise<Browser>=Reflect.get(engine,'launchBrowser').call(engine,'fixture',false);
 const stopping=engine.stop();
 await Promise.resolve();
 assert.equal(engine.snapshot.cleanup,'pending');
 finishLaunch({close} as unknown as Browser);
 await Promise.all([launch,stopping]);
 assert.equal(close.mock.callCount(),1);
 assert.equal(engine.snapshot.state,'stopped');
});

test('rejected browser closure fails Stop after closing the other browser',async t=>{
 const close=t.mock.fn(async()=>{});
 const browsers=[{close:async()=>{throw new Error('raw browser error');}},{close}];
 t.mock.method(chromium,'launch',async()=>browsers.shift() as unknown as Browser);
 const engine=new MirrorEngine(options,()=>{});
 for(const headless of [false,true])await Reflect.get(engine,'launchBrowser').call(engine,'fixture',headless);
 await engine.stop();
 assert.equal(close.mock.callCount(),1);
 assert.equal(engine.snapshot.state,'failed');
 assert.match(engine.snapshot.error,/did not acknowledge closure/);
 assert.doesNotMatch(engine.snapshot.error,/raw browser error/);
});
