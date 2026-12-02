import {accessSync, constants, statSync, readFileSync} from 'node:fs';
import path from 'node:path';
import {homedir} from 'node:os';
import {createRequire} from 'node:module';

// Read the locked registry metadata without importing Playwright's large server
// bundle. A filesystem-only discovery request must fit its bounded IPC deadline.
function chromiumPath():string|undefined {
 const root=path.dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));
 const metadata:unknown=JSON.parse(readFileSync(path.join(root,'browsers.json'),'utf8'));
 if(!metadata||typeof metadata!=='object'||!('browsers' in metadata)||!Array.isArray(metadata.browsers))throw new Error('Invalid browser registry');
 const browser:unknown=metadata.browsers.find((b:unknown)=>!!b&&typeof b==='object'&&'name' in b&&b.name==='chromium');
 if(!browser||typeof browser!=='object'||!('revision' in browser)||typeof browser.revision!=='string'||!/^\d+$/.test(browser.revision)||'revisionOverrides' in browser)throw new Error('Unsupported Chromium registry; review discovery mapping');
 const layout:Record<string,string[]>= {
  'win32-x64':['chrome-win64','chrome.exe'],
  'linux-x64':['chrome-linux64','chrome'],
  'darwin-x64':['chrome-mac-x64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],
  'darwin-arm64':['chrome-mac-arm64','Google Chrome for Testing.app','Contents','MacOS','Google Chrome for Testing'],
 };
 const tail=layout[`${process.platform}-${process.arch}`];if(!tail)return undefined;
 const configured=process.env['PLAYWRIGHT_BROWSERS_PATH'];
 const cache=process.platform==='win32'?(process.env['LOCALAPPDATA']??path.join(homedir(),'AppData','Local')):process.platform==='darwin'?path.join(homedir(),'Library','Caches'):(process.env['XDG_CACHE_HOME']??path.join(homedir(),'.cache'));
 const directory=configured==='0'?path.join(root,'.local-browsers'):configured?path.resolve(configured):path.join(cache,'ms-playwright');
 return path.join(directory,`chromium-${browser.revision}`,...tail);
}

export type Channel = 'msedge'|'chrome'|'chromium';
export function candidates(channel:Channel, platform=process.platform, env:NodeJS.ProcessEnv=process.env):string[] {
 if(channel==='chromium'){const executable=platform===process.platform?chromiumPath():undefined;return executable?[executable]:[];}
 if(platform==='darwin')return [channel==='chrome'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
 if(platform==='linux')return [channel==='chrome'?'/opt/google/chrome/chrome':'/opt/microsoft/msedge/msedge'];
 if(platform==='win32'){
  const tail=channel==='chrome'?'Google/Chrome/Application/chrome.exe':'Microsoft/Edge/Application/msedge.exe';
  return [env['LOCALAPPDATA'],env['PROGRAMFILES'],env['PROGRAMFILES(X86)']].filter((v):v is string=>!!v&&path.win32.isAbsolute(v)).map(p=>path.win32.join(p,tail));
 }
 return [];
}
export function browserExecutable(channel:Channel):string|undefined {
 return candidates(channel).find(p=>{try{accessSync(p,process.platform==='win32'?constants.F_OK:constants.X_OK);return path.isAbsolute(p)&&statSync(p).isFile();}catch{return false;}});
}
export function discoverBrowsers(){
 return (['msedge','chrome','chromium'] as const).map(channel=>({channel,status:!['win32','darwin','linux'].includes(process.platform)?'unsupported':browserExecutable(channel)?'detected':'unavailable'}));
}
