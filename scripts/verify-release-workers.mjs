import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {releasePlatform,assertRuntime} from './release-platform.mjs';
import {once} from 'node:events';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve('.'), dir=path.join(root,'artifacts/release-worker-verification',String(Date.now()));await mkdir(dir,{recursive:true});
const platform=releasePlatform();
const node=path.join(root,`apps/desktop/src-tauri/binaries/mirrorload-node-${platform.target}${platform.suffix}`);
const workers=path.join(root,'apps/desktop/src-tauri/release-workers');
const env=process.platform==='win32'?{SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP,PATH:process.env.SystemRoot+'/System32'}:{HOME:dir,TMPDIR:dir,PATH:'/usr/bin:/bin',LANG:'C.UTF-8'};
const manifest=JSON.parse(await readFile(path.join(workers,'runtime-manifest.json'),'utf8'));
assert.equal(manifest.target,platform.target);
const hash=b=>createHash('sha256').update(b).digest('hex');
assert.equal(hash(await readFile(node)),manifest.node.executableSha256);
for(const file of manifest.files){
 const resolved=path.resolve(workers,file.path);
 assert.ok(resolved.startsWith(workers+path.sep),'Manifest path escaped worker root');
 assert.equal(hash(await readFile(resolved)),file.sha256,`Hash mismatch: ${file.path}`);
}
async function processCheck(script,input){
 const child=spawn(node,[script],{cwd:dir,env,windowsHide:true,stdio:['pipe','pipe','pipe']});let out='',err='',timedOut=false;child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>err+=b);const timer=setTimeout(()=>{timedOut=true;child.kill();},60000);child.stdin.end(input);const [code,signal]=await once(child,'exit');clearTimeout(timer);if(code!==0)await writeFile(path.join(dir,'failure.json'),JSON.stringify({stage:path.basename(script),code,signal,timedOut,stderr:err.slice(-4096)}));assert.equal(code,0,err);return out;
}
// Import the real browser closure without creating an unauthorized browser.
const probe=pathToFileURL(path.join(workers,'engine.js')).href;
const child=spawn(node,['--input-type=module','-e',`await import(${JSON.stringify(probe)});await import('node:sqlite');console.log(JSON.stringify({version:process.version,platform:process.platform,arch:process.arch,sqlite:true}))`],{cwd:dir,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let result='',probeError='',timedOut=false;child.stdout.on('data',b=>result+=b);child.stderr.on('data',b=>probeError+=b);const probeTimer=setTimeout(()=>{timedOut=true;child.kill();},60000);const [code,signal]=await once(child,'exit');clearTimeout(probeTimer);if(code!==0)await writeFile(path.join(dir,'failure.json'),JSON.stringify({stage:'module-import',code,signal,timedOut,stderr:probeError.slice(-4096)}));assert.equal(code,0,probeError);assertRuntime(JSON.parse(result),platform);
assert.deepEqual(JSON.parse(await processCheck(path.join(workers,'workflow-storage-cli.js'),JSON.stringify({directory:path.join(dir,'workflows'),operation:'list'}))),{workflows:[],invalid:[]});
const report=await processCheck(path.join(workers,'report-worker.js'),JSON.stringify({operation:'init',directory:path.join(dir,'reports')})+'\n'+JSON.stringify({operation:'list'})+'\n');
const replies=report.trim().split('\n').map(JSON.parse);assert.equal(replies[0].result.recovered,0);assert.ok(replies[1].result);
const browser=await processCheck(path.join(workers,'worker.js'),'');assert.equal(browser,'');
const discovery=JSON.parse(await processCheck(path.join(workers,'discovery-cli.js'),''));assert.equal(discovery.length,3);
const evidence={status:'passed',runtime:JSON.parse(result),applicationModules:manifest.applicationModules.length,workflowStorage:true,reportSQLite:true,browserWorker:true,developmentPATH:false};await writeFile(path.join(dir,'result.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify({...evidence,artifact:dir}));
