import {readFile} from 'node:fs/promises';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { binary } from './coordinator.mjs';

const workers=Number(process.argv[2]??2);assert.ok(workers===1||workers===2,'Use one or two workers for local integration');
const child=spawn(binary,['--browser-script',fileURLToPath(new URL('../engines/browser/integration-driver.ts',import.meta.url))],{windowsHide:true,stdio:['pipe','pipe','pipe']});
const exit=once(child,'exit');child.stderr.resume();
const lines=createInterface({input:child.stdout});
try{
 const [line]=await Promise.race([once(lines,'line'),delay(10000).then(()=>{throw new Error('Coordinator startup timeout');})]);const bootstrap=JSON.parse(line);
 const command=async(op,payload={})=>{const r=await fetch(`http://${bootstrap.address}/v1/${op}`,{method:'POST',headers:{Authorization:`Bearer ${bootstrap.token}`,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});const value=await r.json();assert.equal(r.status,200,JSON.stringify(value));return value;};
 const proof=await command('fixture');
 let state=await command('browser-start',{target:proof.scope.origin+'/mirror',workers,timeoutMs:3000,maxRps:20,policy:'barrier',profile:'custom',channel:'msedge',resources:{cpus:os.availableParallelism(),totalMiB:Math.floor(os.totalmem()/1048576),availableMiB:Math.floor(os.freemem()/1048576),cpuPercent:60,memoryPercent:30,reserveMiB:512}});
 const deadline=Date.now()+120000;
 while(['starting','running','stopping'].includes(state.state)&&Date.now()<deadline)state=await command('browser-events',{sequence:state.sequence});
 assert.equal(state.state,'stopped',state.error||JSON.stringify(state));
 let evidence;const evidenceDeadline=Date.now()+10000;while(Date.now()<evidenceDeadline){try{const value=JSON.parse(await readFile('artifacts/browser-integration/result.json','utf8'));if(value.status==='passed'&&value.snapshot.id===state.id){evidence=value;break;}}catch{}await delay(100);}assert.ok(evidence,'Current run did not produce passing browser assertions');state=await command('browser-status');assert.equal(state.state,'stopped',state.error);
 const stats=await command('fixture-stats');assert.equal(Object.keys(stats.sessions).length,workers+1);assert.equal(stats.isolationErrors,0);assert.ok(stats.paths['/mirror/observe']>=3);assert.equal(stats.paths['/(unsupported)'],undefined);
 const count=stats.requests;await delay(500);assert.equal((await command('fixture-stats')).requests,count);
 console.log(JSON.stringify({status:'passed',contexts:workers+1,requests:count,isolatedSessions:workers+1,completed:state.completed,failed:state.failed,timeouts:state.timeouts,cleanup:state.cleanup}));
 child.stdin.end();await exit;
}finally{lines.close();child.stdin.destroy();if(child.exitCode===null)child.kill();}
