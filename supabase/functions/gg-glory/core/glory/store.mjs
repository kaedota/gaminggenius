
import {planGroup,planGroups,moveGroupPosition,groupLabels} from './group-plan.mjs';
import {editOrganizerPlan} from './organizer-plan.mjs';
import {judgeDirectory} from './judges.mjs';
import {isQueueX,queuexSnapshot} from '../queuex-room.mjs';
import {newTournamentRoom} from '../server/room-config.mjs';
import {createHash} from 'node:crypto';
import {draftSettings} from './settings.mjs';
import {tieCases,recordTieOrder} from './manual-ties.mjs';
import {updateProjection,assertSourceSettings} from './api-groups-engine.mjs';
import {applyBattleCommand,publicBattle} from '../battle-scoring.mjs';
import {resolveOpenStadium,requireBattleJudge} from '../server/stadium-control.mjs';
import {applyPlayerBindings,loadPlayerBindings} from '../server/player-bindings.mjs';
const fail=c=>{throw Error(c);};
export const gloryDDL=`CREATE TABLE IF NOT EXISTS br_judge_directory(account_id text PRIMARY KEY,profile jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_events(id text PRIMARY KEY,state jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_id text NOT NULL,actor_id text NOT NULL,command jsonb NOT NULL,before_state jsonb NOT NULL,created_at timestamptz DEFAULT now()); CREATE TABLE IF NOT EXISTS glory_sync_ops(event_id text NOT NULL,request_id text NOT NULL,actor_id text NOT NULL,fingerprint text NOT NULL,stage text NOT NULL,result jsonb,PRIMARY KEY(event_id,request_id));`;
export async function gloryState(tx,id){return(await tx.query('SELECT state FROM glory_events WHERE id=$1',[id])).rows[0]?.state;}
export function matches(t){return t.remote?.matches||[];}
export function tournamentControlReady(t){
 if(isQueueX(t)||t.status!=='live')return false;
 if(t.apiGroups?.mode!=='challonge-api-groups')return true;
 return ['live','final_live'].includes(t.apiGroups.status)&&!t.apiGroups.dirty&&!t.apiGroups.pendingSources?.length;
}
export function snapshot(t){if(isQueueX(t))return queuexSnapshot(t);const remote=t.remote;return{id:t.id,title:remote?.title||t.title,status:t.status,phase:t.apiGroups?.status||t.stage,controlReady:tournamentControlReady(t),round:Math.max(0,...matches(t).filter(m=>m.stage==='swiss').map(m=>m.round)),rounds:t.swissRounds,revision:t.revision||1,entries:t.entries.map(e=>({id:e.id,playerId:e.playerId,displayName:e.name+(e.slot?' · '+e.slot:'')})),matches:matches(t).map(m=>{
 const live=t.liveMatches?.[m.id],battle=t.battleHistory?.[m.id]||live?.battle||m.battle;
 const held=m.status==='complete'&&live?.stadiumId&&battle&&battle.syncState!=='verified'&&!battle.completedAt;
 return{...m,...(live||{}),target:m.stage==='elimination'?(t.finalTargetScore||4):(t.targetScore||4),battle,status:held?live.status||'in_progress':['complete','bye'].includes(m.status)?'complete':live?.status||m.status,...(held?{resultReviewPending:true,scoreA:null,scoreB:null,winner:null}:{})};
 })};}
export async function save(tx,t,actor,command,before){t.revision=(t.revision||0)+1;await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(t),t.id]);await tx.query('INSERT INTO glory_audit(event_id,actor_id,command,before_state) VALUES($1,$2,$3,$4)',[t.id,actor.id,JSON.stringify(command),JSON.stringify(before)]);}
export function applyRemote(t,remote){const history=new Map((t.remote?.matches||[]).map(m=>[m.id,m]));for(const m of remote.matches){const old=history.get(m.id);if(m.groupId==null&&old?.stage==='swiss'&&old.a===m.a&&old.b===m.b&&old.round===m.round)m.stage='swiss';}const prior=new Map(t.entries.map(e=>[e.id,e]));const previous=t.remote?.standings;if(remote.standings?.available===false&&t.remote?.slug===remote.slug&&previous?.available&&previous.rows.every(row=>remote.entries.some(e=>e.id===row.participantId))){remote.standings={...previous,stale:true,error:remote.standings.error};}t.remote=remote;t.title=remote.title;t.format=remote.format;t.entries=remote.entries.map(e=>({id:e.id,name:e.displayName,playerId:(prior.get(e.id)||prior.get(e.externalId))?.playerId||null,slot:'',checkedIn:true,group:e.groupId==null?'':String(e.groupId),withdrawn:false}));t.status=['complete'].includes(remote.state)?'ended':['pending','checking_in','checked_in'].includes(remote.state)?'draft':'live';t.stage=remote.state==='group_stages_underway'?'swiss':remote.format==='swiss'?'swiss':'elimination';t.rounds=[...new Set(remote.matches.map(m=>m.stage+':'+m.round))].map(key=>{const [stage,num]=key.split(':');return{stage,number:Number(num),matches:remote.matches.filter(m=>m.stage===stage&&m.round===Number(num))};});t.sourceSlug=remote.slug;return t;}
// Local score writes already own the room lock. Archive the database's
// prior JSONB in the same statement instead of uploading a second tournament.
async function saveLocalBattle(tx,t,actor,op){
 t.revision=(t.revision||0)+1;
 const change=await tx.query(`WITH audited AS (
   INSERT INTO glory_audit(event_id,actor_id,command,before_state)
   SELECT id,$2,$3,state FROM glory_events WHERE id=$1 RETURNING event_id
 )
 UPDATE glory_events e SET state=$4 FROM audited WHERE e.id=audited.event_id RETURNING e.id`,
 [t.id,actor.id,JSON.stringify(op),JSON.stringify(t)]);
 if(change.rows.length!==1)fail('EVENT_NOT_FOUND');
}
export async function gloryTournamentCommand(tx,id,actor,op,config,context){
 const before=context?.before??await gloryState(tx,id);if(!before)fail('SOURCE_NOT_CONFIGURED');if(!tournamentControlReady(before))fail('TOURNAMENT_NOT_LIVE');
 // Only the locked room service supplies this context. Other callers still
 // query the journal directly. Never derive this guard from the operation.
 const syncBusy=context?.syncBusy??(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length;
 if(syncBusy)fail('CHALLONGE_SYNC_BUSY');
 const t=structuredClone(before);t.liveMatches||={};const m=matches(t).find(m=>m.id===op.matchId),admin=['admin','owner','head_judge'].includes(actor.role);
 if(!m?.a||!m.b||m.status!=='pending')fail('MATCH_UNAVAILABLE');
 if(m.stage==='swiss'&&Number(m.round)>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 if(t.apiGroups?.mode==='challonge-api-groups'&&m.stage!==(t.apiGroups.status==='final_live'||t.format==='elimination'?'elimination':'swiss'))fail('MATCH_UNAVAILABLE');
 const current=t.liveMatches[m.id],stadium=config.stadiums.find(s=>s.id===(op.stadiumId||current?.stadiumId)),identitySource=context?.source??applyPlayerBindings(snapshot(t),await loadPlayerBindings(tx,id));
 if(op.type==='assign'){
  if(!admin&&actor.role!=='mc')fail('MC_REQUIRED');if(!stadium?.active||!stadium.available)fail('STADIUM_UNAVAILABLE');
  if(current?.stadiumId||Object.entries(t.liveMatches).some(([key,v])=>key!==m.id&&v.stadiumId===stadium.id&&matches(t).some(x=>x.id===key&&x.status==='pending')))fail('STADIUM_BUSY');
  const identities=[m.a,m.b].map(id=>identitySource.entries.find(e=>e.id===id)?.playerId).filter(Boolean);
  if(identities.length===2&&identities[0]===identities[1])fail('SELF_SLOT_RULING_REQUIRED');
  if(matches(t).some(x=>x.id!==m.id&&x.status==='pending'&&t.liveMatches[x.id]?.stadiumId&&[x.a,x.b].some(id=>identities.includes(identitySource.entries.find(e=>e.id===id)?.playerId))))fail('PLAYER_BUSY');
  t.liveMatches[m.id]={stadiumId:stadium.id,status:'assigned',callSequence:0};
 }else if(['open_match','arrival','call_player','finish','void_finish','swap_sides','administrative_result','void_administrative_result','complete_match'].includes(op.type)){
  const projected=identitySource,view=projected.matches.find(x=>x.id===m.id),target=view.target;
  const own=op.type==='open_match'?resolveOpenStadium(projected,config,actor,view,op.stadiumId):requireBattleJudge(config,actor,current?.stadiumId);
  const live=current?{...current,battle:current.battle||t.battleHistory?.[m.id]}:undefined;
  const result=applyBattleCommand(m,live,op,{actorId:actor.id,stadiumId:own.id,target,canAdjudicate:admin});
  if(op.type==='complete_match')fail('CHALLONGE_SYNC_REQUIRED');
  t.liveMatches[m.id]=result.live;t.battleHistory||={};t.battleHistory[m.id]=structuredClone(result.live.battle);
 }else{
  if(!current?.stadiumId)fail('ASSIGN_REQUIRED');const own=config.stadiums.find(s=>s.id===current.stadiumId);if(!own?.active||!own.available)fail('STADIUM_UNAVAILABLE');
  if(actor.role==='judge'&&![own?.assignedJudge,own?.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
  if(op.type==='call'){
   if(!admin&&!['mc','judge'].includes(actor.role))fail('STAFF_REQUIRED');if(!['assigned','called'].includes(current.status))fail('MATCH_NOT_WAITING');if(current.lastCalledAt&&Date.now()-Date.parse(current.lastCalledAt)<15000)fail('RECALL_COOLDOWN');Object.assign(current,{status:'called',callSequence:(current.callSequence||0)+1,lastCalledAt:new Date().toISOString()});
  }else if(op.type==='start'){
   if(current.battle||t.battleHistory?.[m.id])fail('INDIVIDUAL_ARRIVALS_REQUIRED');
   if(!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');if(current.status!=='called'||op.arrivalConfirmed!==true)fail('ARRIVAL_CONFIRMATION_REQUIRED');current.status='in_progress';
  }else if(op.type==='confirm_result'){if(current.battle||t.battleHistory?.[m.id])fail('DERIVED_BATTLE_SCORE_REQUIRED');fail('CHALLONGE_SYNC_REQUIRED');}
  else if(op.type==='transfer'){
   if(!admin||op.confirmed!==true||typeof op.reason!=='string'||!op.reason.trim())fail('AUTHORIZED_TRANSFER_REQUIRED');if(!stadium?.active||!stadium.available||stadium.id===current.stadiumId||Object.entries(t.liveMatches).some(([key,v])=>key!==m.id&&v.stadiumId===stadium.id&&matches(t).some(x=>x.id===key&&x.status==='pending')))fail('TRANSFER_TARGET_UNAVAILABLE');current.stadiumId=stadium.id;
  }else fail('INVALID_SOURCE_COMMAND');
 }
 await saveLocalBattle(tx,t,actor,op);const source=snapshot(t);return{source,match:source.matches.find(x=>x.id===m.id)};
}
export function gloryService(repo,{sync=null}={}){return async(action,id,actor,input)=>{
 if(['directory','directory_update','claim'].includes(action))return judgeDirectory(repo)(action,id,actor,input);
 if(!actor?.id||!['owner','admin'].includes(actor.role)||actor.aal!=='aal2')fail('STAFF_MFA_REQUIRED');
 if(['sync','remote','configure','connection','native_auth','restore'].includes(action)){
  if(!sync)fail('CHALLONGE_NOT_CONFIGURED');
  if(id&&action!=='connection'){
   const chat=await repo.transaction(async tx=>(await tx.query("SELECT 1 FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1 AND (r.config->>'chatOnly'='true' OR e.state->>'engine'='queuex-chat' OR e.state->>'stage'='queuex' OR e.state->'queuex' IS NOT NULL)",[id])).rows.length);
   if(chat)fail('QUEUEX_COMMAND_NOT_ALLOWED');
  }
  return sync(action,id,actor,input);}
 return repo.transaction(async tx=>{
  
  if(action==='list')return{events:(await tx.query("SELECT id,state FROM glory_events WHERE state->>'engine' IS DISTINCT FROM 'queuex-chat' ORDER BY id")).rows.map(x=>({id:x.id,title:x.state.title,status:x.state.status,entries:x.state.entries.length}))};
  if(!/^[0-9a-f-]{36}$/i.test(id||''))fail('INVALID_EVENT_ID');
  if(action==='read'){
   const r=(await tx.query('SELECT e.state,r.revision FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1',[id])).rows[0];
   const before=r?.state;if(!before||isQueueX(before))fail('EVENT_NOT_FOUND');return{manualTies:before.tieBreaks&&before.status!=='draft'?tieCases(before):[],matchBattles:Object.fromEntries(snapshot(before).matches.filter(m=>m.battle).map(m=>[m.id,publicBattle({battle:m.battle,status:m.status},{target:m.target||4,match:m})])),state:before,revision:String(r.revision),standings:before.remote?.entries.map(e=>({id:e.id,rank:e.rank,group:e.groupId,...e.statistics}))||[],results:before.remote?.entries.filter(e=>e.rank).map(e=>({id:e.id,rank:e.rank}))||[],groups:[...new Set(before.entries.map(e=>e.group).filter(Boolean))]};}
  const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],before=await gloryState(tx,id);
  if(isQueueX(before)||r?.config?.chatOnly)fail('QUEUEX_COMMAND_NOT_ALLOWED');
  if(actor.preview===true&&r&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');
  if(action!=='command')fail('INVALID_ACTION');if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');const c=input.command,hash=createHash('sha256').update(JSON.stringify(c)).digest('hex');
  const old=(await tx.query('SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.requestId])).rows[0];if(old){if(old.fingerprint!==hash)fail('REQUEST_ID_REUSED');return old.result;}
  if(c?.type==='create'){
   if(before)fail('EVENT_ALREADY_EXISTS');const settings=draftSettings(c.config);if(!Number.isInteger(c.stadiumQuantity)||c.stadiumQuantity<1||c.stadiumQuantity>256)fail('INVALID_STADIUM_QUANTITY');
   const t={...settings,id,status:'draft',stage:'registration',entries:[],rounds:[],warnings:[],seedOrder:[],placementRounds:[],liveMatches:{},engine:'challonge-v2.1'};const cfg=newTournamentRoom(c.stadiumQuantity);cfg.judges=[];cfg.previewOnly=actor.preview===true;
   await tx.query('INSERT INTO glory_events VALUES($1,$2)',[id,JSON.stringify(t)]);await tx.query('INSERT INTO br_rooms(id,config) VALUES($1,$2)',[id,JSON.stringify(cfg)]);
  }else if(c?.type==='manual_tie'){
   if(!before||!r?.config?.enabled)fail('EVENT_NOT_FOUND');
   if(actor.preview||actor.emailVerified!==true)fail('REAL_GG_STAFF_MFA_REQUIRED');
   if(String(r.revision)!==String(input.expected))fail('REVISION_CONFLICT');
   if(before.status!=='live'||before.apiGroups?.status!=='live'||!before.tieBreaks||before.apiGroups.finalSource||before.apiGroups.dirty)fail('API_MANUAL_TIE_NOT_ENABLED');
   if(before.apiGroups.pendingSources?.length||(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');
   const t=structuredClone(before);
   for(const source of t.apiGroups.sources)assertSourceSettings(source,t);
   recordTieOrder(t,c,actor.id);
   updateProjection(t);
   await save(tx,t,actor,{type:c.type,key:c.key,order:c.order},before);
   await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  }else{
   if(!before)fail('EVENT_NOT_FOUND');if(String(r.revision)!==String(input.expected))fail('REVISION_CONFLICT');if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');if(before.sourceSlug&&c.type!=='organizer_plan')fail('CHALLONGE_IS_AUTHORITATIVE');if(before.status!=='draft')fail('DRAFT_REQUIRED');let t=structuredClone(before);
   if(c.type==='organizer_plan'){
    if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');
    editOrganizerPlan(t,c.command);
   }
   else if(c.type==='edit'){const settings=draftSettings(c.config);if(t.entries.some(e=>e.group&&!groupLabels(settings.groupCount).includes(e.group)))fail('GROUP_STILL_HAS_ENTRIES');t={...t,...settings};if(t.format==='elimination')delete t.tieBreaks;}
   else if(c.type==='add'){
    if(!Array.isArray(c.entries)||!c.entries.length||t.entries.length+c.entries.length>4096)fail('INVALID_ROSTER');
    for(const e of c.entries){if(!/^[a-f0-9-]{36}$/i.test(e.id)||t.entries.some(x=>x.id===e.id)||typeof e.name!=='string'||!e.name.trim()||e.name.length>80||String(e.playerId||'').length>100||String(e.slot||'').length>40||e.group&& !/^(?:[A-Z]|G\d+)$/.test(e.group))fail('INVALID_ENTRY');t.entries.push({id:e.id,name:e.name.trim(),playerId:e.playerId||null,slot:e.slot||'',group:e.group||'',checkedIn:false,withdrawn:false});}
   }else if(c.type==='group')planGroup(t,c);else if(c.type==='group_batch')planGroups(t,c);else if(c.type==='group_position')moveGroupPosition(t,c);else if(c.type==='checkin_all'){for(const e of t.entries)e.checkedIn=true;}
   else if(c.type==='checkin'){const e=t.entries.find(e=>e.id===c.id);if(!e)fail('ENTRY_NOT_FOUND');e.checkedIn=c.value===true;}
   else if(c.type==='seeds'){if(!Array.isArray(c.ids)||new Set(c.ids).size!==t.entries.length||c.ids.length!==t.entries.length||c.ids.some(id=>!t.entries.some(e=>e.id===id)))fail('INVALID_SEED');t.seedOrder=c.ids;}
   else fail('USE_CHALLONGE_CONTROL');
   if(t.apiGroups?.mode==='challonge-api-groups'){t.apiGroups.dirty=true;delete t.apiGroups.previewFingerprint;}
   await save(tx,t,actor,c,before);await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  }
  const result={ok:true,id};await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(result)]);return result;
 });
};}
