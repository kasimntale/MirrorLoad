import { chromium, type Browser, type BrowserContext, type Page, type Locator } from 'playwright-core';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { freemem } from 'node:os';
import { allowed, captureSchema, gateResponseSchema, type Start, type Capture, type Target, type Action, type ActionRecord, type Snapshot, type WorkerRecord } from './contracts.ts';
import { GuidedRuntime } from './guided.ts';
import { installCapture } from './capture.ts';
import type { LifecycleObserver } from './lifecycle-events.ts';
import {browserExecutable} from './discovery.ts';

function displayURL(raw:string){try{const u=new URL(raw);return u.origin+u.pathname;}catch{return '';}}

function startupFailure(error:unknown){
 if(error instanceof Error&&/Executable doesn't exist|distribution.*not found/i.test(error.message))return 'Compatible browser unavailable. Install maintained Microsoft Edge or Google Chrome, select that channel, and retry. MirrorLoad does not download browsers.';
 return 'Browser startup/navigation failed. Verify the maintained browser channel, Node dependencies and authorized target.';
}

interface Worker {context:BrowserContext;page:Page;record:WorkerRecord;queue:{action:Action;record:ActionRecord;resolve:()=>void}[];busy:boolean;retired:boolean}
export class MirrorEngine {
 readonly options:Start;
 readonly snapshot:Snapshot;
 master:Page|null=null;
 onGuidedAction:((page:Page,action:Action)=>Promise<void>)|undefined;
 private guided:GuidedRuntime|undefined;
 private guidedRun:Promise<void>|undefined;
 private browsers:Browser[]=[];
 private launching:Promise<Browser>|null=null;
 private resourceTimer:ReturnType<typeof setInterval>|undefined;
 private contexts:BrowserContext[]=[];
 private documentStatus=new WeakMap<Page,number>();
 private workers:Worker[]=[];
 private stopping=false;
 private stopPromise:Promise<void>|null=null;
 private abort=new AbortController();
 private masterChain:Promise<void>=Promise.resolve();
 private pending=0;
 private captureIngress:Promise<void>=Promise.resolve();
 private ingressPending=0;
 private networkPending=0;
 private commanding=false;
 private lastMirroredURL='';
 private masterDocument=0;
 private mirroredDocument=0;
 private navigationTimer:ReturnType<typeof setTimeout>|undefined;
 private notify:(s:Snapshot)=>void;
 private lifecycleStart=performance.now();
 private lifecycleCount=0;
 private diagnostic:LifecycleObserver|undefined;
 private event(event:string,identity=0){if(this.lifecycleCount++<512){try{this.diagnostic?.({run:this.options.id,elapsedMs:performance.now()-this.lifecycleStart,event,identity});}catch{/* Diagnostics must not affect cleanup. */}}}
 constructor(options:Start,notify:(s:Snapshot)=>void,diagnostic?:LifecycleObserver){this.options=options;this.notify=notify;this.diagnostic=diagnostic;this.snapshot={protocol:1,id:options.id,sequence:0,state:'starting',url:'',loading:false,configured:options.config.workers,contexts:0,observed:0,completed:0,failed:0,timeouts:0,ignored:0,startupMs:0,browserVersion:'',error:'',cleanup:'pending',workers:[],actions:[],pid:process.pid,requests:0,blockedRequests:0};}
 private changed(){this.snapshot.sequence++;this.notify(this.snapshot);}
	private checkAdmissionMemory(){if(freemem()/1048576<this.options.config.resources.reserveMiB+256){this.snapshot.error='Insufficient available memory for another browser allocation; startup stopped';throw new Error('Browser memory admission');}}
 private async launchBrowser(executablePath:string,headless:boolean){
  this.launching=chromium.launch({executablePath,headless,chromiumSandbox:true,timeout:20000,proxy:{server:this.options.gate},args:['--proxy-bypass-list=<-loopback>','--force-webrtc-ip-handling-policy=disable_non_proxied_udp','--disable-quic']}).then(browser=>{
   this.browsers.push(browser);
   return browser;
  });
  try{return await this.launching;}finally{this.launching=null;}
 }
 async start(){const began=performance.now();try{
  if(this.options.config.guided){this.guided=new GuidedRuntime(this.options,()=>{if(this.guided){this.snapshot.guided=this.guided.state;this.snapshot.completed=this.guided.state.workers.reduce((n,w)=>n+w.completed,0);this.snapshot.failed=this.guided.state.workers.reduce((n,w)=>n+w.failed,0);}this.changed();},async(p,a)=>{await this.execute(p,a);await this.onGuidedAction?.(p,a);});this.snapshot.guided=this.guided.state;}
  // Recording captures only the master; playback gets fresh isolated workers.
  const recording=this.guided?.config.kind==='record';
  const executablePath=browserExecutable(this.options.config.channel);
  if(!executablePath)throw new Error('Executable doesn\'t exist');
  for(const headless of recording?[false]:[false,true]){
   if(this.stopping)return;
	 this.checkAdmissionMemory();
   const browser=await this.launchBrowser(executablePath,headless);
   if(this.stopping)return;
   const identity=this.browsers.length;this.event('browser-created',identity);browser.on('disconnected',()=>this.event('browser-disconnected',identity));
   browser.on('disconnected',()=>{if(!this.stopping){this.snapshot.error='Managed browser disconnected';this.snapshot.state='failed';void this.stop();}});
  }
  this.snapshot.browserVersion=this.browsers[0]!.version();
  const master=await this.context(this.browsers[0]!,true);this.master=master.page;
  await master.context.exposeBinding('__mirrorloadCapture',({page,frame},payload:unknown)=>{
   if(page!==this.master||frame!==page.mainFrame()||this.stopping)return;
   const parsed=captureSchema.safeParse(payload);if(!parsed.success){this.snapshot.ignored++;this.changed();return;}
   if(this.ingressPending>=32){this.snapshot.error='Capture validation queue limit reached';this.snapshot.state='failed';void this.stop();return;}
   this.ingressPending++;
   this.captureIngress=this.captureIngress.then(async()=>{
    if(this.stopping)return;
    if(parsed.data.target&&['fill','select','check'].includes(parsed.data.type)){
     try{const field=this.locator(page,parsed.data.target);await this.publicField(field);if(parsed.data.type==='fill'&&await field.inputValue()!==parsed.data.value)throw new Error('Stale captured value');}
     catch{this.snapshot.ignored++;this.changed();return;}
    }
    this.capture(parsed.data);
   }).finally(()=>{this.ingressPending--;});return this.captureIngress;
  });
  await master.context.addInitScript(installCapture,{scope:this.options.scope,fixture:this.options.scope.environment==='local-fixture'});
  for(let i=0;i<(recording?0:this.options.config.workers);i++){
   if(this.stopping)return;
   const created=await this.context(this.browsers[1]!,false);
   const record:WorkerRecord={id:created.id,state:'ready',url:'',completed:0,failed:0,lastSequence:0,error:''};
   this.workers.push({...created,record,queue:[],busy:false,retired:false});this.snapshot.workers.push(record);this.changed();
  }
  await Promise.all([this.master.goto(this.options.config.target,{waitUntil:'domcontentloaded'}),...this.workers.map(async w=>{await w.page.goto(this.options.config.target,{waitUntil:'domcontentloaded'});w.record.url=displayURL(w.page.url());})]);
  if([this.master,...this.workerPages()].some(p=>(this.documentStatus.get(p)??200)>=400))throw new Error('Target HTTP failure');
  if(this.stopping)return;
  this.lastMirroredURL=this.master.url();this.snapshot.url=displayURL(this.master.url());
  this.master.on('framenavigated',frame=>{if(frame!==this.master?.mainFrame()||this.stopping)return;this.snapshot.url=displayURL(frame.url());if(!allowed(frame.url(),this.options.scope)){this.snapshot.error='Master navigation left authorized scope';this.snapshot.state='failed';void this.stop();return;}
   clearTimeout(this.navigationTimer);this.navigationTimer=setTimeout(()=>{if(this.master&&!this.stopping&&!this.snapshot.loading&&this.pending===0&&this.master.url()!==this.lastMirroredURL)this.navigation(this.master.url());},200);this.changed();});
  this.master.on('close',()=>{if(!this.stopping)void this.stop();});
  this.master.on('request',r=>{if(r.isNavigationRequest()&&r.frame()===this.master?.mainFrame()){this.snapshot.loading=true;this.changed();}});
  this.master.on('domcontentloaded',()=>{
   this.masterDocument++;this.snapshot.loading=false;clearTimeout(this.navigationTimer);
   if(this.master)this.documentNavigation(this.master.url(),this.masterDocument);this.changed();
  });
  this.master.on('requestfailed',r=>{if(r.isNavigationRequest()){this.snapshot.loading=false;this.snapshot.error='Master navigation request failed or was denied';this.changed();}});
  this.resourceTimer=setInterval(()=>{if(freemem()/1048576<this.options.config.resources.reserveMiB){this.snapshot.error='Available memory fell below the configured reserve';this.snapshot.state='failed';void this.stop();}},2000);
  this.snapshot.startupMs=performance.now()-began;this.snapshot.state='running';await this.master.bringToFront();this.changed();
  if(this.guided&&this.guided.config.kind!=='record'){this.guidedRun=this.guided.run(this.workerPages());void this.guidedRun.then(()=>this.stop()).catch(()=>{this.snapshot.error='Guided execution failed';void this.stop();});}
 }catch(error){if(!this.stopping){this.snapshot.error=this.snapshot.error||(this.options.config.guided&&this.browsers.length===0?'Guided setup rejected: '+(error instanceof Error&&error.name!=='ZodError'?error.message.slice(0,180):'invalid workflow configuration'):startupFailure(error));this.snapshot.state='failed';}await this.stop();}}
 private async context(browser:Browser,master:boolean){
	this.checkAdmissionMemory();
  const id=randomUUID();const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:720}});this.contexts.push(context);this.snapshot.contexts=this.contexts.length;
  const identity=this.contexts.length;this.event('context-created',identity);context.on('close',()=>this.event('context-closed',identity));
  context.setDefaultTimeout(this.options.config.timeoutMs);context.setDefaultNavigationTimeout(this.options.config.timeoutMs);
  let page:Page|undefined;
  await context.routeWebSocket('**/*',socket=>socket.close());
  await context.route('**/*',async route=>{
   if(this.networkPending>=(this.options.config.workers+1)*8){this.snapshot.error='Browser request backlog exceeded the bounded adapter capacity';this.snapshot.state='failed';void this.stop();await route.abort().catch(()=>{});return;}
   this.networkPending++;
   try{const request=route.request();if(this.stopping||request.method()!=='GET'||!allowed(request.url(),this.options.scope)||request.frame().page()!==page||request.frame()!==page.mainFrame()){this.snapshot.blockedRequests++;await route.abort();return;}
    const headers=await request.allHeaders();const response=await fetch(this.options.gate+'/fetch',{method:'POST',headers:{Authorization:'Bearer '+this.options.token,'Content-Type':'application/json'},body:JSON.stringify({url:request.url(),method:request.method(),session:id,cookie:headers['cookie']??'',accept:(headers['accept']??'').slice(0,512)}),signal:AbortSignal.any([this.abort.signal,AbortSignal.timeout(this.options.config.timeoutMs+1000)])});
    if(!response.ok){this.snapshot.blockedRequests++;await route.abort();return;}
    const data=gateResponseSchema.parse(await response.json());
    if(request.isNavigationRequest())this.documentStatus.set(page,data.status);
    this.snapshot.requests++;await route.fulfill({status:data.status,headers:data.headers,body:Buffer.from(data.body,'base64')});
   }catch{await route.abort().catch(()=>{});}finally{this.networkPending--;}
  });
  page=await context.newPage();context.on('page',popup=>{if(popup!==page)void popup.close();});
  this.event('page-created',identity);page.on('close',()=>this.event('page-closed',identity));
  page.on('dialog',dialog=>{void dialog.dismiss();});page.on('download',download=>{void download.cancel();});
  if(!master)page.on('framenavigated',frame=>{if(frame===page!.mainFrame()&&!allowed(frame.url(),this.options.scope)&&frame.url()!=='about:blank')void context.close();});
  return {id,context,page};
 }
 private capture(payload:Capture){
  if(payload.type==='ignored'){this.snapshot.ignored++;this.changed();return;}
  if(this.guided&&this.guided.state.state!=='Recording')return;
  if(!allowed(payload.page,this.options.scope)||(payload.type==='click'&&this.options.scope.environment!=='local-fixture')){this.snapshot.ignored++;return;}
  if(this.pending>=32){this.snapshot.error='Master action queue limit reached; stop and restart at a slower pace.';this.snapshot.state='failed';void this.stop();return;}
  this.pending++;
  const received=performance.now(),timestamp=new Date().toISOString();
  const originatingDocument=this.masterDocument;
  this.masterChain=this.masterChain.then(async()=>{if(this.stopping)return;
   if(payload.target&&(payload.type==='link'||payload.type==='click')){await new Promise(resolve=>setTimeout(resolve,100));if(payload.type==='link'&&this.master&&this.master.url()===payload.page&&this.masterDocument===originatingDocument){await this.master.waitForURL(u=>u.toString()!==payload.page,{timeout:this.options.config.timeoutMs}).catch(()=>{});}if(this.masterDocument!==originatingDocument)this.mirroredDocument=this.masterDocument;}
   const expectedURL=this.master?.url()??payload.page;
   if(expectedURL!==payload.page){this.lastMirroredURL=expectedURL;if(payload.target)this.mirroredDocument=this.masterDocument+(this.snapshot.loading?1:0);}
   await this.dispatch(payload,expectedURL,received,timestamp);
  }).catch(()=>{this.snapshot.error='Master action could not be scheduled';this.changed();}).finally(()=>{this.pending--;});
 }
 private navigation(url:string){this.lastMirroredURL=url;this.mirroredDocument=this.masterDocument;this.capture({type:'link',page:url,url});}
 private documentNavigation(url:string,document:number){
  if(this.stopping)return;
  if(this.pending>=32){this.snapshot.error='Master action queue limit reached';this.snapshot.state='failed';void this.stop();return;}
  const received=performance.now(),timestamp=new Date().toISOString();this.pending++;
  this.masterChain=this.masterChain.then(async()=>{
   if(this.stopping||(this.mirroredDocument>=document&&this.lastMirroredURL===url))return;
   this.mirroredDocument=document;this.lastMirroredURL=url;
   await this.dispatch({type:'link',page:url,url},url,received,timestamp);
  }).finally(()=>{this.pending--;});
 }
 async command(action:string,url=''){
  if(!this.master||this.stopping||this.snapshot.state!=='running')throw new Error('Master unavailable');
  if(['record','pause-recording','resume-recording','stop-recording','discard-recording'].includes(action)){if(!this.guided)throw new Error('Guided recording is not active');await this.master.evaluate(()=>dispatchEvent(new Event('__mirrorloadFlush')));await new Promise(r=>setTimeout(r,25));await this.captureIngress;await this.masterChain;this.guided.command(action,this.master.url());return;}
  if(this.guided&&this.guided.config.kind!=='record')throw new Error('Playback is independent of the master');
  if(action==='navigate'&&!allowed(url,this.options.scope))throw new Error('Navigation denied');
  if(this.commanding){this.snapshot.error='Wait for the current master navigation to finish';this.changed();return;}
  this.commanding=true;
  // Master navigation events become one replay operation after actual navigation.
  this.snapshot.loading=true;this.changed();
  try{if(action==='navigate')await this.master.goto(url,{waitUntil:'domcontentloaded'});else if(action==='back')await this.master.goBack({waitUntil:'domcontentloaded'});else if(action==='forward')await this.master.goForward({waitUntil:'domcontentloaded'});else if(action==='reload')await this.master.reload({waitUntil:'domcontentloaded'});else throw new Error('Unsupported command');}
  catch{this.snapshot.error='Master navigation failed or timed out';}finally{const status=this.documentStatus.get(this.master);if(status&&status>=400)this.snapshot.error=`Master returned HTTP ${status}`;this.commanding=false;this.snapshot.loading=false;this.changed();}
 }
 private async dispatch(payload:Capture,expectedURL:string,received:number,timestamp:string){
  if(this.stopping)return;
  const sequence=++this.snapshot.observed;
  const action:Action={...payload,id:randomUUID(),sequence,timestamp,timeoutMs:this.options.config.timeoutMs,expectedURL,received};
  if(this.guided){this.guided.record(action);return;}
  const record:ActionRecord={id:action.id,sequence,type:payload.type,page:new URL(payload.page).pathname,timestamp:action.timestamp,timeoutMs:action.timeoutMs,state:'received',completed:0,failed:0,dispatchMs:0,completionMs:0,error:''};
  this.snapshot.actions.push(record);if(this.snapshot.actions.length>100)this.snapshot.actions.shift();
  const outcomes=this.workers.map(w=>new Promise<void>(resolve=>{
   if(w.retired){record.failed++;this.snapshot.failed++;record.error='Worker retired';if(record.completed+record.failed===this.workers.length)record.state='failed';resolve();return;}
   if(w.queue.length>=16){w.record.error='Worker queue limit reached';w.record.state='failed';w.record.failed++;w.retired=true;void w.context.close();record.failed++;record.state='failed';record.error=w.record.error;this.snapshot.failed++;resolve();return;}
   w.queue.push({action,record,resolve});record.state='scheduled';void this.pump(w);
  }));this.changed();
  if(this.options.config.policy==='barrier')await Promise.all(outcomes);
 }
 private async pump(w:Worker){if(w.busy)return;w.busy=true;
  try{while(w.queue.length){const item=w.queue.shift()!;const {action,record}=item;
   if(this.stopping||w.retired){record.state='cancelled';item.resolve();continue;}
   record.state='executing';w.record.state='executing';w.record.lastSequence=action.sequence;record.dispatchMs=Math.max(record.dispatchMs,performance.now()-action.received);this.changed();
   const began=performance.now();
   let deadline:ReturnType<typeof setTimeout>|undefined;
   try{await Promise.race([this.execute(w.page,action),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>{const error=new Error('Action deadline');error.name='TimeoutError';reject(error);},action.timeoutMs);})]);w.record.completed++;record.completed++;this.snapshot.completed++;w.record.state='ready';}
   catch(error){if(this.stopping){record.state='cancelled';w.record.state='cancelled';}else{const timeout=error instanceof Error&&error.name==='TimeoutError';if(timeout)this.snapshot.timeouts++;this.snapshot.failed++;record.failed++;w.record.failed++;record.error=timeout?'Action timed out':'Locator, page state or postcondition failed';w.record.error=record.error;w.record.state=timeout?'timed out':'failed';w.retired=true;await w.context.close().catch(()=>{});this.snapshot.contexts=this.contexts.filter(c=>c.pages().length>0).length;}}
   clearTimeout(deadline);record.completionMs=Math.max(record.completionMs,performance.now()-began);w.record.url=w.page.url();
   if(record.completed+record.failed>=this.workers.length)record.state=record.failed?'failed':'completed';this.changed();item.resolve();
  }}finally{w.busy=false;}
 }
 private locator(page:Page,target:Target):Locator{if(target.kind==='testid')return page.getByTestId(target.value);if(target.kind==='id')return page.locator(`[id=${JSON.stringify(target.value)}]`);if(target.kind==='label')return page.getByLabel(target.value,{exact:true});return page.getByRole(target.role??'button',{name:target.value,exact:true});}
 private async publicField(target:Locator){const ok=await target.evaluate(e=>e.hasAttribute('data-mirrorload-public')&&!/password|token|secret|card|credit|payment|cvv|cvc|iban|ssn|auth|email|phone|address/i.test([e.getAttribute('type'),e.getAttribute('name'),e.id,e.getAttribute('autocomplete')].join(' ')));if(!ok)throw new Error('Field is not approved public test data');}
 private async execute(page:Page,a:Action){
  if(this.stopping)throw new Error('Cancelled');
  if(a.type==='link'&&!a.target){await page.goto(a.url??a.expectedURL,{waitUntil:'domcontentloaded'});if(page.url()!==a.expectedURL||(this.documentStatus.get(page)??200)>=400)throw new Error('Navigation failure');return;}
  if(new URL(page.url()).pathname!==new URL(a.page).pathname)throw new Error('Worker page diverged');
  if(a.type==='scroll'){
   const result=await page.evaluate(({x,y})=>{const dx=Math.max(0,document.documentElement.scrollWidth-innerWidth),dy=Math.max(0,document.documentElement.scrollHeight-innerHeight);scrollTo({left:dx*x,top:dy*y,behavior:'instant'});return Math.abs(scrollY-dy*y)<=3&&Math.abs(scrollX-dx*x)<=3;},{x:a.x??0,y:a.y??0});if(!result)throw new Error('Scroll postcondition');return;
  }
  if(!a.target)throw new Error('Missing locator');const target=this.locator(page,a.target);await target.waitFor({state:'visible'});if(await target.count()!==1)throw new Error('Ambiguous locator');
  if(['fill','select','check'].includes(a.type))await this.publicField(target);
  if(a.type==='click'&&(this.options.scope.environment!=='local-fixture'||!(await target.evaluate(e=>e.hasAttribute('data-mirrorload-safe')&&e.getAttribute('type')==='button'))))throw new Error('Button is not approved for replay');
  if(a.type==='link'){if(!await target.evaluate(e=>e.tagName==='A'&&!e.hasAttribute('download')&&(!e.getAttribute('target')||e.getAttribute('target')==='_self')))throw new Error('Unsupported link');const href=await target.getAttribute('href');if(!href||!allowed(new URL(href,page.url()).href,this.options.scope))throw new Error('Link outside scope');}
  switch(a.type){
   case 'link':await target.click();await page.waitForURL(a.expectedURL,{waitUntil:'domcontentloaded'});break;
   case 'click':{
    const signal=await target.getAttribute('data-mirrorload-result');
    const before=signal?await page.locator(`[id=${JSON.stringify(signal)}]`).evaluate(e=>({text:e.textContent,visible:e.getClientRects().length>0})):null;
    await target.click();if(a.expectedURL!==a.page)await page.waitForURL(a.expectedURL,{waitUntil:'domcontentloaded'});
    else {if(!signal||!before)throw new Error('Button lacks a verifiable result');await page.waitForFunction(({id,before})=>{const e=document.getElementById(id);return e&&e.getClientRects().length>0&&(!before.visible||e.textContent!==before.text);},{id:signal,before});}break;
   }
   case 'fill':await target.fill(a.value??'');if(await target.inputValue()!==a.value)throw new Error('Input postcondition');break;
   case 'check':await target.setChecked(a.checked??false);if(await target.isChecked()!==a.checked)throw new Error('Checkbox postcondition');break;
   case 'select':await target.selectOption(a.value??'');if(await target.inputValue()!==a.value)throw new Error('Selection postcondition');break;
   default:throw new Error('Unsupported action');
  }
  if((this.documentStatus.get(page)??200)>=400)throw new Error('Target returned HTTP failure');
 }
 private async closeBrowser(browser:Browser,identity:number){
  this.event('browser-close-request',identity);
  const timer=setTimeout(()=>this.event('browser-close-timeout',identity),3000);
  try{await browser.close();this.event('browser-close-ack',identity);}
  catch(error){this.event('browser-close-rejected',identity);throw error;}
  finally{clearTimeout(timer);}
 }
 stop(){if(this.stopPromise)return this.stopPromise;
  // Publish the promise before callbacks/abort handlers can reenter Stop.
  this.stopPromise=Promise.resolve().then(async()=>{
   // A launch that settles during Stop registers its browser before resolving.
   // Only this teardown closes registered browsers, including late arrivals.
   await this.launching?.catch(()=>{});
   const closed=await Promise.allSettled(this.browsers.map((browser,i)=>this.closeBrowser(browser,i+1)));
   if(closed.some(result=>result.status==='rejected')){
    this.snapshot.state='failed';
    this.snapshot.error||='Browser did not acknowledge closure. Check the terminal report before starting another run.';
   }
   await this.guidedRun?.catch(()=>{});this.guided?.close();
   for(const w of this.workers){if(!w.retired)w.record.state='cancelled';for(const item of w.queue.splice(0)){item.record.state='cancelled';item.resolve();}}
   this.snapshot.contexts=0;this.snapshot.loading=false;this.snapshot.cleanup='complete';
   if(this.snapshot.state!=='failed')this.snapshot.state='stopped';
   this.event('shutdown-ack');this.changed();
  });
  this.stopping=true;this.event('shutdown-request');this.event('actions-disabled');this.guided?.cancel();this.abort.abort();this.event('active-work-cancelled');clearTimeout(this.navigationTimer);clearInterval(this.resourceTimer);if(this.snapshot.state!=='failed')this.snapshot.state='stopping';this.changed();return this.stopPromise;
 }
 // Tests inspect real DOM/storage through these owned Page objects; no product RPC exposes evaluate.
 workerPages(){return this.workers.map(w=>w.page);}
}
