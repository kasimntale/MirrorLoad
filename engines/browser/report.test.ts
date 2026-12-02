import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ReportStore } from './report-store.ts';
import { project, exportReport, compare, reportSchema } from './report-model.ts';

function observation(id='a'.repeat(32),state='running'){
 return {mode:'independent',configuration:{target:'https://name:secret@example.test/private?token=CANARY#fragment',profile:'balanced',users:2,maxRps:10,workflowDirectory:'C:/private/CANARY',guided:{variables:['CANARY']}},environment:{os:'windows',arch:'amd64',runtime:'go-test',cpus:4,totalMiB:8192},snapshot:{id,state,configured:2,started:1,active:1,peakActive:1,elapsedMs:2000,metrics:{total:10,success:6,failed:3,cancelled:1,httpErrors:1,networkFailures:1,timeouts:1,bodyFailures:0,rps:5,averageMs:2,p50Ms:2,p95Ms:4,p99Ms:4,samples:7,status:{200:6,500:1}},sessions:[{id:'CANARY',state:'running',path:'/CANARY',requests:10,error:'CANARY'}]}};
}
function withStore(f:(s:ReportStore,dir:string)=>void){const dir=mkdtempSync(join(tmpdir(),'mirrorload-reports-'));let s:ReportStore|undefined;try{s=new ReportStore(dir);f(s,dir);}finally{s?.close();rmSync(dir,{recursive:true,force:true});}}
test('projection keeps disjoint counters, requested/admitted/active and null telemetry',()=>{
 const r=project(observation());assert.equal(r.metrics.dispatched,10);assert.equal(r.metrics.operations,10);assert.equal(r.metrics.requested,2);assert.equal(r.metrics.admitted,1);assert.equal(r.metrics.cpuPercent,null);assert.equal(r.metrics.httpErrors,1);assert.equal(r.metrics.cancelled,1);assert.equal(r.targetOrigin,'https://example.test');assert.ok(!JSON.stringify(r).includes('CANARY'));assert.ok(!JSON.stringify(r).includes('secret'));
});
test('report timestamps use engine execution clocks rather than persistence time',()=>{const q=observation();const r=project({...q,snapshot:{...q.snapshot,state:'completed',startedAt:'2026-11-11T08:00:00.000Z',endedAt:'2026-11-11T08:00:02.000Z'}});assert.equal(r.startedAt,'2026-11-11T08:00:00.000Z');assert.equal(r.endedAt,'2026-11-11T08:00:02.000Z');assert.equal(r.elapsedMs,2000);assert.notEqual(r.savedAt,r.endedAt);});
test('HTTP empty latency and browser measurements are not zero-filled or mixed',()=>{
 const q=observation();q.snapshot.metrics.samples=0;assert.equal(project(q).metrics.p95Ms,null);
 const r=project({...q,mode:'mirror',snapshot:{id:q.snapshot.id,state:'stopped',configured:2,contexts:0,completed:3,failed:1,startupMs:500,workers:[]}});
 assert.equal(r.metrics.rps,null);assert.equal(r.metrics.dispatched,null);assert.equal(r.metrics.operations,4);assert.equal(r.metrics.cpuPercent,null);
});
test('guided completion/failure and workflow outcomes remain distinct',()=>{
 const q=observation();const snapshot={id:q.snapshot.id,state:'stopped',configured:1,contexts:0,completed:4,failed:0,guided:{draft:{value:'CANARY'},workers:[{id:'1',state:'Completed',completed:4,failed:0,completedWorkflows:1,failedWorkflows:0,elapsedMs:300}]}};
 const r=project({...q,mode:'guided',snapshot});assert.equal(r.state,'completed');assert.equal(r.metrics.completedWorkflows,1);assert.equal(r.metrics.timeouts,null);assert.ok(!JSON.stringify(r).includes('CANARY'));
 snapshot.guided.workers[0]!.failedWorkflows=1;snapshot.guided.workers[0]!.state='Failed';assert.equal(project({...q,mode:'guided',snapshot}).state,'failed');
});
test('SQLite migration, finalization, terminal immutability and restart',()=>withStore((s,dir)=>{
 const q=observation();s.observe(q);assert.equal(s.get(q.snapshot.id).state,'running');s.observe(observation(q.snapshot.id,'completed'));s.observe(q);assert.equal(s.get(q.snapshot.id).state,'completed');
 s.close();const again=new ReportStore(dir);try{assert.equal(again.get(q.snapshot.id).metrics.operations,10);assert.equal(again.recover().recovered,0);}finally{again.close();}
}));
test('another adapter cannot interrupt live history; ownership is released on close',()=>withStore((s,dir)=>{s.observe(observation());assert.throws(()=>new ReportStore(dir),/another MirrorLoad/);assert.equal(s.get('a'.repeat(32)).state,'running');s.close();const next=new ReportStore(dir);try{assert.equal(next.recover().recovered,1);}finally{next.close();}}));
test('closed database backup restores exact terminal reports and retention policy',()=>withStore((s,dir)=>{
 s.setPolicy({maxRuns:12,maxBytes:1000000,days:14});s.observe(observation('a'.repeat(32),'completed'));
 const expected=s.get('a'.repeat(32)),policy=s.policy();s.close();
 const restoredDirectory=mkdtempSync(join(tmpdir(),'mirrorload-report-restore-'));let restored:ReportStore|undefined;
 try{copyFileSync(join(dir,'reports.sqlite'),join(restoredDirectory,'reports.sqlite'));restored=new ReportStore(restoredDirectory);assert.equal(restored.recover().recovered,0);assert.deepEqual(restored.get(expected.id),expected);assert.deepEqual(restored.policy(),policy);}
 finally{restored?.close();rmSync(restoredDirectory,{recursive:true,force:true});}
}));
test('SQLite pager full preserves committed reports and recovers after capacity is restored',()=>withStore(s=>{
 s.observe(observation('a'.repeat(32),'completed'));const expected=s.get('a'.repeat(32));
 // Fault injection at the SQLite pager, without exhausting the host filesystem.
 const db=Reflect.get(s,'db') as DatabaseSync;
 const pages=Number(db.prepare('PRAGMA page_count').get()!['page_count']);
 db.exec(`PRAGMA max_page_count=${pages}`);
 let failure:unknown,failedId='';
 for(let i=1;i<=50;i++){const id=i.toString(16).padStart(32,'0');try{s.observe(observation(id,'completed'));}catch(e){failure=e;failedId=id;break;}}
 assert.ok(failure instanceof Error,'bounded SQLite pager must reject growth');assert.match(failure.message,/full/i);
 assert.deepEqual(s.get(expected.id),expected);assert.throws(()=>s.get(failedId),/not found/i);
 db.exec(`PRAGMA max_page_count=${pages+128}`);s.observe(observation(failedId,'completed'));assert.equal(s.get(failedId).metrics.operations,10);
}));
test('restart recovery marks incomplete rows interrupted without inventing end time or totals',()=>withStore(s=>{
 const q=observation();s.observe(q);assert.equal(s.recover().recovered,1);const r=s.get(q.snapshot.id);assert.equal(r.state,'interrupted');assert.equal(r.endedAt,null);assert.equal(r.metrics.operations,10);
}));
test('an unconfirmed live teardown has no fabricated end timestamp',()=>{const q=observation();const r=project({...q,snapshot:{...q.snapshot,state:'interrupted'}});assert.equal(r.state,'interrupted');assert.equal(r.endedAt,null);assert.equal(r.metrics.operations,10);});
test('stale observations and backwards lifecycle transitions roll back',()=>withStore(s=>{const q=observation();s.observe(q);q.snapshot.elapsedMs=100;assert.throws(()=>s.observe(q),/Stale/);q.snapshot.elapsedMs=2000;q.snapshot.state='ready';assert.throws(()=>s.observe(q),/transition/);assert.equal(s.get(q.snapshot.id).state,'running');}));
test('bounded samples preserve gaps and count discarded observations',()=>{
 let r=project(observation());for(let i=1;i<130;i++){const q=observation();q.snapshot.elapsedMs=2000+i*3000;r=project(q,r);}assert.equal(r.samples.length,120);assert.equal(r.discardedSamples,10);assert.equal(r.samples[1]!.elapsedMs-r.samples[0]!.elapsedMs,3000);
});
test('retention, filtering, paging and safe active deletion',()=>withStore(s=>{
 s.setPolicy({maxRuns:2,maxBytes:500000,days:30});for(let i=0;i<3;i++)s.observe(observation(String(i).repeat(32),'completed'));
 assert.equal(s.list({}).reports.length,2);assert.equal(s.list({mode:'mirror'}).reports.length,0);
 const q=observation();s.observe(q);s.delete([q.snapshot.id]);assert.equal(s.get(q.snapshot.id).state,'running');s.delete([],true);assert.equal(s.list({}).reports.length,1);
}));
test('corrupt rows are isolated; future schema refuses migration',()=>withStore((s,dir)=>{
 const db=new DatabaseSync(join(dir,'reports.sqlite'));try{db.prepare('INSERT INTO runs VALUES(?,?,?,?,?,?)').run('b'.repeat(32),'2026','mirror','failed','example','{broken');assert.equal(s.list({}).invalid.length,1);assert.throws(()=>s.get('b'.repeat(32)));db.prepare('UPDATE runs SET state=? WHERE id=?').run('running','b'.repeat(32));assert.equal(s.recover().invalid.length,1);s.delete(['b'.repeat(32)]);assert.equal(s.list({}).invalid.length,0);db.exec('PRAGMA user_version=999');s.close();assert.throws(()=>new ReportStore(dir),/version/);}finally{db.close();}
}));
test('transaction failure rolls back and invalid storage path fails explicitly',()=>withStore((s,dir)=>{
 const db=new DatabaseSync(join(dir,'reports.sqlite'));try{db.exec("CREATE TRIGGER refuse BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT,'simulated disk failure'); END;");assert.throws(()=>s.observe(observation()));assert.equal(s.list({}).reports.length,0);db.exec('DROP TRIGGER refuse');s.observe(observation());assert.equal(s.list({}).reports.length,1);}finally{db.close();}
 const file=join(dir,'file');writeFileSync(file,'not a directory');assert.throws(()=>new ReportStore(file));
}));
test('a rollback error cannot replace the original SQLite transaction error',()=>withStore(s=>{
 const db=Reflect.get(s,'db') as DatabaseSync;const original=db.exec.bind(db);
 original("CREATE TRIGGER refuse BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT,'original transaction failure'); END;");
 db.exec=(sql:string)=>{if(sql==='ROLLBACK')throw new Error('secondary rollback failure');return original(sql);};
 try{assert.throws(()=>s.observe(observation()),/original transaction failure/);}finally{db.exec=original;if(db.isTransaction)db.exec('ROLLBACK');}
}));
test('all exports share validated totals and omit sensitive payloads; HTML escapes strings',()=>{
 const r=project(observation());r.errors=['<img src=x onerror=alert(1)>'];const json=JSON.parse(exportReport(r,'json'));assert.equal(json.report.metrics.operations,r.metrics.operations);assert.ok(json.metricDefinitions.p95Ms.includes('Approximate'));
 const html=exportReport(r,'html');assert.ok(html.includes('&lt;img'));assert.ok(!html.includes('<img'));assert.ok(!html.includes('<script'));assert.ok(html.includes('Content-Security-Policy'));
 const csv=exportReport(r,'csv');assert.ok(csv.includes('"operations","10"'));for(const format of ['json','csv','html'] as const)assert.ok(!exportReport(r,format).includes('CANARY'));
 assert.throws(()=>exportReport({...r,schemaVersion:9},'json'));
});
test('comparisons reject cross-mode deltas and zero percent denominators',()=>{
 const a=project(observation()),b=structuredClone(a);b.metrics.completed=12;assert.equal(compare(a,b).metrics.find(m=>m.key==='completed')!.percent,100);b.mode='mirror';assert.equal(compare(a,b).metrics.find(m=>m.key==='completed')!.delta,null);assert.ok(compare(a,b).warnings.includes('mode differs'));a.metrics.failed=0;b.mode=a.mode;assert.equal(compare(a,b).metrics.find(m=>m.key==='failed')!.percent,null);assert.ok(reportSchema.safeParse(a).success);
});
test('CSV quotes fields, protects formulas and bounds full sampled exports',()=>{
 let r=project(observation());r.stopReason='=HYPERLINK("evil")';assert.ok(exportReport(r,'csv').includes("\"'=HYPERLINK(\"\"evil\"\")\""));
 for(let i=1;i<120;i++){const q=observation();q.snapshot.elapsedMs=2000+i*2000;r=project(q,r);}
 for(const format of ['json','csv','html'] as const)assert.ok(Buffer.byteLength(JSON.stringify({result:{content:exportReport(r,format)}}))<240000,format+' exceeds IPC budget');
});

