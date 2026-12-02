import { z } from 'zod';
import { startSchema, type Snapshot } from './contracts.ts';
import { MirrorEngine } from './engine.ts';

let engine:MirrorEngine|null=null,pending:Snapshot|null=null,writing=false,closing=false;
let buffer='';
const output=(s:Snapshot)=>{pending=s;if(s.cleanup==='complete')queueMicrotask(()=>{void stop();});};
const flush=()=>{if(!pending||writing)return;const value=pending;pending=null;writing=!process.stdout.write(JSON.stringify(value)+'\n');};
process.stdout.on('drain',()=>{writing=false;flush();});
const timer=setInterval(flush,250);
async function stop(){if(closing)return;closing=true;process.stdin.destroy();await engine?.stop();flush();clearInterval(timer);process.exitCode=0;}
async function line(line:string){
 try{const value:unknown=JSON.parse(line);
  if(!engine){const start=startSchema.parse(value);const gate=new URL(start.gate);if(gate.hostname!=='127.0.0.1'||gate.protocol!=='http:')throw new Error('Invalid gate');engine=new MirrorEngine(start,output);const current=engine;
   const guidedTest=process.env['MIRRORLOAD_GUIDED_ACCEPTANCE']==='1'&&start.scope.environment==='local-fixture'&&start.config.workers<=2&&!!start.config.guided;
   if(guidedTest){const {observeGuided}=await import('./guided-acceptance.ts');observeGuided(current);}
   void engine.start().then(async()=>{
    if(guidedTest){try{const {demonstrateGuided}=await import('./guided-acceptance.ts');await demonstrateGuided(current);}catch{current.snapshot.error='Local guided acceptance hook failed';await current.stop();}}
   // Explicit local acceptance harness only; no API can enable this hook.
   if(process.env['MIRRORLOAD_BROWSER_ACCEPTANCE']==='1'&&start.scope.environment==='local-fixture'&&start.config.workers<=2){
    const {mkdir,writeFile}=await import('node:fs/promises');const {join}=await import('node:path');const directory=process.env['MIRRORLOAD_NATIVE_ARTIFACTS']??'artifacts/native-browser';await mkdir(directory,{recursive:true});
    try{const {exercise}=await import('./acceptance.ts');const evidence=await exercise(current);
     // Controlled local native acceptance fault; release hosts strip the flag.
     const {existsSync}=await import('node:fs');
     if(existsSync(join(directory,'force-close'))){const browser=current.master!.context().browser()!;browser.close=()=>new Promise<void>(()=>{});await writeFile(join(directory,'force-close-ready.json'),JSON.stringify({id:start.id}));}
     await writeFile(join(directory,'actions.json'),JSON.stringify(evidence,null,2));}
    catch{await writeFile(join(directory,'failure.json'),JSON.stringify({stage:'browser-acceptance-failed'}));await current.stop();}
   }
  });}
  else {const command=z.object({type:z.literal('command'),action:z.enum(['navigate','back','forward','reload','record','pause-recording','resume-recording','stop-recording','discard-recording']),url:z.string().max(2048)}).strict().parse(value);void engine.command(command.action,command.url).catch(()=>{if(engine){engine.snapshot.error='Command rejected; check recording state and current page';engine.snapshot.sequence++;output(engine.snapshot);}});}
 }catch{void stop();}
}
process.stdin.setEncoding('utf8');
process.stdin.on('data',(chunk:string)=>{if(closing)return;buffer+=chunk;if(Buffer.byteLength(buffer)>32768){void stop();return;}let end:number;while((end=buffer.indexOf('\n'))>=0){const next=buffer.slice(0,end);buffer=buffer.slice(end+1);void line(next);if(closing)break;}});
process.stdin.on('end',()=>{void stop();});process.stdin.on('error',()=>{void stop();});
for(const event of ['SIGTERM','SIGINT'] as const)process.on(event,()=>{void stop();});
for(const event of ['uncaughtException','unhandledRejection'] as const)process.on(event,()=>{if(engine){engine.snapshot.state='failed';engine.snapshot.error='Unexpected browser worker failure';}void stop();});
