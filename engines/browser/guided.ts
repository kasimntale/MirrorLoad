import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import type { Page } from 'playwright-core';
import { allowed, type Start, type Action, type GuidedSnapshot } from './contracts.ts';
import { guidedSchema, workflowSchema, unvalidated, type Workflow, type Guided } from './workflow.ts';
import { WorkflowStore } from './workflow-store.ts';

export class GuidedRuntime {
 readonly config:Guided;
 readonly state:GuidedSnapshot={state:'Not Recording',draft:null,workers:[],error:''};
 private draft:Workflow|null=null;
 private workflows:Workflow[]=[];
 private store:WorkflowStore;
 private abort=new AbortController();
 private active=false;
 private sequence=0;
 private options:Start;private changed:()=>void;private execute:(page:Page,a:Action)=>Promise<void>;
 constructor(options:Start,changed:()=>void,execute:(page:Page,a:Action)=>Promise<void>){
 this.options=options;this.changed=changed;this.execute=execute;
  this.config=guidedSchema.parse(options.config.guided);this.store=new WorkflowStore(options.config.workflowDirectory??'');
  try{this.workflows=this.config.ids.map(id=>this.store.get(id));
  if(this.config.kind==='validate'&&(options.config.workers!==1||this.workflows.length!==1))throw new Error('Validation requires exactly one workflow and one worker');
  for(const w of this.workflows){
   if(w.origin!==options.scope.origin||w.paths.some(p=>!allowed(w.origin+p,options.scope)))throw new Error('Workflow requires current authorization for its origin and paths');
   if(this.config.kind==='execute'&&(w.validation.state!=='validated'||w.validation.revision!==w.revision))throw new Error('Validate each saved workflow revision before execution');
   for(const v of w.variables)if(v.values.length!==1&&v.values.length<options.config.workers)throw new Error('Provide one shared value or a value for every worker');
  }}catch(e){this.store.close();throw e;}
 }
 record(action:Action){
  if(this.state.state!=='Recording'||!this.draft)return;
  if(this.draft.actions.length>=100){this.state.state='Recorded';this.state.error='Recording reached 100 steps; save or discard it.';this.changed();return;}
  const {target,value,checked,x,y}=action;
  const step={id:randomUUID(),type:action.type==='link'&&!target?'navigate':action.type,page:new URL(action.page).pathname,expectedPath:new URL(action.expectedURL).pathname,timeoutMs:action.timeoutMs,...target?{target}:{},...value!==undefined?{value}:{},...checked!==undefined?{checked}:{},...x!==undefined?{x}:{},...y!==undefined?{y}:{}};
  const previous=this.draft.actions.at(-1);
  if(previous&&['fill','scroll'].includes(step.type)&&previous.type===step.type&&previous.page===step.page&&JSON.stringify(previous.target)===JSON.stringify(target))this.draft.actions.pop();
  const parsed=workflowSchema.safeParse({...this.draft,actions:[...this.draft.actions,step]});
  if(parsed.success){this.draft=parsed.data;this.state.draft=this.draft;}else this.state.error='Unsupported or sensitive action excluded from recording';
  this.changed();
 }
 command(command:string,url:string){
  if(this.config.kind!=='record')throw new Error('This session is playback only');
  if(command==='record'){
   if(!['Not Recording','Recorded'].includes(this.state.state))throw new Error('Recording already active');
   if(this.draft)throw new Error('Save or discard the existing recording first');
   const now=new Date().toISOString(),path=new URL(url).pathname;
   this.draft={schemaVersion:1,id:randomUUID(),name:'Untitled workflow',description:'',origin:this.options.scope.origin,paths:this.options.scope.paths,createdAt:now,updatedAt:now,revision:1,variables:[],validation:unvalidated(),actions:[{id:randomUUID(),type:'navigate',page:path,expectedPath:path,timeoutMs:this.options.config.timeoutMs}]};
   this.state.state='Recording';
  }else if(command==='pause-recording'&&this.state.state==='Recording')this.state.state='Paused';
  else if(command==='resume-recording'&&this.state.state==='Paused'){
   if(this.draft?.actions.at(-1)?.expectedPath!==new URL(url).pathname)throw new Error('Return to the last recorded page before resuming');this.state.state='Recording';
  }else if(command==='stop-recording'&&['Recording','Paused'].includes(this.state.state))this.state.state='Recorded';
  else if(command==='discard-recording'){this.draft=null;this.state.state='Not Recording';this.state.error='';}
  else throw new Error('Invalid recording transition');
  this.state.draft=this.draft;this.changed();
 }
 async run(pages:Page[]){
  if(this.config.kind==='record')return;
  this.active=true;this.state.state=this.config.kind==='validate'?'Validation Running':'Executing';
  const began=performance.now();
  await Promise.all(pages.map(async(page,index)=>{
   let seed=((this.config.seed-1+index*7919)%2147483646)+1;const random=()=>((seed=seed*16807%2147483647)-1)/2147483646;
   let choice=index%this.workflows.length;
   if(this.config.distribution==='weighted'){let n=random()*this.config.weights.reduce((a,b)=>a+b,0);choice=this.config.weights.findIndex(w=>(n-=w)<0);}
   const w=this.workflows[choice]!;
   const record={id:String(index+1),workflow:w.name,state:'Executing',currentAction:0,completed:0,failed:0,completedWorkflows:0,failedWorkflows:0,elapsedMs:0,error:''};this.state.workers.push(record);this.changed();
   const expires=performance.now()+this.config.durationSeconds*1000;
   let failedStep='';
   const clock=setInterval(()=>{record.elapsedMs=performance.now()-began;this.changed();},500);
   const timer=setTimeout(()=>{if(record.state==='Executing'){record.error='Session duration expired before workflow completion';void page.close();}},this.config.durationSeconds*1000);
   const sleep=async(ms:number)=>{await delay(Math.max(0,Math.min(ms,expires-performance.now())),undefined,{signal:this.abort.signal});if(performance.now()>=expires&&record.state==='Executing')throw new Error('Session duration expired');};
   try{
    do{
     for(const [i,step] of w.actions.entries()){
      if(this.abort.signal.aborted)throw new Error('Cancelled');failedStep=step.id;record.currentAction=i+1;this.changed();
      if(i>0&&this.config.kind!=='validate')await sleep(this.config.paceMinMs+Math.floor(random()*(this.config.paceMaxMs-this.config.paceMinMs+1)));
      const value=step.variable?w.variables.find(v=>v.name===step.variable)!.values[w.variables.find(v=>v.name===step.variable)!.values.length===1?0:index]:step.value;
      page.setDefaultTimeout(step.timeoutMs);page.setDefaultNavigationTimeout(step.timeoutMs);
      const action={...step,type:step.type==='navigate'?'link':step.type,...step.type==='navigate'?{url:w.origin+step.page}:{},page:w.origin+step.page,expectedURL:w.origin+step.expectedPath,sequence:++this.sequence,timestamp:new Date().toISOString(),received:performance.now(),...value!==undefined?{value}:{}};
      if(step.type==='wait'){
       const t=step.target!;const locator=t.kind==='testid'?page.getByTestId(t.value):t.kind==='id'?page.locator(`[id=${JSON.stringify(t.value)}]`):t.kind==='label'?page.getByLabel(t.value,{exact:true}):page.getByRole(t.role??'button',{name:t.value,exact:true});
       if(page.url()!==action.page)throw new Error('Wait page diverged');await locator.waitFor({state:'visible',timeout:step.timeoutMs});if(await locator.count()!==1)throw new Error('Wait locator is ambiguous');
       }else {let deadline:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([this.execute(page,action as Action),new Promise<never>((_,reject)=>{deadline=setTimeout(()=>{void page.close();const e=new Error('Action timed out');e.name='TimeoutError';reject(e);},step.timeoutMs);})]);}finally{clearTimeout(deadline);}}
      record.completed++;record.elapsedMs=performance.now()-began;this.changed();
     }
     failedStep='';record.completedWorkflows++;this.changed();
     if(this.config.kind==='validate')break;
     record.state='Ready';await sleep(this.config.repeat?this.config.idleMs:Math.max(0,expires-performance.now()));
     if(this.config.repeat&&performance.now()<expires)record.state='Executing';
    }while(this.config.repeat&&performance.now()<expires);
    record.state='Completed';
   }catch(e){record.state=this.abort.signal.aborted?'Cancelled':'Failed';if(record.state==='Failed'){record.failed++;record.failedWorkflows++;}record.error=record.error||(this.abort.signal.aborted?'Execution cancelled':e instanceof Error&&e.name==='TimeoutError'?'Action timed out; inspect the current step locator and page readiness':e instanceof Error&&['Session duration expired','Wait page diverged','Wait locator is ambiguous'].includes(e.message)?e.message:'Action failed; inspect the current step locator, public-field permissions and expected page');}
   finally{clearInterval(clock);clearTimeout(timer);record.elapsedMs=performance.now()-began;
    if(this.config.kind==='validate')try{this.store.validation(w,{state:record.state==='Completed'?'validated':record.state==='Cancelled'?'cancelled':'failed',at:new Date().toISOString(),revision:w.revision,completed:record.completed,failedStep,error:record.error,durationMs:record.elapsedMs});}catch{record.state='Failed';record.error='Saved revision changed; revalidate the workflow';}
    this.changed();
   }
  }));
  this.active=false;this.state.state=this.abort.signal.aborted?'Cancelled':this.state.workers.some(w=>w.state==='Failed')?'Failed':this.config.kind==='validate'?'Validated':'Completed';this.changed();
 }
 cancel(){this.abort.abort();if(this.active)this.state.state='Cancelled';else if(['Recording','Paused'].includes(this.state.state))this.state.state='Recorded';this.changed();}
 close(){this.store.close();}
}
