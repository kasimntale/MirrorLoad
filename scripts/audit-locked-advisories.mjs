// Version matching only; not reachability analysis or security clearance.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const metadata=JSON.parse((await readFile('artifacts/cargo-audit-metadata.json','utf8')).replace(/^\uFEFF/,''));
const packages=metadata.packages.filter(p=>p.source?.startsWith('registry+')).map(p=>({package:{name:p.name,ecosystem:'crates.io'},version:p.version}));
const go=await readFile('engines/load/go.mod','utf8');
packages.push({package:{name:'golang.org/x/net',ecosystem:'Go'},version:/golang.org\/x\/net (\S+)/.exec(go)[1]});
packages.push({package:{name:'stdlib',ecosystem:'Go'},version:/^go (\S+)/m.exec(go)[1]});
const directory=path.resolve('artifacts/advisories',String(Date.now()));await mkdir(directory,{recursive:true});
const results=[];
try{
 for(let offset=0;offset<packages.length;offset+=100){
  const batch=packages.slice(offset,offset+100);
  const response=await fetch('https://api.osv.dev/v1/querybatch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({queries:batch}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('Advisory endpoint HTTP '+response.status);
  const value=await response.json();if(!Array.isArray(value.results)||value.results.length!==batch.length)throw new Error('Invalid advisory response');
  results.push(...batch.map((query,i)=>({query,advisories:value.results[i].vulns??[]})));
 }
 await writeFile(path.join(directory,'result.json'),JSON.stringify({at:new Date().toISOString(),source:'OSV querybatch',coverage:'locked Windows-filtered Cargo inventory; Go x/net and standard library; version matching only',results},null,2));
 console.log(JSON.stringify({queries:results.length,matched:results.filter(r=>r.advisories.length).map(r=>({query:r.query,ids:r.advisories.map(a=>a.id)})),artifact:path.relative(process.cwd(),directory)}));
}catch(error){await writeFile(path.join(directory,'failure.json'),JSON.stringify({stage:'advisory-query',completed:results.length,error:String(error)}));throw error;}
