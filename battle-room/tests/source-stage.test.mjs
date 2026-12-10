import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize} from '../glory/challonge.mjs';
import {applyRemote} from '../glory/store.mjs';
test('source group phase identifies Swiss even without group IDs, retaining history after advancement',()=>{
  const tournament=state=>({id:'9',attributes:{name:'TEST STAGE',tournament_type:'single elimination',group_stage_enabled:true,group_stage_options:{stage_type:'swiss'},state}});
  const players=[{id:'1',attributes:{name:'A'}},{id:'2',attributes:{name:'B'}}];
  const match=(id,complete=false)=>({id,attributes:{state:complete?'complete':'open',round:1,...(complete?{winner_id:1}:{}),points_by_participant:[{participant_id:1,scores:complete?[4]:[]},{participant_id:2,scores:complete?[1]:[]}]}});
  const swiss=normalize('ggtest_stage',tournament('group_stages_underway'),players,[match('11')]);
  assert.equal(swiss.matches[0].stage,'swiss');assert.equal(swiss.matches[0].groupId,null);
  const state={entries:[]};applyRemote(state,swiss);
  const finals=normalize('ggtest_stage',tournament('underway'),players,[match('11',true),match('12')]);
  applyRemote(state,finals);
  assert.equal(state.remote.matches.find(m=>m.id==='11').stage,'swiss');
  assert.equal(state.remote.matches.find(m=>m.id==='12').stage,'elimination');
  assert.equal(state.remote.matches.find(m=>m.id==='11').scoreA,4);
  assert.equal(state.remote.matches.find(m=>m.id==='11').winner,'1');
});
