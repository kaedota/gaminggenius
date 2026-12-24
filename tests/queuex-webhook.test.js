import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createWebhook, mergeQueueEvent } from '../supabase/functions/gg-queuex/webhook.mjs';

const now = Date.parse('2026-12-22T12:30:31Z');
const config = {secret:'fixture-secret-only',mode:'test',eventId:'evt_fixture',roomId:'room-01',now:()=>now};
function message(type='match.called') {
  return {id:'whk_1',type,mode:'test',created_at:new Date(now).toISOString(),data:{
    event_id:config.eventId,roomId:'wrong-room',match:{id:'mat_a',stadium:'2',
      player1:{id:'ply_1',blader_name:'三号',score:0,email:'OMIT'},
      player2:{id:'ply_2',blader_name:'Gold',score:null,account:'OMIT'},
      winner_id:null,private_fields:'OMIT'}}};
}
function signed(payload, options={}) {
  const t = now/1000 + (options.drift ?? 0);
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload,null,2);
  const mac = createHmac('sha256',options.secret ?? config.secret).update(t+'.'+raw).digest('hex');
  return new Request('https://example.invalid/gg-queuex/webhook?roomId=wrong-room', {
    method:'POST',body:options.body ?? raw,
    headers:{'QueueX-Signature':options.header ?? ('t='+t+',v1='+mac)}
  });
}
const receiver = (saved=[],options={}) => createWebhook({...config,save:e=>saved.push(e),...options});

test('signed challenge uses exact UTF-8 body and cannot write a message',async()=>{
  const saved = [], receive = receiver(saved);
  const body = {type:'webhook.verify',challenge:'verify-me'};
  const reply = await receive(signed(body));
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),{challenge:'verify-me'});
  assert.equal((await receive(signed(body,{body:JSON.stringify(body)}))).status,401);
  assert.equal((await receive(signed(body,{secret:'unrelated-fixture'}))).status,401);
  assert.deepEqual(saved,[]);
});

test('only a fresh, signed verification challenge is accepted with just the signing secret',async()=>{
  const receive=createWebhook({secret:config.secret,now:config.now});
  const body={type:'webhook.verify',challenge:'场地-01',extra:'OMIT'};
  const reply=await receive(signed(body));
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),{challenge:body.challenge});
  for (const opts of [{secret:'wrong'}, {drift:-300}, {header:''}, {body:JSON.stringify(body)}]) {
    assert.equal((await receive(signed(body,opts))).status,401);
  }
  for (const challenge of [undefined,'',false,{},'x'.repeat(1025)]) {
    assert.equal((await receive(signed({...body,challenge}))).status,400);
  }
  for (const secret of [undefined,'','   ']) {
    assert.equal((await createWebhook({secret,now:config.now})(signed(body))).status,503);
  }
  assert.equal((await receive(signed(message()))).status,503);
});

test('verification never routes a match and incomplete destinations never acknowledge delivery',async()=>{
  const saved=[];
  for (const opts of [{mode:''},{eventId:''},{roomId:'  '},{save:undefined}]) {
    const receive=receiver(saved,opts);
    const verify={...message(),type:'webhook.verify',challenge:'check'};
    assert.equal((await receive(signed(verify))).status,200);
    const result=await receive(signed({...message(),challenge:'check'}));
    assert.equal(result.status,503);
    assert.equal(await result.text(),'');
  }
  assert.deepEqual(saved,[]);
});

test('reject missing configuration, bad signature, malformed or oversized request and stale signature',async()=>{
  const saved=[], receive=receiver(saved);
  const body=message();
  assert.equal((await receiver(saved,{secret:''})(signed(body))).status,503);
  assert.equal((await receive(new Request('https://example.invalid/'))).status,405);
  assert.equal((await receive(new Request('https://example.invalid/',{method:'POST'}))).status,401);
  for (const drift of [-301,-300,300,301]) assert.equal((await receive(signed(body,{drift}))).status,401);
  assert.equal((await receive(signed(body,{header:'t=1,v1=notvalid'}))).status,401);
  assert.equal((await receive(signed('{'))).status,400);
  assert.equal((await receive(signed('x'.repeat(524289)))).status,413);
  assert.deepEqual(saved,[]);
});

test('only configured event, configured mode and current match notices reach storage',async()=>{
  const saved = [], receive = receiver(saved);
  const other = message(); other.data.event_id = 'evt_someone_else';
  const missing = message(); delete missing.data.match.stadium;
  const old = message(); old.created_at = new Date(now-60000).toISOString();
  for (const body of [other, missing, old,{...message(),mode:'live'},message('player.paid')]) {
    assert.equal((await receive(signed(body))).status,204);
  }
  assert.deepEqual(saved,[]);
  assert.equal((await receive(signed(message()))).status,204);
  assert.deepEqual(saved,[{
    id:'whk_1',type:'match.called',createdAt:new Date(now).toISOString(),
    mode:'test',eventId:config.eventId,roomId:config.roomId,matchId:'mat_a',stadium:'2',
    player1:{id:'ply_1',name:'三号',score:0},player2:{id:'ply_2',name:'Gold',score:null},winnerId:null
  }]);
  const completed=message('match.completed');
  completed.data.match.winner_id='ply_2';
  completed.data.match.player2.score=4;
  assert.equal((await receive(signed(completed))).status,204);
  assert.equal(saved[1].winnerId,'ply_2');
  assert.equal(saved[1].player2.score,4);
  assert.doesNotMatch(JSON.stringify(saved), /OMIT|wrong-room/);
});

test('failure to commit returns retryable status without disclosing details',async()=>{
  const receive=receiver([],{save:async()=>{throw Error('DO NOT EXPOSE');}});
  const result=await receive(signed(message()));
  assert.equal(result.status,503);
  assert.equal(await result.text(),'');
});

const entry=(seq,type='called',matchId='mat_a',stadium='2')=>({
  id:'whk_'+seq,createdAt:new Date(now+seq*1000).toISOString(),type:'match.'+type,matchId,stadium
});
test('retries, stale transfers and phase regression do not replay calls',()=>{
  const e = entry(1);
  const first = mergeQueueEvent({},e);
  assert.equal(first.notify,true);
  const second = mergeQueueEvent(first.snapshot,e);
  assert.equal(second.snapshot,first.snapshot);
  assert.equal(second.notify,false);
  const moved = mergeQueueEvent(first.snapshot,entry(3,'called','mat_a','4'));
  assert.equal(moved.notify,true);
  assert.equal(moved.snapshot.stadiums['2'].active,false);
  assert.equal(moved.snapshot.stadiums['4'].active,true);
  assert.equal(mergeQueueEvent(moved.snapshot,entry(2)).notify,false);
  const duplicate = mergeQueueEvent(moved.snapshot,entry(4,'called','mat_a','4'));
  assert.equal(duplicate.notify,false);
  const active=mergeQueueEvent(duplicate.snapshot,entry(5,'started','mat_a','4'));
  assert.equal(active.notify,true);
  assert.equal(mergeQueueEvent(active.snapshot,entry(6)).notify,false);
  const done = mergeQueueEvent(active.snapshot,entry(7,'completed','mat_a','4'));
  assert.equal(done.notify,true);
  assert.equal(done.snapshot.stadiums['4'].active,false);
  assert.equal(mergeQueueEvent(done.snapshot,entry(8,'started','mat_a','4')).notify,false);
});

test('a new occupant survives the prior match finishing late',()=>{
  const {snapshot:a} = mergeQueueEvent({},entry(1));
  const {snapshot:b} = mergeQueueEvent(a,entry(4,'called','mat_b'));
  assert.equal(mergeQueueEvent(b,entry(2,'called','mat_c')).notify,false);
  assert.equal(mergeQueueEvent(b,entry(5,'started','mat_a')).notify,false);
  const {snapshot:c}=mergeQueueEvent(b,entry(3,'completed','mat_a'));
  assert.equal(c.stadiums['2'].matchId,'mat_b');
  assert.equal(c.stadiums['2'].active,true);
  assert.equal(c.matches.mat_a.type,'match.completed');
});

test('event end closes the floor and resists subsequent redelivery',async()=>{
  for (const type of ['event.completed','event.cancelled','standings.final']) {
    const saved=[], receive=receiver(saved);
    const e=message(type);
    e.data = type === 'standings.final' ? {event_id:config.eventId,rows:['OMIT']} :
      {event:{id:config.eventId,visibility:'public',description:'OMIT'}};
    await receive(signed(e));
    assert.equal(saved.length,1);
    assert.doesNotMatch(JSON.stringify(saved),/OMIT/);
    const {snapshot} = mergeQueueEvent(mergeQueueEvent({},entry(-1)).snapshot,saved[0]);
    assert.deepEqual(snapshot.stadiums,{});
    assert.equal(snapshot.status,type==='event.cancelled'?'cancelled':'completed');
    assert.equal(mergeQueueEvent(snapshot,entry(2)).notify,false);
  }
});
