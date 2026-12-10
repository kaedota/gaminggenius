import {createHash} from 'node:crypto';
import {makeChallonge,sourceSlug,sourceFingerprint} from './challonge.mjs';
import {providerSettings} from './settings.mjs';
import {nativePlanPayload} from './organizer-plan.mjs';
import {restorePending} from './restore.mjs';
import {gloryState,applyRemote,save,matches} from './store.mjs';
const fail=c=>{throw Error(c);};
export function makeSynchronizer(repo,{key='',allowed=[],providerFactory=options=>makeChallonge(options),nativeOrganizerFactory=null,nativeAuth=null}={}){
 let provider=providerFactory({key,allowed});const inFlight=new Set();
 function realStaff(actor){if(!actor?.id||actor.preview===true||actor.emailVerified!==true||actor.aal!=='aal2')fail('REAL_GG_STAFF_MFA_REQUIRED');}
 async function inspect(id,actor,input,{judge=false}={}){return repo.transaction(async tx=>{
  const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],t=await gloryState(tx,id);if(!r?.config.enabled||!t)fail('EVENT_NOT_FOUND');
  const directory=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows[0]?.profile;const admin=['owner','admin'].includes(actor.role)||directory?.active&&!directory.synthetic&&directory.headJudge,assigned=directory?.active===true&&!directory.synthetic;if(!admin&&!(judge&&assigned))fail('JUDGE_NOT_ASSIGNED');
  if(input.expected!=null&&String(input.expected)!==String(r.revision))fail('REVISION_CONFLICT');
  if(!admin){const live=t.liveMatches?.[input.matchId],s=r.config.stadiums.find(s=>s.id===live?.stadiumId);if(!s||![s.assignedJudge,s.backupJudge].includes(actor.id)||live.status!=='in_progress')fail('JUDGE_NOT_ASSIGNED');}
  return t;
 });}
 async function commit(id,actor,remote,command){return repo.transaction(async tx=>{const room=(await tx.query('SELECT config FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];room.config.previewOnly=false;await tx.query('UPDATE br_rooms SET config=$1 WHERE id=$2',[JSON.stringify(room.config),id]);const before=await gloryState(tx,id),t=applyRemote(structuredClone(before),remote);await save(tx,t,actor,command,before);await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);return t;});}
 return async function sync(action,id,actor,input={}){
  realStaff(actor);
  if(action==='native_auth'){
   if(!['owner','admin'].includes(actor.role))fail('OWNER_REQUIRED');if(!nativeAuth)fail('NATIVE_OWNER_CONNECTION_REQUIRED');
   if(inFlight.size)fail('NATIVE_BRIDGE_BUSY');return nativeAuth(actor,input);
  }
  if(action==='connection')return{configured:provider.configured,engine:'Challonge v2.1',testOnly:true,nativeOrganizerAvailable:!!nativeOrganizerFactory};
  if(action==='restore')return restorePending(repo,provider,actor,input);
  if(action==='configure'){if(inFlight.size)fail('CHALLONGE_SYNC_BUSY');
   if(!['owner','admin'].includes(actor.role))fail('OWNER_REQUIRED');if(typeof input.key!=='string'||input.key.length<16||input.key.length>4096||/[\r\n]/.test(input.key))fail('INVALID_API_KEY');
   // Key only in server memory. Never saved to DB, logs, responses or browser storage.
   provider=providerFactory({key:input.key.trim(),allowed});return{configured:provider.configured,message:'密钥仅保存在本次独立服务器内存，服务器结束后清除。'};
  }
  if(!/^[0-9a-f-]{36}$/i.test(id||''))fail('INVALID_EVENT_ID');
  if(!provider.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  const op=action==='sync'?'bind':input.operation||'refresh',judge=op==='score';
  const t=await inspect(id,actor,{...input,expected:null},{judge});
  if(inFlight.has(id))fail('CHALLONGE_SYNC_BUSY');inFlight.add(id);let attempted=false,ticket=null;
  try{
   if(op==='refresh'||op==='bind'){
    const slug=op==='bind'?sourceSlug(input.slug):t.sourceSlug;if(!slug)fail('CHALLONGE_NOT_BOUND');
    if(t.sourceSlug&&slug!==t.sourceSlug)fail('CHALLONGE_ALREADY_BOUND');if(!t.sourceSlug&&t.entries.length)fail('BIND_REQUIRES_EMPTY_DRAFT');
    const remote=await provider.read(slug);await commit(id,actor,remote,{type:'source_refresh',slug});return{ok:true,id,message:'已从 Challonge 读取；配对、晋级及最终名次以原引擎为准。'};
   }
   if(op==='native_review'){
    if(input.confirmed!==true)fail('NATIVE_REVIEW_CONFIRM_REQUIRED');if(!t.sourceSlug||!nativeOrganizerFactory)fail('NATIVE_OWNER_CONNECTION_REQUIRED');
    const assertPending=async slug=>{const fresh=await provider.read(slug);if(fresh.state!=='pending'||fresh.matches.some(m=>m.status==='complete'))fail('NATIVE_DRAFT_ONLY');};
    await assertPending(t.sourceSlug);
    const bridge=await nativeOrganizerFactory({actor,slug:t.sourceSlug,assertPending,onWriteAttempt:()=>fail('NATIVE_REVIEW_MUST_NOT_WRITE')});
    const observed=await bridge.inspect(t.sourceSlug),fresh=await provider.read(t.sourceSlug);
    if(fresh.state!=='pending'||fresh.matches.some(m=>m.status==='complete'))fail('NATIVE_DRAFT_ONLY');
    const intendedIDs=new Set(t.remote.entries.map(e=>e.id));
    if(fresh.entries.length!==intendedIDs.size||fresh.entries.some(e=>!intendedIDs.has(e.id))||observed.groups.some(g=>g.entries.some(e=>!intendedIDs.has(e.id))))fail('NATIVE_ROSTER_MISMATCH');
    await repo.transaction(async tx=>{
     const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(String(room.revision)!==String(input.expected))fail('REVISION_CONFLICT');
     const before=await gloryState(tx,id),next=applyRemote(structuredClone(before),fresh);delete next.nativePrepared;next.nativeObserved=observed;
     await save(tx,next,actor,{type:'native_review_no_external_write'},before);
     await tx.query("UPDATE glory_sync_ops SET stage='reviewed' WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id]);
     await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
    });
    return {ok:true,id,message:'已只读核对原引擎当前名单和组别，解除旧请求锁；没有重发旧操作，也没有开赛。现在可保存真实分组并预览。'};
   }
   if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
   const fingerprint=createHash('sha256').update(JSON.stringify({op,matchId:input.matchId,a:input.a,b:input.b,state:input.state,previewFingerprint:input.previewFingerprint,manualGroupsAcknowledged:input.manualGroupsAcknowledged===true,expected:input.expected})).digest('hex');
   ticket=await repo.transaction(async tx=>{const old=(await tx.query('SELECT * FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2',[id,input.requestId])).rows[0];if(old){if(old.actor_id!==actor.id||old.fingerprint!==fingerprint)fail('REQUEST_ID_REUSED');if(old.stage==='verified')return old;fail('CHALLONGE_OPERATION_NEEDS_REVIEW');}const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(String(input.expected)!==String(room.revision))fail('REVISION_CONFLICT');if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_OPERATION_NEEDS_REVIEW');await tx.query('INSERT INTO glory_sync_ops VALUES($1,$2,$3,$4,$5,NULL)',[id,input.requestId,actor.id,fingerprint,'pending']);return{stage:'pending'};});
   if(ticket.stage==='verified')return ticket.result;
   let slug=t.sourceSlug;
   if(op==='publish'){if(t.manualGroupPlan&&input.manualGroupsAcknowledged!==true)fail('CHALLONGE_MANUAL_GROUP_CONFIRM_REQUIRED');
    if(slug)fail('CHALLONGE_ALREADY_BOUND');const entries=t.entries.filter(e=>e.checkedIn&&!e.withdrawn);if(entries.length<2)fail('CHECKIN_AT_LEAST_TWO');
    const ordered=t.seedOrder?.length?t.seedOrder.map(id=>entries.find(e=>e.id===id)).filter(Boolean):entries;
    const attributes=providerSettings({...t,slug:'ggtest_'+id.replaceAll('-','')},entries.length);attributes.description=(attributes.description||'')+'\nGlory Go isolated test '+id;
    attempted=true;slug=await provider.create(attributes);
    // Save binding before participant upload, so uncertain outcomes can always be inspected.
    await repo.transaction(async tx=>{const before=await gloryState(tx,id);before.sourceSlug=slug;if(t.manualGroupPlan)before.groupPlanReference=ordered.map(e=>({id:e.id,name:e.name,slot:e.slot,group:e.group}));await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(before),id]);});
    await provider.participants(slug,ordered);
   }else if(op==='native_prepare'||op==='native_start'){
    if(!slug)fail('CHALLONGE_NOT_BOUND');if(!nativeOrganizerFactory)fail('NATIVE_OWNER_CONNECTION_REQUIRED');
    const assertPending=async source=>{const fresh=await provider.read(source);if(fresh.state!=='pending'||fresh.matches.some(m=>m.status==='complete'))fail('NATIVE_DRAFT_ONLY');};
    await assertPending(slug);
    const bridge=await nativeOrganizerFactory({assertPending,slug,actor,onWriteAttempt:()=>{attempted=true;}});
    if(op==='native_prepare'){
     const grouping=await bridge.apply(slug,nativePlanPayload(t));
     if(!grouping.verified)fail('NATIVE_GROUP_READBACK_MISMATCH');
     const preview=await bridge.preview(slug);
     await repo.transaction(async tx=>{const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],before=await gloryState(tx,id);if(String(room.revision)!==String(input.expected))fail('REVISION_CONFLICT');before.nativePrepared={...preview,groups:grouping.groups,previewGroups:preview.groups};await save(tx,before,actor,{type:'native_prepare'},t);await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);});
     const result={ok:true,id,message:'真实分组、位置已保存至 Challonge；对阵预览已读回，尚未开赛。'};
     await repo.transaction(tx=>tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify(result),id,input.requestId]));return result;
    }
    if(!t.nativePrepared?.fingerprint||input.previewFingerprint!==t.nativePrepared.fingerprint)fail('NATIVE_PREVIEW_CHANGED');
    await bridge.start(slug,input.previewFingerprint);
    const after=await provider.read(slug);if(after.state!=='group_stages_underway')fail('CHALLONGE_WRITE_NOT_VERIFIED');
    await commit(id,actor,after,{type:'native_start'});
    const result={ok:true,id,message:'Challonge 已正式开赛并回读确认。'};await repo.transaction(tx=>tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify(result),id,input.requestId]));return result;
   }else if(op==='score'){
    if(!slug)fail('CHALLONGE_NOT_BOUND');const before=await provider.read(slug),m=before.matches.find(m=>m.id===input.matchId),cached=t.remote?.matches.find(m=>m.id===input.matchId);
    if(!m?.b||m.status!=='pending'||!cached||sourceFingerprint(m)!==sourceFingerprint(cached))fail('CHALLONGE_STALE_MATCH');
    const target=m.stage==='swiss'?t.targetScore||4:t.finalTargetScore||4;
    if(![input.a,input.b].every(n=>Number.isInteger(n)&&n>=0&&n<=target+2)||input.a===input.b&&!(m.stage==='swiss'&&t.allowDraws)||input.a!==input.b&&(Math.max(input.a,input.b)<target||Math.min(input.a,input.b)>=target))fail('INVALID_SCORE');
    await inspect(id,actor,input,{judge:true});attempted=true;await provider.score(slug,m,input.a,input.b);
   }else if(op==='control'){
    if(!slug)fail('CHALLONGE_NOT_BOUND');const before=await provider.read(slug),allowedStates={start_group_stage:['pending'],finalize_group_stage:['group_stages_underway'],start:['pending','group_stages_finalized'],finalize:['awaiting_review']};
    if((t.groupPlanReference?.length||t.organizerPlan?.length)&&before.state==='pending')fail('CHALLONGE_USE_NATIVE_GROUP_START');if(!allowedStates[input.state]?.includes(before.state))fail('CHALLONGE_STATE_CONFLICT');if(input.state==='finalize_group_stage'&&before.matches.filter(m=>m.stage==='swiss').some(m=>!['complete','bye'].includes(m.status)))fail('CHALLONGE_ROUND_INCOMPLETE');
    attempted=true;await provider.control(slug,input.state);
   }else fail('INVALID_CHALLONGE_OPERATION');
   const after=await provider.read(slug);
   if(op==='score'){const m=after.matches.find(m=>m.id===input.matchId);if(!m||m.status!=='complete'||m.scoreA!==input.a||m.scoreB!==input.b||m.winner!==(input.a===input.b?null:input.a>input.b?m.a:m.b))fail('CHALLONGE_WRITE_NOT_VERIFIED');}
   if(op==='control'){const expected={start_group_stage:'group_stages_underway',finalize_group_stage:'group_stages_finalized',start:'underway',finalize:'complete'};if(after.state!==expected[input.state])fail('CHALLONGE_WRITE_NOT_VERIFIED');}
   if(op==='publish'&&after.entries.length!==t.entries.filter(e=>e.checkedIn&&!e.withdrawn).length)fail('CHALLONGE_ROSTER_NOT_VERIFIED');
   await commit(id,actor,after,{type:'source_'+op,matchId:input.matchId});const result={ok:true,id,message:op==='publish'&&t.manualGroupPlan?'名单已上传，尚未开赛；请在 Glory Go 保存真实分组并预览对手。':'Challonge 已保存并读回核对。'};
   await repo.transaction(tx=>tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify(result),id,input.requestId]));return result;
  }catch(error){if(ticket?.stage==='pending')await repo.transaction(tx=>tx.query('UPDATE glory_sync_ops SET stage=$1 WHERE event_id=$2 AND request_id=$3',[attempted?'needs_review':'rejected',id,input.requestId]));throw error;}
  finally{inFlight.delete(id);}
 };
}
