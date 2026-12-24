import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoomBoard} from '../supabase/functions/gg-queuex/room-board.mjs';

const key=['qx','live','notAKey'].join('_'), eventId='evt_1';
const roomId='12345678-1234-1234-1234-123456789012';
const room={id:roomId,archived:false,queuex:{mode:'live',eventId}};
function setup() {
  let time=10000, record=null, requests=[], loads=0, paused=false;
  const now=()=>time;
  const shared=async load=>{
    if (!record || record.until<=now()) {
      loads++;
      record=JSON.parse(JSON.stringify(await load(record?.checkpoint)));
    }
    return structuredClone(record);
  };
  const request=async (url,options)=>{
    assert.equal(options.method,'GET');
    const path=url.split(eventId)[1];
    requests.push(path);
    const match={id:'mat_1',round:{number:1},player1:{id:'ply_1',blader_name:'Blue',email:'PRIVATE',score:3},
      player2:{id:'ply_2',blader_name:'Red',score:1},stadium:'A',status:'called'};
    if (paused) return new Response('PRIVATE',{status:429,headers:{'Retry-After':'90'}});
    if (!path) return Response.json({data:{id:eventId,name:'Event',url:'https://queuex.co/game?secret=PRIVATE#PRIVATE',
      status:'live',visibility:'public',players_count:4}});
    if (path==='/queue') return Response.json({data:{event_status:'live',waiting_count:1,
      stadiums:[{name:'A',state:'open',match:null}],waiting:[{position:1,match}]}});
    if (path==='/standings') return Response.json({data:[]});
    assert.equal(path,'/matches?limit=100');
    return Response.json({data:[{...match,status:time>=35000?'completed':'called'}],next_cursor:null});
  };
  return {worker:()=>createRoomBoard({key,roomId,eventId,shared,request,now}),requests,
    saved:()=>JSON.stringify(record),loads:()=>loads,advance:ms=>{time+=ms;},pause:()=>{paused=true;}};
}

test('room access, event and mode precede every cache lookup',async()=>{
  const data=setup(),read=data.worker();
  for(const item of [null,{}, {...room,archived:true},{...room,id:'other'},
    {...room,queuex:{mode:'test',eventId}},{...room,queuex:{mode:'live',eventId:'evt_2'}}])
    assert.equal(await read(item),null);
  assert.equal(data.loads(),0);
  assert.deepEqual(data.requests,[]);
});

test('a cold worker recovers staggered calls, round checks, finals and per-resource expiry',async()=>{
  const data=setup(),read=data.worker();
  const boards=await Promise.all(Array.from({length:48},()=>read(room)));
  assert.equal(boards[0].floor.stadiums[0].state,'open');
  assert.equal(boards[0].nextRefreshAt,15000);
  assert.equal(data.loads(),1);
  assert.deepEqual(data.requests,['','/queue','/standings']);
  const cold=()=>data.worker()(room);
  assert.deepEqual(await cold(),boards[0]);
  data.advance(5000);
  const call=await cold();
  assert.equal(call.floor.stadiums[0].state,'called');
  assert.equal(call.floor.waiting.length,0);
  assert.equal(call.nextRefreshAt,25000);
  assert.deepEqual(data.requests,['','/queue','/standings','/matches?limit=100']);
  assert.doesNotMatch(data.saved(),/PRIVATE|qx_live|Authorization|email/);
  assert.doesNotMatch(JSON.stringify(call),/checkpoint|rounds|confirmed|entries|retryAt/);
  data.advance(10000);
  await cold();
  data.advance(10000);
  const result=await read(room);
  assert.deepEqual(result.results[0].sides.map(p=>p.score),[3,1]);
  data.advance(5000);
  const later=await cold();
  assert.equal(later.floor.stadiums[0].state,'open');
  assert.deepEqual(later.results,result.results);
  assert.equal(data.requests.filter(p=>p==='').length,1);
  assert.equal(data.requests.filter(p=>p==='/matches?limit=100').length,3);
});

test('provider backoff survives a worker change and never stores error text',async()=>{
  const data=setup();
  data.pause();
  assert.equal(await data.worker()(room),null);
  data.advance(30000);
  assert.equal(await data.worker()(room),null);
  assert.equal(data.requests.length,1);
  assert.doesNotMatch(data.saved(),/PRIVATE|qx_live/);
});

test('a stale or mismatched cache cannot be used to serve another event or key mode',async()=>{
  for(const patch of [{status:503},{until:1},{body:{event:{id:'evt_wrong'},test:false}},{body:{event:{id:eventId},test:true}}]){
    const shared=async()=>({until:10000,status:200,body:{event:{id:eventId},test:false},...patch});
    const read=createRoomBoard({key,eventId,roomId,shared,now:()=>5000});
    assert.equal(await read(room),null);
  }
});
