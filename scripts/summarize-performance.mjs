// Development evidence only; no product history/export API.
import {readFile,writeFile,readdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const root=resolve('artifacts/performance');
function usage(samples,cpus){
 const valid=samples.filter(s=>Array.isArray(s.processes));
 let peakCPU=null, cpuSeconds=0, elapsedSeconds=0;
 for(let i=1;i<valid.length;i++){
  const identity=p=>`${p.id}:${p.startedAt??0}`;
  const prior=new Map(valid[i-1].processes.map(p=>[identity(p),p.cpuSeconds]));
  const seconds=(valid[i].at-valid[i-1].at)/1000;
  if(seconds<=0||seconds>30)continue;
  const cpu=valid[i].processes.reduce((n,p)=>n+Math.max(0,(p.cpuSeconds??0)-(prior.get(identity(p))??0)),0)/seconds/cpus*100;
  peakCPU=Math.max(peakCPU??0,cpu);
  cpuSeconds+=cpu*seconds;elapsedSeconds+=seconds;
 }
 return {samples:valid.length,averageCPUPercent:elapsedSeconds?cpuSeconds/elapsedSeconds:null,peakCPUPercent:peakCPU,peakPrivateBytes:valid.length?Math.max(...valid.map(s=>s.processes.reduce((n,p)=>n+p.privateBytes,0))):null,peakWorkingSetBytes:valid.length?Math.max(...valid.map(s=>s.processes.reduce((n,p)=>n+p.workingSetBytes,0))):null};
}
const summaries=[];
for(const directory of await readdir(root,{withFileTypes:true})){
 if(!directory.isDirectory())continue;
 const folder=join(root,directory.name);
 try{
  const result=JSON.parse(await readFile(join(folder,'result.json'),'utf8'));
  if(result.mode){summaries.push({artifact:directory.name,mode:result.mode,workers:result.workers,cycles:result.results.map(r=>r.samples?{cycle:r.cycle,startupMs:r.startupMs,stopMs:r.stopMs??r.shutdownMs,contexts:r.contexts,resources:r.resources,...usage([...(r.idle?[r.idle]:[]),...r.samples,...(r.after?[r.after]:[])],r.resources?.cpus??4),timings:r.timings,components:Object.fromEntries([...new Set(r.samples.flatMap(s=>s.processes.map(p=>p.name)))].map(name=>[name,usage(r.samples.map(s=>({...s,processes:s.processes.filter(p=>p.name===name)})),r.resources?.cpus??4)]))}:r)});continue;}
 }catch{}
 try{
  const meta=JSON.parse(await readFile(join(folder,'metadata.json'),'utf8'));
  const output=await readFile(join(folder,'output.txt'),'utf8');
  const host=JSON.parse(await readFile(join(folder,'host-samples.json'),'utf8'));
  const tiers=output.split('\n').filter(s=>s.startsWith('BENCHMARK_RESULT ')).map(s=>JSON.parse(s.slice(17))).map(t=>({...t,processUsage:t.startedAt?usage((host.processSamples??[]).filter(s=>s.at>=t.startedAt&&s.at<=t.endedAt),meta.resources.cpus):null}));
  summaries.push({artifact:directory.name,mode:'http',seconds:meta.seconds,resources:meta.resources,pressured:host.pressured,tiers,rejections:output.split('\n').filter(s=>s.includes('TIER_REJECTED')),failed:output.includes('FAIL'),processUsage:usage(host.processSamples??[],meta.resources.cpus)});
 }catch{}
}
await writeFile(join(root,'summary.json'),JSON.stringify(summaries,null,2));
console.log(JSON.stringify(summaries.map(s=>({artifact:s.artifact,mode:s.mode,workers:s.workers,seconds:s.seconds,failed:s.failed,tiers:s.tiers?.map(t=>t.requested),cycles:s.cycles?.length})),null,2));
