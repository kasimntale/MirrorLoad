import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { tool, run } from './toolchain.mjs';
const output=path.resolve('artifacts/cross-compile');await mkdir(output,{recursive:true});
for(const [GOOS,GOARCH] of [['linux','amd64'],['darwin','amd64'],['darwin','arm64']]){
 run(tool('go'),['build','-trimpath','-o',path.join(output,`coordinator-${GOOS}-${GOARCH}`),'.'],{cwd:path.resolve('engines/load'),env:{...process.env,GOOS,GOARCH,CGO_ENABLED:'0'}});
 console.log(`PASS compile only: ${GOOS}/${GOARCH}; no native runtime claim`);
}
