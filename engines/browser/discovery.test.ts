import {test} from 'node:test';
import assert from 'node:assert/strict';
import {candidates,discoverBrowsers} from './discovery.ts';
import {chromium} from 'playwright-core';
test('lightweight Chromium lookup agrees with the actual pinned Playwright registry',()=>{
 assert.deepEqual(candidates('chromium'),[chromium.executablePath()]);
});
test('fixed native browser locations never use relative environment paths',()=>{
 assert.deepEqual(candidates('chrome','linux'),['/opt/google/chrome/chrome']);
 assert.deepEqual(candidates('msedge','darwin'),['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']);
 assert.deepEqual(candidates('chrome','win32',{LOCALAPPDATA:'relative',PROGRAMFILES:'C:\\Program Files'}),['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe']);
 assert.deepEqual(candidates('chrome','freebsd'),[]);
});
test('native detection distinguishes presence from launch qualification',()=>{
 const channels=discoverBrowsers();
 assert.equal(channels.length,3);
 assert.ok(channels.every(c=>['detected','unavailable','unsupported'].includes(c.status)));
});
