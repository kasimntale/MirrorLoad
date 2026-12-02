import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

/** Real native IPC and SQLite assertions; generation exports are distinguished from dialog tests. */
export async function verifyNativeReport(app,snapshot,mode,directory){
 const {until}=await import('./native-driver.mjs');
 const command=payload=>app.evaluate(`window.__TAURI_INTERNALS__.invoke('test_command',{operation:'reports',payload:${JSON.stringify(payload)}})`);
 const report=await until(async()=>{const r=await command({operation:'get',id:snapshot.id});return ['completed','cancelled','failed'].includes(r.state)&&r;},'durable terminal report',20000);
 assert.equal(report.mode,mode);assert.equal(report.metrics.requested,snapshot.configured);
 if(snapshot.state==='failed')assert.equal(report.state,'failed','forced failure must not be persisted as successful completion or cancellation');
 if(mode==='mirror'&&snapshot.state==='stopped')assert.equal(report.state,'cancelled');
 assert.equal(report.metrics.completed,mode==='independent'?snapshot.metrics.success:snapshot.completed);
 assert.equal(report.metrics.failed,mode==='independent'?snapshot.metrics.failed:snapshot.failed);
 if(mode==='independent'){assert.equal(report.metrics.dispatched,snapshot.metrics.total);assert.equal(report.metrics.peakActive,snapshot.peakActive);}
 if(mode==='guided'){assert.equal(report.metrics.completedWorkflows,snapshot.guided.workers.reduce((n,w)=>n+w.completedWorkflows,0));assert.equal(report.metrics.failedWorkflows,snapshot.guided.workers.reduce((n,w)=>n+w.failedWorkflows,0));}
 await mkdir(directory,{recursive:true});
 for(const format of ['json','csv','html']){const result=await command({operation:'export',id:snapshot.id,format});await writeFile(path.join(directory,`report-${snapshot.id}.${format}`),result.content);if(format==='json')assert.deepEqual(JSON.parse(result.content).report,report);}
 return report;
}
