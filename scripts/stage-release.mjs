// Native runtime staging. No dependency resolution or browser downloads.
import {readFile,writeFile,mkdir,cp,readdir,lstat,rename,copyFile,chmod} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {tool,run} from './toolchain.mjs';
import {releasePlatform,nodeVersion,assertRuntime} from './release-platform.mjs';

const platform=releasePlatform(), {target,suffix}=platform;
const root=path.resolve('.'), version=nodeVersion;
const stage=path.join(root,'apps/desktop/src-tauri/release-workers');
const sources=path.join(root,'artifacts/release-source');
const binaries=path.join(root,'apps/desktop/src-tauri/binaries');
const download=path.join(root,'artifacts/release-downloads');
// Extract from the hash-verified archive on every staging run.
run(process.execPath,[path.join(root,'scripts/prepare-release-runtime.mjs')]);
const prepared=JSON.parse(await readFile(path.join(download,'verified-runtime.json'),'utf8'));
if(prepared.target!==target)throw new Error('Prepared runtime target mismatch');
const distribution=prepared.directory;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const archive=platform.archive, expected=platform.sha256;
if(!expected||hash(await readFile(path.join(download,archive)))!==expected)throw new Error('Official Node archive checksum mismatch');
const previous=await lstat(stage).catch(()=>null);
if(previous){
 const saved=path.resolve(root,'artifacts',`release-workers-previous-${Date.now()}`);
 if(previous.isSymbolicLink()||!stage.startsWith(root+path.sep)||!saved.startsWith(root+path.sep))throw new Error('Unsafe staging archive path');
 await rename(stage,saved);
}
await mkdir(stage,{recursive:true});await mkdir(sources,{recursive:true});await mkdir(binaries,{recursive:true});
const node=path.join(binaries,`mirrorload-node-${target}${suffix}`);
await copyFile(path.join(distribution,platform.platform==='win32'?'node.exe':'bin/node'),node);
await chmod(node,0o755);
assertRuntime(JSON.parse(execFileSync(node,['-p','JSON.stringify({version:process.version,platform:process.platform,arch:process.arch})'],{encoding:'utf8',windowsHide:true})),platform);
let signature=null;
if(platform.platform==='win32'){
 signature=JSON.parse(execFileSync(path.join(process.env.SystemRoot,'System32/WindowsPowerShell/v1.0/powershell.exe'),['-NoProfile','-Command',`Get-AuthenticodeSignature -LiteralPath '${node.replaceAll("'","''")}' | Select-Object Status,@{n='Signer';e={$_.SignerCertificate.Subject}} | ConvertTo-Json -Compress`],{encoding:'utf8',windowsHide:true}));
 if(signature.Status!==0)throw new Error('Bundled Node Authenticode signature is not valid');
}

// Traverse only production entry-point imports. Acceptance code is removed at
// this explicit boundary before TypeScript emission, never merely disabled.
const seen=new Set();
async function collect(name){
 if(seen.has(name))return;seen.add(name);
 if(/test|acceptance|lifecycle-driver|integration-driver/.test(name))throw new Error('Development module in release closure: '+name);
 let source=await readFile(path.join(root,'engines/browser',name),'utf8');
 if(name==='worker.ts'){
  const begin=source.indexOf('   const guidedTest=');
  const end=source.indexOf('  });}',begin);
  if(begin<0||end<begin)throw new Error('Worker acceptance boundary changed; review staging');
  source=source.slice(0,begin)+'   void engine.start();}\n'+source.slice(end+6);
 }
 for(const match of source.matchAll(/(?:from\s*|import\s*\()\s*['"](\.\/[^'"]+\.ts)['"]/g))await collect(match[1].slice(2));
 await writeFile(path.join(sources,name),source);
}
for(const entry of ['worker.ts','workflow-storage-cli.ts','report-worker.ts','discovery-cli.ts'])await collect(entry);
await writeFile(path.join(sources,'package.json'),JSON.stringify({type:'module'}));
await writeFile(path.join(sources,'tsconfig.json'),JSON.stringify({compilerOptions:{target:'ES2023',module:'NodeNext',moduleResolution:'NodeNext',strict:true,noUncheckedIndexedAccess:true,exactOptionalPropertyTypes:true,skipLibCheck:true,rewriteRelativeImportExtensions:true,outDir:stage,rootDir:sources,types:['node'],noEmitOnError:true},files:[...seen]},null,2));
run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'-p',path.join(sources,'tsconfig.json')]);
await writeFile(path.join(stage,'package.json'),JSON.stringify({name:'mirrorload-workers',version:'0.1.0',private:true,type:'module'},null,2)+'\n');
const lock=JSON.parse(await readFile('package-lock.json','utf8'));
const packages=[];
for(const name of ['playwright-core','zod']){
 const source=path.join(root,'node_modules',name), manifest=JSON.parse(await readFile(path.join(source,'package.json'),'utf8'));
 if(manifest.version!==lock.packages['node_modules/'+name].version)throw new Error('Locked package mismatch: '+name);
 if(Object.keys(manifest.dependencies??{}).length)throw new Error('New runtime closure needs review: '+name);
 await cp(source,path.join(stage,'node_modules',name),{recursive:true,filter:p=>!p.endsWith('.map')&&!p.endsWith('.ts')&&!p.includes(path.sep+'bin'+path.sep)});
 packages.push({name,version:manifest.version,integrity:lock.packages['node_modules/'+name].integrity});
}

const licenses=path.join(stage,'licenses');await mkdir(licenses,{recursive:true});
await cp('docs/third-party',path.join(licenses,'third-party'),{recursive:true});
await copyFile('docs/THIRD-PARTY-NOTICES.md',path.join(licenses,'THIRD-PARTY-NOTICES.md'));
await copyFile('LICENSE',path.join(licenses,'MirrorLoad-LICENSE.txt'));
await copyFile(path.join(distribution,'LICENSE'),path.join(licenses,`node-v${version}-LICENSE.txt`));
const metadata=JSON.parse(execFileSync(tool('cargo'),['metadata','--locked','--format-version','1','--filter-platform',target,'--manifest-path','apps/desktop/src-tauri/Cargo.toml'],{encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024}));
const selected=new Set(metadata.resolve.nodes.map(n=>n.id));
const licenseInputs=[];
async function notices(name,version,source,license){
 const dest=path.join(licenses,(name+'-'+version).replaceAll('/','_'));await mkdir(dest,{recursive:true});
 const files=[];
 for(const entry of await readdir(source,{withFileTypes:true}))if(entry.isFile()&&/^(LICENSE|LICENCE|COPYING|NOTICE)([-_.].*)?$/i.test(entry.name)){
  const target=path.join(dest,entry.name),bytes=await readFile(path.join(source,entry.name));
  const previous=await readFile(target).catch(()=>null);
  if(!previous?.equals(bytes)){await chmod(target,0o666).catch(()=>{});await writeFile(target,bytes);}
  files.push(entry.name);
 }
 licenseInputs.push({name,version,license,files});
}
for(const p of metadata.packages)if(selected.has(p.id)&&p.source?.startsWith('registry+'))await notices(p.name,p.version,path.dirname(p.manifest_path),p.license);
for(const [dir,p] of Object.entries(lock.packages))if(dir&&!p.dev&&!p.devOptional){const m=JSON.parse(await readFile(path.join(dir,'package.json'),'utf8'));await notices(m.name,m.version,dir,m.license);}
const [cache,goRoot]=execFileSync(tool('go'),['env','GOMODCACHE','GOROOT'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/);
const goVersion=execFileSync(tool('go'),['version'],{encoding:'utf8',windowsHide:true}).trim();
if(!goVersion.includes('go1.27.4'))throw new Error('Expected verified Go 1.27.4');
await notices('Go','1.27.4',goRoot,'BSD-3-Clause');
const netVersion=/golang.org\/x\/net (\S+)/.exec(await readFile('engines/load/go.mod','utf8'))[1];
await notices('golang.org/x/net',netVersion,path.join(cache,'golang.org','x','net@'+netVersion),'BSD-3-Clause');
await writeFile(path.join(licenses,'build-inputs.json'),JSON.stringify({target,coverage:'Conservative locked native Rust and frontend build-input notice superset; runtime npm packages separately identified',inputs:licenseInputs},null,2));
const files=[];
async function inventory(directory){for(const entry of await readdir(directory,{withFileTypes:true})){const p=path.join(directory,entry.name);if(entry.isDirectory())await inventory(p);else{const bytes=await readFile(p);files.push({path:path.relative(stage,p).replaceAll('\\','/'),bytes:bytes.length,sha256:hash(bytes)});}}}
await inventory(stage);
// Module-cache licenses can be read-only on Windows. Generated copies must be
// replaceable on the next Tauri build; preserve bytes and original source modes.
for(const file of files)await chmod(path.join(stage,file.path),0o666);
const unexpected=files.filter(f=>/\.test\.|acceptance|lifecycle-driver|integration-driver|\.ts$|\.map$/.test(f.path)&&!f.path.startsWith('licenses/'));
if(unexpected.length)throw new Error('Development files staged: '+JSON.stringify(unexpected));
await writeFile(path.join(stage,'runtime-manifest.json'),JSON.stringify({target,platform:platform.platform,arch:platform.arch,node:{version,archive,sha256:expected,executableSha256:hash(await readFile(node)),signature},goVersion,packages,applicationModules:[...seen].map(n=>n.replace(/\.ts$/,'.js')),files:files.filter(f=>f.path!=='runtime-manifest.json')},null,2));
run(tool('go'),['build','-trimpath','-ldflags=-s -w -X main.productionBuild=true','-o',path.join(binaries,`mirrorload-coordinator-${target}${suffix}`),'.'],{cwd:path.join(root,'engines/load'),env:{...process.env,GOOS:platform.platform==='win32'?'windows':platform.platform,GOARCH:platform.arch==='x64'?'amd64':'arm64',CGO_ENABLED:'0'}});
console.log(JSON.stringify({stage,node:`v${version}`,modules:seen.size,packages,files:files.length,bytes:files.reduce((s,f)=>s+f.bytes,0)}));
