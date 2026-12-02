import {test} from 'node:test';
import assert from 'node:assert/strict';
import {releasePlatform,assertRuntime} from './release-platform.mjs';
test('reject unsupported and mixed native release architectures',()=>{
 for(const [os,arch] of [['win32','x64'],['darwin','arm64'],['darwin','x64'],['linux','x64']]){
  const p=releasePlatform(os,arch);
  assertRuntime({version:'v24.22.3',platform:os,arch},p);
  assert.throws(()=>assertRuntime({version:'v24.22.3',platform:os,arch:arch==='x64'?'arm64':'x64'},p));
  assert.throws(()=>assertRuntime({version:'v24.15.0',platform:os,arch},p));
 }
 assert.throws(()=>releasePlatform('linux','arm64'));
 assert.throws(()=>releasePlatform('win32','arm64'));
});
