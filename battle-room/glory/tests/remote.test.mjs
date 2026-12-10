import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {database} from '../../server/db.mjs';import {roomService} from '../../server/service.mjs';import {gloryService,gloryState} from '../store.mjs';import {makeSynchronizer} from '../sync.mjs';import {providerSettings} from '../settings.mjs';import {sourceSlug,normalize,makeChallonge} from '../challonge.mjs';
const owner={id:randomUUID(),role:'owner',emailVerified:true,aal:'aal2',preview:false},demo={...owner,preview:true};
const config={title:'TEST GLORY GO',format:'swiss_cut',game:'Beyblade X',groupCount:2,groupCapacity:40,cut:2,swissRounds:3,targetScore:4,finalTargetScore:7,placementThrough:8,points:{win:4,tie:0,gameWin:0,gameTie:0,bye:4}};
async function setup(fn,{nativeOrganizerFactory=null}={}){const repo=await database();let remote,scoreCalls=0,uncertain=false;
 const provider={configured:true,async create(c){remote={slug:c.url,title:c.name,state:'pending',format:'swiss_cut',settings:{groupStage:c.group_stage_options},entries:[],matches:[]};return c.url;},async participants(_slug,entries){remote.entries=entries.map((e,i)=>({id:String(i+1),externalId:e.id,displayName:e.name,groupId:i<4?1:2,statistics:{},rank:null}));},async read(){return structuredClone(remote);},async score(_s,m,a,b){scoreCalls++;if(uncertain)throw Error('CHALLONGE_NETWORK_UNCERTAIN');Object.assign(remote.matches.find(x=>x.id===m.id),{scoreA:a,scoreB:b,winner:a>b?m.a:m.b,status:'complete'});},async control(_s,state){remote.state={start_group_stage:'group_stages_underway',finalize_group_stage:'group_stages_finalized',start:'underway',finalize:'complete'}[state];if(state==='start_group_stage')remote.matches=[{id:'11',a:'1',b:'2',scoreA:null,scoreB:null,winner:null,status:'pending',stage:'swiss',round:1,groupId:1}];}};
 const sync=makeSynchronizer(repo,{providerFactory:()=>provider,nativeOrganizerFactory}),service=gloryService(repo,{sync}),battle=roomService(repo,{allowAuthenticatedPreview:true,synchronizer:sync}),id=randomUUID();
 const read=()=>service('read',id,owner,{}),command=async c=>service('command',id,owner,{requestId:randomUUID(),expected:c.type==='create'?'0':(await read()).revision,command:c});
 await command({type:'create',config,stadiumQuantity:6});await command({type:'add',entries:Array.from({length:8},(_,i)=>({id:randomUUID(),name:'TEST '+i,playerId:'player'+i}))});await command({type:'checkin_all'});
 try{await fn({repo,id,sync,service,battle,read,command,get calls(){return scoreCalls;},set uncertain(v){uncertain=v;},provider});}finally{await repo.close();}}
test('settings map every screenshot points field to Challonge; groups/cuts are not hardcoded',()=>{for(const cut of [4,6,8,12,14]){const out=providerSettings({...config,cut,groupCount:4,groupCapacity:64},128);assert.equal(out.group_stage_options.participant_count_to_advance_per_group,cut);assert.equal(out.group_stage_options.group_size,32);assert.equal(out.group_stage_options.pts_for_bye,4);assert.equal(out.match_options.consolation_matches_target_rank,8);}assert.throws(()=>providerSettings({...config,cut:40}),/晋级/);});
test('create draft never generates local pairings; verified remote transitions and Judge result use source IDs',()=>setup(async x=>{
 const watcher={id:randomUUID(),role:'player',displayName:'TEST player',playerIds:['player0'],emailVerified:true,aal:'aal1',preview:false};await x.battle.read(x.id,watcher);assert.equal((await x.read()).state.rounds.length,0);await assert.rejects(x.sync('remote',x.id,demo,{operation:'publish'}),/REAL_GG_STAFF/);
 const publish={operation:'publish',expected:(await x.read()).revision,requestId:randomUUID()};await x.sync('remote',x.id,owner,publish);await x.sync('remote',x.id,owner,publish);
 await assert.rejects(x.service('command',x.id,demo,{command:{type:'checkin_all'},requestId:randomUUID(),expected:(await x.read()).revision}),/DEMO_CANNOT_CHANGE_REAL_ROOM/);const r=await x.read();assert.equal(r.state.remote.entries.length,8);assert.equal(r.state.entries[0].playerId,'player0');assert.equal(r.state.rounds.length,0);
 await x.sync('remote',x.id,owner,{operation:'control',state:'start_group_stage',expected:r.revision,requestId:randomUUID()});
 let state=await x.read();assert.equal(state.state.rounds[0].matches[0].id,'11');
 const judge={id:randomUUID(),role:'player',displayName:'Ah Bean',emailVerified:true,aal:'aal2',preview:false};await x.battle.read(x.id,judge);
 async function write(actor,c){const s=await x.battle.read(x.id,actor);return x.battle.mutate(x.id,actor,{requestId:randomUUID(),expected:s.revision,command:c});}
 await write(owner,{type:'judge_roster',action:'bind_account',accountId:judge.id});const stadium=(await x.battle.read(x.id,owner)).stadiums[0].id;
 await write(owner,{type:'stadium_update',stadiumId:stadium,patch:{assignedJudge:judge.id}});await write(owner,{type:'source',operation:{type:'assign',matchId:'11',stadiumId:stadium}});await write(owner,{type:'source',operation:{type:'call',matchId:'11'}});assert.equal((await x.battle.read(x.id,watcher)).myCalls[0].matchId,'11');await write(judge,{type:'source',operation:{type:'start',matchId:'11',arrivalConfirmed:true}});
 assert.equal((await x.battle.read(x.id,null)).stadiums[0].colour,'blue');assert.equal((await x.battle.read(x.id,watcher)).viewer.role,'player');
 const s=await x.battle.read(x.id,judge),payload={requestId:randomUUID(),expected:s.revision,command:{type:'source',operation:{type:'confirm_result',matchId:'11',a:4,b:0}}};await x.battle.mutate(x.id,judge,payload);await x.battle.mutate(x.id,judge,payload);
 assert.equal(x.calls,1);assert.equal((await x.battle.read(x.id,null)).stadiums[0].colour,'grey');assert.equal((await x.read()).state.remote.matches[0].scoreA,4);
 await assert.rejects(x.command({type:'start'}),/CHALLONGE_IS_AUTHORITATIVE/);
}));
test('uncertain external result is journaled and never blindly retried or credited locally',()=>setup(async x=>{
 await x.sync('remote',x.id,owner,{operation:'publish',expected:(await x.read()).revision,requestId:randomUUID()});await x.sync('remote',x.id,owner,{operation:'control',state:'start_group_stage',expected:(await x.read()).revision,requestId:randomUUID()});
 const p={operation:'score',matchId:'11',a:4,b:0,expected:(await x.read()).revision,requestId:randomUUID()};x.uncertain=true;await assert.rejects(x.sync('remote',x.id,owner,p),/NETWORK_UNCERTAIN/);assert.equal((await x.read()).state.remote.matches[0].status,'pending');await assert.rejects(x.sync('remote',x.id,owner,p),/NEEDS_REVIEW/);assert.equal(x.calls,1);
}));
test('provider normalization rejects unknown participant mapping and URL/key leakage',()=>{
 assert.equal(sourceSlug('https://challonge.com/ggtest_demo'),'ggtest_demo');for(const u of ['https://evil.example/x','../x','https://challonge.com/x?api_key=secret'])assert.throws(()=>sourceSlug(u));
 const t={id:'1',attributes:{name:'TEST',tournament_type:'swiss',state:'underway'}},p=[{id:'1',attributes:{name:'A',seed:1}}];assert.throws(()=>normalize('test',t,p,[{id:'2',attributes:{state:'complete',round:1,points_by_participant:[{participant_id:'99',scores:[4]}]}}]),/MAPPING_REQUIRED/);
});
test('unconfigured and non-test events fail closed without sending an external request',async()=>{let calls=0;const fetchImpl=async()=>{calls++;throw Error('unexpected');};await assert.rejects(makeChallonge({key:'',fetchImpl}).read('ggtest_x'),/KEY_REQUIRED/);await assert.rejects(makeChallonge({key:'TEST ONLY KEY',fetchImpl}).read('real_tournament'),/NOT_ALLOWED/);assert.equal(calls,0);});

test('manual group draft uploads only after acknowledgement, preserves the reference and never auto-starts',()=>setup(async x=>{
 const entry=(await x.read()).state.entries[0];await x.command({type:'group',id:entry.id,group:'A'});
 await assert.rejects(x.sync('remote',x.id,owner,{operation:'publish',expected:(await x.read()).revision,requestId:randomUUID()}),/MANUAL_GROUP_CONFIRM_REQUIRED/);
 assert.equal((await x.read()).state.sourceSlug,undefined);
 const result=await x.sync('remote',x.id,owner,{operation:'publish',manualGroupsAcknowledged:true,expected:(await x.read()).revision,requestId:randomUUID()});
 const saved=await x.read();assert.equal(saved.state.remote.state,'pending');assert.equal(saved.state.groupPlanReference[0].group,'A');assert.match(result.message,/尚未开赛/);
 await assert.rejects(x.sync('remote',x.id,owner,{operation:'control',state:'start_group_stage',expected:saved.revision,requestId:randomUUID()}),/USE_NATIVE_GROUP_START/);
 await x.provider.control(saved.state.sourceSlug,'start_group_stage');
 await x.sync('remote',x.id,owner,{operation:'refresh'});assert.equal((await x.read()).state.remote.state,'group_stages_underway');
}));

test('native organizer flow stays in GG: prepare, adjust, re-preview and start with source confirmation',async()=>{
 let ctx,applied,starts=0;
 const factory=async({assertPending,slug})=>({
  async apply(source,payload){assert.equal(source,slug);await assertPending(source);applied=payload;return{verified:true,groups:[{id:'1',entries:payload.plan.filter(e=>e.groupIndex===0)},{id:'2',entries:payload.plan.filter(e=>e.groupIndex===1)}]};},
  async preview(){return{groups:[{groupIndex:0,matches:[{identifier:'1',players:[{id:'1',name:'TEST 0'},{id:'2',name:'TEST 1'}]}]}],fingerprint:'verified-preview-'+ctx.revision};},
  async start(source,fingerprint){assert.match(fingerprint,/^verified-preview-/);starts++;await ctx.provider.control(source,'start_group_stage');}
 });
 await setup(async x=>{
  ctx=x;const entries=(await x.read()).state.entries;
  await x.command({type:'group_batch',ids:entries.slice(0,4).map(e=>e.id),group:'A'});await x.command({type:'group_batch',ids:entries.slice(4).map(e=>e.id),group:'B'});
  const write=(operation,extra={})=>x.sync('remote',x.id,owner,{operation,expected:ctx.revision,requestId:randomUUID(),...extra});
  ctx.revision=(await x.read()).revision;await write('publish',{manualGroupsAcknowledged:true});
  ctx.revision=(await x.read()).revision;await write('native_prepare');
  let state=await x.read();assert.equal(state.state.remote.state,'pending');assert.equal(applied.plan.filter(e=>e.groupIndex===0).length,4);assert(state.state.nativePrepared);
  await x.command({type:'organizer_plan',command:{type:'group',id:'1',group:'B'}});
  assert.equal((await x.read()).state.nativePrepared,undefined);ctx.revision=(await x.read()).revision;await assert.rejects(write('native_start',{previewFingerprint:'old'}),/PREVIEW_CHANGED/);assert.equal(starts,0);
  ctx.revision=(await x.read()).revision;await write('native_prepare');state=await x.read();assert.equal(applied.plan.filter(e=>e.groupIndex===1).length,5);
  ctx.revision=state.revision;await write('native_start',{previewFingerprint:state.state.nativePrepared.fingerprint});
  assert.equal(starts,1);assert.equal((await x.read()).state.remote.state,'group_stages_underway');
  await assert.rejects(x.command({type:'organizer_plan',command:{type:'group',id:'1',group:'A'}}),/DRAFT_REQUIRED/);
 },{nativeOrganizerFactory:factory});
});

test('missing native owner connection never submits grouping or starts a tournament',()=>setup(async x=>{
 await x.sync('remote',x.id,owner,{operation:'publish',expected:(await x.read()).revision,requestId:randomUUID()});
 await assert.rejects(x.sync('remote',x.id,owner,{operation:'native_prepare',expected:(await x.read()).revision,requestId:randomUUID()}),/NATIVE_OWNER_CONNECTION_REQUIRED/);
 assert.equal((await x.read()).state.remote.state,'pending');assert.equal((await x.read()).state.nativePrepared,undefined);
}));

test('native verification failure before a write does not lock the event; uncertain real writes still do',async()=>{
 let writes=false;
 const factory=async({onWriteAttempt})=>({async apply(){if(writes){onWriteAttempt();throw Error('CHALLONGE_NETWORK_UNCERTAIN');}throw Error('NATIVE_HUMAN_VERIFICATION_REQUIRED');}});
 await setup(async x=>{
  await x.sync('remote',x.id,owner,{operation:'publish',expected:(await x.read()).revision,requestId:randomUUID()});
  const prepare=async()=>x.sync('remote',x.id,owner,{operation:'native_prepare',expected:(await x.read()).revision,requestId:randomUUID()});
  await assert.rejects(prepare(),/HUMAN_VERIFICATION/);
  await assert.rejects(prepare(),/HUMAN_VERIFICATION/);
  await x.command({type:'organizer_plan',command:{type:'group_batch',ids:['1','2'],group:'A'}});
  writes=true;await assert.rejects(prepare(),/NETWORK_UNCERTAIN/);
  await assert.rejects(prepare(),/NEEDS_REVIEW/);
  assert.equal((await x.read()).state.remote.state,'pending');
 },{nativeOrganizerFactory:factory});
});

test('read-only native review clears stale pending locks only after source and browser roster checks',async()=>{
 let verified=false,attempts=0;
 const factory=async({onWriteAttempt})=>({async apply(){attempts++;onWriteAttempt();throw Error('CHALLONGE_NETWORK_UNCERTAIN');},async inspect(){if(!verified)throw Error('NATIVE_HUMAN_VERIFICATION_REQUIRED');return{groups:[]};}});
 await setup(async x=>{
  const write=(operation,extra={})=>x.sync('remote',x.id,owner,{operation,requestId:randomUUID(),expected:extra.expected,...extra});
  await write('publish',{expected:(await x.read()).revision});
  await assert.rejects(write('native_prepare',{expected:(await x.read()).revision}),/NETWORK_UNCERTAIN/);
  await assert.rejects(write('native_review',{confirmed:true,expected:(await x.read()).revision}),/HUMAN_VERIFICATION/);
  await assert.rejects(write('native_prepare',{expected:(await x.read()).revision}),/NEEDS_REVIEW/);
  verified=true;await write('native_review',{confirmed:true,expected:(await x.read()).revision});assert.equal(attempts,1);assert.equal((await x.read()).state.remote.state,'pending');
  await x.command({type:'organizer_plan',command:{type:'group_batch',ids:['1'],group:'A'}});
 },{nativeOrganizerFactory:factory});
});
