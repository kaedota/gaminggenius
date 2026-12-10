import test from 'node:test';
import assert from 'node:assert/strict';
import {makeChallonge} from '../glory/challonge.mjs';
test('independent snapshot reads overlap without bursting the provider rate gate',async()=>{
  const starts=[],ends=[];let active=0,maxActive=0;
  const fetchImpl=async url=>{
    starts.push(performance.now());active++;maxActive=Math.max(maxActive,active);
    await new Promise(resolve=>setTimeout(resolve,450));active--;ends.push(performance.now());
    const path=new URL(url).pathname;
    const data=path.endsWith('/participants.json')?[{id:'1',attributes:{name:'TEST A',seed:1}}]
      :path.endsWith('/matches.json')?[]:{id:'7',attributes:{name:'TEST LATENCY',state:'pending',tournament_type:'swiss'}};
    return{status:200,ok:true,text:async()=>JSON.stringify({data})};
  };
  const source=makeChallonge({key:'TEST KEY ONLY',fetchImpl});
  const snapshot=await source.read('ggtest_latency');
  assert.equal(snapshot.entries.length,1);assert.equal(starts.length,3);
  assert(maxActive>=2,'network responses should overlap');
  assert(starts[1]<ends[0],'the second read must start before the first response finishes');
  for(let i=1;i<starts.length;i++)assert(starts[i]-starts[i-1]>=220,'do not burst parallel requests');
});
