import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBoard } from '../supabase/functions/gg-queuex/board.mjs';

const eventId = 'evt_example';
const key = ['qx','test','placeholder'].join('_');
const event = {id:eventId, status:'live', visibility:'public', url:'https://qxc.app/t/example',
  name:'Test', description:'OMIT', starts_at:'2026-12-22T12:30:00Z'};
const call = (handler, method='GET') => handler(new Request('https://gg.invalid/board?event=other',{method}));
function make(options={}) {
  const calls = [];
  let time = 100000;
  const request = async (url, init) => {
    calls.push(url);
    assert.equal(init.method,'GET');
    assert.equal(init.headers.Authorization,'Bearer '+key);
    const path = 'https://api.queuex.co/v1/events/'+eventId;
    if(options.fail===url.slice(path.length)) {
      return new Response('OMIT',{status:429,headers:{'Retry-After':'90'}});
    }
    if(url===path) return Response.json({data:{...event,...options.override}});
    if(url===path+'/queue') return Response.json({data:options.floor ?? {event_status:'live',waiting_count:0,waiting:[],
      stadiums:[{name:'1',state:'playing',match:{player1:{blader_name:'Red',score:0,id:'OMIT'},player2:{blader_name:'Blue',score:1}}},
        {name:'2',state:'open',match:null}]}});
    if(url===path+'/standings') return Response.json({final:!!options.final,
      data:[{rank:1,blader_name:'Blue',rank_shared:true,points_earned:99,player_id:'OMIT',points_diff:-2}]});
    throw Error('unexpected request');
  };
  const handler = createBoard({key,eventId,request,now:()=>time});
  return {handler,calls,tick:ms=>{time+=ms}};
}

test('disabled without valid server configuration, no outbound calls',async()=>{
  for(const args of [{key:'',eventId},{key,eventId:'../bad'}]){
    const response = await call(createBoard({...args,request:()=>assert.fail()}));
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(),{error:'not_configured'});
  }
});

test('only read operations, no request-driven ID, no private fields or GG points',async()=>{
  const {handler,calls}=make();
  assert.equal((await call(handler,'POST')).status,405);
  assert.equal((await call(handler,'OPTIONS')).status,204);
  assert.equal(calls.length,0);
  const response = await call(handler);
  assert.equal(response.status,200);
  const data = await response.json();
  assert.equal(data.test,true);
  assert.equal(data.floor.stadiums[0].sides[0].score,0);
  assert.equal(data.floor.stadiums[1].sides[0].score,null);
  assert.equal(data.table.rows[0].shared,true);
  assert.equal(data.table.rows[0].diff,-2);
  assert.doesNotMatch(JSON.stringify(data), /OMIT|qx_test|points_earned/);
  assert.equal(calls.length,3);
});

test('no private, draft, cancelled, unconfirmed visibility or untrusted links',async()=>{
  for (const override of [{visibility:'invite_only'},{visibility:'code_required'},{visibility:null},
    {status:'draft'},{status:'cancelled'},{url:'https://queuex.co.evil.invalid/'},{url:'javascript:void(0)'},{id:'evt_other'}]) {
    const {handler,calls}=make({override});
    assert.deepEqual(await (await call(handler)).json(),{event:null});
    assert.equal(calls.length,1);
  }
});

test('coalesces viewers and caches match data for 15s and live event for 60s',async()=>{
  const {handler,calls,tick}=make();
  await Promise.all(Array.from({length:60},()=>call(handler)));
  assert.equal(calls.length,3);
  tick(14999);await call(handler);assert.equal(calls.length,3);
  tick(1);await call(handler);assert.equal(calls.length,5);
  tick(45000);await call(handler);assert.equal(calls.length,8);
});

test('refreshes signups and kickoff every 15s without refetching idle stadiums',async()=>{
  const options={
    override:{status:'upcoming',registration:'open',players_count:2,capacity:4},
    floor:{event_status:'upcoming',stadiums:[{name:'A',state:'open',match:null}]}
  };
  const {handler,calls,tick}=make(options);
  const read=async()=> (await call(handler)).json();
  const initial=await read();
  assert.equal(initial.event.entries,2);
  assert.equal(initial.event.registration,'open');
  assert.equal(calls.length,2);

  Object.assign(options.override,{players_count:4,registration:'closed'});
  tick(14999);
  assert.equal((await read()).event.entries,2);
  tick(1);
  const [closed]=await Promise.all(Array.from({length:30},read));
  assert.equal(closed.event.entries,4);
  assert.equal(closed.event.registration,'closed');
  assert.deepEqual(closed.floor,initial.floor);
  assert.equal(calls.length,3);

  options.override.status='live';
  options.floor={event_status:'live',waiting_count:0,waiting:[],stadiums:[{
    name:'A',state:'called',match:{id:'mat_1',player1:{blader_name:'Red'},player2:{blader_name:'Blue'}}
  }]};
  tick(14999);
  assert.equal((await read()).floor.stadiums[0].state,'open');
  tick(1);
  const live=await read();
  assert.equal(live.event.status,'live');
  assert.equal(live.event.registration,undefined);
  assert.equal(live.event.entries,undefined);
  assert.equal(live.floor.stadiums[0].state,'called');
  assert.equal(live.floor.stadiums[0].matchId,'mat_1');
  assert.equal(calls.length,6);
});

test('only queries relevant resources for upcoming and completed events',async()=>{
  for(const status of ['upcoming','completed']){
    const {handler,calls}=make({override:{status},final:true});
    const result = await (await call(handler)).json();
    assert.equal(result.floor,null);
    if (status==='completed') assert.equal(result.table.final,true);
    else assert.equal(result.table,null);
    assert.equal(calls.length,2);
    assert.ok(calls[1].endsWith(status==='completed'?'/standings':'/queue'));
  }
});

test('upcoming: keep 0/16 and two open stadiums without publishing calls or ranking flags',async()=>{
  const options = {
    override:{status:'upcoming',registration:'open',players_count:0,capacity:16,counts_for_rankings:true},
    floor:{event_status:'upcoming', waiting_count:1, waiting:[{match:{id:'OMIT'}}],
      stadiums:[...['Stadium A','Stadium B'].map(name=>({name,state:'open',match:null})),
        {name:'OMIT',state:'called',match:{id:'OMIT'}},{name:'OMIT',state:'open',match:{id:'OMIT'}}]}
  };
  const {handler,calls,tick}=make(options);
  const read=async()=> (await call(handler)).json();
  const data=await read();
  assert.equal(data.test,true);
  assert.equal(data.event.entries,0);
  assert.equal(data.event.capacity,16);
  assert.deepEqual(data.floor.stadiums.map(s=>s.name),['Stadium A','Stadium B']);
  assert.deepEqual(data.floor.waiting,[]);
  assert.equal(data.table,null);
  assert.doesNotMatch(JSON.stringify(data),/OMIT|counts_for_rankings/);
  await read();
  assert.equal(calls.length,2);
  tick(60000);
  options.override.status='live';
  delete options.floor;
  const started=await read();
  assert.equal(started.floor.stadiums[0].state,'playing');
  assert.equal(started.event.entries,undefined);
  assert.equal(calls.length,5);
});

test('upcoming: an unavailable queue leaves the registration count usable',async()=>{
  const {handler}=make({override:{status:'upcoming',players_count:2,capacity:0},fail:'/queue'});
  const data=await (await call(handler)).json();
  assert.equal(data.event.entries,2);
  assert.equal(data.event.capacity,null);
  assert.equal(data.floor,null);
  assert.equal(data.table,null);
});

test('honours Retry-After and suppresses raw provider errors',async()=>{
  const {handler,calls,tick}=make({fail:''});
  assert.equal((await call(handler)).status,503);
  tick(65000);
  assert.deepEqual(await (await call(handler)).json(),{error:'unavailable'});
  assert.equal(calls.length,1);
  tick(25000);await call(handler);assert.equal(calls.length,2);
});

test('a failed standings request leaves the stadiums usable',async()=>{
  const {handler}=make({fail:'/standings'});
  const result = await (await call(handler)).json();
  assert.equal(result.table,null);
  assert.equal(result.floor.stadiums.length,2);
});

test('only recognized registration states appear, and only before play starts',async()=>{
  for(const status of ['upcoming','live','completed']){
    for(const registration of ['open','closed','not_open','secret']){
      const {handler}=make({override:{status,registration}});
      const data=await (await call(handler)).json();
      assert.equal(data.event.registration,status==='upcoming' && registration!=='secret' ? registration : undefined);
    }
  }
});

test('staggered viewers receive the remaining cache duration without extra provider reads',async()=>{
  for (const status of ['upcoming','live']) {
    const {handler,tick,calls}=make({override:{status}});
    const read=async()=> (await (await call(handler)).json()).refreshAfterMs;
    assert.equal(await read(),15000);
    const initial=calls.length;
    tick(14000);
    assert.equal(await read(),1000);
    assert.equal(calls.length,initial);
    tick(1000);
    assert.equal(await read(),15000);
    assert.equal(calls.length,initial+(status==='live'?2:1));
  }
});
