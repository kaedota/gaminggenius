// Read-only provider reconciliation. Never creates, uploads, scores, starts,
// resets or deletes an official source. State is adopted only by its caller's
// atomic room-revision/journal transaction after every check has succeeded.
import {plans,sourceSlug,assertSource,assertSourceSettings,requireFreshPreview,previewFingerprint,apiPlanFingerprint,qualifiers,updateProjection} from './api-groups-engine.mjs';
import {createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(code,text)=>{throw Error(code+'：'+text);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validContext=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function cleanPreview(source,t){
 requireFreshPreview(source,t);
 // A pending match may already have a partial result without being complete.
 // Automatic engine byes have no second participant and remain legitimate.
 if(source.remote.matches.some(m=>m.b&&(m.scoreA!=null||m.scoreB!=null||m.winner!=null)))fail('API_SOURCE_SCORE_REVIEW_REQUIRED','原来源已有比分或胜者，记录已保留；不会接管为未计分预览。');
}
function checkContext(source,row,provider,actor,input){
 const current=provider.connectionContext,recorded=source.providerContext||row.result?.providerContext;
 if(!validContext(current))fail('API_SOURCE_CONTEXT_UNAVAILABLE','服务器尚未提供可核对的原连接标识，记录已保留，请联系 Owner。');
 if(recorded){
  if(!validContext(recorded)||recorded!==current||source.providerContext&&row.result?.providerContext&&source.providerContext!==row.result.providerContext)fail('API_SOURCE_CONTEXT_MISMATCH','当前 Challonge 连接与原创建记录不同，请恢复原连接；系统不会重建或清除记录。');
  return {type:'server_context_match',providerContext:current};
 }
 const reason=typeof input.connectionConfirmationReason==='string'?input.connectionConfirmationReason.trim():'';
 if(actor.role!=='owner'||input.sameConnectionConfirmed!==true||reason.length<8||reason.length>200||/[\u0000-\u001f\u007f]/.test(reason))fail('API_SOURCE_CONTEXT_CONFIRM_REQUIRED','旧记录没有连接标识。请 Owner 核实当前仍是原 Challonge 账号与应用后，明确确认再核对；不会自动重建或清除记录。');
 // Store the fact of explicit Owner attestation, never the user's free text:
 // accidental credential pastes must not enter a state or audit record.
 return {type:'owner_attested_legacy',providerContext:current,confirmedBy:actor.id,statement:'Owner confirmed the original Challonge account and application.'};
}
export async function recoverSourceCreation(value,provider,row,actor,input={}){
 if(row.stage!=='needs_review')fail('API_SOURCE_OPERATION_BUSY','原创建请求可能仍在处理中，请稍后再核对；本次不会修改记录。');
 const t=structuredClone(value),g=t.apiGroups,operation=row.result?.request?.operation;
 const readReview=slug=>typeof provider.readForReview==='function'?provider.readForReview(slug):provider.read(slug);
 if(!['api_prepare','api_final_prepare'].includes(operation)||!g||g.mode!=='challonge-api-groups')fail('API_SOURCE_REVIEW_UNSUPPORTED','该记录不是可核对的创建操作，请保留记录联系 Owner。');
 if(typeof provider.inspectSource!=='function')fail('API_SOURCE_INSPECTION_REQUIRED','当前连接不支持安全核对创建结果，记录已保留。');
 if(!Array.isArray(g.pendingSources)||!g.pendingSources.length)fail('API_SOURCE_CHECKPOINT_REQUIRED','原创建缺少来源检查点，不能据此认定没有创建成功。');
 if(g.pendingSources.length>16||(operation==='api_final_prepare'&&g.sources.length>16))fail('API_SOURCE_REVIEW_BATCH_REQUIRED','待核对来源较多，需分批核对；本次未修改记录。');
 const evidence=[],observed=new Map(),seen=new Set(),now=new Date().toISOString();
 const definiteRejection=row.result?.error==='CHALLONGE_RATE_LIMITED'||Number(row.result?.providerStatus)===429;
 // Validate all scope/context checks BEFORE spending even a read request.
 for(const source of g.pendingSources){
  const repair=operation==='api_prepare'&&source?.status==='correcting_rounds'&&source.kind==='swiss'&&g.status==='prepared'&&
   g.sources.some(s=>s.kind==='swiss'&&s.slug===source.slug&&s.label===source.label&&s.planFingerprint===source.planFingerprint&&s.providerContext===source.providerContext&&same(s.entryIds,source.entryIds));
  if(!source||seen.has(source.slug)||(!repair&&source.slug!==sourceSlug(t,row.request_id,source.label)))fail('API_SOURCE_CHECKPOINT_MISMATCH','原来源检查点不匹配该赛事与请求，记录已保留。');
  seen.add(source.slug);evidence.push({slug:source.slug,label:source.label,context:checkContext(source,row,provider,actor,input)});
 }
 let expectedPlans;
 if(operation==='api_prepare')expectedPlans=plans(t);
 else{
  if(t.format!=='swiss_cut'||!['live','final_prepared'].includes(g.status))fail('API_SOURCE_STAGE_MISMATCH','决赛创建记录与当前赛段不符，记录已保留。');
  // Current official Swiss rankings still own every qualifier. Never infer
  // them from match points, local seed order or a browser-supplied list.
  for(const source of g.sources){source.remote=await readReview(source.slug);assertSource(source);assertSourceSettings(source,t);}
  const selected=qualifiers(t),order=row.result?.request?.seedOrder||selected;
  if(order.length!==selected.length||new Set(order).size!==selected.length||order.some(id=>!selected.includes(id)))fail('API_SOURCE_QUALIFIER_MISMATCH','原决赛名单与官方晋级结果不符，记录已保留。');
  expectedPlans=[{label:'FINAL',kind:'elimination',entries:order.map(id=>t.entries.find(e=>e.id===id)),fingerprint:hash(order)}];
 }
 for(const source of g.pendingSources){
  const plan=expectedPlans.find(p=>p.label===source.label&&p.kind===source.kind);
  if(!plan||source.planFingerprint!==plan.fingerprint||!same(source.entryIds,plan.entries.map(e=>e.id)))fail('API_SOURCE_PLAN_MISMATCH','原来源名单、种子或设置与当前草稿不符，记录已保留。');
 }
 for(const source of g.pendingSources){
  const inspection=await provider.inspectSource(source.slug);
  if(inspection?.status==='absent'&&inspection.providerStatus===404&&inspection.endpoint==='tournament'){
   // A timed-out POST may still be processing after this GET. A 404 is safe
   // to resolve only after the original provider explicitly rejected it.
   if(!definiteRejection||source.status!=='creating')fail('API_SOURCE_ABSENCE_UNCERTAIN','上次创建未能明确证明未执行，当前未找到来源仍不能排除延迟或后续变更；记录已保留，不会重新创建。');
   observed.set(source.slug,{outcome:'absent',providerStatus:404});
  }
  else if(inspection?.status==='exists'&&inspection.remote){
   const checked={...structuredClone(source),remote:inspection.remote};
   // These canonical validators reject partial/duplicate rosters, wrong seed
   // order/settings, any completed score, and a source not actually started.
   try{cleanPreview(checked,t);}catch(error){fail('API_SOURCE_EXISTS_NEEDS_ATTENTION','原来源已存在，但名单、设置或未计分预览尚未完整核对。记录已保留，不会重复上传或开赛。');}
   observed.set(source.slug,{outcome:'prepared',source:{...checked,status:'prepared',providerContext:provider.connectionContext}});
  }else fail('API_SOURCE_INSPECTION_UNCERTAIN','未能确定原来源的创建结果，记录已保留；不会重建或清除记录。');
 }
 const adopted=[],missing=[];
 for(const plan of expectedPlans){
  const pending=g.pendingSources.find(s=>s.label===plan.label&&s.kind===plan.kind),check=pending&&observed.get(pending.slug);
  if(check?.outcome==='prepared'){adopted.push(check.source);continue;}
  if(check?.outcome==='absent'){missing.push(plan.label);continue;}
  const previous=operation==='api_prepare'?g.sources.find(s=>s.label===plan.label&&s.kind===plan.kind&&s.planFingerprint===plan.fingerprint):null;
  if(previous){const checked={...structuredClone(previous),remote:await readReview(previous.slug)};try{cleanPreview(checked,t);}catch{fail('API_SOURCE_EXISTS_NEEDS_ATTENTION','原有小组来源需要进一步核对，记录已保留。');}adopted.push(checked);}
  else missing.push(plan.label); // No checkpoint was ever attempted for this group.
 }
 const originalCheckpoints=structuredClone(g.pendingSources),checks=evidence.map(e=>({...e,outcome:observed.get(e.slug).outcome,checkedAt:now}));
 g.recoveryHistory||=[];g.recoveryHistory.push({operation,requestId:row.request_id,actorId:actor.id,checkedAt:now,originalCheckpoints,checks,missingLabels:missing});
 g.retiredSources||=[];
 for(const source of originalCheckpoints)if(observed.get(source.slug).outcome==='absent')g.retiredSources.push({...source,status:'confirmed_absent',recoveryRequestId:row.request_id,checkedAt:now});
 if(operation==='api_prepare'){
  for(const old of g.sources)if(!adopted.some(s=>s.slug===old.slug)&&!g.retiredSources.some(s=>s.slug===old.slug))g.retiredSources.push(structuredClone(old));
  g.sources=adopted;g.status='prepared';g.dirty=missing.length>0;
  if(!missing.length){g.planFingerprint=apiPlanFingerprint(t);g.previewFingerprint=previewFingerprint(adopted);}
  else{delete g.planFingerprint;delete g.previewFingerprint;}
 }else if(!missing.length){
  if(g.finalSource&&!adopted.some(s=>s.slug===g.finalSource.slug))g.retiredSources.push(structuredClone(g.finalSource));
  g.finalSource=adopted[0];g.finalSeedOrder=adopted[0].entryIds;g.status='final_prepared';g.previewFingerprint=previewFingerprint(adopted);
 }else{
  // A failed re-seed must not leave the older final's Start fingerprint usable.
  // Keep its complete source reference in retired history, rather than show a
  // stale playable final while waiting for explicit new final preparation.
  if(g.finalSource){if(!g.retiredSources.some(s=>s.slug===g.finalSource.slug))g.retiredSources.push(structuredClone(g.finalSource));delete g.finalSource;delete g.finalSeedOrder;}
  g.status='live';delete g.previewFingerprint;
 }
 // All reads and validations succeeded. The caller now atomically commits
 // state + this one journal resolution under the unchanged room revision.
 g.pendingSources=[];updateProjection(t);
 const outcome=!missing.length?'prepared':adopted.length?'partially_prepared':'not_applied';
 const stage=outcome==='prepared'?'verified':outcome==='partially_prepared'?'reviewed_partial':'reviewed_not_applied';
 return {state:t,stage,recovery:{operation,requestId:row.request_id,outcome,checks,adoptedLabels:adopted.map(s=>s.label),missingLabels:missing,providerWrites:0,requiresExplicitStart:outcome==='prepared',requiresExplicitPrepare:outcome!=='prepared'},message:outcome==='prepared'?'已只读核对原来源并恢复预览；尚未开赛，请核对后明确点击开始。':outcome==='partially_prepared'?'已保留核对成功的小组，未创建的来源已记录；可明确重新生成预览，仅补缺少的小组，不会重传已有名单。':'已只读确认原来源未创建，原名单和分组已保留；可明确重新生成预览，本次没有创建或开赛。'};
}
