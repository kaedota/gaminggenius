import test from 'node:test';
import assert from 'node:assert/strict';
import {createAPI} from '../glory/transport.mjs';
test('a timed out write stays uncertain and is never automatically sent twice',async()=>{
  let requests=0;
  const api=createAPI({timeoutMs:5,fetchImpl:(_url,{signal})=>{
    requests++;return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  }});
  await assert.rejects(api('remote',{operation:'score'}),/CHALLONGE_NETWORK_UNCERTAIN/);
  assert.equal(requests,1);
  await assert.rejects(api('read'),/GG_REQUEST_TIMEOUT/);assert.equal(requests,2);
});
test('server authorization errors survive, and malformed write replies remain uncertain',async()=>{
  const denied=createAPI({fetchImpl:async()=>({ok:false,json:async()=>({error:'STAFF_MFA_REQUIRED'})})});
  await assert.rejects(denied('remote'),/STAFF_MFA_REQUIRED/);
  const malformed=createAPI({fetchImpl:async()=>({ok:true,json:async()=>{throw Error('proxy HTML');}})});
  await assert.rejects(malformed('remote'),/CHALLONGE_NETWORK_UNCERTAIN/);
});
