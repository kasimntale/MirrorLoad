// Compatibility probe only: one sandboxed master and one isolated context on a local fixture.
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const server=createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end('<title>MirrorLoad compatibility fixture</title><label>Test text <input id="text"></label><button onclick="document.body.dataset.clicked=1">Test button</button>');});
server.listen(0,'127.0.0.1');await once(server,'listening');
const channel=process.argv[2]??'msedge';
let browser;
const browsers=[];
const separateWorkers=process.argv.includes('--separate-workers');
try {
 const start=performance.now();
 browser=await chromium.launch({channel,headless:false,chromiumSandbox:true,timeout:20000});
 browsers.push(browser);
 const contexts=[];
 for(let i=0;i<2;i++){
  if(i===1&&separateWorkers){browser=await chromium.launch({channel,headless:true,chromiumSandbox:true,timeout:20000});browsers.push(browser);}
  const context=await browser.newContext({serviceWorkers:'block'});contexts.push(context);
  await context.route('**/*',async route=>new URL(route.request().url()).origin===`http://127.0.0.1:${server.address().port}`?route.continue():route.abort());
  const page=await context.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.getByLabel('Test text').fill(`context-${i}`);await page.getByRole('button',{name:'Test button'}).click();
  assert.equal(await page.locator('body').getAttribute('data-clicked'),'1');
  await page.evaluate(i=>{localStorage.setItem('test',String(i));sessionStorage.setItem('test',String(i));document.cookie=`test=${i}`;},i);
 }
 assert.equal(await contexts[0].pages()[0].evaluate(()=>localStorage.test),'0');
 assert.equal(await contexts[1].pages()[0].evaluate(()=>localStorage.test),'1');
 assert.equal((await contexts[0].cookies()).find(c=>c.name==='test').value,'0');
 console.log(JSON.stringify({result:'passed',channel,version:browser.version(),contexts:2,separateWorkers,sandbox:true,launchAndActionsMs:Math.round(performance.now()-start)}));
} finally {try{await Promise.all(browsers.map(b=>b.close()));}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}}
