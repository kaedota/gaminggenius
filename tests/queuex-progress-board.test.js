import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoard} from '../supabase/functions/gg-queuex/board.mjs';
import {createRoomBoard} from '../supabase/functions/gg-queuex/room-board.mjs';

const key=['qx','test','fixture'].join('_'), eventId='evt_sample';
const roomId='12345678-1234-1234-1234-123456789012';
const room={id:roomId,archived:false,queuex:{mode:'test',eventId}};
function game(n,status='completed',a=4,b=1) {
  const player=(i,score)=>({id:'ply_'+i,blader_name:'Player '+i,score,email:'PRIVATE'});
  const round=Math.ceil(n/64);
  const p=(n-1)%64;
  const first=player(p+1,a), second=player(65+(p+round-1)%64,b);
  return {id:'mat_'+n,event_id:eventId,round:{number:round,label:'Round '+round},
    stage:'swiss',status,bye:false,stadium:status==='pending'?null:'A',
    player1:first,player2:second,winner_id:status==='completed'?first.id:null,private_note:'PRIVATE'};
}
function setup(overrides={}) {
  let time=10000, record;
  const now=()=>time;
  const calls=[];
  const event={id:eventId,name:'Example',url:'https://queuex.co/test?token=PRIVATE',
    status:'live',visibility:'public',players_count:128,description:'PRIVATE',...overrides};
  const queue={event_status:'live',event_id:eventId,waiting:[],waiting_count:0,
    stadiums:[{name:'A',state:'open',match:null}]};
  const api={page:()=>({data:[],next_cursor:null})};
  const request=async (url,options)=>{
    const path=url.split(eventId)[1];
    calls.push(path);
    if (!path) return Response.json({data:event});
    if (path==='/queue') return Response.json({data:queue});
    if (path==='/standings') return Response.json({data:[{rank:1,blader_name:'One'}]});
    const response=path==='/bracket' ? api.bracket(options.signal)
      : api.page(new URL(url).searchParams.get('cursor'),options.signal);
    return response instanceof Response ? response : Response.json(response);
  };
  const shared=async load=>{
    if (!record || record.until<=time)
      record=JSON.parse(JSON.stringify(await load(record?.checkpoint)));
    return structuredClone(record);
  };
  const worker=()=>createRoomBoard({key,eventId,roomId,now,request,shared});
  return {api,event,queue,calls,worker,read:()=>worker()(room),advance:ms=>{time+=ms;},
    saved:()=>JSON.stringify(record),feeds:()=>calls.filter(p=>p.startsWith('/matches')),
    direct:()=>createBoard({key,eventId,now,request,withProgress:true})};
}

test('official bracket supplies missing round fields, preserves match overrides and needs no additional feed',async()=>{
  const d=setup({format:{type:'swiss',label:'Swiss + Top Cut'}});
  const first={...game(1),round:{number:null,label:null}};
  const cut={...game(2),stage:null,round:{number:1}};
  const final={...game(3),stage:null,round:{number:3,label:'Final'}};
  d.api.bracket=()=>({event_id:eventId,event_status:'live',current_round:4,data:[
    {number:4,label:'Swiss Round 4',matches:[first]},
    {number:5,label:'Quarterfinals',matches:[cut,final],private_note:'PRIVATE'}
  ]});
  const board=await d.read();
  assert.equal(board.progress.partial,false);
  assert.equal(board.progress.currentRound,4);
  assert.deepEqual(board.progress.matches.map(m=>[m.matchId,m.stage,m.round,m.size]),[
    ['mat_1','swiss',4,undefined],['mat_2','cut',1,8],['mat_3','cut',3,2]
  ]);
  assert.deepEqual(d.calls,['','/queue','/standings','/bracket']);
  assert.doesNotMatch(d.saved(),/PRIVATE|qx_test|Authorization|email|private_note|Quarterfinals/);
  d.advance(15000);
  assert.deepEqual((await d.read()).progress,board.progress);
  assert.deepEqual(d.calls.slice(4),['/queue','/standings','/bracket']);
});

test('bracket GET uses the shared small-event stagger and caches the active round across cold workers',async()=>{
  const d=setup({players_count:4,format:{label:'Swiss'}});
  d.queue.waiting=[{position:1,match:game(1,'pending',null,null)}];
  d.api.bracket=()=>({event_status:'live',current_round:1,data:[
    {number:1,label:'Round 1',matches:[{...game(1,'called',null,null),round:null}]}
  ]});
  await d.read();
  assert.deepEqual(d.calls,['','/queue','/standings']);
  d.advance(5000);
  const call=await d.read();
  assert.equal(call.floor.stadiums[0].state,'called');
  assert.equal(call.progress.currentRound,1);
  assert.equal(call.progress.matches[0].state,'called');
  assert.deepEqual(d.calls.slice(3),['/bracket']);
  d.advance(10000);
  await d.read();
  d.advance(10000);
  await d.read();
  d.advance(5000);
  const cold=await d.read();
  assert.equal(cold.progress.currentRound,1);
  assert.equal(d.calls.filter(p=>p==='/bracket').length,3);
  assert.deepEqual(d.feeds(),[]);
});

test('unsupported or unusable bracket falls back under one deadline, never on 429 or hidden or mismatched events',async()=>{
  const setupBracket=()=>setup({format:{type:'swiss'}});
  for (const response of [new Response(null,{status:404}),{event_status:'live',data:[{matches:null}]},
    {event_status:'live',data:[{matches:[{email:'PRIVATE'}]}]}]) {
    const d=setupBracket(), signals=new Set();
    d.api.bracket=signal=>{signals.add(signal); return response;};
    d.api.page=(_,signal)=>{signals.add(signal); return {data:[game(1)],next_cursor:null};};
    assert.equal((await d.read()).progress.matches[0].matchId,'mat_1');
    assert.equal(signals.size,1);
    assert.deepEqual(d.calls.slice(3),['/bracket','/matches?limit=100']);
  }
  for (const patch of [{event_id:'evt_wrong'},{visibility:'private'},{event_status:'upcoming'},
    {data:[{matches:[{...game(1),event_id:'evt_wrong'}]}]}]) {
    const d=setupBracket();
    d.api.bracket=()=>({event_status:'live',data:[],...patch});
    assert.equal(await d.read(),null);
    assert.deepEqual(d.calls.slice(3),['/bracket']);
    assert.doesNotMatch(d.saved(),/PRIVATE|evt_wrong/);
  }
  const d=setupBracket();
  d.api.bracket=()=>new Response('PRIVATE',{status:429,headers:{'Retry-After':'90'}});
  assert.equal((await d.read()).progress.partial,true);
  d.advance(15000);
  await d.read();
  assert.deepEqual(d.calls,['','/queue','/standings','/bracket']);
  assert.doesNotMatch(d.saved(),/PRIVATE/);
});

test('a completed bracket is bounded at 800 fixtures and marks its truncated view',async()=>{
  const d=setup({format:{type:'swiss'},status:'completed'});
  d.api.bracket=()=>({event_status:'completed',current_round:null,data:[
    {number:1,matches:Array.from({length:801},(_,i)=>game(i+1))}
  ]});
  const board=await d.read();
  assert.equal(board.progress.partial,true);
  assert.equal(board.progress.matches.length,800);
  assert.equal(board.progress.currentRound,null);
  assert.deepEqual(d.calls,['','/standings','/bracket']);
});

test('four rounds for 128 players share a bounded feed, including on cold workers',async()=>{
  const d=setup(), rows=Array.from({length:256},(_,i)=>game(i+1));
  const signals=new Set();
  d.api.page=(cursor,signal)=>{
    signals.add(signal);
    const start=cursor==null ? 0 : cursor==='&PRIVATE+1' ? 100 : 200;
    return {data:rows.slice(start,start+100),next_cursor:start===200 ? null : '&PRIVATE+'+(start/100+1)};
  };
  const read=d.worker();
  const [first]=await Promise.all(Array.from({length:24},()=>read(room)));
  assert.equal(first.progress.matches.length,256);
  assert.equal(first.progress.partial,false);
  assert.deepEqual(first.results.map(m=>m.round),[4,4,4,4]);
  assert.deepEqual(d.feeds(),['/matches?limit=100','/matches?limit=100&cursor=%26PRIVATE%2B1',
    '/matches?limit=100&cursor=%26PRIVATE%2B2']);
  assert.equal(signals.size,1);
  assert.doesNotMatch(d.saved(),/PRIVATE|qx_test|Authorization|email|private_note/);
  d.advance(14999);
  assert.deepEqual(await d.read(),first);
  d.advance(1);
  assert.equal((await d.read()).progress.matches.length,256);
  assert.equal(d.feeds().length,6);
});

test('the first five seconds use queue pairings, then score corrections and a reset replace the same fixture',async()=>{
  const d=setup({players_count:4});
  const pending=game(1,'pending',null,null);
  d.queue.waiting=[{position:1,match:pending}];
  d.queue.waiting_count=1;
  let current=game(1);
  d.api.page=()=>({data:[current],next_cursor:null});
  assert.equal((await d.read()).progress.matches[0].matchId,'mat_1');
  assert.equal(d.feeds().length,0);
  d.advance(5000);
  const done=await d.read();
  assert.equal(done.floor.waiting.length,0);
  assert.equal(done.results[0].sides[1].score,1);
  current=game(1,'completed',4,3);
  d.advance(10000);
  const corrected=await d.read();
  assert.equal(corrected.progress.matches.length,1);
  assert.equal(corrected.progress.matches[0].sides[1].score,3);
  assert.equal(corrected.results[0].sides[1].score,3);
  current=pending;
  d.advance(10000);
  const reset=await d.read();
  assert.equal(reset.progress.matches[0].state,'pending');
  assert.equal(reset.floor.waiting.length,1);
  assert.deepEqual(reset.results,[]);
  assert.deepEqual(d.feeds(),Array(3).fill('/matches?limit=100'));
});

test('a final event refreshes all matches once per minute and never reads a queue',async()=>{
  const d=setup({status:'completed'});
  d.api.page=()=>({data:[game(1)],next_cursor:null});
  const final=await d.read();
  assert.equal(final.floor,null);
  assert.equal(final.progress.matches[0].matchId,'mat_1');
  d.advance(59000);
  await d.read();
  assert.deepEqual(d.calls,['','/standings','/matches?limit=100']);
  d.advance(15000);
  await d.read();
  assert.deepEqual(d.feeds(),Array(2).fill('/matches?limit=100'));
});

test('a completed cut outranks earlier Swiss results and a late call cannot restart it',async()=>{
  const d=setup({swiss_rounds:4,top_cut_size:8});
  const swiss=[193,194,195,196].map(n=>game(n));
  let cut={...game(1),stage:'top_cut'};
  d.queue.stadiums=[{name:'A',state:'playing',match:{...cut,status:'in_progress'}}];
  d.api.page=()=>({data:[...swiss,cut],next_cursor:null});
  const board=await d.read();
  assert.equal(board.progress.cutSize,8);
  assert.equal(board.results[0].matchId,cut.id);
  assert.equal(board.floor.stadiums[0].state,'open');
  assert.doesNotMatch(JSON.stringify(board.results),/ply_|winnerId|stage/);
  cut={...game(1,'called',null,null),stage:'top_cut'};
  d.advance(15000);
  const stale=await d.read();
  assert.equal(stale.floor.stadiums[0].state,'open');
  assert.deepEqual(stale.results,board.results);
  assert.deepEqual(stale.progress,board.progress);
});

test('page caps, overlap, bad pages and timeouts retain only verified rows and indicate partial coverage',async()=>{
  for (const [count,next] of [
    [8,c=>({data:[game(Number(c)+1)],next_cursor:String(Number(c)+1)})],
    [2,()=>({data:[game(1)],next_cursor:'same'})],
    [2,()=>({event_id:'evt_wrong',data:[game(2)],next_cursor:null})],
    [2,()=>({data:[{...game(2),event_id:'evt_wrong'}],next_cursor:null})],
    [2,()=>({data:Array(101).fill(game(2)),next_cursor:null})],
    [2,()=>{throw new DOMException('PRIVATE','TimeoutError');}]
  ]) {
    const d=setup();
    d.api.page=c=>c===null ? {data:[game(1)],next_cursor:count===8 ? '1' : 'same'} : next(c);
    const board=await d.read();
    assert.equal(d.feeds().length,count);
    assert.equal(board.progress.partial,true);
    const ids=board.progress.matches.map(m=>m.matchId);
    assert.deepEqual(ids,count===8 ? Array.from({length:8},(_,i)=>'mat_'+(i+1)) : ['mat_1']);
    assert.equal(board.table.rows.length,1);
    assert.equal(board.floor.stadiums.length,1);
    assert.doesNotMatch(d.saved(),/PRIVATE|evt_wrong/);
  }
});

test('a rate limit on page two preserves confirmed results and pauses requests across workers',async()=>{
  const d=setup();
  d.api.page=()=>({data:[game(1)],next_cursor:null});
  const done=await d.read();
  d.advance(15000);
  d.api.page=c=>c===null ? {data:[],next_cursor:'PRIVATE'}
    : new Response('PRIVATE',{status:429,headers:{'Retry-After':'90'}});
  const partial=await d.read();
  assert.equal(partial.progress.partial,true);
  assert.deepEqual(partial.results,done.results);
  assert.deepEqual(partial.progress.matches,done.progress.matches);
  const count=d.calls.length;
  d.advance(15000);
  const paused=await d.read();
  assert.deepEqual(paused.results,done.results);
  assert.deepEqual(paused.progress.matches,done.progress.matches);
  assert.equal(d.calls.length,count);
  assert.doesNotMatch(d.saved(),/PRIVATE/);
});

test('neither a signup page nor a hidden event exposes the draw or triggers a match read',async()=>{
  for (const patch of [{status:'upcoming'},{visibility:'private'},{status:'cancelled'}]) {
    const d=setup(patch);
    d.api.page=()=>({data:[game(1)]});
    const board=await (await d.direct()(new Request('https://gg.invalid/'))).json();
    assert.equal(board.progress,undefined);
    assert.deepEqual(d.feeds(),[]);
    assert.doesNotMatch(JSON.stringify(board),/mat_1|ply_1|PRIVATE/);
  }
});
