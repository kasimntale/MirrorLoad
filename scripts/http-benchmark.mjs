import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, writeFile, rename, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tool } from './toolchain.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const seconds = Number(process.argv[2] ?? 20);
if (!Number.isInteger(seconds) || seconds < 15 || seconds > 240) throw new Error('Use 15-240 seconds per tier. 20 is diagnostic; 180 is sustained.');
const resources = { cpus: os.availableParallelism(), totalMiB: Math.floor(os.totalmem()/1048576), availableMiB: Math.floor(os.freemem()/1048576), cpuPercent: 90, memoryPercent: 30, reserveMiB: 768 };
if (resources.availableMiB < resources.reserveMiB + 256) throw new Error('Insufficient measured memory headroom; no traffic started.');
const directory = path.join(root, 'artifacts', 'performance', String(Date.now()));
await mkdir(directory, { recursive: true });
const sourceHashes=Object.fromEntries(await Promise.all(['scripts/http-benchmark.mjs','scripts/sample-process-tree.ps1','engines/load/internal/runner/engine.go','engines/load/internal/runner/config.go','engines/load/internal/runner/resources.go','engines/load/internal/runner/load_benchmark_test.go','engines/load/internal/fixture/fixture.go','engines/load/go.mod','engines/load/go.sum'].map(async name=>[name,createHash('sha256').update(await readFile(path.join(root,name))).digest('hex')])));
const metadata = { at: new Date().toISOString(), node:process.version,sourceHashes,os: os.release(), platform: os.platform(), architecture: os.arch(), cpu: os.cpus()[0]?.model, resources, seconds, samplingMs: 1000, build: 'Go test executable, default compiler optimization; toolchain pinned in go.mod', limitation: 'Engine and fixture share one process and hardware. Go heap/Sys are combined, not private memory or RSS. Diagnostic runs do not establish sustained capacity.' };
await writeFile(path.join(directory, 'metadata.json'), JSON.stringify(metadata,null,2));
const stopFile = path.join(directory,'stop');
const resourcesFile = path.join(directory,'resources.json');
await writeFile(resourcesFile,JSON.stringify(resources));
let stopReason;
const stop = (reason='operator signal') => { stopReason??=reason; void writeFile(stopFile,stopReason).catch(error=>{console.error(error);process.exitCode=1;}); };
const signalStop=()=>stop();
process.on('SIGINT',signalStop);
process.on('SIGTERM',signalStop);
const child = spawn(tool('go'), ['test','./internal/runner','-run','^TestLocalPerformance$','-count','1','-v','-timeout','30m'], { cwd: path.join(root,'engines/load'), windowsHide: true, env: {...process.env,MIRRORLOAD_BENCHMARK:'local-fixture-only',MIRRORLOAD_BENCHMARK_RESOURCES:JSON.stringify(resources),MIRRORLOAD_BENCHMARK_RESOURCE_FILE:resourcesFile,MIRRORLOAD_BENCHMARK_SECONDS:String(seconds),MIRRORLOAD_BENCHMARK_STOP:stopFile}, stdio:['ignore','pipe','pipe'] });
let output = '', pressured = false;
const samples = [];
const processSamples = [];
let testPid, collecting=false, tick=0;
let lastSample=Date.now(), writingResources=false;
const timer = setInterval(() => {
  const now=Date.now();
  if(now-lastSample>5000 || now<lastSample){pressured=true;stop(`sampling interval invalid: ${now-lastSample} ms`);}
  lastSample=now;
  const availableMiB = Math.floor(os.freemem()/1048576);
  samples.push({at:Date.now(),availableMiB});
  if (availableMiB < resources.reserveMiB && !pressured) { pressured = true; stop(`available memory ${availableMiB} MiB below reserve`); }
  if(!writingResources){writingResources=true;void (async()=>{
    await writeFile(resourcesFile+'.tmp',JSON.stringify({...resources,availableMiB}));
    // Windows can briefly deny replacement while the Go reader holds the old
    // file. Keep the complete old sample and retry within one sampling interval.
    for(let attempt=0;;attempt++){
      try{await rename(resourcesFile+'.tmp',resourcesFile);break;}
      catch(error){if(attempt>=4||!['EPERM','EACCES','EBUSY'].includes(error.code))throw error;await new Promise(resolve=>setTimeout(resolve,50));}
    }
  })().catch(error=>{pressured=true;stop(`resource sample publication failed: ${error.code??error.name}`);}).finally(()=>{writingResources=false;});}
  if (process.platform==='win32' && testPid && !collecting && ++tick%5===0) {
    collecting=true;
    void promisify(execFile)('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts/sample-process-tree.ps1'),'-RootProcessId',String(testPid)],{windowsHide:true,timeout:30000,maxBuffer:1024*1024})
      .then(result=>processSamples.push(JSON.parse(result.stdout)))
      .catch(error=>processSamples.push({error:String(error)})).finally(()=>{collecting=false;});
  }
},1000);
for (const stream of [child.stdout,child.stderr]) stream.on('data',chunk => { const text=chunk.toString(); output+=text; testPid=Number(/BENCHMARK_PID (\d+)/.exec(output)?.[1])||testPid; process.stdout.write(text); });
try {
  const code = await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});
  await writeFile(path.join(directory,'output.txt'),output);
  clearInterval(timer);
  while(collecting) await new Promise(resolve=>setTimeout(resolve,100));
  await writeFile(path.join(directory,'host-samples.json'),JSON.stringify({pressured,stopReason,samples,processSamples}));
  if(stopReason)console.error(`Stopped: ${stopReason}`);
  console.log(`Evidence: ${path.relative(root,directory)}`);
  if(code!==0 || pressured) process.exitCode=1;
} finally { clearInterval(timer); process.off('SIGINT',signalStop); process.off('SIGTERM',signalStop); }
