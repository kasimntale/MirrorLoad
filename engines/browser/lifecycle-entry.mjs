// Diagnostic wrapper for the failure-injection harness, not the product worker.
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import childProcess from 'node:child_process';
import {appendFileSync} from 'node:fs';
const directory=process.env.MIRRORLOAD_LIFECYCLE_DIRECTORY;
if(!directory||!path.isAbsolute(directory))throw new Error('Diagnostic directory required');
await mkdir(directory,{recursive:true});
delete process.env.DEBUG;
let count=0;
const record=(event,identity,extra={})=>{if(count++<512){try{appendFileSync(path.join(directory,'process-events.jsonl'),JSON.stringify({run:process.env.MIRRORLOAD_DIAGNOSTIC_RUN_ID,elapsedMs:performance.now(),event,identity,...extra})+'\n');}catch{/* Missing diagnostics invalidate evidence, never block teardown. */}}};
const originalSpawn=childProcess.spawn;
childProcess.spawn=function(...args){const child=originalSpawn.apply(this,args);record('process-created',child.pid??0);child.once('exit',(code,signal)=>record('process-exit',child.pid??0,{code,signal}));child.once('close',(code,signal)=>record('process-close',child.pid??0,{code,signal}));for(const [index,pipe] of child.stdio.entries())pipe?.once('close',()=>record('pipe-closed',child.pid??0,{index}));return child;};
await writeFile(path.join(directory,'bootstrap.json'),JSON.stringify({at:new Date().toISOString(),runtime:process.version,scenario:process.env.MIRRORLOAD_LIFECYCLE_SCENARIO??'missing'}));
try{await import('./lifecycle-driver.ts');}
catch{await writeFile(path.join(directory,'bootstrap-error.json'),JSON.stringify({stage:'driver-import-or-execution-failed'}));process.exitCode=1;}
