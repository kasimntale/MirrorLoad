// Diagnostic only; never packaged. Run through the installed coordinator's
// supervisor so its lifetime Job owns every browser descendant.
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import os from 'node:os';
const install=path.dirname(process.execPath);
const {chromium}=await import(pathToFileURL(path.join(install,'resources/workers/node_modules/playwright-core/index.mjs')));
const began=performance.now(), browsers=[];
const log=(stage,extra={})=>console.log(JSON.stringify({stage,elapsedMs:Math.round(performance.now()-began),...extra}));
const bounded=(promise,label,ms)=>Promise.race([promise,new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error(label+' deadline')),ms);t.unref();})]);
const proxy=createServer((req,res)=>{res.writeHead(403);res.end();});
proxy.on('connect',(_req,socket)=>socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'));
proxy.listen(0,'127.0.0.1');await once(proxy,'listening');
let code=0;
if(process.env.RELEASE_PROBE_ENGINE==='1'){
 const {MirrorEngine}=await import(pathToFileURL(path.join(install,'resources/workers/engine.js')));
 const origin=`http://127.0.0.1:${proxy.address().port}`;
 const engine=new MirrorEngine({type:'start',id:'installed-diagnostic',gate:origin,token:'local-diagnostic-token',scope:{origin,environment:'local-fixture',paths:['/'],maxUsers:2,maxRps:10,expires:Math.floor(Date.now()/1000)+120},config:{target:origin+'/',workers:1,timeoutMs:5000,maxRps:10,policy:'independent',profile:'custom',channel:'msedge',resources:{cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:512}}},s=>log('snapshot',{state:s.state,error:s.error,contexts:s.contexts,workers:s.workers.length}),event=>log('lifecycle',{event}));
 try{await bounded(engine.start(),'engine startup',35000);log('engine-start-returned',{state:engine.snapshot.state,error:engine.snapshot.error});}
 catch(error){code=1;log('failed',{error:String(error)});}
 await bounded(engine.stop(),'engine stop',4000).catch(error=>{code=1;log('cleanup-forced',{error:String(error)});});
 // The deny-all gate intentionally prevents navigation; this locates startup
 // stages only and is never counted as a successful mode acceptance.
 process.exit(code);
}
try{
 for(const headless of [false,true]){
  log('launch',{headless});
  const browser=await chromium.launch({channel:'msedge',headless,chromiumSandbox:true,timeout:20000,proxy:{server:`http://127.0.0.1:${proxy.address().port}`},args:['--proxy-bypass-list=<-loopback>','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--disable-quic']});
  browsers.push(browser);log('launched',{headless,version:browser.version()});
 }
 for(const browser of browsers){
  log('context-start');
  const context=await bounded(browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:720}}),'context',15000);log('context-created');
  await bounded(context.routeWebSocket('**/*',socket=>socket.close()),'websocket route',5000);log('websocket-route');
  await bounded(context.route('**/*',route=>route.abort()),'route',5000);log('route');
  await bounded(context.newPage(),'page',15000);log('page-created');
  await bounded(context.exposeBinding('__mirrorloadCapture',()=>{}),'capture binding',10000);log('capture-binding');
  const {installCapture}=await import(pathToFileURL(path.join(install,'resources/workers/capture.js')));
  await bounded(context.addInitScript(installCapture,{scope:{origin:`http://127.0.0.1:${proxy.address().port}`,paths:['/'],expires:Math.floor(Date.now()/1000)+300},fixture:true}),'capture script',10000);log('capture-script');
 }
 log('passed');
}catch(error){code=1;log('failed',{error:String(error)});}
finally{
 await bounded(Promise.all(browsers.map(b=>b.close())),'close',4000).catch(error=>{code=1;log('cleanup-forced',{error:String(error)});});
 proxy.closeAllConnections();proxy.close();
 // Exiting Node lets the supervisor exit and close its lifetime Job.
 process.exit(code);
}
