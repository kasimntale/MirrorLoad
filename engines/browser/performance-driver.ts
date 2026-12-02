// Explicit test entry point only. Instruments the genuine worker without changing
// browser flags, network policy, storage isolation or execution semantics.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const observations: {operation:string;ms:number;headless?:boolean}[]=[];
const record=(operation:string,began:number,headless?:boolean)=>{if(observations.length<100)observations.push({operation,ms:performance.now()-began,...headless!==undefined?{headless}:{}});};
const launch=chromium.launch.bind(chromium);
chromium.launch=async options=>{
 const began=performance.now();const browser=await launch(options);record('browser launch',began,options?.headless);
	let shutdownBegan:number|undefined;
 const create=browser.newContext.bind(browser);
 browser.newContext=async options=>{
  const began=performance.now();const context=await create(options);record('context create',began);
		context.on('close',()=>{if(shutdownBegan!==undefined)record('context closed during browser shutdown',shutdownBegan);});
  const close=context.close.bind(context);
  context.close=async options=>{const began=performance.now();try{await close(options);}finally{record('context close',began);}};
  return context;
 };
 const close=browser.close.bind(browser);
 browser.close=async options=>{const began=performance.now();shutdownBegan=began;try{await close(options);}finally{record('browser close including remaining contexts',began);}};
 return browser;
};
process.on('exit',()=>{mkdirSync('artifacts/performance',{recursive:true});writeFileSync(resolve(`artifacts/performance/context-timings-${process.pid}.json`),JSON.stringify(observations,null,2));});
await import('./worker.ts');
