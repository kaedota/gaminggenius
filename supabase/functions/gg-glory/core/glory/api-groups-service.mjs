import {stadiumTitle} from '../stadium-names.mjs';
import {judgeCompletion} from '../server/judge-login.mjs';
// Transaction/journal boundary for official Challonge API group orchestration.
// Never retries an uncertain provider write and never clears it on mere refresh.
import {createHash} from 'node:crypto';
import {gloryState,save} from './store.mjs';
import {applyBattleCommand,battleScores} from '../battle-scoring.mjs';
import {prepareGroups,verifyAndRelease,refreshGroups,scoreGroup,prepareFinal,releaseFinal,finalizeFinal,updateProjection,assertSourceSettings} from './api-groups-engine.mjs';
import {recoverSourceCreation} from './source-recovery.mjs';
import {providerErrorMetadata} from './provider-errors.mjs';
const fail=code=>{throw Error(code);};
const uuid=value=>/^[0-9a-f-]{36}$/i.test(value||'');
const operations=new Set(['api_prepare','api_start','api_refresh','api_score','api_final_prepare','api_final_start','api_finalize','api_review']);
const metadata=input=>({operation:input.operation,matchId:input.matchId,a:input.a,b:input.b,previewFingerprint:input.previewFingerprint,seedOrder:input.seedOrder,expected:input.expected,completeBattle:input.completeBattle===true?true:undefined});
const successful=(id,message='已核对 Challonge 返回的比赛数据。')=>({ok:true,id,message});
// Keep the exact pairing from the authorized revision even if an interrupted
// score later requires a fresh read of an externally edited tournament.
function scoreBinding(t,matchId){
 const m=t.remote?.matches?.find(item=>item.id===matchId);
 if(!m)return null;
 const source=[...(t.apiGroups?.sources??[]),t.apiGroups?.finalSource].find(s=>s?.slug===m.sourceSlug);
 return JSON.stringify([m.sourceSlug,source?.remote?.id,m.sourceMatchId,m.round,m.stage,m.sourceA,m.sourceB,m.a,m.b]);
}
async function queueVerifiedResults(tx,id,t,before,config){
 const previous=new Map((before?.remote?.matches||[]).map(m=>[m.id,m])),names=new Map(t.entries.map(e=>[e.id,e.name+(e.slot?' · '+e.slot:'')]));
 for(const m of t.remote?.matches||[]){
  if(m.status!=='complete'||!m.b||![m.scoreA,m.scoreB].every(Number.isInteger))continue;
  const old=previous.get(m.id);if(old?.status==='complete'&&old.scoreA===m.scoreA&&old.scoreB===m.scoreB&&old.winner===m.winner)continue;
  const stadium=config.stadiums.find(s=>s.id===before?.liveMatches?.[m.id]?.stadiumId),prefix=stadium?stadiumTitle(stadium)+' — ':'';
  const text=m.scoreA===m.scoreB?prefix+names.get(m.a)+' '+m.scoreA+'–'+m.scoreB+' '+names.get(m.b)+' · DRAW.':prefix+names.get(m.winner)+' WINS '+Math.max(m.scoreA,m.scoreB)+'–'+Math.min(m.scoreA,m.scoreB)+'.';
  const key='api-result:'+m.id+':'+createHash('sha256').update(JSON.stringify([m.scoreA,m.scoreB,m.winner])).digest('hex');
  await tx.query('INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,key,text]);
 }
}
export function makeAPIGroupsService(repo,{getProvider,authorize}){
 const inFlight=new Set();
 return async function apiGroupsService(id,actor,input={}){
  if(!actor?.id||actor.preview||actor.emailVerified!==true||actor.aal!=='aal2'&&!judgeCompletion(actor,input))fail('REAL_GG_STAFF_MFA_REQUIRED');
  if(!uuid(id))fail('INVALID_EVENT_ID');
  const op=input.operation;if(!operations.has(op))fail('INVALID_CHALLONGE_OPERATION');
  const authorized=await authorize(id,actor,{...input,expected:null},{judge:op==='api_score',allowReplay:true});
  const rawProvider=getProvider();if(!rawProvider?.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  if(inFlight.has(id))fail('CHALLONGE_SYNC_BUSY');inFlight.add(id);
  let t,expected,ticket=false,writeStarted=false,opMeta,reviewRow=null;
  const authorization=op==='api_score'?{matchId:input.matchId,stadiumId:authorized.liveMatches?.[input.matchId]?.stadiumId||null}:null;
  const provider={...rawProvider};
  for(const method of ['create','participants','control','score','updateSettings'])if(typeof rawProvider[method]==='function')provider[method]=async(...args)=>{
   // A provider read can take seconds. Recheck assignment, role and revision
   // immediately before the actual write, rather than trusting that old read.
   await authorize(id,actor,{...input,expected},{judge:op==='api_score'});
   writeStarted=true;return rawProvider[method](...args);
  };
  const flushResults=async()=>repo.transaction(async tx=>{
   const pending=(await tx.query("SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered AND event_id LIKE 'api-result:%' LIMIT 100 FOR UPDATE",[id])).rows;
   for(const e of pending){
    if(!(await tx.query('SELECT 1 FROM br_system_events WHERE room_id=$1 AND event_id=$2',[id,e.event_id])).rows.length){
     const record={kind:'system',text:e.text,displayName:'GG SYSTEM',badges:['SYSTEM'],createdAt:new Date().toISOString(),systemKey:e.event_id,obsApproved:true};
     const row=await tx.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[id,JSON.stringify(record)]);
     await tx.query('INSERT INTO br_system_events VALUES($1,$2,$3)',[id,e.event_id,row.rows[0].id]);
    }
    await tx.query('UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2',[id,e.event_id]);
   }
  });
  const commit=async(command)=>{await repo.transaction(async tx=>{
   const room=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!room||String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
   const before=await gloryState(tx,id);await save(tx,t,actor,command,before);await queueVerifiedResults(tx,id,t,before,room.config);
   // External API data is present only after a verified source readback.
   if(t.apiGroups?.sources?.some(source=>source.remote)){
    room.config.previewOnly=false;await tx.query('UPDATE br_rooms SET config=$1 WHERE id=$2',[JSON.stringify(room.config),id]);
   }
   await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  });
   // A chat delivery problem cannot undo a verified score. The durable outbox
   // retries on the next API commit without repeating any provider write.
   await flushResults().catch(()=>{});
  };
  try{
   const initial=await repo.transaction(async tx=>{
    const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],value=await gloryState(tx,id);
    if(!room||!value)fail('EVENT_NOT_FOUND');
    if(op==='api_refresh'||op==='api_review'){
     if(input.expected!=null&&String(input.expected)!==String(room.revision))fail('REVISION_CONFLICT');
     return {t:value,expected:String(room.revision)};
    }
    if(!uuid(input.requestId))fail('INVALID_REQUEST_ID');
    const fingerprint=createHash('sha256').update(JSON.stringify(metadata(input))).digest('hex');
    const old=(await tx.query('SELECT * FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2',[id,input.requestId])).rows[0];
    if(old){
     if(old.actor_id!==actor.id||old.fingerprint!==fingerprint)fail('REQUEST_ID_REUSED');
     if(['verified','reviewed_not_applied','reviewed_partial'].includes(old.stage))return {replay:old.result};fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    }
    if(input.expected==null||String(input.expected)!==String(room.revision))fail('REVISION_CONFLICT');
    if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    if(op==='api_score'){
     authorization.pairing=scoreBinding(value,input.matchId);
     if(!authorization.pairing)fail('MATCH_UNAVAILABLE');
    }
    const info={request:metadata(input),authorization,...(rawProvider.connectionContext?{providerContext:rawProvider.connectionContext}:{})};
    await tx.query('INSERT INTO glory_sync_ops VALUES($1,$2,$3,$4,$5,$6)',[id,input.requestId,actor.id,fingerprint,'pending',JSON.stringify(info)]);
    return {t:value,expected:String(room.revision),ticket:true};
   });
   if(initial.replay)return initial.replay.response||initial.replay;
   ({t,expected,ticket}=initial);
   if(op==='api_refresh'){
    if(!t.apiGroups)fail('API_GROUPS_NOT_PREPARED');
    await refreshGroups(t,provider);await commit({type:'api_refresh_readback'});
    return successful(id,'已回读 Challonge API 的实际比赛状态；没有重发写入或解除待核对操作。');
   }
   if(op==='api_review'){
    if(input.confirmed!==true)fail('API_REVIEW_CONFIRM_REQUIRED');
    if(!t.apiGroups)fail('API_GROUPS_NOT_PREPARED');
    const pending=await repo.transaction(async tx=>(await tx.query("SELECT * FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows);
    if(t.apiGroups.pendingSources?.length||pending.some(row=>['api_prepare','api_final_prepare'].includes(row.result?.request?.operation))){
     if(!['owner','admin'].includes(actor.role))fail('OWNER_REQUIRED');
     if(pending.length!==1||!['api_prepare','api_final_prepare'].includes(pending[0].result?.request?.operation))fail('API_SOURCE_REVIEW_JOURNAL_MISMATCH：创建核对记录不唯一或不匹配，记录已保留，请联系 Owner。');
     reviewRow=pending[0];
     if(reviewRow.stage!=='needs_review')fail('API_SOURCE_OPERATION_BUSY：原创建请求可能仍在处理中，请稍后再核对；本次不会修改记录。');
     const recovered=await recoverSourceCreation(t,rawProvider,reviewRow,actor,input);
     const response={ok:true,id,message:recovered.message,recovery:recovered.recovery};
     await authorize(id,actor,{...input,expected},{judge:false});
     await repo.transaction(async tx=>{
      const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!room||String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
      const journal=(await tx.query('SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE',[id,reviewRow.request_id])).rows[0];
      if(!journal||journal.stage!=='needs_review')fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      const before=await gloryState(tx,id);await save(tx,recovered.state,actor,{type:'api_source_creation_readonly_review',recovery:recovered.recovery},before);
      const result={...journal.result,response,recovery:recovered.recovery};
      await tx.query('UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4',[recovered.stage,JSON.stringify(result),id,reviewRow.request_id]);
      await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
     });
     return response;
    }
    await refreshGroups(t,provider);
    for(const row of pending){
     const request=row.result?.request;
     if(request?.operation==='api_score'){
      const pairing=row.result?.authorization?.pairing;
      if(pairing&&pairing!==scoreBinding(t,request.matchId))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      const m=t.remote?.matches.find(m=>m.id===request.matchId),source=[...(t.apiGroups?.sources||[]),...(t.apiGroups?.finalSource?[t.apiGroups.finalSource]:[])].find(source=>source.slug===m?.sourceSlug),actual=source?.remote?.matches.find(match=>match.id===m.sourceMatchId);
      if(!m||!actual||actual.status!=='complete'||actual.scoreA!==request.a||actual.scoreB!==request.b||actual.winner!==(request.a===request.b?null:request.a>request.b?m.sourceA:m.sourceB))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      assertSourceSettings(source,t);
      if(request.completeBattle){const ledger=t.battleHistory?.[request.matchId];if(!ledger)fail('BATTLE_NOT_OPEN');const scores=battleScores({battle:ledger});if(scores.a!==request.a||scores.b!==request.b)fail('DERIVED_BATTLE_SCORE_REQUIRED');ledger.syncState='verified';ledger.completedAt=new Date().toISOString();ledger.completionRequested=true;}
     }else if(request?.operation==='api_finalize'){
      const sources=t.format==='swiss_cut'?[t.apiGroups.finalSource]:t.apiGroups.sources;
      if(sources.length!==1||sources.some(source=>source?.remote?.state!=='complete'))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');t.apiGroups.status='complete';
     }else fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    }
    updateProjection(t);await commit({type:'api_readonly_review'});
    await repo.transaction(async tx=>{for(const row of pending)await tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify({response:successful(id,'已回读确认上次操作成功，没有重复提交。'),authorization:row.result?.authorization||null}),id,row.request_id]);});
    return successful(id,'已只读核对实际结果；没有重发任何比分或开赛请求。');
   }
   opMeta=metadata(input);
   const onSource=async(source,value)=>{
    t=value;
    // Keep deterministic source identity even if create/upload later times out.
    await repo.transaction(async tx=>{
     const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
     await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(t),id]);
    });
   };
   // The provider proxy records the attempt after its final permission check.
   const onWriteAttempt=()=>{};
   if(op==='api_prepare'){
    if(t.sourceSlug)fail('API_EXISTING_SOURCE_REQUIRES_REVIEW');
    t.engineMode='api-groups';await prepareGroups(t,provider,{generationToken:input.requestId,onSource,onWriteAttempt});
   }else if(op==='api_start')await verifyAndRelease(t,provider,input.previewFingerprint);
   else if(op==='api_score'){
    const live=t.liveMatches?.[input.matchId],ledger=live?.battle||t.battleHistory?.[input.matchId];let completedBattle;
    if(ledger){
     if(input.completeBattle!==true)fail('DERIVED_BATTLE_SCORE_REQUIRED');
     const match=t.remote?.matches.find(match=>match.id===input.matchId),target=match?.stage==='elimination'?t.finalTargetScore||4:t.targetScore||4;
     completedBattle=applyBattleCommand(match,{...live,battle:ledger},{type:'complete_match',confirmed:true},{actorId:actor.id,stadiumId:live?.stadiumId,target,canAdjudicate:true}).live.battle;
     const scores=battleScores({battle:ledger});if(scores.a!==input.a||scores.b!==input.b)fail('DERIVED_BATTLE_SCORE_REQUIRED');
    }else if(input.completeBattle)fail('BATTLE_NOT_OPEN');
    await scoreGroup(t,provider,input.matchId,input.a,input.b,{onWriteAttempt});
    if(completedBattle){completedBattle.syncState='verified';completedBattle.completedAt=new Date().toISOString();t.battleHistory||={};t.battleHistory[input.matchId]=completedBattle;updateProjection(t);}
   }else if(op==='api_final_prepare')await prepareFinal(t,provider,{generationToken:input.requestId,seedOrder:input.seedOrder,onSource,onWriteAttempt});
   else if(op==='api_final_start')await releaseFinal(t,provider,input.previewFingerprint);
   else if(op==='api_finalize')await finalizeFinal(t,provider,{onWriteAttempt});
   await commit({type:op,matchId:input.matchId});
   const message=op==='api_prepare'?(t.format==='elimination'?'淘汰赛真实签位已由 Challonge API 生成。Glory Go 尚未开赛，录分仍锁定。':'各组真实对手已由 Challonge API 生成。Glory Go 尚未开赛，录分仍锁定。'):op==='api_start'?'Glory Go 已开赛；当前对手已与 Challonge API 再次核对。':op==='api_final_prepare'?'晋级选手已按 Challonge 排名产生，决赛真实对阵已生成；请核对签位后确认决赛开赛。':undefined;
   const result=successful(id,message);
   if(op==='api_prepare'&&t.remote?.settings?.swissTieBreaks?.verified===false)result.message='对手预览已保存。Swiss 同分规则还未核对通过，暂不能开赛。请刷新比赛及排名并检查赛事设置。';
   if(op==='api_final_prepare'&&t.manualTieOrders)result.message='已按 Challonge 排名及本场同分裁定生成淘汰赛预览，请核对签位。';
   await repo.transaction(tx=>tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify({response:result,authorization}),id,input.requestId]));
   return result;
  }catch(error){
   const providerMeta=typeof rawProvider.errorMetadata==='function'?rawProvider.errorMetadata(error):providerErrorMetadata(error);
   if(op==='api_review'&&reviewRow){
    // Preserve original failure/request/stage. A failed GET never adopts a
    // source or clears its lock; only its bounded diagnostics are appended.
    await repo.transaction(async tx=>{
     const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(!room||String(room.revision)!==String(expected))return;
     const row=(await tx.query('SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE',[id,reviewRow.request_id])).rows[0];
     if(!row||row.stage!=='needs_review')return;
     const code=String(error.message||'REQUEST_FAILED').split('：')[0];
     const lastReview={at:new Date().toISOString(),actorId:actor.id,error:/^[A-Z0-9_]+$/.test(code)?code:'REQUEST_FAILED',...providerMeta,providerWrites:0};
     await tx.query('UPDATE glory_sync_ops SET result=$1 WHERE event_id=$2 AND request_id=$3',[JSON.stringify({...row.result,lastReview}),id,reviewRow.request_id]);
    });
   }
   if(ticket){
    const code=Number(error.providerStatus??error.status),pending=t?.apiGroups?.pendingSources||[];
    const knownNoSource=code>=400&&code<500&&code!==429&&!t?.apiGroups?.sources?.length&&pending.every(source=>source.status==='creating');
    if((knownNoSource||!writeStarted)&&t?.apiGroups)t.apiGroups.pendingSources=(t.apiGroups.pendingSources||[]).filter(source=>source.status!=='creating');
    const uncertain=writeStarted&&!knownNoSource;
    await repo.transaction(async tx=>{
     // Preserve concurrent local calls/assignments and roster state. Only source
     // checkpoints survive an uncertain external write; a rejected local Start
     // must never become a released tournament through this error path.
     const current=await gloryState(tx,id);
     if(current&&t){
      if(writeStarted){current.apiGroups=t.apiGroups;current.engineMode=t.engineMode;}
      else if(current.apiGroups?.pendingSources)current.apiGroups.pendingSources=current.apiGroups.pendingSources.filter(source=>source.status!=='creating');
      await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(current),id]);
     }
     await tx.query('UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4',[uncertain?'needs_review':'rejected',JSON.stringify({request:opMeta||metadata(input),authorization,error:error.message,...providerMeta,...(rawProvider.connectionContext?{providerContext:rawProvider.connectionContext}:{})}),id,input.requestId]);
    });
   }
   throw error;
  }finally{inFlight.delete(id);}
 };
}
