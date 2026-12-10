import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {database} from '../server/db.mjs';import {seed} from '../server/seed.mjs';import {roomService} from '../server/service.mjs';import {demoActor,roomId} from '../server/fixture.mjs';import {judgeDirectory} from '../glory/judges.mjs';
test('fixed Judge roster, self-claim, occupied claim race, no Stadium means no score, Head Judge all Stadiums',async()=>{
 const repo=await database();await seed(repo);try{
  const service=roomService(repo),directory=judgeDirectory(repo),admin=demoActor('admin');
  const a={id:randomUUID(),role:'player',displayName:'JL',emailVerified:true,aal:'aal2',preview:true},b={...a,id:randomUUID(),displayName:'Ah Bean'},head={...a,id:randomUUID(),displayName:'Head Judge'};
  for(const actor of[a,b,head]){await service.read(roomId,actor);await directory('directory_update',null,admin,{operation:'add',accountId:actor.id,displayName:actor.displayName,headJudge:actor===head});}
  async function write(actor,command){const s=await service.read(roomId,actor);return service.mutate(roomId,actor,{expected:s.revision,requestId:randomUUID(),command});}
  const state=await service.read(roomId,a);assert.equal(state.viewer.role,'judge');assert.equal(state.control.matches.length,0);assert.equal(state.judgeClaim.length,6);
  const race=await Promise.allSettled([a,b].map(actor=>directory('claim',roomId,actor,{stadiumId:'stadium-2',expected:state.revision})));assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
  const chosen=(await service.read(roomId,null)).stadiums[1].judgeName;const owner=chosen==='JL'?a:b,other=owner===a?b:a;
  await write(admin,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-2'}});await write(admin,{type:'source',operation:{type:'call',matchId:'match-1'}});
  await assert.rejects(write(other,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}}),/JUDGE_NOT_ASSIGNED/);
  await write(owner,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}});assert.equal((await service.read(roomId,null)).stadiums[1].colour,'blue');
  await assert.rejects(directory('claim',roomId,owner,{stadiumId:null,expected:(await service.read(roomId,owner)).revision}),/HANDOVER_REQUIRED/);
  assert.equal((await service.read(roomId,head)).viewer.role,'head_judge');await write(head,{type:'source',operation:{type:'confirm_result',matchId:'match-1',a:4,b:0}});
  await directory('claim',roomId,owner,{stadiumId:null,expected:(await service.read(roomId,owner)).revision});assert.equal((await service.read(roomId,owner)).control.matches.length,0);
  await directory('directory_update',null,admin,{operation:'deactivate',accountId:owner.id});assert.equal((await service.read(roomId,owner)).viewer.role,'player');await assert.rejects(directory('claim',roomId,owner,{stadiumId:'stadium-1',expected:(await service.read(roomId,owner)).revision}),/DIRECTORY_AND_MFA_REQUIRED/);
 }finally{await repo.close();}
});
