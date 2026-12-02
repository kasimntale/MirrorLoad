import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowed, captureSchema } from './contracts.ts';
const scope={origin:'https://fixture.invalid',environment:'staging' as const,paths:['/','/a'],maxUsers:3,maxRps:10,expires:Math.floor(Date.now()/1000)+60};
test('scope fails closed for protocols, origins, encoded paths, queries and expiry',()=>{
 assert.ok(allowed('https://fixture.invalid/a',scope));
 for(const url of ['javascript:alert(1)','file:///a','https://fixture.invalid.evil/a','https://u:p@fixture.invalid/a','https://fixture.invalid/a?token=x','https://fixture.invalid/%61','https://fixture.invalid/admin','https://fixture.invalid/a#access_token=secret'])assert.ok(!allowed(url,scope),url);
 assert.ok(!allowed('https://fixture.invalid/a',{...scope,expires:1}));
});
test('action boundary rejects unbounded or unknown messages',()=>{
 assert.ok(captureSchema.safeParse({type:'fill',page:'https://fixture.invalid/a',target:{kind:'id',value:'public'},value:'fixture'}).success);
 for(const data of [{type:'evaluate',page:'/'},{type:'fill',page:'/',value:'x'.repeat(257)},{type:'scroll',page:'/',y:2},{type:'click',page:'/',secret:'x'}])assert.ok(!captureSchema.safeParse(data).success);
});
