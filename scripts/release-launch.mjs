import {spawn,execFile} from 'node:child_process';
import {once} from 'node:events';
import {promisify} from 'node:util';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
const install=path.resolve(process.argv[2]??'');
if(!process.argv[2]||install.toLowerCase().startsWith(process.cwd().toLowerCase()))throw new Error('Use an outside-repository installation');
const artifact=path.resolve('artifacts/release-ui',String(Date.now()));await mkdir(artifact,{recursive:true});
const env={...process.env,PATH:path.join(process.env.SystemRoot,'System32'),NODE_OPTIONS:'--require=NONEXISTENT_INJECTION_CANARY',NODE_PATH:'NONEXISTENT_PATH_CANARY',MIRRORLOAD_BROWSER_ACCEPTANCE:'1',MIRRORLOAD_GUIDED_ACCEPTANCE:'1',WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=19999'};
const startupCycle=process.argv.includes('--startup-cycle');
const began=Date.now(),child=spawn(path.join(install,'mirrorload.exe'),[],{cwd:install,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
const exit=once(child,'close');
let logs='';for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{logs=(logs+b).slice(-32768);});
child.on('close',async(code,signal)=>{await writeFile(path.join(artifact,'exit.json'),JSON.stringify({code,signal,lifetimeMs:Date.now()-began,logs},null,2));console.log(JSON.stringify({code,signal,artifact}));});
await writeFile(path.join(artifact,'launch.json'),JSON.stringify({pid:child.pid,began,install,developmentPATH:false,maliciousEnvironmentCanaries:true},null,2));console.log(JSON.stringify({pid:child.pid,artifact}));
const execute=promisify(execFile),shell=path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe');
const ui=(...args)=>execute(shell,['-NoProfile','-File',path.resolve('scripts/release-ui.ps1'),'-ProcessId',String(child.pid),...args],{windowsHide:true,timeout:15000,maxBuffer:1048576});
const uiSnapshot=async()=>JSON.parse((await ui('-IncludeOffscreen')).stdout);
async function waitForUI(predicate,label){
 const end=Date.now()+15000;let rows;
 while(Date.now()<end&&child.exitCode===null){rows=await uiSnapshot();const match=predicate(rows);if(match)return match;await delay(200);}
 if(rows)await writeFile(path.join(artifact,'keyboard-last.json'),JSON.stringify(rows));
 throw new Error('Installed UI did not expose '+label);
}
const findButton=(rows,name)=>rows.find(row=>row.name===name&&row.type==='ControlType.Button'&&row.enabled);
const activate=(button)=>ui('-Index',String(button.index),'-Name',button.name,'-Action','invoke');
async function setQualificationReserve(){
 const settings=await waitForUI(rows=>findButton(rows,'Settings'),'Settings navigation');
 await activate(settings);
 const reserve=await waitForUI(rows=>rows.find(row=>row.name.startsWith('Keep available (MiB)')&&row.value!==null&&row.enabled),'memory reserve setting');
 await ui('-Index',String(reserve.index),'-NamePrefix','Keep available (MiB)','-Action','value','-Value','512');
 await activate(await waitForUI(rows=>findButton(rows,'Save settings'),'Save settings'));
 await waitForUI(rows=>rows.find(row=>row.name==='Settings saved on this device.'),'saved resource setting');
}
const sample=async()=>JSON.parse((await execute(shell,['-NoProfile','-File',path.resolve('scripts/sample-process-tree.ps1'),'-RootProcessId',String(child.pid)],{windowsHide:true,timeout:30000})).stdout);
let observed, uiReadyAt=null;
function startupTimes(){
 const stages={};let coordinatorReadyAt=null;
 for(const line of logs.split(/\r?\n/)){
  const stage=/^mirrorload_startup ([a-z_]+) (\d+)$/.exec(line);
  if(stage)stages[stage[1]]??=Number(stage[2]);
  else if(line.startsWith('{')){
   try{const event=JSON.parse(line);if(event.msg==='coordinator_ready')coordinatorReadyAt??=Date.parse(event.time);}catch{/* Ignore non-JSON diagnostics. */}
  }
 }
 const processes=observed?.processes??[];
 const hostProcessAt=processes.find(p=>p.id===child.pid)?.startedAt??null;
 const coordinatorSpawnAt=processes.find(p=>p.name==='mirrorload-coordinator'&&p.parentId===child.pid)?.startedAt??stages.coordinator_spawned??null;
 return {hostLaunchAt:began,hostProcessAt,coordinatorSpawnAt,coordinatorReadyAt,uiReadyAt,hostStages:stages};
}
try{
 while(Date.now()-began<45000&&child.exitCode===null){
  try{
   const {observedAt,rows}=JSON.parse((await ui('-Timed')).stdout);
   await writeFile(path.join(artifact,'ui.json'),JSON.stringify(rows));
   if(rows.some(row=>row.name==='Coordinator ready')){uiReadyAt=observedAt;break;}
  }catch{}
  await delay(300);
 }
 if(uiReadyAt===null||uiReadyAt-began>45000)throw new Error('Installed UI readiness not observed within 45 seconds');
 const observedStartupMs=uiReadyAt-began;
 if(startupCycle){
  observed=await sample();
  const timing=startupTimes();
  assert.ok(timing.coordinatorSpawnAt&&timing.coordinatorReadyAt&&timing.hostStages.initial_health_ok,'Incomplete startup markers');
  console.log(JSON.stringify({ready:true,pid:child.pid,artifact,observedStartupMs}));
 } else {
 const processAudit=await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-process-audit.ps1'),'-RootProcessId',String(child.pid),'-InstallRoot',install],{windowsHide:true,timeout:30000});await writeFile(path.join(artifact,'process-audit.json'),processAudit.stdout);
 const before=await sample();await delay(2000);const after=await sample();
 observed=after;
 const cpuSeconds=after.processes.reduce((n,p)=>n+Math.max(0,p.cpuSeconds-(before.processes.find(b=>b.id===p.id&&b.startedAt===p.startedAt)?.cpuSeconds??p.cpuSeconds)),0);
 const measurements={observedStartupMs,measurement:'UI Automation readiness upper bound including probe overhead',idleIntervalMs:after.at-before.at,idleCPUSeconds:cpuSeconds,idleWorkingSetBytes:after.processes.reduce((n,p)=>n+p.workingSetBytes,0),idlePrivateBytes:after.processes.reduce((n,p)=>n+p.privateBytes,0),processes:after.processes};
 await writeFile(path.join(artifact,'ready.json'),JSON.stringify(measurements,null,2));console.log(JSON.stringify({ready:true,pid:child.pid,artifact,observedStartupMs}));
 }
 if(process.argv.includes('--verify-keyboard')){
  await setQualificationReserve();
  const navigation=await waitForUI(rows=>findButton(rows,'New Test'),'New Test navigation');
  assert.ok(navigation.focusable);
  await ui('-Index',String(navigation.index),'-Name',navigation.name,'-Action','key','-Value','{ENTER}');
  const heading=await waitForUI(rows=>rows.find(row=>row.name==='New Test'&&row.focused&&row.type!=='ControlType.Button'),'focus on New Test heading');
  await writeFile(path.join(artifact,'keyboard-navigation.json'),JSON.stringify({navigation:navigation.name,focusAfterNavigation:heading.name}));
  const fixture=await waitForUI(rows=>findButton(rows,'Use local fixture'),'local fixture action');
  await ui('-Index',String(fixture.index),'-Name',fixture.name,'-Action','invoke');
  const users=await waitForUI(rows=>rows.find(row=>row.name==='Virtual users'&&row.value!==null&&row.enabled),'Virtual users field');
  await ui('-Index',String(users.index),'-Name',users.name,'-Action','value','-Value','1');
  const start=await waitForUI(rows=>findButton(rows,'Start test'),'authorized Start action');
  await ui('-Index',String(start.index),'-Name',start.name,'-Action','invoke');
  const stop=await waitForUI(rows=>findButton(rows,'Stop test'),'active Independent Stop');
  assert.ok(stop.focusable);
  await ui('-Index',String(stop.index),'-Name',stop.name,'-Action','key','-Value','{ENTER}');
  await waitForUI(rows=>rows.find(row=>row.name==='cancelled'),'cancelled Independent test');
  await writeFile(path.join(artifact,'keyboard.json'),JSON.stringify({status:'passed',navigation:navigation.name,focusAfterNavigation:heading.name,stopControl:stop.name,terminalState:'cancelled',users:1,reserveMiB:512}));
 }
 if(process.argv.includes('--verify-beta')){
  assert.ok(process.argv.includes('--verify-keyboard'),'Run the isolated fixture before checking its report');
  await activate(await waitForUI(rows=>findButton(rows,'Reports'),'Reports navigation'));
  await activate(await waitForUI(rows=>findButton(rows,'Open report'),'saved fixture report'));
  const exportButton=await waitForUI(rows=>findButton(rows,'Export JSON'),'report export button');
  const destination=path.join(artifact,'fixture-export.json');
  await activate(exportButton);
  await execute(shell,['-NoProfile','-File',path.resolve('scripts/save-report-dialog.ps1'),'-TestParentId',String(child.pid),'-Destination',destination],{windowsHide:true,timeout:30000});
  await waitForUI(rows=>rows.find(row=>row.name==='JSON export saved.'),'saved export confirmation');
  const {report}=JSON.parse(await readFile(destination,'utf8'));
  assert.equal(report.mode,'independent');assert.equal(report.state,'cancelled');
  await writeFile(path.join(artifact,'beta-report.json'),JSON.stringify({mode:report.mode,state:report.state,nativeSave:true}));
  await activate(await waitForUI(rows=>findButton(rows,'Master Browser'),'Master Browser navigation'));
  const runtime=await waitForUI(rows=>findButton(rows,'Browser runtime and synchronization'),'browser prerequisite disclosure');
  await ui('-Index',String(runtime.index),'-Name',runtime.name,'-Action','expand');
  await waitForUI(rows=>rows.find(row=>row.name.startsWith('Detection checks the executable only.')),'browser prerequisite explanation');
  const channel=await waitForUI(rows=>rows.find(row=>row.name==='Browser channel'&&row.type==='ControlType.ComboBox'),'browser channel selector');
  await ui('-Index',String(channel.index),'-Name',channel.name,'-Action','expand');
  const edge=await waitForUI(rows=>rows.find(row=>row.name.startsWith('Microsoft Edge')&&row.name.endsWith('detected')),'installed Edge channel');
  await writeFile(path.join(artifact,'beta-browser.json'),JSON.stringify({prerequisiteExplanation:true,observedChannelStatus:edge.name}));
 }
 if(process.argv.includes('--verify-guided-keyboard')){
  await setQualificationReserve();
  await activate(await waitForUI(rows=>findButton(rows,'Master Browser'),'Master Browser navigation'));
  const mode=await waitForUI(rows=>rows.find(row=>row.name==='Browser operating mode'&&row.type==='ControlType.ComboBox'),'browser mode selector');
  await ui('-Index',String(mode.index),'-Name',mode.name,'-Action','expand');
  const guided=await waitForUI(rows=>rows.find(row=>row.name==='Guided Independent Mode'&&row.type==='ControlType.ListItem'),'Guided mode option');
  await ui('-Index',String(guided.index),'-Name',guided.name,'-Action','select');
  await activate(await waitForUI(rows=>findButton(rows,'Use browser fixture'),'owned browser fixture'));
  await activate(await waitForUI(rows=>findButton(rows,'Open managed recorder'),'authorized recorder action'));
  await waitForUI(rows=>findButton(rows,'Start Recording'),'running Guided recorder');
  observed=await sample();
  const stop=await waitForUI(rows=>findButton(rows,'Emergency Stop'),'Guided Emergency Stop');
  assert.ok(stop.focusable);
  await ui('-Index',String(stop.index),'-Name',stop.name,'-Action','key','-Value','{ENTER}');
  await waitForUI(rows=>rows.find(row=>row.name==='stopped'),'stopped Guided recorder');
  await writeFile(path.join(artifact,'beta-guided-keyboard.json'),JSON.stringify({stopControl:stop.name,terminalState:'stopped'}));
 }
}catch(error){await writeFile(path.join(artifact,'failure.json'),JSON.stringify({error:String(error),logs},null,2));process.exitCode=1;console.error(String(error));}
finally{
 if(process.argv.includes('--close-after-audit')){
  const closeBegan=performance.now();
  const file=path.join(artifact,'owned.json');
  const verifyExits=async()=>{
   await writeFile(file,JSON.stringify(observed));
   await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-check-exits.ps1'),'-SnapshotPath',file],{windowsHide:true,timeout:30000});
  };
  try{
   if(child.exitCode===null){
    observed??=await sample();
    await execute(shell,['-NoProfile','-File',path.resolve('scripts/release-ui.ps1'),'-ProcessId',String(child.pid),'-Action','close'],{windowsHide:true,timeout:15000});
   }
   const [code]=await Promise.race([exit,delay(8000,undefined,{ref:false}).then(()=>{throw new Error('Installed UI close deadline');})]);
   if(code!==0||!observed)throw new Error('Installed process exit or observation failed');
   const closeMs=performance.now()-closeBegan;
   await verifyExits();
   await writeFile(path.join(artifact,'shutdown.json'),JSON.stringify({status:'passed',closeMs,observedIdentities:observed.processes.length,observedProcessesExited:true}));
  }catch(error){
   if(child.exitCode===null&&child.signalCode===null){child.kill();await exit.catch(()=>{});}
   let observedProcessesExited=false;
   if(observed)try{await verifyExits();observedProcessesExited=true;}catch{/* Keep the failed shutdown. */}
   await writeFile(path.join(artifact,'shutdown.json'),JSON.stringify({status:'failed',error:String(error),observedProcessesExited}));
   process.exitCode=1;console.error(String(error));
  }
  await writeFile(path.join(artifact,'startup.json'),JSON.stringify(startupTimes(),null,2));
 }
}
