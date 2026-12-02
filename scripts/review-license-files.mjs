// Mechanical local notice inventory, not legal clearance or a release SBOM.
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {tool} from './toolchain.mjs';
const metadata=JSON.parse((await readFile('artifacts/cargo-audit-metadata.json','utf8')).replace(/^\uFEFF/,''));
const lock=(await readFile('apps/desktop/src-tauri/Cargo.lock','utf8')).replace(/\r\n/g,'\n');
const directory=path.resolve('artifacts/license-review',String(Date.now()));
await mkdir(directory,{recursive:true});
const rows=[];
const supplements=JSON.parse(await readFile('docs/third-party/provenance.json','utf8')).rows;
async function inventory(name,version,license,root){
 const files=[];let accessible=true;
 try{for(const entry of await readdir(root,{withFileTypes:true})){
  if(entry.isFile()&&/^(LICENSE|LICENCE|COPYING|NOTICE)([-_.].*)?$/i.test(entry.name)){
   const bytes=await readFile(path.join(root,entry.name));
   files.push({name:entry.name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  }
 }}catch{accessible=false;}
 const supplement=supplements.find(r=>r.name===name&&r.version===version);
 if(supplement){
  const bytes=await readFile(path.join('docs/third-party',supplement.file));
  if(createHash('sha256').update(bytes).digest('hex')!==supplement.sha256)throw new Error('Supplemental notice hash mismatch: '+name);
  files.push({name:supplement.file,bytes:bytes.length,sha256:supplement.sha256,source:supplement.source,supplemental:true});
 }
 rows.push({name,version,license,accessible,files});
}
for(const p of metadata.packages){
 if(!p.source?.startsWith('registry+'))continue;
 if(!lock.includes(`name = "${p.name}"\nversion = "${p.version}"`))throw new Error('Metadata no longer matches Cargo.lock');
 await inventory(p.name,p.version,p.license,path.dirname(p.manifest_path));
}
const npm=JSON.parse(await readFile('package-lock.json','utf8'));
for(const [root,locked] of Object.entries(npm.packages)){
 if(!root||locked.dev||locked.devOptional)continue;
 const p=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
 if(p.version!==locked.version)throw new Error('Installed npm package differs from lock');
 await inventory(p.name,p.version,p.license,root);
}
await inventory('Node runtime',process.version,'See exact distribution notices',path.dirname(process.execPath));
const goMod=await readFile('engines/load/go.mod','utf8');
const [moduleCache,goRoot]=execFileSync(tool('go'),['env','GOMODCACHE','GOROOT'],{encoding:'utf8',windowsHide:true,timeout:30000}).trim().split(/\r?\n/);
const netVersion=/golang.org\/x\/net (\S+)/.exec(goMod)[1];
await inventory('golang.org/x/net',netVersion,'BSD-3-Clause',path.join(moduleCache,'golang.org','x','net@'+netVersion));
await inventory('Go runtime',/^go (\S+)/m.exec(goMod)[1],'BSD-3-Clause',goRoot);
const result={at:new Date().toISOString(),coverage:'Existing Windows-filtered Cargo metadata matched to current lock; installed non-dev npm lock entries; installed Node and Go directories; locked Go x/net',limitations:['Top-level file inventory only; nested third-party notices not fully enumerated','Does not select license alternatives or establish redistribution compliance','Not a staged artifact SBOM'],rows};
await writeFile(path.join(directory,'result.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify({packages:rows.length,missingTopLevelNotices:rows.filter(r=>!r.files.length).map(r=>({name:r.name,version:r.version})),artifact:path.relative(process.cwd(),directory)}));
