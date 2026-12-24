import {test} from 'node:test';
import assert from 'node:assert/strict';
import {autoRooms} from '../supabase/functions/gg-queuex/auto-rooms.mjs';

const a={id:'evt_a',name:'GG Thursday',status:'upcoming',url:'https://queuex.co/example'};
const b={id:'evt_b',name:'GG Friday',status:'live'};
const room='cdfc1fe0-a3d6-424f-bbea-e50f30221523';
const record={room_id:room,event_id:a.id,listed:true,owned:true,active:true};
function setup(records=[]) {
  const writes=[];
  const repo={transaction:fn=>fn({query:async(sql,params)=>{
    if (sql.startsWith('SELECT pg_advisory')) return {rows:[]};
    if (sql.startsWith('SELECT')) {
      assert.equal(params[0],'gg');
      if (sql.includes('AND m.room_id=$2'))
        return {rows:records.filter(r=>r.listed&&r.room_id===params[1])};
      return {rows:records.filter(r=>r.listed||JSON.parse(params[1]).includes(r.event_id))};
    }
    const items=JSON.parse(params.at(-1));
    writes.push({sql,items});
    return {rows:items};
  }})};
  return {...autoRooms(repo,'gg'),writes};
}

test('directory deduplicates events and provisions separate, empty live chat rooms',async()=>{
  const {sync,writes}=setup();
  const out=await sync([a,b,a]);
  assert.equal(out.length,2);
  assert.notEqual(out[0].roomId,out[1].roomId);
  assert.equal(writes.length,3);
  for(const [i,{state,config,roomId,eventId}] of writes[0].items.entries()){
    assert.equal(roomId,out[i].roomId);
    assert.equal(state.id,roomId);
    assert.equal(eventId,out[i].id);
    assert.deepEqual(state.queuex,{eventId,mode:'live'});
    assert.deepEqual(state.entries,[]);
    assert.equal(state.queuexAuto && config.queuexAuto && config.queuexListed,true);
    assert.equal(config.chatOnly,true);
    assert.equal(config.previewOnly,false);
  }
  assert.doesNotMatch(JSON.stringify(writes),/https:|ON CONFLICT|DELETE|UPDATE/);
});

test('status changes reuse the room without writes, and inactive rooms never get replaced',async()=>{
  const {sync,lookup,writes}=setup([record]);
  const e={...a,status:'completed',name:'Updated title'};
  assert.deepEqual(await sync([e]),[{...e,roomId:room}]);
  assert.deepEqual(await lookup(room),{eventId:a.id,roomId:room});
  assert.equal(writes.length,0);
  for (const guard of [{owned:false},{active:false},{owned:null}]) {
    const unavailable=setup([{...record,...guard}]);
    assert.deepEqual(await unavailable.sync([a]),[]);
    assert.equal(await unavailable.lookup(room),null);
    assert.equal(unavailable.writes.length,0);
  }
});

test('withdrawal and relisting flip only directory membership and keep room ID',async()=>{
  for (const listed of [true,false]) {
    const {sync,lookup,writes}=setup([{...record,listed}]);
    if (!listed) assert.equal(await lookup(room),null);
    assert.deepEqual(await sync(listed?[]:[a]),listed?[]:[{...a,roomId:room}]);
    assert.equal(writes.length,2);
    assert.match(writes[0].sql,/jsonb_set.*queuexListed/);
    for (const {sql,items} of writes) {
      assert.deepEqual(items,[{id:room,listed:!listed}]);
      assert.doesNotMatch(sql,/INSERT|DELETE|br_messages|glory_events/);
    }
  }
});

test('reject invalid directory or host before touching existing data',async()=>{
  const {sync,lookup,writes}=setup([record]);
  for (const invalid of [null,[null],[{...a,mode:'test'}],[{...a,visibility:'private'}],
    [{...a,is_test:true}],[{...a,id:'manual'}],[{...a,status:'cancelled'}]])
    await assert.rejects(sync(invalid),/INVALID_QUEUEX_DIRECTORY/);
  assert.equal(await lookup('manual'),null);
  assert.throws(()=>autoRooms({},'qx_live_placeholder'),/INVALID_QUEUEX_HOST/);
  assert.equal(writes.length,0);
});
