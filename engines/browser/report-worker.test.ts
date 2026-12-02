import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {reportErrorCode} from './report-errors.ts';

function observation(state='running',completed=3){return {mode:'mirror',configuration:{target:'http://127.0.0.1/',profile:'custom'},environment:{os:'windows',arch:'amd64',runtime:'test',cpus:4,totalMiB:8192},elapsedMs:2000,snapshot:{id:'d'.repeat(32),state,cleanup:state==='running'?'pending':'complete',configured:1,contexts:state==='running'?2:0,completed,failed:1,workers:[],error:state==='failed'?'forced termination':''}};}
async function worker(){
 const child=spawn(process.execPath,['engines/browser/report-worker.ts'],{stdio:['pipe','pipe','pipe'],windowsHide:true});child.stderr.resume();
 const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();const exit=once(child,'exit');
 return {child,exit,async call(q:unknown){child.stdin.write(JSON.stringify(q)+'\n');const line=await lines.next();assert.equal(line.done,false);return JSON.parse(line.value!);},async close(){child.stdin.end();await exit;}};
}
test('worker preserves sanitized SQLite failure, rolls back and can persist forced terminal state', {timeout:15000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mirrorload-worker-'));const w=await worker();let db:DatabaseSync|undefined;
 try{
  assert.ok((await w.call({operation:'init',directory:dir})).result);
  await w.call({operation:'observe',input:observation()});
  db=new DatabaseSync(join(dir,'reports.sqlite'));
  db.exec("CREATE TRIGGER deny_update BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT,'PRIVATE_PATH_CANARY'); END;");
  const failed=await w.call({operation:'observe',input:observation('failed',7)});
  assert.equal(failed.code,'SQLITE_CONSTRAINT');assert.ok(!JSON.stringify(failed).includes('PRIVATE_PATH_CANARY'));
  assert.equal((await w.call({operation:'get',id:'d'.repeat(32)})).result.metrics.completed,3);
  db.exec('DROP TRIGGER deny_update');
  assert.equal((await w.call({operation:'observe',input:observation('failed',7)})).result.saved,true);
  const report=(await w.call({operation:'get',id:'d'.repeat(32)})).result;assert.equal(report.state,'failed');assert.equal(report.metrics.completed,7);
  for(const format of ['json','csv','html']){const result=await w.call({operation:'export',id:report.id,format});assert.ok(result.result.content.includes('failed'));if(format==='json')assert.deepEqual(JSON.parse(result.result.content).report,report);}
 }finally{db?.close();await w.close();rmSync(dir,{recursive:true,force:true});}
});
test('adapter death recovers committed Mirror counters as interrupted, never invented final totals', {timeout:15000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mirrorload-worker-loss-'));let w=await worker();
 try{
  await w.call({operation:'init',directory:dir});await w.call({operation:'observe',input:observation()});w.child.kill();await w.exit;
  w=await worker();const recovered=await w.call({operation:'init',directory:dir});assert.equal(recovered.result.recovered,1);
  const report=(await w.call({operation:'get',id:'d'.repeat(32)})).result;assert.equal(report.state,'interrupted');assert.equal(report.endedAt,null);assert.equal(report.metrics.completed,3);assert.equal(report.metrics.rps,null);assert.ok(report.errors.some((e:string)=>e.includes('Final counters unavailable')));
  assert.equal(JSON.parse((await w.call({operation:'export',id:report.id,format:'json'})).result.content).report.state,'interrupted');
 }finally{await w.close();rmSync(dir,{recursive:true,force:true});}
});
test('report error codes expose neither arbitrary messages nor paths',()=>{assert.equal(reportErrorCode(new Error('C:/PRIVATE')), 'REPORT_OPERATION_FAILED');assert.equal(reportErrorCode({errcode:13,message:'PRIVATE'}),'SQLITE_FULL');assert.equal(reportErrorCode({errcode:5}),'SQLITE_BUSY');});
