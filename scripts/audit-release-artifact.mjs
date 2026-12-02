import {readFile,readdir,stat,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {releasePlatform} from './release-platform.mjs';
const platform=releasePlatform();
const install=path.resolve(process.argv[2]??''),installer=path.resolve(process.argv[3]??'');
assert.ok(process.argv[2]&&process.argv[3]);
const hash=b=>createHash('sha256').update(b).digest('hex');
const bin=platform.platform==='darwin'?path.join(install,'Contents/MacOS'):platform.platform==='linux'?path.join(install,'bin'):install;
const workers=platform.platform==='darwin'?path.join(install,'Contents/Resources/resources/workers'):platform.platform==='linux'?path.join(install,'lib/MirrorLoad/resources/workers'):path.join(install,'resources/workers');
const manifest=JSON.parse(await readFile(path.join(workers,'runtime-manifest.json'),'utf8'));
assert.equal(manifest.target,platform.target,'Installed manifest differs from native target');
for(const f of manifest.files){const p=path.resolve(workers,f.path);assert.ok(p.startsWith(workers+path.sep));const b=await readFile(p);assert.equal(b.length,f.bytes,f.path);assert.equal(hash(b),f.sha256,f.path);}
for(const file of manifest.applicationModules){const text=await readFile(path.join(workers,file),'utf8');assert.ok(!/MIRRORLOAD_.*ACCEPTANCE|guided-acceptance|\.\/acceptance\./.test(text),file+' contains test hooks');}
const rows=[];
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())await walk(p);else{const b=await readFile(p);rows.push({path:path.relative(install,p).replaceAll('\\','/'),bytes:b.length,sha256:hash(b)});}}}
// Never recurse through a Linux system prefix (normally /usr).
if(platform.platform==='linux'){
 await walk(workers);
 for(const name of ['mirrorload','mirrorload-node','mirrorload-coordinator']){const b=await readFile(path.join(bin,name));rows.push({path:'bin/'+name,bytes:b.length,sha256:hash(b)});}
}else await walk(install);
for(const name of ['mirrorload-node','mirrorload-coordinator']){assert.equal(hash(await readFile(path.join(bin,name+platform.suffix))),hash(await readFile(`apps/desktop/src-tauri/binaries/${name}-${platform.target}${platform.suffix}`)),name+' differs from staged binary');}
const installedHost=await readFile(path.join(bin,'mirrorload'+platform.suffix));
const builtHost=await readFile(`apps/desktop/src-tauri/target/release/mirrorload${platform.suffix}`);
let bundleTypePatch=null;
if(!installedHost.equals(builtHost)){
 const tag=platform.platform==='win32'?'NSS':platform.platform==='linux'?'DEB':null;
 const marker=Buffer.from('__TAURI_BUNDLE_TYPE_VAR_UNK'),offset=builtHost.indexOf(marker);
 assert.ok(tag&&offset>=0&&builtHost.indexOf(marker,offset+1)===-1,'Host mismatch without a unique expected Tauri bundle marker');
 const packaged=Buffer.from(builtHost);
 packaged.write(tag,offset+marker.length-3,'ascii');
 assert.ok(installedHost.equals(packaged),'Host differs beyond the exact Tauri bundle-type patch');
 bundleTypePatch={from:'UNK',to:tag,offset:offset+marker.length-3};
}
const bytes=await readFile(installer);
const artifact=path.resolve('artifacts/release-audit',String(Date.now()));await mkdir(artifact,{recursive:true});
const result={status:'passed',target:manifest.target,node:manifest.node,go:manifest.goVersion,runtimePackages:manifest.packages,installer:{file:path.basename(installer),bytes:bytes.length,sha256:hash(bytes),signing:'Not verified by this audit'},installedBytes:rows.reduce((n,r)=>n+r.bytes,0),files:rows,noticeCoverage:'Packaged runtime exact manifests plus native Rust/frontend build-input notice superset; license qualification is separate',limitations:['File verification only, not runtime acceptance','Installed browser and system webview prerequisites',...(platform.platform==='win32'?['Windows 10 browser compatibility experimental']:['Native qualification outstanding','Unix production browser containment gate']),...(platform.platform==='linux'?['Inventory covers runtime files only, excluding system-owned files and desktop integration']:[])]};
result.host={buildSHA256:hash(builtHost),installedSHA256:hash(installedHost),bundleTypePatch};
await writeFile(path.join(artifact,'inventory.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({status:'passed',artifact,installer:result.installer,installedBytes:result.installedBytes,files:rows.length,host:result.host}));
