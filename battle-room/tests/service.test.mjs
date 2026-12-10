import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {database} from '../server/db.mjs';import {seed} from '../server/seed.mjs';import {roomService} from '../server/service.mjs';import {demoActor,roomId} from '../server/fixture.mjs';import {safeText} from '../chat.mjs';
async function setup(fn){const repo=await database();await seed(repo);try{await fn(repo,roomService(repo));}finally{await repo.close();}}
async function write(svc,actor,command){const state=await svc.read(roomId,actor);return svc.mutate(roomId,actor,{requestId:randomUUID(),expected:state.revision,command});}
test('chat is authenticated, age fail-closed, idempotent and public author projection has no private identity',()=>setup(async(repo,s)=>{
 const a=demoActor('player'),body={requestId:randomUUID(),command:{type:'send',kind:'text',text:'你好！Let it rip lah!'}};
 await assert.rejects(s.mutate(roomId,null,body),/AUTH_REQUIRED/);
 await s.mutate(roomId,a,body);await s.mutate(roomId,a,body);const data=await s.read(roomId,null);assert.equal(data.messages.length,1);assert.equal(data.messages[0].text,body.command.text);assert(!JSON.stringify(data.messages).includes(a.id));
 await assert.rejects(s.mutate(roomId,a,{...body,command:{...body.command,text:'different'}}),/REQUEST_ID_REUSED/);
 const newcomer={id:randomUUID(),displayName:'Verified GG name',emailVerified:true,role:'player',playerIds:[]};await s.read(roomId,newcomer);
 await assert.rejects(write(s,newcomer,{type:'send',kind:'text',text:'hello'}),/CHAT_APPROVAL_REQUIRED/);
}));
test('links, contact details, spam and cross-room replies are rejected; XSS stays plain text',()=>setup(async(repo,s)=>{
 for(const text of ['https://evil.example','www.example.com','person@example.com','call 0172345291'])assert.throws(()=>safeText(text));assert.equal(safeText('<img src=x onerror=alert(1)>'),'<img src=x onerror=alert(1)>');
 await write(s,demoActor('player'),{type:'send',kind:'text',text:'Hello GG'});
 await assert.rejects(write(s,demoActor('player'),{type:'send',kind:'text',text:'Another message'}),/SLOW_MODE/);
 await assert.rejects(write(s,demoActor('other'),{type:'send',kind:'text',text:'reply',replyTo:'99999'}),/REPLY_NOT_FOUND/);
}));
test('source assignment/call/start/result drives compact Stadium and one true system event, independent of chat',()=>setup(async(repo,s)=>{
 const admin=demoActor('admin');await write(s,admin,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-1'}});assert.equal((await s.read(roomId,null)).stadiums[0].colour,'grey');
 await write(s,admin,{type:'source',operation:{type:'call',matchId:'match-1'}});assert.equal((await s.read(roomId,demoActor('player'))).stadiums[0].colour,'gold');assert.equal((await s.read(roomId,demoActor('other'))).stadiums[0].colour,'gold');assert.equal((await s.read(roomId,null)).stadiums[0].colour,'red');
 await assert.rejects(write(s,admin,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:false}}),/ARRIVAL_CONFIRMATION_REQUIRED/);
 await write(s,admin,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}});assert.equal((await s.read(roomId,demoActor('player'))).stadiums[0].colour,'blue');
 await assert.rejects(write(s,admin,{type:'stadium_update',stadiumId:'stadium-1',patch:{active:false}}),/STADIUM_BUSY/);
 await write(s,admin,{type:'source',operation:{type:'confirm_result',matchId:'match-1',a:4,b:0}});const state=await s.read(roomId,null);assert.equal(state.stadiums[0].colour,'grey');assert.equal(state.stadiums[0].playerA,'—');assert.equal(state.messages.filter(m=>m.systemKey?.startsWith('result:')).length,1);
}));
test('safe transfer, backup Judge configuration and tournament-specific config do not write another room',()=>setup(async(repo,s)=>{
 const admin=demoActor('admin');await write(s,admin,{type:'quantity',quantity:20});assert.equal((await s.read(roomId,null)).stadiums.length,20);
 await write(s,admin,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-1'}});await write(s,admin,{type:'source',operation:{type:'call',matchId:'match-1'}});await write(s,admin,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}});
 await assert.rejects(write(s,admin,{type:'source',operation:{type:'transfer',matchId:'match-1',stadiumId:'stadium-2'}}),/AUTHORIZED_TRANSFER_REQUIRED/);
 await write(s,admin,{type:'source',operation:{type:'transfer',matchId:'match-1',stadiumId:'stadium-2',confirmed:true,reason:'Approved safe movement'}});const state=await s.read(roomId,null);assert.equal(state.stadiums[0].colour,'grey');assert.equal(state.stadiums[1].colour,'blue');
 await write(s,admin,{type:'stadium_update',stadiumId:'stadium-1',patch:{active:false}});assert.equal((await s.read(roomId,null)).stadiums[0].active,false);
}));
test('moderation deletion, mute, ban and role/MFA prevent unauthorized writes',()=>setup(async(repo,s)=>{
 const admin=demoActor('admin'),a=demoActor('player');await write(s,a,{type:'send',kind:'emote',emoteId:'gg-fire'});let state=await s.read(roomId,null);const messageId=state.messages[0].id;
 await assert.rejects(write(s,a,{type:'moderate',action:'delete',messageId}),/STAFF_MFA_REQUIRED/);
 await assert.rejects(write(s,{...admin,aal:'aal1'},{type:'quantity',quantity:12}),/STAFF_MFA_REQUIRED/);
 await write(s,admin,{type:'moderate',action:'delete',messageId});assert.equal((await s.read(roomId,null)).messages[0].deleted,true);
 await write(s,admin,{type:'member',accountId:a.id,action:'mute'});await assert.rejects(write(s,a,{type:'send',kind:'text',text:'must reject'}),/USER_MUTED/);
 await write(s,admin,{type:'member',accountId:a.id,action:'unmute'});await write(s,admin,{type:'member',accountId:a.id,action:'ban',permanent:true});await assert.rejects(write(s,a,{type:'send',kind:'text',text:'must reject'}),/USER_BANNED/);
}));
test('simultaneous stale config changes conflict rather than losing a Stadium update',()=>setup(async(repo,s)=>{
 const a=demoActor('admin'),state=await s.read(roomId,a);const results=await Promise.allSettled([12,20].map(quantity=>s.mutate(roomId,a,{requestId:randomUUID(),expected:state.revision,command:{type:'quantity',quantity}})));
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.match(results.find(r=>r.status==='rejected').reason.message,/REVISION_CONFLICT/);
}));
test('heartbeat counts actual recent identities, not slots; two devices on one account count once',()=>setup(async(repo,s)=>{
 assert.equal((await s.read(roomId,null)).online,0);await s.heartbeat(roomId,demoActor('player'),randomUUID());await s.heartbeat(roomId,demoActor('player'),randomUUID());assert.equal((await s.read(roomId,null)).online,1);
 await s.heartbeat(roomId,null,randomUUID());assert.equal((await s.read(roomId,null)).online,2);await repo.db.exec("UPDATE br_presence SET seen_at=now()-interval '80 seconds'");assert.equal((await s.read(roomId,null)).online,0);
}));
test('chat storage failure cannot roll back a match call; outbox catches up once without duplicates',()=>setup(async(repo,s)=>{
 const a=demoActor('admin');await write(s,a,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-1'}});
 const current=await s.read(roomId,a);await repo.db.exec('ALTER TABLE br_messages RENAME TO br_messages_offline');
 await s.control(roomId,a,{requestId:randomUUID(),expected:current.revision,command:{type:'source',operation:{type:'call',matchId:'match-1'}}});
 const source=(await repo.db.query('SELECT snapshot FROM br_preview_source WHERE id=$1',[roomId])).rows[0].snapshot;assert.equal(source.matches[0].status,'called');
 assert.equal((await repo.db.query('SELECT delivered FROM br_preview_outbox WHERE room_id=$1',[roomId])).rows[0].delivered,false);
 await repo.db.exec('ALTER TABLE br_messages_offline RENAME TO br_messages');await s.flushOutbox(roomId);await s.flushOutbox(roomId);
 assert.equal((await s.read(roomId,null)).messages.filter(m=>m.systemKey?.startsWith('call:')).length,1);
}));
test('independent room configuration and messages never bleed into another tournament',()=>setup(async(repo,s)=>{
 const {configFixture,sourceFixture}=await import('../server/fixture.mjs'),other='another-room',source=sourceFixture();source.id=other;
 await repo.db.query('INSERT INTO br_rooms(id,config) VALUES($1,$2)',[other,JSON.stringify(configFixture(2))]);await repo.db.query('INSERT INTO br_preview_source VALUES($1,$2)',[other,JSON.stringify(source)]);
 await write(s,demoActor('admin'),{type:'quantity',quantity:12});await write(s,demoActor('player'),{type:'send',kind:'text',text:'Only this event'});
 const otherState=await s.read(other,demoActor('player'));assert.equal(otherState.stadiums.length,2);assert.equal(otherState.messages.length,0);assert.equal(otherState.myCalls.length,0);assert.equal(otherState.viewer.canChat,false);
}));
test('Judge roster can exceed Stadium count and be changed without creating GG accounts',()=>setup(async(repo,s)=>{
 const a=demoActor('admin');for(let i=5;i<=14;i++)await write(s,a,{type:'judge_roster',action:'add',judgeId:'demo-judge-'+i});
 let state=await s.read(roomId,a);assert.equal(state.control.config.judges.length,14);assert.equal(state.stadiums.length,6);
 await write(s,a,{type:'stadium_update',stadiumId:'stadium-1',patch:{assignedJudge:'demo-judge-13',backupJudge:'demo-judge-14'}});
 await write(s,a,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-1'}});await write(s,a,{type:'source',operation:{type:'call',matchId:'match-1'}});await write(s,a,{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}});
 await assert.rejects(write(s,a,{type:'judge_roster',action:'deactivate',judgeId:'demo-judge-13'}),/JUDGE_HANDOVER_REQUIRED/);
 await write(s,a,{type:'stadium_update',stadiumId:'stadium-1',patch:{assignedJudge:'demo-judge-1'},handoverConfirmed:true});await write(s,a,{type:'judge_roster',action:'deactivate',judgeId:'demo-judge-13'});
 state=await s.read(roomId,a);assert.equal(state.control.config.judges.find(j=>j.id==='demo-judge-13').active,false);
}));
test('message paging is bounded, ordered and permits read-only archived history',()=>setup(async(repo,s)=>{
 for(let i=0;i<75;i++)await repo.db.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2)',[roomId,JSON.stringify({kind:'text',text:'HISTORY TEST '+i,displayName:'TEST ONLY',badges:[],createdAt:new Date().toISOString()})]);
 const state=await s.read(roomId,null);assert.equal(state.messages.length,60);assert(BigInt(state.messages[0].id)<BigInt(state.messages.at(-1).id));const history=await s.read(roomId,null,{before:state.messages[0].id});assert.equal(history.messages.length,15);
 await write(s,demoActor('admin'),{type:'settings',archived:true});await assert.rejects(write(s,demoActor('player'),{type:'send',kind:'text',text:'No new messages'}),/ROOM_ARCHIVED/);assert.equal((await s.read(roomId,null)).messages.length,60);
}));
test('verified GG account binds to room Judge; assigned match only, blue sync, revocation denies replay',()=>setup(async(repo,s)=>{
 const admin=demoActor('admin'),judge={id:randomUUID(),displayName:'Ah Bean',emailVerified:true,role:'player',aal:'aal2',preview:true};
 await s.read(roomId,judge);
 await write(s,admin,{type:'judge_roster',action:'bind_account',accountId:judge.id});
 await write(s,admin,{type:'stadium_update',stadiumId:'stadium-1',patch:{assignedJudge:judge.id}});
 await write(s,admin,{type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-1'}});
 await write(s,admin,{type:'source',operation:{type:'assign',matchId:'match-2',stadiumId:'stadium-2'}});
 await write(s,admin,{type:'source',operation:{type:'call',matchId:'match-1'}});
 await write(s,admin,{type:'source',operation:{type:'call',matchId:'match-2'}});
 let state=await s.read(roomId,judge);assert.equal(state.viewer.role,'judge');assert.equal(state.control.matches.length,1);assert.equal(state.control.matches[0].id,'match-1');assert.equal(state.control.config.stadiums.length,1);
 assert.equal((await s.read(roomId,null)).stadiums[0].judgeName,'Ah Bean');
 await assert.rejects(write(s,judge,{type:'source',operation:{type:'start',matchId:'match-2',arrivalConfirmed:true}}),/JUDGE_NOT_ASSIGNED/);
 await assert.rejects(write(s,{...judge,aal:'aal1'},{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}}),/STAFF_MFA_REQUIRED/);
 state=await s.read(roomId,judge);const request={requestId:randomUUID(),expected:state.revision,command:{type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}}};
 await s.mutate(roomId,judge,request);await s.mutate(roomId,judge,request);
 assert.equal((await s.read(roomId,null)).stadiums[0].colour,'blue');
 await write(s,admin,{type:'stadium_update',stadiumId:'stadium-1',patch:{assignedJudge:'demo-judge-2'},handoverConfirmed:true});
 await assert.rejects(s.mutate(roomId,judge,request),/JUDGE_NOT_ASSIGNED/);
 assert.equal((await s.read(roomId,judge)).control.matches.length,0);
 const stranger={...judge,id:randomUUID(),role:'judge'};assert.equal((await s.read(roomId,stranger)).viewer.role,'player');
 await assert.rejects(write(s,stranger,{type:'source',operation:{type:'start',matchId:'match-2',arrivalConfirmed:true}}),/STAFF_MFA_REQUIRED/);
}));
