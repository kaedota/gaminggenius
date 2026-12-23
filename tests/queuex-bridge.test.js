import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectDelivery} from '../supabase/functions/gg-queuex/bridge.mjs';
import {withCalls} from '../glory/qx-project.mjs';

const now=Date.parse('2026-12-23T11:00:00Z');
const room={mode:'test',eventId:'evt_test'};
const call={...room,type:'match.called',matchId:'mat_1',id:'whk_call',stadium:'3',
  createdAt:new Date(now).toISOString(),player1:{name:'Orbit',id:'ply_a'},player2:{name:'Nova',id:'ply_b'}};
function model() {
  return {test:true,event:{id:room.eventId,status:'live'},floor:{count:1,waiting:[{matchId:'mat_1'}],
    stadiums:['3','5'].map(name=>({name,state:'open',sides:[]}))},table:{final:false,rows:[]}};
}

test('a new call highlights its entry, removes it from waiting, deduplicates, transfers and clears',()=>{
  const original=model();
  const first=projectDelivery({},call);
  assert.match(first.message,/Stadium 3/);
  const live=withCalls(original,{...room,changes:first.changes},now);
  assert.equal(live.floor.count,0);
  assert.equal(live.floor.stadiums[0].sides[0].id,'ply_a');
  assert.deepEqual(original,model());
  const repeat=projectDelivery(first.snapshot,call);
  assert.equal(repeat.message,null);
  assert.deepEqual(repeat.changes,[]);
  const moved=projectDelivery(first.snapshot,{...call,stadium:'5',id:'whk_move',createdAt:new Date(now+1000).toISOString()});
  const before=withCalls(live,{...room,changes:moved.changes},now+1000);
  assert.deepEqual(before.floor.stadiums.map(s=>s.state),['open','called']);
  const play=projectDelivery(moved.snapshot,{...call,stadium:'5',id:'whk_start',type:'match.started',createdAt:new Date(now+2000).toISOString()});
  const playing=withCalls(before,{...room,changes:play.changes},now+2000);
  assert.equal(playing.floor.stadiums[1].state,'playing');
  const end=projectDelivery(play.snapshot,{...call,stadium:null,id:'whk_finish',type:'match.completed',
    player1:{...call.player1,score:4},player2:{...call.player2,score:2},createdAt:new Date(now+3000).toISOString()});
  assert.match(end.message,/4 – 2/);
  const done=withCalls(playing,{...room,changes:end.changes},now+3000);
  assert.equal(done.floor.stadiums[1].state,'open');
  assert.deepEqual(done.table,original.table);
});

test('a stale change never overwrites a newer match, another event or an already playing score',()=>{
  const board=model();
  const {changes}=projectDelivery({},call);
  assert.deepEqual(withCalls(board,{...room,changes},now+30000),board);
  for (const override of [{eventId:'evt_other'},{mode:'live'}]) {
    assert.equal(withCalls(board,{...room,changes,...override},now),null);
  }
  for(const matchId of ['mat_new','mat_1']) {
    const seat=board.floor.stadiums[0];
    Object.assign(seat,{state:'playing',matchId,sides:[{score:3},{score:2}]});
    const view=withCalls(board,{...room,changes},now);
    assert.deepEqual(view.floor.stadiums[0],seat);
  }
});

test('completion suppresses stale calls and interim standings, cancellation hides the event',()=>{
  const board=model();
  const finish=projectDelivery({},{type:'event.completed',createdAt:call.createdAt});
  assert.equal(finish.message,null);
  const view=withCalls(board,{...room,changes:finish.changes},now);
  assert.equal(view.floor,null);
  assert.equal(view.table,null);
  assert.equal(view.event.status,'completed');
  board.table.final=true;
  assert.equal(withCalls(board,{...room,changes:finish.changes},now).table.final,true);
  const cancel=projectDelivery({},{type:'event.cancelled',createdAt:call.createdAt});
  assert.deepEqual(withCalls(board,{...room,changes:cancel.changes},now),{event:null});
});
