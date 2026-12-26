import test from 'node:test';
import assert from 'node:assert/strict';
import {createAutoQueueX} from '../supabase/functions/gg-queuex/directory.mjs';
import {createHandler} from '../supabase/functions/gg-glory/edge-handler.mjs';
import {checkAccess,publicQueueX} from '../supabase/functions/gg-glory/core/queuex-room.mjs';

const hostSlug='gaminggenius', key=['qx','live','fixture'].join('_');
const event=(id,fields={})=>({id:'evt_'+id,status:'live',name:'GG Cup',visibility:'public',
  url:'https://queuex.co/game?omit=SECRET',starts_at:'2026-12-26T03:00:00Z',...fields});
function fixture() {
  let time=0;
  const calls=[],writes=[],saved=new Map(),ids=new Map();
  const data={host:{slug:hostSlug,mode:'live'},pages:[{data:[event(1)],next_cursor:null}]};
  const request=async (url,opt)=>{
    const u=new URL(url);
    assert.equal(u.origin,'https://api.queuex.co');
    assert.equal(opt.method,'GET');
    assert.equal(opt.redirect,'error');
    assert.equal(opt.headers.Authorization,'Bearer '+key);
    calls.push(u.pathname+u.search);
    if (u.pathname==='/v1/host') return Response.json({data:data.host});
    if (u.pathname==='/v1/events') {
      const cursor=u.searchParams.get('cursor');
      const page=data.pages[cursor?1:0];
      return page instanceof Response?page.clone():Response.json(page);
    }
    if (u.pathname==='/v1/events/evt_1') return Response.json({data:event(1,{status:'upcoming'})});
    if (u.pathname==='/v1/events/evt_1/queue') return Response.json({data:{}});
    throw Error('Unexpected route');
  };
  const cache=(repo,scope)=>async loader=>{
    const prior=saved.get(scope);
    if (prior?.until>time) return structuredClone(prior);
    const next=await loader(prior?.checkpoint);
    saved.set(scope,structuredClone(next));
    return next;
  };
  const rooms={sync:async events=>{
    writes.push(events);
    return events.map(e=>{
      if (!ids.has(e.id)) ids.set(e.id,crypto.randomUUID());
      return {...e,roomId:ids.get(e.id)};
    });
  }};
  const make=(extra={})=>createAutoQueueX({hostSlug,key,rooms,request,cache,now:()=>time,...extra});
  return {make,data,calls,writes,saved,advance:ms=>{time+=ms;}};
}
test('only a matching approved GG live host can drive discovery',async()=>{
  const {make,data,calls,writes}=fixture();
  for (const k of [null,'bad','qx_test_fake','qx_app_fake']) assert.throws(()=>make({key:k}));
  assert.throws(()=>make({hostSlug:'elsewhere'}));
  data.host={mode:'test',slug:hostSlug};
  await assert.rejects(make().list(),/QUEUEX_UNAVAILABLE/);
  const second=fixture();
  second.data.host={mode:'live',slug:'others'};
  await assert.rejects(second.make().list());
  assert.deepEqual(calls,['/v1/host']);
  assert.deepEqual(second.calls,calls);
  assert.equal(writes.length+second.writes.length,0);
});
test('parallel readers share a sanitized directory and discover a second session automatically',async()=>{
  const {make,data,calls,writes,saved,advance}=fixture();
  const a=make();
  data.pages[0].data=[event(1,{paid:true,description:'SECRET',email:'SECRET'}),
    ...[{status:'draft'},{status:'cancelled'},{visibility:'invite_only'},{visibility:'code_required',status:'upcoming'},
      {visibility:null},{mode:'test'},{test:true},{is_test:true},{isTest:true},{url:'https://unknown.invalid/'},
      {name:'qx_live_omitted'}].map((v,i)=>event(i+100,{name:'SECRET',...v}))];
  const results=await Promise.all(Array.from({length:64},()=>a.list()));
  const first=results[0].events[0];
  assert.equal(results[0].events.length,1);
  assert.equal(first.name,'GG Cup');
  assert.equal(results[0].hostUrl,'https://queuex.co/host/gaminggenius');
  assert.doesNotMatch(JSON.stringify([results,writes,[...saved.values()]]),/SECRET|qx_live|email|paid|description/);
  assert.deepEqual(calls,['/v1/host','/v1/events?limit=100']);
  advance(59000);
  data.pages[0]={data:[event(1,{name:'New title'})],next_cursor:'A+/='};
  data.pages[1]={data:[event(2,{status:'upcoming',registration:'open',players_count:0,capacity:16})],next_cursor:null};
  assert.equal((await make().list()).refreshAfterMs,1000);
  assert.equal(calls.length,2);
  advance(1000);
  const next=await a.list();
  assert.equal(calls.at(-1),'/v1/events?limit=100&cursor=A%2B%2F%3D');
  assert.equal(next.events[0].roomId,first.roomId);
  assert.equal(next.events[0].name,'New title');
  assert.notEqual(next.events[1].roomId,first.roomId);
  assert.equal(next.events[1].entries,0);
  assert.equal(next.events[1].registration,'open');
  assert.equal(writes.length,2);
});
test('a partial, looping or malformed response never replaces the last successful room set',async()=>{
  for(const problem of [{data:[]},{data:[event(1)],next_cursor:null},{data:[],next_cursor:'a'},
     {data:null,next_cursor:null},new Response('SECRET',{status:503})]){
    const {make,data,advance,writes,saved}=fixture(),a=make();
    await a.list();advance(60000);
    data.pages[0].next_cursor='a';data.pages[1]=problem;
    await assert.rejects(a.list(),/QUEUEX_UNAVAILABLE/);
    assert.equal(writes.length,1);
    assert.doesNotMatch(JSON.stringify([...saved.values()]),/SECRET/);
  }
});
test('429 backoff applies across readers, a complete empty response can withdraw rooms',async()=>{
  const {make,data,advance,writes,calls}=fixture(),a=make();
  data.pages=[new Response('SECRET',{status:429,headers:{'Retry-After':'90'}})];
  await assert.rejects(a.list());
  advance(89000);
  await assert.rejects(make().list());
  assert.equal(calls.length,2);
  assert.equal(writes.length,0);
  advance(1000);
  data.pages=[{data:[],next_cursor:null}];
  assert.deepEqual((await a.list()).events,[]);
  assert.deepEqual(writes,[[]]);
});
test('an automatic room can never be used to read a different event, a withdrawn one or an archived room',async()=>{
  const {make,data,calls,advance}=fixture(),a=make();
  const {roomId:id}= (await a.list()).events[0];
  const queuex={mode:'live',eventId:'evt_1',auto:true},room={id,archived:false,queuex};
  for(const bad of [{id:crypto.randomUUID()},{archived:true},{queuex:{...queuex,auto:false}},
    {queuex:{...queuex,mode:'test'}},{queuex:{...queuex,eventId:'evt_2'}}])
    await assert.rejects(a.read({...room,...bad}),/PUBLIC_EVENT_REQUIRED/);
  assert.equal(calls.length,2);
  assert.equal((await a.read(room)).event.id,'evt_1');
  data.pages[0].data=[];advance(60000);
  await assert.rejects(a.read(room),/PUBLIC_EVENT_REQUIRED/);
  const config={queuexAuto:true,chatOnly:true,previewOnly:false,queuexListed:false};
  assert.throws(()=>checkAccess(config,null),/PUBLIC_EVENT_REQUIRED/);
  assert.equal(publicQueueX(queuex,config).auto,true);
  assert.equal(publicQueueX(queuex,{chatOnly:true}).auto,undefined);
});
test('the anonymous Glory action ignores caller overrides and returns a generic failure with no configuration',async()=>{
  const call=async autoQueueX=>{
    const handle=createHandler({},{autoQueueX});
    return handle(new Request('https://gg.invalid/',{method:'POST',headers:{
      origin:'https://gaminggenius.my','content-type':'application/json'},
      body:JSON.stringify({scope:'glory',action:'queuex_events',eventId:'SECRET',hostSlug:'SECRET',url:'SECRET'})}));
  };
  for (const service of [null,{list:async()=>{throw Error('SECRET');}}]) {
    const r=await call(service);
    assert.equal(r.status,503);
    assert.deepEqual(await r.json(),{error:'QUEUEX_UNAVAILABLE'});
  }
  const f=fixture();
  const r=await call(f.make());
  assert.equal(r.status,200);
  assert.doesNotMatch(await r.text(),/SECRET/);
  assert.deepEqual(f.calls,['/v1/host','/v1/events?limit=100']);
});

test('GG shows live and finished entry-code games without exposing registration or access details',async()=>{
  const {make,data,advance,writes,saved}=fixture();
  const props={visibility:'code_required',invite_code:'SECRET',players_count:36,registration:'open',capacity:60};
  data.pages[0].data=[event(1,props),event(2,{...props,status:'completed'}),event(3,{...props,mode:'test'}),
    event(4,{...props,status:'upcoming'}),event(5,{...props,visibility:'invite_only'}),event(6,{...props,status:'cancelled'})];
  const gg=make(), list=await gg.list();
  assert.deepEqual(list.events.map(e=>e.id),['evt_1','evt_2']);
  assert.doesNotMatch(JSON.stringify([list,writes,[...saved.values()]]),/SECRET|invite_code|players_count|entries|capacity|registration/);
  const room={id:list.events[0].roomId,archived:false,queuex:{auto:true,mode:'live',eventId:'evt_1'}};
  const service=make({request:async url=>{
    if(url.endsWith('/evt_1'))return Response.json({data:event(1,props)});
    if(url.endsWith('/queue'))return Response.json({data:{event_id:'evt_1',event_status:'live',visibility:'code_required',
      waiting:[],waiting_count:0,stadiums:[{name:'Stage',state:'playing',match:{id:'mat_1',event_id:'evt_1',status:'playing',
        visibility:'code_required',player1:{id:'ply_a',blader_name:'Hong',score:3},player2:{id:'ply_b',blader_name:'Tomi',score:1}}}]}});
    return Response.json({data:[],next_cursor:null});
  }});
  const board=await service.read(room);
  assert.equal(board.event.id,'evt_1');
  assert.deepEqual(board.floor.stadiums[0].sides.map(s=>s.score),[3,1]);
  assert.doesNotMatch(JSON.stringify([board,[...saved.values()]]),/SECRET|invite_code|players_count|registration/);
  data.pages[0].data=[event(1,{...props,visibility:'invite_only'})];
  advance(61000);
  await assert.rejects(gg.read(room),/PUBLIC_EVENT_REQUIRED/);
});
