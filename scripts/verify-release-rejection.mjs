// Real production coordinator rejection checks. No browser, target or UI launch.
import {mkdir,link,writeFile,readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import {releasePlatform} from './release-platform.mjs';
const p=releasePlatform(), root=path.resolve('artifacts/release-rejection',String(Date.now()));
const bin=p.platform==='darwin'?path.join(root,'Contents/MacOS'):p.platform==='linux'?path.join(root,'usr/bin'):root;
const workers=p.platform==='darwin'?path.join(root,'Contents/Resources/resources/workers'):p.platform==='linux'?path.join(root,'usr/lib/MirrorLoad/resources/workers'):path.join(root,'resources/workers');
await mkdir(bin,{recursive:true});await mkdir(workers,{recursive:true});
for(const name of ['mirrorload-node','mirrorload-coordinator'])await link(path.resolve(`apps/desktop/src-tauri/binaries/${name}-${p.target}${p.suffix}`),path.join(bin,name+p.suffix));
const original=JSON.parse(await readFile('apps/desktop/src-tauri/release-workers/runtime-manifest.json','utf8'));
for(const name of ['worker.js','report-worker.js','workflow-storage-cli.js'])await writeFile(path.join(workers,name),'');
const outcomes=[];
for(const fault of ['architecture','version','hash']){
 const manifest=structuredClone(original);
 if(fault==='architecture')manifest.arch=p.arch==='x64'?'arm64':'x64';
 if(fault==='version')manifest.node.version='0.0.0';
 if(fault==='hash')manifest.node.executableSha256='0'.repeat(64);
 await writeFile(path.join(workers,'runtime-manifest.json'),JSON.stringify(manifest));
 const result=spawnSync(path.join(bin,'mirrorload-coordinator'+p.suffix),['--browser-script',path.join(workers,'worker.js')],{encoding:'utf8',windowsHide:true,timeout:15000,input:''});
 assert.ifError(result.error);assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');
 assert.match(result.stderr,fault==='hash'?/Node hash mismatch/:/architecture or version mismatch/);
 outcomes.push({fault,rejectedBeforeBootstrap:true});
}
if(p.platform==='win32'){
 const result=spawnSync(path.join(bin,'mirrorload-coordinator.exe'),['--supervise-browser-worker',path.join(workers,'worker.js')],{encoding:'utf8',windowsHide:true,timeout:15000,input:''});
 assert.ifError(result.error);assert.equal(result.status,1,result.stderr);assert.equal(result.stdout,'');
 assert.match(result.stderr,/requires an owning job/);
 outcomes.push({fault:'unowned-browser-supervisor',rejectedBeforeBootstrap:true});
}
await writeFile(path.join(root,'result.json'),JSON.stringify({target:p.target,outcomes},null,2));
console.log(JSON.stringify({status:'passed',artifact:root,outcomes}));
