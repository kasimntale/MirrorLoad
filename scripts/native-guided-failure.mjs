import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const artifacts='artifacts/native-guided-failure/'+Date.now();
await mkdir(artifacts,{recursive:true});
process.env.MIRRORLOAD_NATIVE_ARTIFACTS=artifacts;
const {launch,until}=await import('./native-driver.mjs');
const {verifyNativeReport}=await import('./verify-native-report.mjs');
let app,terminal;
try{
 app=await launch();
 const invoke=(name,args={})=>app.evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(name)},${JSON.stringify(args)})`);
 const command=(operation,payload={})=>invoke('test_command',{operation,payload});
 await until(async()=>(await command('reports',{operation:'init'})).ready,'report readiness');
 const settings=await invoke('load_settings');settings.profile='custom';settings.budgets.custom={cpuPercent:60,memoryPercent:30,reserveMiB:512};await invoke('save_settings',{settings});
 const proof=await command('fixture'),now=new Date().toISOString();
 const workflow={schemaVersion:1,id:randomUUID(),name:'Controlled missing element',description:'Local failure fixture',origin:proof.scope.origin,paths:['/mirror'],createdAt:now,updatedAt:now,revision:1,variables:[],validation:{state:'unvalidated',at:'',revision:0,completed:0,failedStep:'',error:'',durationMs:0},actions:[{id:randomUUID(),type:'navigate',page:'/mirror',expectedPath:'/mirror',timeoutMs:10000},{id:randomUUID(),type:'wait',page:'/mirror',expectedPath:'/mirror',target:{kind:'id',value:'missing-fixture-element'},timeoutMs:500}]};
 const saved=await command('workflow-storage',{operation:'save',workflow});
 await until(async()=>{const h=await invoke('hardware_info');return h.availableMemory/1048576>1450;},'validation memory headroom',90000);
 await command('browser-start',{target:proof.scope.origin+'/mirror',workers:1,timeoutMs:10000,maxRps:10,policy:'barrier',profile:'custom',channel:'msedge',guided:{kind:'validate',ids:[saved.id],weights:[],distribution:'single',paceMinMs:0,paceMaxMs:0,durationSeconds:90,repeat:false,idleMs:0,seed:1}});
 terminal=await until(async()=>{const s=await command('browser-status');return s.cleanup==='complete'&&s;},'failed workflow cleanup',60000);
 assert.equal(terminal.guided.state,'Failed',JSON.stringify(terminal));
 assert.equal(terminal.guided.workers.length,1);
 assert.equal(terminal.guided.workers[0].completed,1,'fixture navigation must finish before the intended missing-element failure');
 assert.equal(terminal.guided.workers[0].failed,1);
 const report=await verifyNativeReport(app,terminal,'guided',artifacts);
 assert.equal(report.state,'failed');assert.equal(report.metrics.failedWorkflows,1);assert.ok(report.metrics.failed>=1);
 const stats=await command('fixture-stats');assert.ok(stats.requests>0);
 await app.close();app=null;
 await writeFile(artifacts+'/result.json',JSON.stringify({status:'passed',reportId:report.id,failedWorkflows:report.metrics.failedWorkflows,failedActions:report.metrics.failed,requests:stats.requests},null,2));
 console.log(JSON.stringify({status:'passed',artifacts}));
}catch(error){await writeFile(artifacts+'/failure.json',JSON.stringify({error:String(error),terminal,ui:app?await app.evaluate('document.body.innerText').catch(()=>null):null,logs:app?.logs()},null,2));throw error;}
finally{if(app)await app.close().catch(()=>app.child.kill());}
