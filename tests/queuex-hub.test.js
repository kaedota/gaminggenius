import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readListing, singleLive, registrationText, requestListing, shareHub} from '../glorygo/hub.mjs';

const event = (n,status='live') => ({
  id:'evt_'+n, roomId:'11111111-2222-4333-8444-'+String(n).padStart(12,'0'),
  name:'Cup '+n, status, start:'2026-12-0'+n+'T06:00:00Z'
});
const target = '/battle-room/?tournament='+event(1).roomId;

test('list live first, upcoming soonest first, results newest first, missing times last',()=>{
  const events = [event(3,'completed'),event(5,'upcoming'),{...event(6,'upcoming'),start:null},
    event(4,'completed'),event(1),event(2,'upcoming')];
  const list = readListing({events});
  assert.deepEqual(list.events.map(e=>e.name),['Cup 1','Cup 2','Cup 5','Cup 6','Cup 4','Cup 3']);
  assert.equal(list.events[3].start,null);
  assert.equal(list.events[0].href,target);
  assert.deepEqual(readListing({events:[]}).events,[]);
});

test('only a fresh direct visit to one live event can enter automatically',()=>{
  const list=readListing({events:[event(1),event(2,'upcoming'),event(3,'completed')]});
  assert.equal(singleLive(list,'?ref=ig','navigate',false),target);
  assert.equal(singleLive(list,'?list=1','navigate',false),null);
  assert.equal(singleLive(list,'','back_forward',false),null);
  assert.equal(singleLive(list,'','navigate',true),null);
  assert.equal(singleLive({...list,stale:true},'','navigate',false),null);
  assert.equal(singleLive(readListing({events:[event(1),event(2)]})),null);
  assert.equal(singleLive(readListing({events:[event(1,'upcoming')]})),null);
});

test('only public rooms with distinct UUIDs and event IDs are eligible',()=>{
  for (const change of [null,{roomId:'https://example.com'},{roomId:event(1).roomId+'&token=fake'},
    {id:'manual'},{status:'cancelled'},{test:true},{is_test:true},{isTest:true},{mode:'test'},
    {visibility:'unlisted'},{name:''},{name:'qx_live_omitted'}]) {
    assert.throws(()=>readListing({events:[change && {...event(1),...change}]}));
  }
  for (const change of [{id:event(1).id},{roomId:event(1).roomId}]) {
    assert.throws(()=>readListing({events:[event(1),{...event(2),...change}]}));
  }
  const row=readListing({events:[{...event(1),url:'https://example.com',token:'private'}]}).events[0];
  assert.equal(row.href,target);
  assert.doesNotMatch(JSON.stringify(row),/example.com|private/);
});

test('allow only actual QueueX host pages in provider credit and bound the refresh delay',()=>{
  const hostUrl='https://queuex.co/host/gaminggenius';
  assert.equal(readListing({events:[],hostUrl}).hostUrl,hostUrl);
  for (const link of ['http://queuex.co/host/gg','https://queuex.co@example.com/host/gg',
    hostUrl+'?key=fake',hostUrl+'/../admin','javascript:alert(1)']) {
    assert.equal(readListing({events:[],hostUrl:link}).hostUrl,'https://queuex.co/');
  }
  for (const [refreshAfterMs,delay] of [[1,1000],[3000,3000],[80000,60000],[null,15000]])
    assert.equal(readListing({events:[],refreshAfterMs}).delay,delay);
});

test('registration distinguishes zero registrations from unavailable counts',()=>{
  const text = detail=>registrationText(readListing({events:[{...event(1,'upcoming'),...detail}]}).events[0]);
  assert.equal(text({entries:0,capacity:16,registration:'open'}),'0 / 16 registered · Sign-ups open');
  assert.equal(text({entries:16,capacity:16,registration:'open'}),'16 / 16 registered · Full');
  assert.equal(text({entries:-2,capacity:16}),'');
  assert.equal(text({registration:'closed'}),'Sign-ups closed');
  assert.equal(text({entries:3,capacity:null}),'3 registered');
});

test('request anonymous directory via Glory Go, reject unavailable or malformed replies',async()=>{
  const signal=new AbortController().signal;
  const api={
    apiConfiguration:()=>({endpoint:'https://example.test/gg-glory',publicKey:'public'}),
    gloryFetch:(request,url,options)=>request(url,options)
  };
  const list=await requestListing(api,signal,async(url,options)=>{
    assert.equal(url,'https://example.test/gg-glory');
    assert.equal(options.signal,signal);
    assert.equal(options.method,'POST');
    assert.equal(options.credentials,'omit');
    assert.equal(options.redirect,'error');
    assert.deepEqual(options.headers,{apikey:'public','Content-Type':'application/json'});
    assert.deepEqual(JSON.parse(options.body),{scope:'glory',action:'queuex_events'});
    return Response.json({events:[event(1)],stale:true});
  });
  assert.equal(list.stale,true);
  await assert.rejects(requestListing(api,signal,async()=>new Response(null,{status:503})));
  await assert.rejects(requestListing(api,signal,async()=>Response.json({})));
});

test('share only the fixed public address and respect native cancellation',async()=>{
  const shared=[],copied=[];
  const url='https://gaminggenius.my/glorygo';
  const clipboard={writeText:value=>copied.push(value)};
  await shareHub({share:data=>shared.push(data),clipboard});
  assert.deepEqual(shared,[{url}]);
  await shareHub({share:()=>{throw new DOMException('Cancelled','AbortError');},clipboard});
  assert.deepEqual(copied,[]);
  assert.equal(await shareHub({share:()=>{throw Error('unsupported');},clipboard}),'copied');
  assert.equal(await shareHub({clipboard}),'copied');
  assert.deepEqual(copied,[url,url]);
  assert.equal(await shareHub({}),'manual');
});
