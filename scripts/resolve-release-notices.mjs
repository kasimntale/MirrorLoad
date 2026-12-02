// Local release-review inputs only; does not stage or distribute an application.
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const root = 'docs/third-party';
await mkdir(root, {recursive:true});
const metadata = JSON.parse((await readFile('artifacts/cargo-audit-metadata.json','utf8')).replace(/^\uFEFF/,''));
const names = ['alloc-stdlib','selectors','webview2-com','webview2-com-macros','webview2-com-sys'];
const rows = [];
for (const name of names) {
  const p = metadata.packages.find(p=>p.name===name);
  const vcs = JSON.parse(await readFile(path.join(path.dirname(p.manifest_path),'.cargo_vcs_info.json'),'utf8'));
  const repo = p.repository.replace('https://github.com/','');
  const source = name==='selectors' ? 'https://www.mozilla.org/media/MPL/2.0/index.815ca599c9df.txt' : `https://raw.githubusercontent.com/${repo}/${vcs.git.sha1}/LICENSE`;
  rows.push({name,version:p.version,license:p.license,revision:vcs.git.sha1,source,file:`${name}-${p.version}-LICENSE.txt`});
}
rows.push({name:'Node runtime',version:'v24.15.0',license:'MIT and bundled third-party licenses',source:'https://raw.githubusercontent.com/nodejs/node/v24.15.0/LICENSE',file:'node-v24.15.0-LICENSE.txt'});
for (const row of rows) {
  const response = await fetch(row.source,{signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error(`${row.name}: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length<500) throw new Error(`${row.name}: incomplete license`);
  await writeFile(path.join(root,row.file),bytes);
  row.bytes=bytes.length;
  row.sha256=createHash('sha256').update(bytes).digest('hex');
}
await writeFile(path.join(root,'provenance.json'),JSON.stringify({coverage:'Six missing top-level notices; exact Cargo source revisions and Node release tag',rows},null,2)+'\n');
console.log(JSON.stringify(rows.map(({name,version,bytes,sha256})=>({name,version,bytes,sha256}))));
