import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildRoom} from '../supabase/functions/gg-glory/core/queuex-room.mjs';
import {syncRoster,createRosterJob} from '../supabase/functions/gg-queuex/roster.mjs';

const roomId='a640e8fc-371a-4789-a023-7e8d98f427fb', eventId='evt_weekly';
const key=['qx','test','fake'].join('_');
const event={id:eventId,name:'Weekly',visibility:'public',status:'upcoming'};
const primary={id:'ply_A',blader_name:'Comet',status:'registered',email:'omit',paid:true};
const extra={...primary,id:'ply_B',slot:{of:primary.id,number:2}};
const wait={...primary,id:'ply_C',status:'waitlisted'};
const page=(data,next_cursor=null)=>({data,next_cursor});

function setup(players=[]) {
  const db=buildRoom({roomId,eventId,mode:'test',title:event.name,players});
  const writes=[],removed=[];
  const repo={transaction:async fn=>fn({query:async (sql,params)=>{
    if (sql.startsWith('SELECT config')) return {rows:[{config:structuredClone(db.config)}]};
    if (sql.startsWith('SELECT state')) return {rows:[{state:structuredClone(db.state)}]};
    writes.push(sql);
    if (sql.includes('DELETE FROM br_entry_bindings')) {
      assert.match(sql,/INSERT INTO br_player_binding_audit/);
      assert.equal(params[0],roomId);
      removed.push(...JSON.parse(params[1]));
    } else if(sql.startsWith('UPDATE glory_events')) db.state=JSON.parse(params[0]);
    else assert.match(sql,/^UPDATE br_rooms SET revision/);
    return {rows:[]};
  }})};
  const urls=[];
  const args=(pages,patch={})=>({roomId,eventId,key,repo,request:async (url,init)=>{
    assert.equal(init.method,'GET');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers.Authorization,'Bearer '+key);
    assert.ok(url.startsWith('https://api.queuex.co/v1/events/'+eventId));
    urls.push(url);
    if(!url.includes('/players?')) return Response.json({data:{...event,...patch}});
    const res=pages.shift();
    return res instanceof Response ? res : Response.json(res);
  }});
  return {db,urls,writes,removed,args};
}

test('new entries, second slots, same nicknames, check-in and promotion use QX IDs in one room',async()=>{
  const {args,db,urls,writes,removed}=setup();
  assert.deepEqual(await syncRoster(args([page([primary],'more'),page([extra,wait])])),{changed:true,entries:2});
  assert.ok(urls[2].endsWith('limit=100&cursor=more'));
  assert.deepEqual(db.state.entries,[{id:'ply_A',name:'Comet',slot:''},{id:'ply_B',name:'Comet',slot:'2'}]);
  assert.doesNotMatch(JSON.stringify(db),/paid|email|omit|ply_C/);
  const snapshot=structuredClone(db), writeCount=writes.length;
  assert.deepEqual(await syncRoster(args([page([wait,extra,{...primary,status:'checked_in'}])])),{changed:false,entries:2});
  assert.deepEqual(db,snapshot);
  assert.equal(writes.length,writeCount);
  assert.deepEqual(await syncRoster(args([page([{...primary,blader_name:'Nova'},
    {...extra,status:'withdrawn'},{...wait,status:'registered'}])],{status:'live'})),{changed:true,entries:2});
  assert.deepEqual(removed,['ply_B']);
  assert.deepEqual(db.state.entries.map(e=>[e.id,e.name]),[['ply_A','Nova'],['ply_C','Comet']]);
  assert.equal(db.state.revision,3);
});

test('incomplete, overlapping or unrecognized data never replaces a known roster',async()=>{
  for(const pages of [[page([extra],'a'),new Response(null,{status:429})],[{data:[primary]}],
      [page([primary],'a'),page([primary])],[page([{...primary,status:'other'}])],[page([])],
      [page([primary],'a'),page([],'a')],[page([{...primary,status:'withdrawn'},primary])]]) {
    const {args,writes}=setup([primary]);
    await assert.rejects(syncRoster(args(pages,{players_count:1})));
    assert.equal(writes.length,0);
  }
  const {args,removed}=setup([primary]);
  assert.deepEqual(await syncRoster(args([page([])],{players_count:0})),{changed:true,entries:0});
  assert.deepEqual(removed,['ply_A']);
});

test('restricted events and mismatched or closed rooms are skipped before the roster request',async()=>{
  for(const patch of [{id:'evt_bad'},{visibility:'invite_only'},{status:'cancelled'},{status:'completed'}]){
    const {args,writes,urls}=setup();
    await assert.rejects(syncRoster(args([],patch)));
    assert.equal(writes.length,0);
    assert.equal(urls.length,1);
  }
  for(const changes of [{config:{archived:true}},{config:{enabled:false}},{config:{chatOnly:false}},
    {config:{previewOnly:false}},{state:{status:'ended'}},{state:{engine:'other'}},{state:{id:'wrong'}}]){
    const {args,db,urls}=setup();
    Object.assign(db.config,changes.config);
    Object.assign(db.state,changes.state);
    await assert.rejects(syncRoster(args([])));
    assert.equal(urls.length,0);
  }
});

test('webhooks survive a concurrent read, older jobs cannot overwrite newer entries',async()=>{
  const {args,db}=setup();
  const slower=args([page([primary])]);
  const run=slower.request;
  slower.request=async (url,init)=>{
    if(url.includes('/players?')) {
      db.state.queuexJournal={status:'live'};
      db.config.queuexChanges=[{state:'called'}];
      await syncRoster(args([page([primary,extra])]));
    }
    return run(url,init);
  };
  await assert.rejects(syncRoster(slower),/STALE_SYNC/);
  assert.equal(db.state.entries.length,2);
  assert.deepEqual(db.state.queuexJournal,{status:'live'});
  assert.deepEqual(db.config.queuexChanges,[{state:'called'}]);
});

test('private scheduler uses only server settings, discloses counts only and fails closed',async()=>{
  const {args,urls}=setup();
  const secret='x'.repeat(40);
  const job=createRosterJob({...args([page([primary]),new Response('omit',{status:500})]),secret});
  const req=(value=secret,method='POST')=>new Request('https://gg.invalid/roster-sync?eventId=evt_other',
    {method,headers:{'x-gg-roster-secret':value}});
  assert.equal((await job(req(secret,'GET'))).status,405);
  assert.equal((await job(req(''))).status,403);
  assert.equal((await job(req('z'.repeat(40)))).status,403);
  assert.equal((await createRosterJob({...args([]),secret:''})(req(''))).status,503);
  assert.equal(urls.length,0);
  assert.deepEqual(await (await job(req())).json(),{changed:true,entries:1});
  const failure=await job(req());
  assert.equal(failure.status,503);
  assert.deepEqual(await failure.json(),{error:'roster_not_updated'});
});
