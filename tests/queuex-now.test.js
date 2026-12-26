import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectMatches} from '../glorygo/now.mjs';

const now = Date.parse('2026-12-26T18:05:00+08:00');
const third = {status:'live',name:'GG Year-End Mega Battle 2026 S3',start:null,href:'/battle-room/?tournament=00000000-0000-0000-0000-000000000003'};
const second = {...third,status:'completed',name:'GG Mega Battle Session 2',start:now-120000};
const unrelated = {...third,name:'GG Night Battle S3'};
test('live room with no start time takes precedence over the registration deadline',()=>{
  const {live,sessions}=projectMatches({events:[second,third,unrelated]},true,now);
  assert.deepEqual(live,[third]);
  assert.deepEqual(sessions,[undefined,second,third]);
});
test('home supports simultaneous rooms but excludes stale results and completed events',()=>{
  const listing={events:[third,second,unrelated]};
  assert.equal(projectMatches(listing,false,now).live.length,2);
  for(const l of [{...listing,stale:true},{events:[]},null,{events:[second]}])
    assert.equal(projectMatches(l,false,now).live.length,0);
});
test('event status is scoped to the right day and session',()=>{
  assert.equal(projectMatches({events:[third]},true,now+86400000).live.length,0);
  assert.equal(projectMatches({events:[unrelated]},true,now).live.length,0);
  const other={...third,name:'GG Mega Battle S30'};
  assert.equal(projectMatches({events:[other]},true,now).sessions[2],undefined);
});
