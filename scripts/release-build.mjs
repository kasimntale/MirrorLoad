import path from 'node:path';
import {createRequire} from 'node:module';
import {run,tool} from './toolchain.mjs';
import {releasePlatform} from './release-platform.mjs';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const root=path.resolve('.');
const platform=releasePlatform();
const manifest=JSON.parse(readFileSync('apps/desktop/src-tauri/release-workers/runtime-manifest.json','utf8'));
if(manifest.target!==platform.target)throw new Error('Stage native runtime before packaging this target');
const host=/^host: (.+)$/m.exec(execFileSync(tool('rustc'),['-vV'],{encoding:'utf8',windowsHide:true}))?.[1]?.trim();
if(host!==platform.target || (process.env.CARGO_BUILD_TARGET && process.env.CARGO_BUILD_TARGET!==host))throw new Error('Rust host/override differs from native staged architecture');
const require=createRequire(import.meta.url);
const bundleOnly=process.argv.includes('--bundle-only');
if(bundleOnly&&!process.argv.includes('--skip-frontend'))throw new Error('Resource-only repack requires --skip-frontend and an unchanged, already-built host/frontend');
if(!process.argv.includes('--skip-frontend')) {
 run(process.execPath,[path.join(root,'node_modules/typescript/bin/tsc'),'--noEmit'],{cwd:root});
 run(process.execPath,[path.join(root,'node_modules/vite/bin/vite.js'),'build','--config','apps/desktop/vite.config.ts'],{cwd:root});
}
// Staging is a separate explicit step: documentation edits never trigger it.
run(process.execPath,[require.resolve('@tauri-apps/cli/tauri.js'),bundleOnly?'bundle':'build','--config',path.join(root,'apps/desktop/src-tauri/tauri.release.conf.json'),'--bundles',platform.bundles],{
 cwd:path.join(root,'apps/desktop'),
 env:{...process.env,PATH:[path.dirname(tool('cargo')),path.dirname(tool('go')),process.env.PATH??''].join(path.delimiter),CARGO_BUILD_JOBS:'2'}
});
