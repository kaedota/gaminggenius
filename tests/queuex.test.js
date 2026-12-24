import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBoard } from '../supabase/functions/gg-queuex/board.mjs';

const eventId = 'evt_example';
const livePath = '/matches?limit=100';
const completedPath = '/matches?status=completed&limit=100';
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
    if(url===path+livePath) return Response.json(options.live ?? {data:[],next_cursor:null});
    if(url.startsWith(path+completedPath)) return Response.json(options.matches?.(new URL(url).searchParams.get('cursor')) ?? {data:[],next_cursor:null});
    throw Error('unexpected request');
  };
  const handler = createBoard({key,eventId,request,now:()=>time,fastMatches:options.fastMatches});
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
  assert.equal(calls.length,4);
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
  assert.equal(calls.length,4);
  tick(14999);await call(handler);assert.equal(calls.length,4);
  tick(1);await call(handler);assert.equal(calls.length,7);
  tick(45000);await call(handler);assert.equal(calls.length,11);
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
  assert.equal(live.refreshAfterMs,5000);
  assert.equal(calls.length,6);
});

test('only queries relevant resources for upcoming and completed events',async()=>{
  for(const status of ['upcoming','completed']){
    const {handler,calls}=make({override:{status},final:true});
    const result = await (await call(handler)).json();
    assert.equal(result.floor,null);
    if (status==='completed') assert.equal(result.table.final,true);
    else assert.equal(result.table,null);
    assert.equal(calls.length,status==='completed'?3:2);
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
  assert.equal(calls.length,6);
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
    assert.equal(calls.length,initial+(status==='live'?3:1));
  }
});

const finishedMatch = (n,patch={})=>({id:'mat_'+n,status:'completed',bye:false,stadium:'A',
  round:{number:n,label:'OMIT'},player1:{id:'ply_1',blader_name:'Red',score:0,email:'OMIT'},
  player2:{id:'ply_2',blader_name:'Blue',score:4,avatar:'OMIT'},winner_id:'OMIT',...patch});

test('reads completed matches by round with bounded, shared pages and no profile data', async()=>{
  const matches = cursor=>cursor===null ?
    {data:[1,2,3,4].map(n=>finishedMatch(n)),next_cursor:'next&secret=omit'} :
    {data:[finishedMatch(5,{stadium:null}),finishedMatch(6),finishedMatch(5,{stadium:null})],next_cursor:null};
  const {handler,calls,tick}=make({matches});
  const read=async()=> (await call(handler)).json();
  const [first]=await Promise.all(Array.from({length:30},read));
  assert.equal(calls.length,5);
  assert.ok(calls.at(-1).endsWith(completedPath+'&cursor=next%26secret%3Domit'));
  assert.deepEqual(first.results.map(r=>r.round),[6,5,4,3]);
  assert.deepEqual(first.results[1],{matchId:'mat_5',round:5,stadium:null,
    sides:[{name:'Red',score:0},{name:'Blue',score:4}]});
  assert.doesNotMatch(JSON.stringify(first.results),/OMIT|secret|ply_|winner_id|email|avatar|\bat\b/);
  tick(14999); await read(); assert.equal(calls.length,5);
  tick(1); await read(); assert.equal(calls.length,9);
});

test('results omit byes, nonfinal or malformed matches, and hide sensitive labels',async()=>{
  const data=[
    finishedMatch(1,{status:'called'}),finishedMatch(2,{bye:true}),
    finishedMatch(3,{event_id:'evt_other'}),finishedMatch(4,{player1:null}),
    finishedMatch(5,{player2:{score:-1}}),finishedMatch(6,{player1:{score:'5'}}),
    finishedMatch(7,{stadium:'https://private.example',player1:{blader_name:'private@example.org',score:0},
      player2:{blader_name:'123456789',score:2}}),finishedMatch(8,{id:'mat_'+key})
  ];
  const {handler}=make({matches:()=>({data})});
  const result=await (await call(handler)).json();
  assert.deepEqual(result.results,[{matchId:'mat_7',round:7,stadium:null,
    sides:[{name:'GG Player',score:0},{name:'GG Player',score:2}]}]);
});

test('a failed optional results lookup never destroys the current floor or standings',async()=>{
  for (const opts of [{fail:completedPath},{matches:()=>({data:[finishedMatch(1)],next_cursor:'loop'})},
    {matches:()=>({data:[finishedMatch(1)],event_id:'evt_other'})},{matches:()=>({data:'invalid'})}]) {
    const {handler,calls}=make(opts);
    const result=await (await call(handler)).json();
    assert.equal(result.floor.stadiums[0].state,'playing');
    assert.equal(result.table.rows.length,1);
    assert.deepEqual(result.results,[]);
    assert.ok(calls.length<=5);
  }
});

const game = (status,a=null,b=null,patch={})=>({
  ...finishedMatch(1),status,stadium:'A',winner_id:null,
  player1:{id:'ply_1',blader_name:'Red',score:a,email:'OMIT'},
  player2:{id:'ply_2',blader_name:'Blue',score:b,avatar:'OMIT'},...patch
});
const smallGame = (...rows)=>({override:{players_count:4},live:{data:rows,next_cursor:null},
  floor:{event_status:'live',waiting_count:1,waiting:[{position:1,match:game('pending',null,null,{stadium:null})}],
    stadiums:[{name:'A',state:'open',match:null}]}});

test('small live event phases one shared 10 second call and score feed against 15 second queue and standings',async()=>{
  const opts=smallGame(game('called'));
  const {handler,calls,tick}=make(opts);
  const read=async()=> (await call(handler)).json();
  const crowd=async()=> (await Promise.all(Array.from({length:32},read)))[0];
  assert.equal((await crowd()).refreshAfterMs,5000);
  assert.equal(calls.length,3);
  tick(4500);
  assert.equal((await read()).refreshAfterMs,500);
  tick(500);
  const first=await crowd();
  assert.equal(first.floor.stadiums[0].state,'called');
  assert.equal(first.floor.count,0);
  assert.deepEqual(first.floor.waiting,[]);
  assert.equal(first.refreshAfterMs,10000);
  assert.doesNotMatch(JSON.stringify(first),/OMIT|email|avatar|rounds|created_at/);
  assert.equal(calls.length,4);
  assert.ok(calls.at(-1).endsWith(livePath));
  opts.floor.waiting=[]; opts.floor.waiting_count=0;
  opts.floor.stadiums[0]={name:'A',state:'playing',match:game('in_progress',1,0)};
  opts.live.data=[game('in_progress',1,0)];
  tick(10000);
  assert.equal((await crowd()).refreshAfterMs,10000);
  opts.live.data=[game('in_progress',2,2)];
  tick(10000);
  const playing=await crowd();
  assert.deepEqual(playing.floor.stadiums[0].sides.map(p=>p.score),[2,2]);
  assert.equal(playing.refreshAfterMs,5000);
  assert.equal(calls.filter(s=>s.endsWith(livePath)).length,3);
  for (const suffix of ['/queue','/standings']) assert.equal(calls.filter(s=>s.endsWith(suffix)).length,2);
  assert.equal(calls.filter(s=>s.includes('status=completed')).length,0);
  opts.floor.stadiums[0].match=game('in_progress',3,2);
  tick(5000);
  const newer=await read();
  assert.equal(newer.refreshAfterMs,5000);
  assert.deepEqual(newer.floor.stadiums[0].sides.map(p=>p.score),[3,2]);
  opts.live.data=[game('completed',4,2)];
  tick(5000);
  const done=await read();
  assert.deepEqual(done.results,[{matchId:'mat_1',round:1,stadium:'A',
    sides:[{name:'Red',score:4},{name:'Blue',score:2}]}]);
  assert.equal(done.floor.stadiums[0].state,'open');
  opts.live.data=[game('called')];
  tick(10000);
  const stale=await read();
  assert.deepEqual(stale.results,done.results);
  assert.equal(stale.floor.stadiums[0].state,'open');
});

test('a live lookup requires an exact known pairing, round, place, event and unambiguous state', async()=>{
  const wrongSide={...game('called').player2,id:'ply_unknown'};
  for (const rows of [
    [game('pending')],[game('paused')],[game('called'),game('called')],
    [game('in_progress',null,1)],[game('in_progress',2,-1)],
    [game('called'),game('called',null,null,{id:'mat_other'})],
    ...[{bye:true},{stadium:'A '},{stadium:null},{id:'mat_other'},{event_id:'evt_other'},
      {round:{number:2}},{round:null},{player2:wrongSide},{player1:null}].map(p=>[game('called',null,null,p)])
  ]) {
    const opts=smallGame(...rows);
    const {handler,tick}=make(opts);
    const baseline=await (await call(handler)).json();
    tick(5000);
    const result=await (await call(handler)).json();
    assert.deepEqual(result.floor,baseline.floor);
    assert.deepEqual(result.results,[]);
  }
});

test('secondary feed cannot push aside another occupant, un-start a match or lower newer scores',async()=>{
  for (const [incoming,active] of [
    [game('called'),game('in_progress',3,1)],
    [game('in_progress',1,2),game('in_progress',3,1)],
    [game('called'),game('in_progress',1,0,{id:'mat_other'})]
  ]) {
    const opts=smallGame(incoming);
    if (active.id===incoming.id) {opts.floor.waiting=[];opts.floor.waiting_count=0;}
    opts.floor.stadiums[0]={name:'A',state:'playing',match:active};
    const {handler,tick}=make(opts);
    const first=await (await call(handler)).json();
    tick(5000);
    assert.deepEqual((await (await call(handler)).json()).floor,first.floor);
  }
});

test('multi-page, large and opted-out events retain bounded completion-only recovery',async()=>{
  for (const [count,optIn] of [[4,true],[33,true],[4,false]]) {
    const opts=smallGame(game('called'));
    opts.fastMatches=optIn;
    opts.override.players_count=count;
    opts.live.next_cursor='anything';
    opts.matches=()=>({data:[finishedMatch(7)]});
    const {handler,calls,tick}=make(opts);
    await call(handler);
    tick(5000);
    const read=async()=> (await call(handler)).json();
    assert.equal((await read()).results[0].round,7);
    tick(15000);
    assert.equal((await read()).floor.stadiums[0].state,'open');
    assert.equal(calls.filter(s=>s.endsWith(livePath)).length,count===4 && optIn ? 1 : 0);
    assert.equal(calls.filter(s=>s.endsWith(completedPath)).length,2);
  }
});

test('a failed secondary read honors the upstream pause and cannot erase confirmed scores',async()=>{
  const opts=smallGame(game('completed',4,0));
  const {handler,calls,tick}=make(opts);
  const read=async()=> (await call(handler)).json();
  await read();
  tick(5000);
  const confirmed=await read();
  opts.fail=livePath;
  tick(10000);
  const paused=await read();
  assert.deepEqual(paused.results,confirmed.results);
  assert.equal(paused.refreshAfterMs,15000);
  const reads=calls.length;
  tick(15000);
  assert.deepEqual((await read()).results,confirmed.results);
  assert.equal(calls.length,reads);
  tick(75000);
  delete opts.fail;
  opts.override.status='completed';
  const final=await read();
  assert.equal(final.floor,null);
  assert.deepEqual(final.results,confirmed.results);
});
