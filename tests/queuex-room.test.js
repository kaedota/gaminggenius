import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoom, isQueueX, checkAccess, queuexSnapshot, publicQueueX} from '../supabase/functions/gg-glory/core/queuex-room.mjs';
import {personalEntryIds} from '../supabase/functions/gg-glory/core/server/player-bindings.mjs';

const primary = {id:'ply_1',blader_name:'Comet',status:'checked_in',slot:null,linked:true,paid:true,
  external_id:'private',playerId:'not-a-gg-id',email:'private@example.org'};
const extra = {id:'ply_2',blader_name:'Comet (2)',status:'registered',slot:{number:2,of:primary.id}};
const spec = {roomId:'b1c36a83-e49c-4c56-a0b0-0a47d216bc24',eventId:'evt_demo',
  title:'Test room',mode:'live',players:[primary,extra,{status:'waitlisted'},{status:'withdrawn'}]};
const owner = {id:'owner',role:'owner',aal:'aal2',emailVerified:true};

test('provisioning keeps only active entry IDs, nicknames and slots, with fresh config',()=>{
  const {state,config}=buildRoom({...spec,remote:{matches:[{}]},config:{judges:['other']}});
  assert.deepEqual(state.entries,[{id:'ply_1',name:'Comet',slot:''},{id:'ply_2',name:'Comet (2)',slot:'2'}]);
  assert.equal(state.engine,'queuex-chat');
  assert.equal(state.stage,'queuex');
  assert.equal(state.status,'live');
  assert.equal(config.chatOnly,true);
  assert.equal(config.previewOnly,false);
  assert.deepEqual(config.judges,[]);
  assert.deepEqual(config.stadiums,[]);
  assert.equal(state.remote,undefined);
  assert.doesNotMatch(JSON.stringify(state),/private|not-a-gg-id|linked|paid/);
  config.queuexChanges.push({});
  assert.deepEqual(buildRoom(spec).config.queuexChanges,[]);
  assert.equal(buildRoom({...spec,players:[{...primary,blader_name:'private@example.org'}]}).state.entries[0].name,'GG Player');
});

test('rejects invalid event and roster input instead of reusing a different identifier',()=>{
  for (const patch of [{mode:'unknown'},{eventId:'evt_../'},{roomId:'invalid'},{players:null},
    {players:[primary,primary]},{players:[{...primary,id:'invalid'}]},
    {players:[{...extra,slot:{number:2,of:extra.id}}]}]) assert.throws(()=>buildRoom({...spec,...patch}));
});

test('test events are staff only and cannot be mistaken for live events',()=>{
  const {state,config}=buildRoom({...spec,mode:'test'}), source=queuexSnapshot(state);
  assert.equal(config.previewOnly,true);
  for(const actor of [null,{...owner,aal:'aal1'},{...owner,role:'player'},{...owner,preview:true}])
    assert.throws(()=>checkAccess(config,actor,source),/STAFF_MFA_REQUIRED/);
  assert.doesNotThrow(()=>checkAccess(config,owner,source));
  assert.throws(()=>checkAccess({...config,previewOnly:false},owner,source),/MISMATCH/);
  assert.throws(()=>checkAccess({...config,chatOnly:false},owner,source),/MISMATCH/);
});

test('no local bracket, inherited player ID or score capability in chat-only rooms',()=>{
  const {state,config}=buildRoom(spec);
  const source=queuexSnapshot({...state,remote:{matches:[{id:'match'}]},entries:[{...state.entries[0],playerId:'gg_1'}]});
  assert.equal(isQueueX(state),true);
  assert.equal(source.controlReady,false);
  assert.deepEqual(source.matches,[]);
  const actor={id:'user',playerIds:['gg_1','ply_1']};
  assert.deepEqual(personalEntryIds(source,actor),[]);
  assert.deepEqual(personalEntryIds(source,actor,[{entry_id:'ply_1',account_id:actor.id,player_id:'gg_1'}]),['ply_1']);
  for(const type of ['source','stadium_update','quantity','judge_roster','remote','unexpected'])
    assert.throws(()=>checkAccess(config,owner,source,{type}),/NOT_ALLOWED/);
  for(const type of ['send','moderate','member','player_binding','settings','report'])
    assert.doesNotThrow(()=>checkAccess(config,owner,source,{type}));
  assert.equal(isQueueX({engine:'challonge-v2.1'}),false);
  assert.doesNotThrow(()=>checkAccess({},owner,{}, {type:'source'}));
});

test('public queue changes whitelist only board data, retain zeroes, clear stale match details on close',()=>{
  const {state,config}=buildRoom(spec);
  const change={at:1700000000000,matchId:'mat_1',stadium:'A',state:'called',
    sides:[{id:'ply_1',name:'Comet',score:0,private:'secret'},{id:null,name:'Guest',score:null}],private:'secret'};
  config.queuexChanges=[change,{...change,state:'completed'},{...change,state:'unknown'}];
  const q=publicQueueX({...state.queuex,private:'secret'},config);
  assert.deepEqual(q.changes[0].sides[0],{id:'ply_1',name:'Comet',score:0});
  assert.deepEqual(q.changes[1],{at:change.at,state:'completed',matchId:null,stadium:null,sides:[]});
  assert.equal(q.changes.length,2);
  assert.doesNotMatch(JSON.stringify(q),/private|secret/);
});

test('only scored releases retain names and points, never identifiers or profile fields',()=>{
  const {state,config}=buildRoom(spec);
  const release={at:1700000000000,matchId:'mat_a',stadium:'A',state:'open',
    sides:[{id:'ply_1',name:'QX Test',score:0,private:'secret'},{name:'private@example.org',score:4}]};
  config.queuexChanges=[release,{...release,sides:[]},{...release,sides:[release.sides[0]]},
    {...release,sides:[release.sides[0],{name:'Unknown',score:null}]}];
  const result=publicQueueX(state.queuex,config);
  assert.deepEqual(result.changes.map(c=>c.sides),[[{name:'QX Test',score:0},{name:'GG Player',score:4}],[],[],[]]);
  assert.doesNotMatch(JSON.stringify(result),/secret|private|ply_1/);
});
