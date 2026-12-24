import {stadiumDestination,stadiumTitle} from '../stadium-names.mjs';
import {judgeStaff} from './judge-login.mjs';
import {queueCallPush} from '../../push-runtime.mjs';
import {hydrateJudges} from '../glory/judges.mjs';
import {checkAccess,isQueueX,publicQueueX} from '../queuex-room.mjs';
import {gloryState} from '../glory/store.mjs';
import {createHash} from 'node:crypto';
import {configureStadiums,projectStadiums,personalCall} from '../stadiums.mjs';
import {OFFICIAL_EMOTES,requireChat,validateMessage,publicMessage} from '../chat.mjs';
import {readSource,readRawSource,readCommandChecks,readCommandSource,tournamentCommand} from './source-adapter.mjs';
import {observeVerifiedPlayers,loadPlayerBindings,applyPlayerBindings,personalEntryIds,listPlayerBindings,bindPlayerEntries,canManagePlayerBindings} from './player-bindings.mjs';
import {applyBattleCommand,battleScores,publicBattle,hasAdministrativeResult,physicalSides} from '../battle-scoring.mjs';
import {resolveOpenStadium,openStadiumIndex,requireBattleJudge} from './stadium-control.mjs';
const fail=code=>{throw Error(code);};
function staff(actor,roles=['owner','admin','mc']){if(!actor?.id)fail('AUTH_REQUIRED');if(!judgeStaff(actor)||!roles.includes(actor.role))fail('STAFF_MFA_REQUIRED');}
const cleanId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
function roomActor(actor,config){
 if(!actor)return null;
 if(['owner','admin','mc'].includes(actor.role))return actor;
 const judge=config.judges.find(j=>j.id===actor.id&&j.active&&!j.pending);return {...actor,judgeLoginVerified:actor.judgeLoginVerified===true&&judge?.ggEmailLogin===true&&!judge.headJudge,role:actor.emailVerified&&judge?(judge.headJudge?'head_judge':'judge'):'player'};
}
function sourcePermission(actor,operation){
 if(!operation||!['assign','call','start','transfer','confirm_result','open_match','arrival','call_player','finish','void_finish','swap_sides','administrative_result','void_administrative_result','complete_match'].includes(operation.type))fail('INVALID_SOURCE_COMMAND');
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(operation.type==='assign'&&!admin&&actor.role!=='mc')fail('MC_REQUIRED');
 if(operation.type==='transfer'&&!admin)fail('AUTHORIZED_TRANSFER_REQUIRED');
 if(['administrative_result','void_administrative_result'].includes(operation.type)&&!admin)fail('HEAD_JUDGE_REQUIRED');
 if(['start','confirm_result','open_match','arrival','call_player','finish','void_finish','swap_sides','complete_match'].includes(operation.type)&&!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');
}
const fastOperations=new Set(['open_match','arrival','call_player','finish','void_finish','swap_sides']);
// A version is an optimistic precondition, never an authorization credential.
// Bind it to the exact participants, actor, assignments, rules and event ledger.
// Canonical ordering matters: jsonb may reorder every object after commit.
function scoringContext(source,config,actor){
 const entries=new Map(source.entries.map(e=>[e.id,[e.id,e.playerId,e.displayName]]));
 const assignments=config.stadiums.map(s=>[s.id,s.number,s.label,s.active,s.available,s.assignedJudge,s.backupJudge]);
 const prefix=[source.id,source.status,source.phase,source.controlReady,source.rounds,actor.id,actor.role,
  config.enabled,config.archived,config.previewOnly,assignments];
 return match=>{
  const value=[prefix,entries.get(match.a),entries.get(match.b),match];
  const canonical=JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)
   ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  return createHash('sha256').update(canonical).digest('hex');
 };
}
function validateScoreWrite(input,r,source,match,actor){
 const op=input.command.operation;
 if(!Object.hasOwn(input,'scoreVersion')||!fastOperations.has(op.type)){
  if(input.expected!==String(r.revision))fail('REVISION_CONFLICT');
  return;
 }
 if(input.fastScore!==true||typeof input.expected!=='string'||!/^(0|[1-9]\d{0,29})$/.test(input.expected)||
    BigInt(input.expected)>BigInt(r.revision)||typeof input.scoreVersion!=='string'||
    !/^[a-f0-9]{64}$/.test(input.scoreVersion)||!match||!source.id||!match.a||!match.b||
    (op.type==='open_match'?!!match.battle:!match.battle||!match.stadiumId)||
    scoringContext(source,r.config,actor)(match)!==input.scoreVersion)fail('REVISION_CONFLICT');
 // All normal authorization checks still run inside this same locked transaction.
 // Play rechecks occupancy and conflicting players even for an unchanged pairing.
 if(op.type==='open_match')resolveOpenStadium(source,r.config,actor,match,op.stadiumId);
 else requireBattleJudge(r.config,actor,match.stadiumId);
}
// The score acknowledgement and the normal room view must expose exactly
// the same public ledger and capabilities, never raw events or account IDs.
function matchProjection(r,source,actor,ready){
  const names=new Map(source.entries.map(e=>[e.id,e.displayName]));
  const scoringStaff=judgeStaff(actor)&&['owner','admin','head_judge','judge'].includes(actor.role);
  const playIndex=scoringStaff?openStadiumIndex(source):null;
  const versionFor=scoringStaff&&ready?scoringContext(source,r.config,actor):null;
  const privileged=scoringStaff&&['owner','admin','head_judge'].includes(actor.role);
  const assigned=r.config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor?.id)),own=assigned.filter(s=>s.active&&s.available);
  const playStadium=own.length===1?{id:own[0].id,number:own[0].number,label:own[0].label||null}:null;
  const playBlockedReason=!ready?'TOURNAMENT_NOT_LIVE':!scoringStaff?'JUDGE_NOT_ASSIGNED':!privileged&&!own.length?(assigned.length?'STADIUM_UNAVAILABLE':'JUDGE_NOT_ASSIGNED'):!privileged&&own.length!==1?'STADIUM_SELECTION_REQUIRED':privileged&&!playStadium?'STADIUM_SELECTION_REQUIRED':null;
  function playAccess(match){
   if(!scoringStaff)return {canPlay:false,playBlockedReason:'JUDGE_NOT_ASSIGNED'};
   if(!ready)return {canPlay:false,playBlockedReason:'TOURNAMENT_NOT_LIVE'};
   if(!match.a||!match.b||['complete','cancelled','bye'].includes(match.status))return {canPlay:false,playBlockedReason:'MATCH_UNAVAILABLE'};
   const choices=actor.role==='judge'?[undefined]:match.stadiumId?[match.stadiumId]:r.config.stadiums.filter(s=>s.active&&s.available).map(s=>s.id);
   let error='STADIUM_UNAVAILABLE';
   for(const stadiumId of choices){try{resolveOpenStadium(source,r.config,actor,match,stadiumId,playIndex);return {canPlay:true,playBlockedReason:null};}catch(reason){error=/^[A-Z_]+$/.test(reason.message||'')?reason.message:'MATCH_UNAVAILABLE';}}
   return {canPlay:false,playBlockedReason:error};
  }
  const matchGroup=match=>match.stage==='elimination'?'final':match.groupId==null?'A':String(match.groupId);
  const projectMatch=(match,details=false)=>{
   const ledger=match.battle,battle=ledger?publicBattle({battle:ledger,status:match.status},{target:match.target||4,match}):null;
   if(battle&&ready&&scoringStaff&&!battle.completed&&!battle.targetReached&&!battle.administrativeResult&&!ledger.completionRequested&&!['pending','syncing','verified','needs_review'].includes(battle.syncState)&&['called','in_progress'].includes(match.status)){
    try{requireBattleJudge(r.config,actor,match.stadiumId);battle.canSwapSides=true;}catch{} // Capability only; writes recheck under the room lock.
   }
   if(battle){battle.historyAvailable=true;if(!details)battle.events=[];if(!ready&&!battle.completed){battle.canComplete=false;if(battle.targetReached)battle.syncState='needs_review';}if(match.status==='complete'&&(battle.scoreA!==match.scoreA||battle.scoreB!==match.scoreB))battle.syncState='mismatch';}
   const access=scoringStaff?playAccess(match):{};
   const version=details&&access.canPlay&&versionFor&&!battle?.completed?{scoreVersion:versionFor(match)}:{};
   return{id:match.id,a:match.a,b:match.b,playerAId:match.a,playerBId:match.b,sides:battle?.sides||physicalSides(match),playerA:names.get(match.a)||'TBC',playerB:match.b?names.get(match.b)||'TBC':'BYE',groupId:matchGroup(match),round:match.round||1,stage:match.stage||'swiss',status:match.status,stadiumId:match.stadiumId||null,scoreA:match.status==='complete'?match.scoreA??battle?.scoreA??null:battle?.scoreA??match.scoreA??null,scoreB:match.status==='complete'?match.scoreB??battle?.scoreB??null:battle?.scoreB??match.scoreB??null,target:match.target||4,battle,...access,...version};
  };
  return {scoringStaff,privileged,playStadium,playBlockedReason,matchGroup,projectMatch};
}
export function roomService(repo,{allowAuthenticatedPreview=false,synchronizer=null}={}){
 async function room(tx,id,write=true){const {rows}=await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1'+(write?' FOR UPDATE':''),[id]);if(!rows[0]?.config.enabled)fail('ROOM_DISABLED');return rows[0];}
 async function member(tx,id,actor){if(!actor?.id)return null;return(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2',[id,actor.id])).rows[0]?.profile||null;}
 async function system(tx,id,key,text){const old=await tx.query('SELECT message_id FROM br_system_events WHERE room_id=$1 AND event_id=$2',[id,key]);if(old.rows.length)return;
  const record={kind:'system',text,displayName:'GG SYSTEM',badges:['SYSTEM'],createdAt:new Date().toISOString(),systemKey:key,obsApproved:true};
  const r=await tx.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[id,JSON.stringify(record)]);await tx.query('INSERT INTO br_system_events VALUES($1,$2,$3)',[id,key,r.rows[0].id]);}
 async function flushOutbox(id){return repo.transaction(async tx=>{const pending=(await tx.query('SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered LIMIT 100 FOR UPDATE SKIP LOCKED',[id])).rows;for(const e of pending){await system(tx,id,e.event_id,e.text);await tx.query('UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2',[id,e.event_id]);}});}
 async function control(id,actor,input){
  if(!cleanId(id))fail('INVALID_ROOM');if(!actor?.id)fail('AUTH_REQUIRED');if(actor.preview!==true&&!allowAuthenticatedPreview)fail('SOURCE_MUTATION_NOT_CONFIGURED');
  if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
  if(synchronizer&&['confirm_result','complete_match'].includes(input.command?.operation?.type)){const remote=await repo.transaction(tx=>gloryState(tx,id));if(isQueueX(remote))fail('QUEUEX_COMMAND_NOT_ALLOWED');if(remote?.sourceSlug||remote?.apiGroups?.mode==='challonge-api-groups'){
   const op=input.command.operation;let a=op.a,b=op.b;
   if(op.type==='complete_match'){
    if(op.confirmed!==true)fail('MATCH_COMPLETION_CONFIRM_REQUIRED');
    const match=remote.remote?.matches.find(m=>m.id===op.matchId),live=remote.liveMatches?.[op.matchId],ledger=live?.battle||remote.battleHistory?.[op.matchId];if(!match||!ledger)fail('BATTLE_NOT_OPEN');
    const target=match.stage==='elimination'?remote.finalTargetScore||4:remote.targetScore||4;
    let canAdjudicate=false;if(hasAdministrativeResult({battle:ledger})){canAdjudicate=await repo.transaction(async tx=>{const current=await room(tx,id);current.config=await hydrateJudges(tx,current.config);const resolved=roomActor(actor,current.config);if(!['owner','admin','head_judge'].includes(resolved?.role))fail('HEAD_JUDGE_REQUIRED');staff(resolved,['owner','admin','head_judge']);return true;});}
    const scores=match.status==='complete'?battleScores({battle:ledger}):applyBattleCommand(match,{...live,battle:ledger},op,{actorId:actor.id,stadiumId:live?.stadiumId,target,canAdjudicate}).scores;a=scores.a;b=scores.b;
   }
   return synchronizer('remote',id,actor,{operation:remote.apiGroups?'api_score':'score',matchId:op.matchId,a,b,completeBattle:op.type==='complete_match'||undefined,expected:input.expected,requestId:input.requestId});
  }}
  let acknowledgement=null,flushRequired=false;
  const result=await repo.transaction(async tx=>{
   const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!r?.config.enabled)fail('ROOM_DISABLED');if(r.config.chatOnly)fail('QUEUEX_COMMAND_NOT_ALLOWED');if(actor.preview===true&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');r.config=await hydrateJudges(tx,r.config);actor=roomActor(actor,r.config);staff(actor,['owner','admin','mc','judge','head_judge']);
   const command=input.command;sourcePermission(actor,command?.operation);const hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
   const checks=await readCommandChecks(tx,id,actor.id,input.requestId),receipt=checks.receipt;
   let context;
   if(actor.role==='judge'){
    context=await readCommandSource(tx,id,checks);
    const permissionSource=context.source,match=permissionSource.matches.find(m=>m.id===command.operation?.matchId),opening=command.operation?.type==='open_match';
    if(command.operation?.type==='complete_match'&&hasAdministrativeResult(match))fail('HEAD_JUDGE_REQUIRED');
    if(opening&&!match)fail('MATCH_UNAVAILABLE');
    const stadium=opening?resolveOpenStadium(permissionSource,r.config,actor,match,command.operation.stadiumId):r.config.stadiums.find(s=>s.id===match?.stadiumId);
    if(!stadium||![stadium.assignedJudge,stadium.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
   }
   if(receipt){if(receipt.fingerprint!==hash)fail('REQUEST_ID_REUSED');return receipt.result;}
   context??=await readCommandSource(tx,id,checks);
   const beforeSource=context.source,beforeMatch=beforeSource.matches.find(m=>m.id===command.operation.matchId);
   validateScoreWrite(input,r,beforeSource,beforeMatch,actor);
   const {source,match}=await tournamentCommand(tx,id,actor,command.operation,r.config,context),s=r.config.stadiums.find(s=>s.id===(match.stadiumId||beforeMatch?.stadiumId)),names=new Map(source.entries.map(e=>[e.id,e.displayName]));
   let event;const title=stadiumTitle(s),destination=stadiumDestination(s);
   if(['call','open_match'].includes(command.operation.type))event={id:`call:${match.id}:${match.callSequence}`,text:`${names.get(match.a)} & ${names.get(match.b)}, please proceed to ${destination}.`};
   if(command.operation.type==='call_player')event={id:`call-player:${match.id}:${match.callSequence}`,text:`${names.get(command.operation.side==='a'?match.a:match.b)}, please proceed to ${destination}.`};
   if(command.operation.type==='arrival'&&beforeMatch?.status!=='in_progress'&&match.status==='in_progress')event={id:`start:${match.id}:${source.revision}`,text:`${title} — ${names.get(match.a)} VS ${names.get(match.b)} · 比赛进行中`};
   if(command.operation.type==='start')event={id:`start:${match.id}:${source.revision}`,text:`${title} — ${names.get(match.a)} VS ${names.get(match.b)} · 比赛进行中`};
   if(command.operation.type==='transfer')event={id:`transfer:${match.id}:${source.revision}`,text:`${names.get(match.a)} VS ${names.get(match.b)} — moved to ${destination}.`};
   if(['confirm_result','complete_match'].includes(command.operation.type))event={id:`result:${match.id}:${match.resultRevision}`,text:`${title} — ${names.get(match.scoreA>match.scoreB?match.a:match.b)} WINS ${Math.max(match.scoreA,match.scoreB)}–${Math.min(match.scoreA,match.scoreB)} (PREVIEW).`};
   if(event)await tx.query('INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,event.id,event.text]);
   if(['call','open_match','call_player','transfer'].includes(command.operation.type))await queueCallPush(tx,id,source,match,s,command.operation,context.bindings);
   const {rows:[updated]}=await tx.query(`UPDATE br_rooms SET revision=revision+1 WHERE id=$1
    RETURNING revision,EXISTS(SELECT 1 FROM br_room_outbox WHERE room_id=$1 AND NOT delivered) AS pending`,[id]);
   if(updated?.revision==null)fail('REVISION_CONFLICT');
   const out={ok:true};
   await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(out)]);
   flushRequired=updated.pending;
   if(input.fastScore===true&&fastOperations.has(command.operation.type)&&match.battle){
    acknowledgement={r,source,match,bindings:context.bindings,revision:String(updated.revision)};
   }
   return out;
  });
  // Chat failure does not roll back assignment, calling, start, or a confirmed result.
  if(flushRequired)await flushOutbox(id).catch(()=>{});
  // Build the optional projection only after commit. A replay uses the small
  // stored receipt, never stale capabilities or an old match revision.
  if(acknowledgement){
   try{
    const {r,source,match,bindings,revision}=acknowledgement;
    const view=bindings.length?applyPlayerBindings(source,bindings):source;
    const {scoringStaff,projectMatch}=matchProjection(r,view,actor,view.status==='live'&&view.controlReady!==false);
    if(scoringStaff)return {ok:true,scoreUpdate:{roomId:id,requestId:input.requestId,revision,...(input.scoreVersion?{acknowledgedVersion:input.scoreVersion}:{}),matchDetail:projectMatch(match,true)}};
   }catch{ /* Already committed. The client can re-read the full room. */ }
  }
  return result;
 }
 async function read(id,actor,input={}){
  if(!cleanId(id))fail('INVALID_ROOM');
  // Only polling transactions can retry. Each attempt re-resolves permissions
  // from the original actor against one consistent snapshot, without scoring locks.
  for(let retry=0;;retry++){
   try{return await repo.transaction(tx=>readSnapshot(tx,id,actor,input));}
   catch(error){if(retry>=2||!['40001','40P01'].includes(error.code))throw error;}
  }
 }
 async function readSnapshot(tx,id,actor,input){
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  const r=await room(tx,id,false),rawSource=await readRawSource(tx,id),bindings=await loadPlayerBindings(tx,id),source=bindings.length?applyPlayerBindings(rawSource,bindings):rawSource;
  checkAccess(r.config,actor,source);
  if(!r.config.chatOnly)r.config=await hydrateJudges(tx,r.config);
  actor=roomActor(actor,r.config);let m=await member(tx,id,actor);
  await observeVerifiedPlayers(tx,id,actor);
  if(actor?.id&&!m){
   const entries=actor.preview===true?source.entries.filter(e=>actor.playerIds?.includes(e.playerId)).map(e=>e.id):personalEntryIds(rawSource,actor,bindings);
   m={displayName:actor.displayName,synthetic:actor.preview===true,entryIds:entries,canChat:false,ageApproval:'unknown'};
   await tx.query('INSERT INTO br_members VALUES($1,$2,$3) ON CONFLICT(room_id,account_id) DO NOTHING',[id,actor.id,JSON.stringify(m)]);
  }else if(actor?.id&&actor.preview!==true&&m){
   const fresh=personalEntryIds(rawSource,actor,bindings);
   if(JSON.stringify(fresh)!==JSON.stringify(m.entryIds)){
    m.entryIds=fresh;
    await tx.query("UPDATE br_members SET profile=jsonb_set(profile,'{entryIds}',$1::jsonb) WHERE room_id=$2 AND account_id=$3",[JSON.stringify(fresh),id,actor.id]);
   }
  }
  const entryIds=m?.entryIds||[];
  const limit=60,before=String(input.before||'0'),after=String(input.after||'0');if(!/^\d{1,18}$/.test(before)||!/^\d{1,18}$/.test(after))fail('INVALID_CURSOR');
  const query=before!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id<$2 ORDER BY id DESC LIMIT $3':after!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id>$2 ORDER BY id ASC LIMIT $3':'SELECT id,record FROM br_messages WHERE room_id=$1 ORDER BY id DESC LIMIT $2';
  const args=before!=='0'||after!=='0'?[id,before!=='0'?before:after,limit]:[id,limit];
  let messages=(await tx.query(query,args)).rows;
  // Default query has two parameters rather than cursor query's three.
  if(before!=='0'||after==='0')messages.reverse();
  const online=Number((await tx.query("SELECT count(*)::int AS n FROM br_presence WHERE room_id=$1 AND seen_at>now()-interval '75 seconds'",[id])).rows[0].n);
  const ready=source.status==='live'&&source.controlReady!==false&&!(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1",[id])).rows.length;
  const {scoringStaff,privileged,playStadium,playBlockedReason,matchGroup,projectMatch}=matchProjection(r,source,actor,ready);
  const groups=[...new Set(source.matches.map(matchGroup))],selectedGroup=groups.includes(String(input.competitionGroup))?String(input.competitionGroup):source.phase?.startsWith('final')&&groups.includes('final')?'final':groups[0]||'A';
  const competitionOffset=Number(input.competitionOffset||0);if(!Number.isSafeInteger(competitionOffset)||competitionOffset<0)fail('INVALID_CURSOR');
  const groupMatches=source.matches.filter(match=>matchGroup(match)===selectedGroup);
  const out={id,title:source.title,live:ready,archived:r.config.archived===true,phase:source.phase||source.status,round:source.round,rounds:source.rounds,online,onlineMetric:'active room identities in last 75 seconds',revision:String(r.revision),sourceRevision:source.revision,
   stadiums:projectStadiums(r.config,source,entryIds),myCalls:personalCall(r.config,source,entryIds),messages:messages.map(x=>publicMessage({id:x.id,...x.record})),emotes:OFFICIAL_EMOTES,
   viewer:actor?{displayName:actor.displayName,role:actor.role,accountId:actor.id,entryIds:[...entryIds],canChat:!!m?.canChat&&['adult_verified','guardian_approved'].includes(m.ageApproval)&&!(Date.parse(m.mutedUntil||0)>Date.now())&&m.bannedUntil!=='permanent'&&!(Date.parse(m.bannedUntil||0)>Date.now()),staff:judgeStaff(actor)&&['owner','admin','mc','judge','head_judge'].includes(actor.role)}:null};
  out.competition={groups,selectedGroup,phase:source.phase||source.status,format:source.format||'swiss',swissRounds:source.rounds,matches:groupMatches.slice(competitionOffset,competitionOffset+256).map(match=>projectMatch(match)),totalMatches:groupMatches.length,offset:competitionOffset,hasMore:competitionOffset+256<groupMatches.length};
  // Warm the other tabs only for small, complete snapshots. Keep the same
  // per-viewer capabilities and omit event history just like the active tab.
  if(input.includeGroups===true&&competitionOffset===0&&groups.length>1&&source.matches.length<=128){
   const others=new Map(groups.filter(group=>group!==selectedGroup).map(group=>[group,[]]));
   for(const match of source.matches){
    const rows=others.get(matchGroup(match));
    if(rows)rows.push(projectMatch(match,false));
   }
   out.competition.otherGroups=Array.from(others,([group,matches])=>({group,matches}));
  }
  if(input.detailMatchId!=null){if(typeof input.detailMatchId!=='string'||input.detailMatchId.length>200)fail('INVALID_MATCH_ID');const match=source.matches.find(match=>match.id===input.detailMatchId);out.matchDetail=match?projectMatch(match,true):null;}
  out.judgeClaim=null; // Assignments are made before play by Owner/Admin.
  out.removedMessageIds=(await tx.query("SELECT id FROM br_messages WHERE room_id=$1 AND record->>'deleted'='true' ORDER BY id DESC LIMIT 200",[id])).rows.map(r=>String(r.id));
  const matchOffset=Number(input.matchOffset||0),memberOffset=Number(input.memberOffset||0);if(!Number.isSafeInteger(matchOffset)||matchOffset<0||!Number.isSafeInteger(memberOffset)||memberOffset<0)fail('INVALID_CURSOR');
  if(judgeStaff(actor)&&['owner','admin','mc','judge','head_judge'].includes(actor.role)){const pending=source.matches.filter(m=>m.a&&m.b&&!['complete','cancelled','bye'].includes(m.status)&&(actor.role!=='judge'||!m.stadiumId||r.config.stadiums.some(s=>s.id===m.stadiumId&&[s.assignedJudge,s.backupJudge].includes(actor.id))));out.control={ready,playStadium:scoringStaff?playStadium:null,playBlockedReason,permissions:{canArrange:['owner','admin','mc','head_judge'].includes(actor.role),canScoreAll:['owner','admin','head_judge'].includes(actor.role),canChooseStadium:!!privileged},config:actor.role==='judge'?{...r.config,stadiums:r.config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor.id))}:r.config,matchOffset,totalPending:pending.length,matches:pending.slice(matchOffset,matchOffset+50).map(m=>({...projectMatch(m,true),a:source.entries.find(e=>e.id===m.a)?.displayName,b:source.entries.find(e=>e.id===m.b)?.displayName})),memberOffset,members:actor.role==='admin'||actor.role==='owner'?(await tx.query('SELECT account_id,profile FROM br_members WHERE room_id=$1 ORDER BY account_id LIMIT 50 OFFSET $2',[id,memberOffset])).rows:[]};}
  if(out.control){const privateBindings=await listPlayerBindings(tx,id,rawSource,actor,r.config,bindings);if(privateBindings)out.control.playerBindings=privateBindings;}
  if(source.queuex){
   out.queuex=publicQueueX(source.queuex,r.config);
   if(out.control){
    out.control.permissions={canArrange:false,canScoreAll:false,canChooseStadium:false};
    out.control.config={...out.control.config};
    delete out.control.config.queuexChanges;
   }
  }
  return out;
 }
 async function mutate(id,actor,input){if(input.command?.type==='source')return control(id,actor,input);if(!cleanId(id)||!actor?.id)fail('AUTH_REQUIRED');return repo.transaction(async tx=>{
  const r=await room(tx,id);if(actor.preview===true&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');const command=input.command||{},source=await readSource(tx,id);
  checkAccess(r.config,actor,source,command);
  if(!r.config.chatOnly)r.config=await hydrateJudges(tx,r.config);
  actor=roomActor(actor,r.config);const config=r.config,m=await member(tx,id,actor),now=Date.now();
  if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
  const hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
  // Recheck current permissions before replaying a receipt.
  if(command.type==='send')requireChat(actor,m,now);else if(command.type==='report'){if(!actor.emailVerified)fail('VERIFIED_ACCOUNT_REQUIRED');}else staff(actor,command.type==='player_binding'?['owner','admin','head_judge']:command.type==='source'?['owner','admin','mc','judge','head_judge']:['owner','admin','mc']);
  if(command.type==='player_binding'&&!canManagePlayerBindings(actor))fail('PLAYER_BINDING_STAFF_REQUIRED');
  const previous=(await tx.query('SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.requestId])).rows[0];
  if(previous){if(previous.fingerprint!==hash)fail('REQUEST_ID_REUSED');return previous.result;}
  if(command.type==='send'){
   if(config.archived)fail('ROOM_ARCHIVED');const data=validateMessage(command),last=(await tx.query('SELECT record,created_at FROM br_messages WHERE room_id=$1 AND author_id=$2 ORDER BY id DESC LIMIT 1',[id,actor.id])).rows[0];
   if(last){if(now-Date.parse(last.created_at)<Math.max(1,config.slowModeSeconds)*1000)fail('SLOW_MODE');if(now-Date.parse(last.created_at)<60000&&last.record.text===data.text&&last.record.emoteId===data.emoteId)fail('DUPLICATE_MESSAGE');}
   let replyTo=null;if(command.replyTo){if(!/^\d{1,18}$/.test(command.replyTo))fail('INVALID_REPLY');if(!(await tx.query('SELECT id FROM br_messages WHERE room_id=$1 AND id=$2',[id,command.replyTo])).rows.length)fail('REPLY_NOT_FOUND');replyTo=command.replyTo;}
   const record={...data,displayName:m.displayName,badges:m.staffBadge?[m.staffBadge]:[],createdAt:new Date().toISOString(),replyTo,obsApproved:data.kind==='emote'&&OFFICIAL_EMOTES.find(e=>e.id===data.emoteId)?.obsSafe===true};
   await tx.query('INSERT INTO br_messages(room_id,author_id,client_id,record) VALUES($1,$2,$3,$4)',[id,actor.id,input.requestId,JSON.stringify(record)]);
  }else if(command.type==='report'){
   if(!/^\d{1,18}$/.test(String(command.messageId)))fail('INVALID_MESSAGE');
   if(!(await tx.query('SELECT id FROM br_messages WHERE room_id=$1 AND id=$2',[id,command.messageId])).rows.length)fail('MESSAGE_NOT_FOUND');
   await tx.query('INSERT INTO br_reports VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING',[id,actor.id,command.messageId]);
  }else{
   if(input.expected!==String(r.revision))fail('REVISION_CONFLICT');
   if(command.type==='player_binding'){if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');await bindPlayerEntries(tx,id,await readRawSource(tx,id),actor,config,command);}
   else if(['quantity','stadium_update','stadium_remove'].includes(command.type)){staff(actor,['owner','admin']);r.config=configureStadiums(config,command,source,config.judges);}
   else if(command.type==='judge_roster'){
    staff(actor,['owner','admin']);
    if(command.action==='bind_account'){
     if(!/^[0-9a-f-]{36}$/i.test(command.accountId||''))fail('INVALID_ACCOUNT_ID');
     const profile=await member(tx,id,{id:command.accountId});if(!profile?.displayName)fail('ACCOUNT_MUST_LOGIN_FIRST');
     if(config.judges.some(j=>j.id===command.accountId))fail('JUDGE_ALREADY_EXISTS');
     config.judges.push({id:command.accountId,displayName:profile.displayName,active:true});await tx.query('INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile',[command.accountId,JSON.stringify({displayName:profile.displayName,active:true,headJudge:false,synthetic:actor.preview===true})]);
    }else{
    if(command.action==='add'&&actor.preview!==true)fail('JUDGE_DIRECTORY_NOT_CONFIGURED');
    if(!/^demo-judge-[1-9]\d*$/.test(command.judgeId||'')&&!/^[0-9a-f-]{36}$/i.test(command.judgeId||''))fail('INVALID_JUDGE_ID');
    if(command.action==='add'&&!/^demo-judge-[1-9]\d*$/.test(command.judgeId||''))fail('INVALID_PREVIEW_JUDGE');
    const judge=config.judges.find(j=>j.id===command.judgeId);
    if(command.action==='add'){if(judge)fail('JUDGE_ALREADY_EXISTS');config.judges.push({id:command.judgeId,displayName:'DEMO JUDGE '+command.judgeId.split('-').at(-1),active:true});}
    else if(command.action==='activate'||command.action==='deactivate'){
     if(!judge)fail('JUDGE_NOT_IN_ROSTER');
     if(command.action==='deactivate'&&source.matches.some(m=>m.status==='in_progress'&&config.stadiums.some(s=>s.id===m.stadiumId&&s.assignedJudge===judge.id)))fail('JUDGE_HANDOVER_REQUIRED');judge.active=command.action==='activate';
    }else fail('INVALID_JUDGE_ACTION');
    }
   }
   else if(command.type==='moderate'){
    if(!['delete','approve_obs','feature','reject_obs'].includes(command.action))fail('INVALID_MODERATION');const target=(await tx.query('SELECT record FROM br_messages WHERE room_id=$1 AND id=$2',[id,String(command.messageId)])).rows[0];if(!target)fail('MESSAGE_NOT_FOUND');
    if(command.action==='delete'){target.record.deleted=true;target.record.obsApproved=false;target.record.featured=false;}else if(command.action==='reject_obs'){target.record.obsApproved=false;target.record.featured=false;}else{target.record.obsApproved=true;target.record.featured=command.action==='feature';}
    await tx.query('UPDATE br_messages SET record=$1 WHERE room_id=$2 AND id=$3',[JSON.stringify(target.record),id,String(command.messageId)]);
   }else if(command.type==='member'){
    staff(actor,['owner','admin']);const target=(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2 FOR UPDATE',[id,command.accountId])).rows[0];if(!target)fail('MEMBER_NOT_FOUND');
    if(command.action==='approve_chat'){if(!['adult_verified','guardian_approved'].includes(command.ageApproval)||command.confirmed!==true)fail('AGE_APPROVAL_CONFIRMATION_REQUIRED');target.profile.canChat=true;target.profile.ageApproval=command.ageApproval;target.profile.approvedBy=actor.id;target.profile.approvedAt=new Date().toISOString();}
    else if(command.action==='mute')target.profile.mutedUntil=new Date(now+10*60000).toISOString();else if(command.action==='ban')target.profile.bannedUntil=command.permanent?'permanent':new Date(now+60*60000).toISOString();else if(command.action==='unmute'){target.profile.mutedUntil=null;target.profile.bannedUntil=null;}else fail('INVALID_MEMBER_ACTION');
    await tx.query('UPDATE br_members SET profile=$1 WHERE room_id=$2 AND account_id=$3',[JSON.stringify(target.profile),id,command.accountId]);
   }else if(command.type==='settings'){
    staff(actor,['owner','admin']);if(command.slowModeSeconds!==undefined){if(!Number.isInteger(command.slowModeSeconds)||command.slowModeSeconds<1||command.slowModeSeconds>300)fail('INVALID_SLOW_MODE');config.slowModeSeconds=command.slowModeSeconds;}
    for(const key of ['archived','overlayEnabled','overlayPaused'])if(command[key]!==undefined){if(typeof command[key]!=='boolean')fail('INVALID_BOOLEAN');config[key]=command[key];}
   }else fail('INVALID_COMMAND');
   await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(r.config),id]);
   await tx.query('INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)',[id,actor.id,command.type,command.messageId?String(command.messageId):command.stadiumId||null]);
  }
  const result={ok:true};await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(result)]);return result;
 });}
 async function heartbeat(id,actor,sessionId){if(!cleanId(id)||!/^[0-9a-f-]{36}$/i.test(sessionId||''))fail('INVALID_SESSION');return repo.transaction(async tx=>{const r=await room(tx,id,false);checkAccess(r.config,actor);const identity=actor?.id?'account:'+actor.id:'guest:'+sessionId;await tx.query('INSERT INTO br_presence VALUES($1,$2,now()) ON CONFLICT(room_id,identity) DO UPDATE SET seen_at=now()',[id,identity]);await tx.query("DELETE FROM br_presence WHERE room_id=$1 AND seen_at<now()-interval '75 seconds'",[id]);return{ok:true};});}
 return{read,mutate,heartbeat,control,flushOutbox};
}
