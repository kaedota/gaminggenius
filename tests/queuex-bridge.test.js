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

test('a final score clears only its stale match, even when the next call arrives first',()=>{
  const board=model();
  const seat=board.floor.stadiums[0];
  Object.assign(seat,{state:'playing',matchId:call.matchId,sides:[{score:3},{score:0}]});
  const next={...call,id:'whk_next',matchId:'mat_2',createdAt:new Date(now+2000).toISOString(),
    player1:{name:'Reef',id:'ply_c'},player2:{name:'Wind',id:'ply_d'}};
  board.floor.waiting=[{matchId:next.matchId}];
  const start=projectDelivery({},{...call,type:'match.started'});
  for (const [finishFirst,delay,stadium] of [[true,1000,'3'],[false,1000,'3'],[false,3000,null]]) {
    const finish={...call,type:'match.completed',id:'whk_end',stadium,createdAt:new Date(now+delay).toISOString(),
      player1:{...call.player1,score:5},player2:{...call.player2,score:0}};
    const first=projectDelivery(start.snapshot,finishFirst?finish:next);
    const last=projectDelivery(first.snapshot,finishFirst?next:finish);
    assert.match((finishFirst?first:last).message,/5 – 0/);
    assert.equal(last.snapshot.stadiums['3'].matchId,next.matchId);
    const changes=[...start.changes,...first.changes,...last.changes];
    const view=withCalls(board,{...room,changes},now+4000);
    assert.deepEqual(view.floor.stadiums[0],{name:'3',state:'called',matchId:next.matchId,sides:[next.player1,next.player2]});
    assert.equal(view.floor.count,0);
    assert.equal(seat.sides[0].score,3);
    const fresh=structuredClone(board);
    Object.assign(fresh.floor.stadiums[0],{matchId:next.matchId,sides:[{score:1},{score:2}]});
    assert.deepEqual(withCalls(fresh,{...room,changes},now+4000).floor.stadiums[0],fresh.floor.stadiums[0]);
  }
});

test('only the latest signed call occupies an otherwise empty stadium',()=>{
  const first=projectDelivery({},call);
  const second=projectDelivery(first.snapshot,{...call,matchId:'mat_2',id:'whk_two',
    createdAt:new Date(now+1000).toISOString()});
  const board=model();
  const changes=[...second.changes,...first.changes];
  const view=withCalls(board,{...room,changes},now+2000);
  assert.equal(view.floor.stadiums[0].matchId,'mat_2');
  assert.equal(view.floor.stadiums[0].state,'called');
  assert.equal(board.floor.stadiums[0].state,'open');
});

test('completion suppresses stale calls and interim standings, cancellation hides the event',()=>{
  const board=model();
  const finish=projectDelivery({},{type:'event.completed',createdAt:call.createdAt});
  assert.equal(finish.message,null);
  const view=withCalls(board,{...room,changes:finish.changes},now);
  assert.equal(view.floor,null);
  assert.equal(view.table,null);
  assert.equal(view.awaitingFinal,true);
  assert.equal(withCalls({...board,table:null},{...room,changes:finish.changes},now).awaitingFinal,false);
  assert.equal(view.event.status,'completed');
  board.table.final=true;
  assert.equal(withCalls(board,{...room,changes:finish.changes},now).table.final,true);
  const cancel=projectDelivery({},{type:'event.cancelled',createdAt:call.createdAt});
  assert.deepEqual(withCalls(board,{...room,changes:cancel.changes},now),{event:null});
});

test('only current signed notices for idle stadiums bridge a cached upcoming event',()=>{
  const board=model();
  board.event.status='upcoming';
  board.floor.stadiums.push({name:'6',state:'called',sides:[{name:'premature'}]});
  const before=structuredClone(board);
  const {changes}=projectDelivery({},call);
  const view=withCalls(board,{...room,changes},now);
  assert.deepEqual(view.notices,[{name:'3',state:'called',matchId:'mat_1',sides:[call.player1,call.player2]}]);
  assert.equal(view.event.status,'upcoming');
  assert.deepEqual(board,before);
  for(const patch of [{stadium:'6'},{stadium:'9'},{at:now-30000},{at:now+6000}]) {
    assert.equal(withCalls(board,{...room,changes:[{...changes[0],...patch}]},now).notices,undefined);
  }
  assert.equal(withCalls(board,{...room,changes,mode:'live'},now),null);
  const released={...changes[0],state:'open',at:now+100};
  assert.equal(withCalls(board,{...room,changes:[...changes,released]},now+200).notices,undefined);
  assert.equal(withCalls(board,{...room,changes:[...changes,{state:'completed'}]},now).floor,null);
});

test('a reversed final delivery can post the last result once without reopening the room',()=>{
  const at=offset=>new Date(now+offset).toISOString();
  const start=projectDelivery({},{...call,type:'match.started'});
  const final={...call,type:'match.completed',id:'whk_end',createdAt:at(3000),
    player1:{...call.player1,score:5},player2:{...call.player2,score:1}};
  for (const type of ['standings.final','event.completed']) {
    const closed=projectDelivery(start.snapshot,{type,createdAt:at(4000)});
    const late=projectDelivery(closed.snapshot,final);
    assert.match(late.message,/5 – 1/);
    assert.deepEqual(late.changes,[]);
    assert.equal(late.snapshot.status,'completed');
    assert.deepEqual(late.snapshot.stadiums,{});
    assert.equal(projectDelivery(late.snapshot,{...final,id:'whk_retry'}).message,null);
    assert.equal(projectDelivery(late.snapshot,call).message,null);
    for (const patch of [{matchId:'mat_other'},{player1:call.player1},{createdAt:at(-1)},{createdAt:at(4001)}]) {
      assert.equal(projectDelivery(closed.snapshot,{...final,...patch}).snapshot,closed.snapshot);
    }
  }
  for(const [type,offset] of [['event.cancelled',4000],['event.completed',64000]]) {
    const closed=projectDelivery(start.snapshot,{type,createdAt:at(offset)});
    assert.equal(projectDelivery(closed.snapshot,final).message,null);
  }
});

test('a fast call, start and final all survive one read without displacing the next match',()=>{
  const board=model();
  const at=ms=>new Date(now+ms).toISOString();
  const one=projectDelivery({},call);
  const play=projectDelivery(one.snapshot,{...call,id:'whk_two',type:'match.started',createdAt:at(100)});
  const end=projectDelivery(play.snapshot,{...call,id:'whk_three',type:'match.completed',stadium:null,
    createdAt:at(200),player1:{...call.player1,score:0},player2:{...call.player2,score:4}});
  assert.deepEqual(end.changes,[{matchId:call.matchId,stadium:'3',state:'open',at:now+200,
    sides:[{name:'Orbit',score:0},{name:'Nova',score:4}]}]);
  const next=projectDelivery(end.snapshot,{...call,id:'whk_four',matchId:'mat_other',createdAt:at(300)});
  const changes=[...one.changes,...play.changes,...end.changes,...next.changes,...one.changes];
  const current=withCalls(board,{...room,changes},now+400);
  assert.equal(current.floor.stadiums[0].matchId,'mat_other');
  assert.deepEqual(current.history.map(r=>[r.state,r.matchId]),
    [['called','mat_other'],['open','mat_1'],['called','mat_1']]);
  assert.deepEqual(current.history[1].sides,[{name:'Orbit',score:0},{name:'Nova',score:4}]);
  assert.equal(current.history[2].at,now);
  assert.doesNotMatch(JSON.stringify(current.history),/ply_|whk_/);
  const later=withCalls(board,{...room,changes},now+75000);
  assert.equal(later.floor.stadiums[0].state,'open');
  assert.deepEqual(later.history.map(r=>r.state),['open','called']);
  assert.deepEqual(withCalls(board,{...room,changes},now+121000),board);
});

test('history never fabricates a result on transfer or an earlier call from a start',()=>{
  const original=projectDelivery({},call);
  const move=projectDelivery(original.snapshot,{...call,id:'whk_move',stadium:'5',
    createdAt:new Date(now+100).toISOString()});
  assert.deepEqual(move.changes[0].sides,[]);
  const moved=withCalls(model(),{...room,changes:[...original.changes,...move.changes]},now+200);
  assert.deepEqual(moved.history.map(r=>[r.stadium,r.state]),[['5','called']]);
  const start=projectDelivery({},{...call,type:'match.started'});
  assert.equal(withCalls(model(),{...room,changes:start.changes},now).history,undefined);
  const release={...original.changes[0],state:'open'};
  for (const patch of [{},{sides:[{name:'A',score:0},{name:'B',score:null}]},
    {sides:[{name:'A',score:0},{name:'private@example.org',score:4}]}]) {
    assert.equal(withCalls(model(),{...room,changes:[{...release,...patch}]},now).history,undefined);
  }
  assert.deepEqual(withCalls(model(),{...room,changes:[...original.changes,{state:'cancelled'}]},now),{event:null});
});

test('recovered scores retire only their own queued or signed match when the release is missing',()=>{
  const board=model();
  const changes=projectDelivery({},call).changes;
  board.results=[{matchId:call.matchId,round:1,stadium:'3',
    sides:[{name:'Orbit',score:0},{name:'Nova',score:4}]}];
  const seat=board.floor.stadiums[0];
  Object.assign(seat,{matchId:call.matchId,state:'playing',sides:[call.player1,call.player2]});
  const past=withCalls(board,{...room,changes},now);
  assert.equal(past.floor.stadiums[0].state,'open');
  assert.equal(past.floor.waiting.length,0);
  assert.equal(past.history[0].state,'called');
  assert.equal(seat.state,'playing');
  seat.matchId='mat_fresh';
  const current=withCalls(board,{...room,changes},now);
  assert.deepEqual(current.floor.stadiums[0],seat);
  assert.deepEqual(current.results,board.results);
});
