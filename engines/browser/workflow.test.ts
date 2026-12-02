import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { WorkflowStore } from './workflow-store.ts';
import { workflowSchema,guidedSchema,unvalidated,type Workflow } from './workflow.ts';
const draft=():Workflow=>({schemaVersion:1,id:randomUUID(),name:'Journey',description:'',origin:'http://127.0.0.1:4321',paths:['/mirror'],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:1,actions:[{id:randomUUID(),type:'navigate',page:'/mirror',expectedPath:'/mirror',timeoutMs:1000}],variables:[],validation:unvalidated()});
test('SQLite CRUD, restart, atomic revision conflict, duplicate and validation invalidation',()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-workflow-'));let store=new WorkflowStore(directory);
 try{let w=store.save(draft());store.close();store=new WorkflowStore(directory);assert.deepEqual(store.get(w.id),w);
 w=store.validation(w,{...unvalidated(),state:'validated',revision:w.revision});assert.equal(store.get(w.id).validation.state,'validated');
 const old=w;w=store.save({...w,name:'Updated'});assert.equal(w.validation.state,'unvalidated');assert.equal(w.revision,2);assert.throws(()=>store.save(old),/changed/);assert.throws(()=>store.validation(old,old.validation),/changed/);
 const copy=store.duplicate(w.id);assert.notEqual(copy.id,w.id);assert.equal(copy.validation.state,'unvalidated');store.delete(copy.id);assert.equal(store.list().workflows.length,1);store.delete(w.id);assert.equal(store.list().workflows.length,0);
 }finally{store.close();rmSync(directory,{recursive:true,force:true});}
});
test('schema rejects unsafe, unsupported, missing-variable and out-of-scope actions',()=>{
 const w=draft();assert.equal(workflowSchema.safeParse({...w,schemaVersion:2}).success,false);
 for(const action of [{...w.actions[0],type:'script'},{...w.actions[0],page:'/outside'},{...w.actions[0],type:'fill',target:{kind:'id',value:'password'},value:'secret'},{...w.actions[0],type:'fill',target:{kind:'id',value:'public'},variable:'missing'}])assert.equal(workflowSchema.safeParse({...w,actions:[w.actions[0],action]}).success,false);
 assert.equal(workflowSchema.safeParse({...w,actions:[w.actions[0],w.actions[0]]}).success,false);
});
test('malformed records are isolated and unknown database migrations fail closed',()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-workflow-'));const store=new WorkflowStore(directory);store.save(draft());store.close();
 const db=new DatabaseSync(join(directory,'workflows.sqlite'));db.prepare('INSERT INTO workflows VALUES(?,?)').run(randomUUID(),'{broken');db.close();
 const restored=new WorkflowStore(directory);assert.equal(restored.list().workflows.length,1);assert.equal(restored.list().invalid.length,1);restored.close();
 const future=new DatabaseSync(join(directory,'workflows.sqlite'));future.exec('PRAGMA user_version=99');future.close();assert.throws(()=>new WorkflowStore(directory),/version/);rmSync(directory,{recursive:true,force:true});
});
test('distribution, duration and pacing fail closed',()=>{
 const g={kind:'execute',ids:[randomUUID()],weights:[1],distribution:'weighted',paceMinMs:10,paceMaxMs:100,durationSeconds:90,repeat:false,idleMs:0,seed:1};
 assert.ok(guidedSchema.safeParse(g).success);for(const patch of [{durationSeconds:89},{weights:[0]},{weights:[]},{paceMaxMs:1},{ids:[]}])assert.equal(guidedSchema.safeParse({...g,...patch}).success,false);
});
import { GuidedRuntime } from './guided.ts';
import type { Start, Action } from './contracts.ts';

test('record lifecycle, coalescing, bounded draft, cancellation and no mirror dispatch',()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-recording-'));
 const options:Start={type:'start',id:'test',gate:'http://127.0.0.1:1',token:'a'.repeat(32),scope:{origin:'http://127.0.0.1:4321',environment:'local-fixture',paths:['/mirror'],maxUsers:3,maxRps:20,expires:Math.floor(Date.now()/1000)+600},config:{target:'http://127.0.0.1:4321/mirror',workers:1,timeoutMs:1000,maxRps:10,policy:'independent',profile:'custom',channel:'msedge',resources:{cpus:4,totalMiB:8000,availableMiB:4000,cpuPercent:60,memoryPercent:30,reserveMiB:512},workflowDirectory:directory,guided:{kind:'record',ids:[],weights:[],distribution:'single',paceMinMs:0,paceMaxMs:0,durationSeconds:90,repeat:false,idleMs:0,seed:1}}};
 const runtime=new GuidedRuntime(options,()=>{},async()=>{throw new Error('Recording may not replay');});
 const action:Action={id:randomUUID(),type:'fill',page:options.config.target,expectedURL:options.config.target,target:{kind:'id',value:'public-value'},value:'first',sequence:1,timestamp:new Date().toISOString(),timeoutMs:1000,received:0};
 try{assert.throws(()=>runtime.command('pause-recording',action.page),/transition/);runtime.command('record',action.page);runtime.record(action);runtime.record({...action,value:'second'});let draft=workflowSchema.parse(runtime.state.draft);assert.equal(draft.actions.length,2);assert.equal(draft.actions[1]?.value,'second');
 runtime.command('pause-recording',action.page);runtime.record({...action,value:'excluded'});assert.equal(workflowSchema.parse(runtime.state.draft).actions[1]?.value,'second');runtime.command('resume-recording',action.page);runtime.record({...action,target:{kind:'id',value:'password'},value:'NEVER'});assert.ok(!JSON.stringify(runtime.state.draft).includes('NEVER'));runtime.cancel();assert.equal(runtime.state.state,'Recorded');runtime.command('discard-recording',action.page);assert.equal(runtime.state.draft,null);
 }finally{runtime.close();rmSync(directory,{recursive:true,force:true});}
});
import type { Page } from 'playwright-core';
import { setTimeout as wait } from 'node:timers/promises';
function runtimeOptions(directory:string,ids:string[],kind:'execute'|'validate'='execute'):Start{return {type:'start',id:'unit',gate:'http://127.0.0.1:1',token:'b'.repeat(32),scope:{origin:'http://127.0.0.1:4321',environment:'local-fixture',paths:['/mirror'],maxUsers:3,maxRps:20,expires:Math.floor(Date.now()/1000)+600},config:{target:'http://127.0.0.1:4321/mirror',workers:kind==='validate'?1:2,timeoutMs:1000,maxRps:10,policy:'independent',profile:'custom',channel:'msedge',resources:{cpus:4,totalMiB:8000,availableMiB:4000,cpuPercent:60,memoryPercent:30,reserveMiB:512},workflowDirectory:directory,guided:{kind,ids,weights:[],distribution:kind==='validate'?'single':'equal',paceMinMs:20,paceMaxMs:80,durationSeconds:90,repeat:false,idleMs:0,seed:1}}};}
const pageDouble=()=>({setDefaultTimeout(){},setDefaultNavigationTimeout(){},async close(){}} as unknown as Page);
test('independent scheduler isolates a failed worker, assigns workflows and cancels idle peers (unit doubles)',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-schedule-'));const store=new WorkflowStore(directory);
 const workflows=['A','B'].map(name=>{let w=draft();w.name=name;w.actions.push({id:randomUUID(),type:'fill',page:'/mirror',expectedPath:'/mirror',target:{kind:'id',value:'public-value'},variable:'keyword',timeoutMs:1000});w.variables=[{name:'keyword',values:['first','second']}];w=store.save(w);return store.validation(w,{...unvalidated(),state:'validated',revision:w.revision});});store.close();
 const pages=[pageDouble(),pageDouble()],events:{worker:number;value:string|undefined;time:number}[]=[];
 const runtime=new GuidedRuntime(runtimeOptions(directory,workflows.map(w=>w.id)),()=>{},async(p,a)=>{if(a.type==='fill'){events.push({worker:pages.indexOf(p),value:a.value,time:performance.now()});if(p===pages[1])throw new Error('deliberate unit failure');}});
 try{const run=runtime.run(pages);const end=Date.now()+3000;while(runtime.state.workers.filter(w=>['Ready','Failed'].includes(w.state)).length<2&&Date.now()<end)await wait(10);
 assert.deepEqual(runtime.state.workers.map(w=>w.workflow),['A','B']);assert.equal(runtime.state.workers[0]?.completedWorkflows,1);assert.equal(runtime.state.workers[1]?.failed,1);assert.equal(events.find(e=>e.worker===0)?.value,'first');assert.equal(events.find(e=>e.worker===1)?.value,'second');assert.notEqual(events[0]?.time,events[1]?.time);runtime.cancel();await run;assert.equal(runtime.state.workers[0]?.state,'Cancelled');assert.equal(runtime.state.workers[1]?.state,'Failed');
 }finally{runtime.cancel();runtime.close();rmSync(directory,{recursive:true,force:true});}
});
test('stale and foreign-scope workflow execution is denied before scheduling',()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-stale-'));const store=new WorkflowStore(directory);let w=store.save(draft());
 try{assert.throws(()=>new GuidedRuntime(runtimeOptions(directory,[w.id]),()=>{},async()=>{}),/Validate each/);w=store.validation(w,{...unvalidated(),state:'validated',revision:w.revision});const options=runtimeOptions(directory,[w.id]);options.scope.origin='http://127.0.0.1:4322';assert.throws(()=>new GuidedRuntime(options,()=>{},async()=>{}),/authorization/);
 }finally{store.close();/* failed constructors close their database handle */rmSync(directory,{recursive:true,force:true});}
});
test('cancelled validation persists cancellation and never marks success (unit page)',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-validation-cancel-'));const store=new WorkflowStore(directory);const w=store.save(draft());store.close();let entered=false;
 const runtime=new GuidedRuntime(runtimeOptions(directory,[w.id],'validate'),()=>{},async()=>{entered=true;await wait(50);throw new Error('closed by test cancellation');});
 try{const running=runtime.run([pageDouble()]);while(!entered)await wait(1);runtime.cancel();await running;assert.equal(runtime.state.state,'Cancelled');const reader=new WorkflowStore(directory);try{assert.equal(reader.get(w.id).validation.state,'cancelled');assert.equal(reader.get(w.id).validation.completed,0);}finally{reader.close();}}
 finally{runtime.close();rmSync(directory,{recursive:true,force:true});}
});
test('weighted selection and explicit repetition use independent worker schedules (unit pages)',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'mirrorload-weighted-'));const store=new WorkflowStore(directory);const workflows=['Weighted A','Weighted B'].map(name=>{const w=store.save({...draft(),name});return store.validation(w,{...unvalidated(),state:'validated',revision:w.revision});});store.close();const options=runtimeOptions(directory,workflows.map(w=>w.id));options.config.guided={...(options.config.guided as Record<string,unknown>),distribution:'weighted',weights:[1000,1],repeat:true,idleMs:10};
 const runtime=new GuidedRuntime(options,()=>{},async()=>{});try{const running=runtime.run([pageDouble(),pageDouble()]);const deadline=Date.now()+3000;while(!runtime.state.workers.every(w=>w.completedWorkflows>=2)&&Date.now()<deadline)await wait(10);assert.deepEqual(runtime.state.workers.map(w=>w.workflow),['Weighted A','Weighted A']);assert.ok(runtime.state.workers.every(w=>w.completedWorkflows>=2));runtime.cancel();await running;}finally{runtime.cancel();runtime.close();rmSync(directory,{recursive:true,force:true});}
});
