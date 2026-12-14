// Official-API orchestration. Challonge owns every pairing, score and rank.
// The private source starts to generate an engine preview; Glory scoring stays
// locked until an explicit release. Sources are never reset or deleted here.
import {createHash,randomUUID} from 'node:crypto';
import {providerSettings,checkTieBreaks} from './settings.mjs';
import {singleMatch} from './challonge.mjs';
import {orderedRows,tieCases} from './manual-ties.mjs';
import {groupLabels,completeSeedOrder} from './group-plan.mjs';
const fail=code=>{throw Error(code);};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
const active=t=>t.entries.filter(e=>e.checkedIn&&!e.withdrawn);
const display=e=>e.name+(e.slot?' · '+e.slot:'');
export function plans(t){
 if(!['swiss_cut','swiss','elimination'].includes(t.format))fail('API_GROUPS_FORMAT_REQUIRED');
 const elimination=t.format==='elimination',entries=active(t),labels=t.format==='swiss_cut'?groupLabels(t.groupCount):['A'];
 if(entries.length<2)fail('CHECKIN_AT_LEAST_TWO');
 if(!elimination&&entries.some(e=>!labels.includes(e.group||(t.format==='swiss'?'A':''))))fail('GROUP_ASSIGNMENT_REQUIRED');
 const order=completeSeedOrder(entries,t.seedOrder),byID=new Map(entries.map(e=>[e.id,e]));
 return labels.map(label=>{
  const members=order.map(id=>byID.get(id)).filter(e=>elimination||(e.group||'A')===label);
  if(members.length>t.groupCapacity)fail('GROUP_CAPACITY_EXCEEDED');
  if(!elimination&&(members.length<t.swissRounds+1||t.format==='swiss_cut'&&members.length<=t.cut))fail('GROUP_TOO_SMALL');
  const kind=elimination?'elimination':'swiss';
  return {label,kind,entries:members,fingerprint:hash({label,kind,ids:members.map(e=>[e.id,e.name,e.slot]),...(elimination?{placementThrough:t.placementThrough}:{rounds:t.swissRounds,points:t.points,...(t.tieBreaks?{tieBreaks:t.tieBreaks}:{})}),game:t.game})};
 });
}
export function apiPlanFingerprint(t){return hash(plans(t).map(p=>p.fingerprint));}
export function assertSource(source){
 const r=source.remote,expected=new Set(source.entryIds);
 if(!r||r.slug!==source.slug||r.entries.length!==expected.size)fail('API_SOURCE_ROSTER_MISMATCH');
 const remoteIDs=new Set(),localIDs=new Set();
 for(const e of r.entries){if(!expected.has(e.externalId)||remoteIDs.has(e.id)||localIDs.has(e.externalId))fail('API_SOURCE_ROSTER_MISMATCH');remoteIDs.add(e.id);localIDs.add(e.externalId);}
 if(r.entries.some(e=>!Number.isInteger(e.seed)||e.seed<1)||new Set(r.entries.map(e=>e.seed)).size!==r.entries.length)fail('API_SOURCE_SEED_UNVERIFIED');
 if(JSON.stringify([...r.entries].sort((a,b)=>a.seed-b.seed).map(e=>e.externalId))!==JSON.stringify(source.entryIds))fail('API_SOURCE_SEED_CHANGED');
 for(const m of r.matches){if(!remoteIDs.has(m.a)||m.b&&!remoteIDs.has(m.b)||m.winner&&!remoteIDs.has(m.winner))fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');}
 return new Map(r.entries.map(e=>[e.id,e.externalId]));
}
function scored(source){return source.remote.matches.some(m=>m.b&&m.status==='complete');}
const numberValue=value=>typeof value==='number'||typeof value==='string'&&value.trim()!==''?Number(value):NaN;
function checkRounds(source,t){
 if(source.kind!=='swiss')return;
 if(numberValue(source.remote.settings?.swiss?.rounds)!==t.swissRounds)fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
 for(const m of source.remote.matches||[]){
  const round=numberValue(m.round);
  if(!Number.isInteger(round)||round<1)fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
  if(round>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 }
}
// Run only during organizer preview preparation. A fresh GET, never the
// response to a PUT, must prove that the round count was actually saved.
async function readForPreparation(source,t,provider,phase,{onSource,onWriteAttempt,reuse=false}){
 const r=await provider.read(source.slug);
 source.remote=r;
 assertSource(source);
 if(source.kind!=='swiss'||r.format!=='swiss')return;
 const rounds=numberValue(r.settings?.swiss?.rounds);
 if(rounds===t.swissRounds)return;
 if(!Number.isInteger(rounds)||rounds<0||r.state!==phase||!provider.updateSettings||
    !/^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+)$/.test(source.slug)||
    source.providerContext&&source.providerContext!==provider.connectionContext||
    r.matches.some(m=>numberValue(m.round)!==1||m.b&&(m.status!=='pending'||m.scoreA!=null||m.scoreB!=null||m.winner!=null||m.sourceStatus==='underway')))
   fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
 // Do not use a round repair to mask a different scoring setup.
 assertSwissPoints(source,t);
 if(reuse){
  // Keep the original slug and fingerprint for read-only reconciliation
  // if the single settings update times out. Never duplicate a tournament.
  t.apiGroups.pendingSources??=[];
  const checkpoint={...source,status:'correcting_rounds'};
  t.apiGroups.pendingSources.push(checkpoint);
  await onSource?.(checkpoint,t);
 }
 onWriteAttempt?.();
 await provider.updateSettings(source.slug,{swiss_options:{rounds:t.swissRounds}});
 source.remote=await provider.read(source.slug);
 assertSource(source);
 checkRounds(source,t);
 if(source.remote.state!==phase)fail('CHALLONGE_STATE_CONFLICT');
}
function assertSwissPoints(source,t){
 const actual=source.remote.settings?.swiss,expected={pts_for_match_win:t.points.win,pts_for_match_tie:t.points.tie,pts_for_game_win:t.points.gameWin,pts_for_game_tie:t.points.gameTie};
 if(!actual||Object.entries(expected).some(([key,value])=>numberValue(actual[key])!==value))fail('CHALLONGE_SWISS_SETTINGS_UNVERIFIED');
 if(source.entryIds.length%2&&numberValue(actual.pts_for_bye)!==t.points.bye)fail('CHALLONGE_BYE_SETTING_UNVERIFIED');
}
export function assertSourceSettings(source,t,{draftPreview=false}={}){
 const r=source.remote;
 if(r.format!==(source.kind==='swiss'?'swiss':'elimination'))fail('CHALLONGE_SOURCE_FORMAT_UNVERIFIED');
 const matchesNumber=(actual,expected)=>actual!=null&&['number','string'].includes(typeof actual)&&String(actual).trim()!==''&&Number(actual)===expected;
 if(source.kind==='swiss'){
  checkRounds(source,t);assertSwissPoints(source,t);
  if(t.tieBreaks&&!draftPreview&&checkTieBreaks(r,t.tieBreaks)!=='verified')fail('CHALLONGE_TIE_BREAKS_UNVERIFIED');
 }else if(t.placementThrough&&!matchesNumber(r.settings?.matchOptions?.consolation_matches_target_rank,t.placementThrough))fail('CHALLONGE_PLACEMENT_SETTING_UNVERIFIED');
}
export function requireFreshPreview(source,t,options){
 assertSource(source);assertSourceSettings(source,t,options);
 if(!['underway','awaiting_review'].includes(source.remote.state)||scored(source))fail('API_PREVIEW_ALREADY_SCORED');
 const first=source.remote.matches.filter(m=>m.round===1),seen=new Set();
 for(const m of first)for(const id of [m.a,m.b].filter(Boolean)){if(seen.has(id))fail('API_PREVIEW_ROSTER_MISMATCH');seen.add(id);}
 // Swiss first-round coverage includes its explicit bye. Elimination sources
 // can omit automatic bye matches; never invent them or reject valid brackets.
 if(!first.length||source.kind==='swiss'&&seen.size!==source.entryIds.length)fail('API_PREVIEW_NOT_AVAILABLE');
}
export function previewFingerprint(sources){return hash(sources.map(s=>({slug:s.slug,plan:s.planFingerprint,settings:s.remote.settings,entries:s.remote.entries.map(e=>[e.id,e.externalId,e.seed]),matches:s.remote.matches.map(m=>[m.id,m.round,m.a,m.b,m.scoreA,m.scoreB,m.winner,m.status])})));}
function assertNoSelfMatch(t,sources){
 const local=new Map(t.entries.map(e=>[e.id,e]));
 for(const source of sources){const map=assertSource(source);for(const m of source.remote.matches.filter(m=>m.round===1&&m.b)){
  const a=local.get(map.get(m.a))?.playerId,b=local.get(map.get(m.b))?.playerId;if(a&&b&&a===b)fail('SELF_SLOT_RULING_REQUIRED');
 }}
}
function state(t){if(t.apiGroups?.mode!=='challonge-api-groups')fail('API_GROUPS_NOT_PREPARED');return t.apiGroups;}
export function sourceSlug(t,token,label){return 'gg_glory_'+hash([t.id,token,label]).slice(0,32)+'_'+label.toLowerCase();}
async function newSource(t,provider,{label,kind,entries,fingerprint,token,onSource=async()=>{},onWriteAttempt=()=>{}}){
 const source={label,kind,slug:sourceSlug(t,token,label),...(provider.connectionContext?{providerContext:provider.connectionContext}:{}),entryIds:entries.map(e=>e.id),planFingerprint:fingerprint,status:'creating'};
 t.apiGroups.pendingSources||=[];t.apiGroups.pendingSources.push(source);await onSource(source,t);
 const suffix=' · '+(kind==='swiss'?'Group '+label:t.format==='elimination'?'Single Elimination':'Final');
 const config={...t,format:kind==='swiss'?'swiss':'elimination',groupCount:1,slug:source.slug,title:t.title.slice(0,120-suffix.length)+suffix,placementThrough:kind==='swiss'?0:t.placementThrough};
 const settings=providerSettings(config,entries.length);settings.private=true;
 settings.notifications={upon_matches_open:false,upon_tournament_ends:false};settings.registration_options={open_signup:false};
 onWriteAttempt();const created=await provider.create(settings);if(created!==source.slug)fail('CHALLONGE_CREATE_NOT_VERIFIED');
 source.status='created';await onSource(source,t);
 onWriteAttempt();await provider.participants(source.slug,entries);
 // Some tournaments expose the selected criteria only after the first
 // pairings exist. Keep a recoverable preview; release always rechecks.
 await readForPreparation(source,t,provider,'pending',{onSource,onWriteAttempt});
 assertSourceSettings(source,t,{draftPreview:true});
 if(source.remote.state!=='pending')fail('CHALLONGE_STATE_CONFLICT');
 onWriteAttempt();await provider.control(source.slug,'start');
 await readForPreparation(source,t,provider,'underway',{onSource,onWriteAttempt});
 requireFreshPreview(source,t,{draftPreview:true});
 source.status='prepared';await onSource(source,t);return source;
}
export function updateProjection(t){
 const g=state(t),sources=g.sources||[],final=g.finalSource,all=[...sources,...(final?[final]:[])];
 const entries=active(t).map(e=>({id:e.id,externalId:e.id,displayName:display(e),groupId:e.group||'A',seed:t.seedOrder?.indexOf(e.id)+1,statistics:{},rank:null}));
 const matches=[],stages=[],rows=[];let standingsAvailable=true,pendingRoundSync=false,oldest=Infinity;
 const decisions=t.tieBreaks&&t.manualTieOrders?tieCases(t).filter(c=>c.order):[];
 for(const source of all){
  if(!g.dirty)checkRounds(source,t);
  const map=assertSource(source),swiss=source.kind==='swiss',grouped=swiss&&t.format==='swiss_cut';
  for(const m of source.remote.matches){
   const id=source.slug+':'+m.id,live=t.liveMatches?.[id],battle=t.battleHistory?.[id]||live?.battle;
   const resultReviewPending=m.status==='complete'&&live?.stadiumId&&battle&&battle.syncState!=='verified'&&!battle.completedAt;
   // A provider may have accepted an uncertain write. Keep its raw result in
   // source.remote, but do not announce completion or release the local Stadium
   // until the requested score and winner have been explicitly verified.
   matches.push({...clone(m),id,a:map.get(m.a),b:m.b?map.get(m.b):null,winner:resultReviewPending?null:m.winner?map.get(m.winner):null,scoreA:resultReviewPending?null:m.scoreA,scoreB:resultReviewPending?null:m.scoreB,status:resultReviewPending?'pending':m.status,...(resultReviewPending?{resultReviewPending:true}:{}),groupId:swiss?source.label:null,stage:swiss?'swiss':'elimination',sourceSlug:source.slug,sourceMatchId:m.id,sourceA:m.a,sourceB:m.b});
  }
  const standings=source.remote.standings;
  const waiting=source.remote.standingsPending===true;
  if(waiting)pendingRoundSync=true;
  if(!standings?.available||standings.stale){standingsAvailable=false;continue;}
  const stamp=Date.parse(standings.fetchedAt||source.remote.syncedAt);
  if(Number.isFinite(stamp))oldest=Math.min(oldest,stamp);
  const sourceStage=standings.stages.find(s=>s.stage==='final');
  if(!sourceStage){standingsAvailable=false;continue;}
  stages.push({...clone(sourceStage),stage:grouped?'group':'final',groupId:grouped?source.label:null,name:grouped?'Group '+source.label:sourceStage.name,pendingRoundSync:waiting});
  const official=standings.rows.filter(r=>r.stage==='final');
  const applied=swiss?decisions.filter(c=>c.group===source.label):[];
  const displayed=applied.length?orderedRows(t,source,official):official;
  for(const [index,row] of displayed.entries()){
   const localID=map.get(row.participantId);if(!localID)fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
   const ruled=applied.some(c=>c.ids.includes(localID)),rank=ruled?index+1:row.rank;
   rows.push({...clone(row),...(ruled?{rank,providerRank:row.rank,manualTieBreak:true}:{}),participantId:localID,stage:grouped?'group':'final',groupId:grouped?source.label:null});
   if(!grouped){const e=entries.find(e=>e.id===localID);if(e)e.rank=rank;}
  }
 }
 const remoteState={prepared:'pending',live:t.format==='swiss_cut'?'group_stages_underway':'underway',final_prepared:'group_stages_finalized',final_live:'underway',complete:'complete'}[g.status];
 t.remote={id:t.id,slug:null,title:t.title,state:remoteState,format:t.format,settings:{engineMode:'api-groups',...(t.format==='swiss_cut'?{groupStage:{swiss_rounds:t.swissRounds,participant_count_to_advance_per_group:t.cut}}:{})},entries,matches,standings:{available:standingsAvailable,source:'challonge-v2.1',fetchedAt:new Date().toISOString(),stale:false,finalStageReady:t.format==='elimination'||!!final,stages,rows},syncedAt:new Date().toISOString()};
 // The table is a real provider snapshot, not a calculated live ranking.
 // Only its display is stale. Retain its verified column order for this round.
 if(Number.isFinite(oldest))t.remote.standings.fetchedAt=new Date(oldest).toISOString();
 if(pendingRoundSync)Object.assign(t.remote.standings,{stale:true,pendingRoundSync:true});
 if(t.tieBreaks&&t.format!=='elimination'){
  const verified=!g.dirty&&sources.length===(t.format==='swiss_cut'?t.groupCount:1)&&sources.every(s=>s.kind==='swiss'&&checkTieBreaks(s.remote,t.tieBreaks)==='verified');
  t.remote.settings.swissTieBreaks={order:[...t.tieBreaks],verified};
 }
 t.status=g.status==='prepared'?'draft':g.status==='complete'?'ended':'live';t.stage=t.format==='elimination'||t.format==='swiss_cut'&&['final_prepared','final_live','complete'].includes(g.status)?'elimination':'swiss';
 t.rounds=[...new Set(matches.map(m=>m.stage+':'+m.round))].map(key=>{const [stage,round]=key.split(':');return{stage,number:Number(round),matches:matches.filter(m=>m.stage===stage&&m.round===Number(round))};});
 // Only verified completed matches release their physical Stadium. Uncertain
 // Finish submissions remain pending in this projection until result review.
 for(const m of matches)if(['complete','bye'].includes(m.status)&&t.liveMatches)delete t.liveMatches[m.id];
 delete t.sourceSlug;return t;
}
export async function prepareGroups(t,provider,{generationToken=randomUUID(),onSource,onWriteAttempt}={}){
 if(t.apiGroups&&t.apiGroups.status!=='prepared')fail('DRAFT_REQUIRED');
 if(t.apiGroups?.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 const plan=plans(t),old=t.apiGroups;
 if(!old)t.apiGroups={mode:'challonge-api-groups',status:'prepared',generation:0,sources:[],retiredSources:[]};
 const g=t.apiGroups,prepared=[];
 for(const p of plan){
  const existing=g.sources.find(s=>s.kind===p.kind&&s.label===p.label&&s.planFingerprint===p.fingerprint);
  if(existing){await readForPreparation(existing,t,provider,'underway',{onSource,onWriteAttempt,reuse:true});requireFreshPreview(existing,t,{draftPreview:true});prepared.push(existing);}
  else prepared.push(await newSource(t,provider,{label:p.label,kind:p.kind,entries:p.entries,fingerprint:p.fingerprint,token:generationToken,onSource,onWriteAttempt}));
 }
 g.retiredSources.push(...g.sources.filter(s=>!prepared.some(p=>p.slug===s.slug)).map(s=>({label:s.label,slug:s.slug,kind:s.kind,entryIds:s.entryIds})));
 Object.assign(g,{sources:prepared,generation:g.generation+1,status:'prepared',dirty:false,planFingerprint:apiPlanFingerprint(t),previewFingerprint:previewFingerprint(prepared),pendingSources:[]});
 return updateProjection(t);
}
export async function verifyAndRelease(t,provider,fingerprint){
 const g=state(t);if(g.status!=='prepared'||g.dirty||g.planFingerprint!==apiPlanFingerprint(t))fail('API_PREVIEW_CHANGED');
 if(!fingerprint||fingerprint!==g.previewFingerprint)fail('API_PREVIEW_CHANGED');
 for(const source of g.sources){source.remote=await provider.read(source.slug);requireFreshPreview(source,t);}
 if(previewFingerprint(g.sources)!==fingerprint)fail('API_PREVIEW_CHANGED');
 assertNoSelfMatch(t,g.sources);
 g.status='live';return updateProjection(t);
}
export async function refreshGroups(t,provider){
 const g=state(t);for(const source of [...g.sources,...(g.finalSource?[g.finalSource]:[])]){source.remote=await provider.read(source.slug);assertSource(source);checkRounds(source,t);}
 if(g.status==='prepared'&&previewFingerprint(g.sources)!==g.previewFingerprint)g.dirty=true;
 return updateProjection(t);
}
// Keep the exact provider roster and settings from release/round sync. Its
// timestamp is never extended by a match write. On either read path
// a score is sent only after a fresh check, and never automatically retried.
const FULL_SNAPSHOT_MS=5*60*1000;
const samePair=(a,b)=>a&&b&&a.id===b.id&&a.a===b.a&&a.b===b.b&&a.round===b.round&&a.stage===b.stage;
function validateScoreSnapshot(source,t){
 assertSource(source);
 assertSourceSettings(source,t);
 if(source.remote.slug!==source.slug)fail('CHALLONGE_STALE_MATCH');
}
async function verifiedMatchReceipt(provider,source,original,result){
 const {data}=result||{},x=data?.attributes;
 if(data?.id!=null&&String(data.id)!==original.id)fail('CHALLONGE_WRITE_NOT_VERIFIED');
 if(x?.state&&x.state!=='complete')fail('CHALLONGE_WRITE_NOT_VERIFIED');
 const complete=data?.id!=null&&x?.state==='complete'&&x.round!=null&&Object.hasOwn(x,'winner_id')
  &&(x.points_by_participant?.length===2||x.score_in_sets?.length);
 const receipt=complete?result:await provider.readMatch(source.slug,original.id);
 return singleMatch(source.remote,receipt);
}
async function reloadScoreSource(source,t,provider){
 const prior=source.remote;
 const snapshot=await provider.read(source.slug);
 if(prior.id!=null&&snapshot.id!==prior.id)fail('CHALLONGE_STALE_MATCH');
 validateScoreSnapshot({...source,remote:snapshot},t);
 source.remote=snapshot;
}
async function inspectScoreMatch(source,t,provider,cached){
 const r=source.remote,age=Date.now()-Date.parse(r.syncedAt);
 if(typeof provider.readMatch==='function'&&r.state==='underway'&&age>=0&&age<FULL_SNAPSHOT_MS){
  validateScoreSnapshot(source,t);
  return singleMatch(r,await provider.readMatch(source.slug,cached.id));
 }
 await reloadScoreSource(source,t,provider);
 return source.remote.matches.find(x=>x.id===cached.id);
}
function hasMoreInRound(source,match){
 return source.kind==='swiss'&&source.remote.matches.some(other=>
  other.id!==match.id&&other.b&&other.round===match.round&&other.status==='pending');
}
export async function scoreGroup(t,provider,id,a,b,{onWriteAttempt=()=>{}}={}){
 const g=state(t);if(!['live','final_live'].includes(g.status)||g.dirty)fail('API_MATCHES_NOT_RELEASED');
 const m=t.remote?.matches.find(m=>m.id===id),expectedStage=g.status==='final_live'||t.format==='elimination'?'elimination':'swiss';if(!m?.b||m.status!=='pending'||m.stage!==expectedStage)fail('MATCH_UNAVAILABLE');
 if(m.stage==='swiss'&&numberValue(m.round)>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 const target=m.stage==='swiss'?t.targetScore||4:t.finalTargetScore||4;
 if(![a,b].every(n=>Number.isInteger(n)&&n>=0&&n<=target+2)||a===b&&!(m.stage==='swiss'&&t.allowDraws)||a!==b&&(Math.max(a,b)<target||Math.min(a,b)>=target))fail('INVALID_SCORE');
 const source=[...g.sources,...(g.finalSource?[g.finalSource]:[])].find(s=>s.slug===m.sourceSlug);if(!source)fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
 const cached=source.remote.matches.find(x=>x.id===m.sourceMatchId),matchHash=x=>hash([x?.id,x?.a,x?.b,x?.scoreA,x?.scoreB,x?.winner,x?.status]);
 if(!cached?.b||cached.status!=='pending'||cached.round!==m.round||cached.stage!==m.stage)fail('CHALLONGE_STALE_MATCH');
 const original=await inspectScoreMatch(source,t,provider,cached);
 if(!samePair(original,cached)||original.status!=='pending'||original.a!==m.sourceA||original.b!==m.sourceB||matchHash(original)!==matchHash(cached))fail('CHALLONGE_STALE_MATCH');
 const partial=typeof provider.readMatch==='function'&&hasMoreInRound(source,original);
 onWriteAttempt();
 const result=await provider.score(source.slug,original,a,b);
 let saved;
 if(partial){
  // A bare success acknowledgement is not evidence of a saved score.
  // A read-only lookup is safe. A second PUT is not.
  saved=await verifiedMatchReceipt(provider,source,original,result);
 }else{
  // Challonge alone generates the next Swiss round and elimination bracket.
  await reloadScoreSource(source,t,provider);
  saved=source.remote.matches.find(x=>x.id===original.id);
 }
 if(!samePair(saved,original)||saved.status!=='complete'||saved.scoreA!==a||saved.scoreB!==b||saved.winner!==(a===b?null:a>b?original.a:original.b))fail('CHALLONGE_WRITE_NOT_VERIFIED');
 if(partial){
  const target=source.remote.matches.find(x=>x.id===original.id);
  Object.assign(target,saved);
  source.remote.standingsPending=true;
 }
 return updateProjection(t);
}
export function qualifiers(t){
 const g=state(t),groups=[];
 for(const source of g.sources){
  checkRounds(source,t);
  if(!['awaiting_review','complete'].includes(source.remote.state)||source.remote.matches.some(m=>m.b&&m.status!=='complete'))fail('CHALLONGE_ROUND_INCOMPLETE');
  const standings=source.remote.standings;if(!standings?.available||standings.stale||source.remote.standingsPending)fail('CHALLONGE_STANDINGS_REQUIRED');
  const rows=standings.rows.filter(r=>r.stage==='final'),map=assertSource(source);
  // Preserve official order except for explicit, validated decisions
  // within a cohort tied across every one of the official criteria.
  if(rows.length!==source.entryIds.length||rows.some((r,index)=>!Number.isInteger(r.rank)||!map.has(r.participantId)||index>0&&r.rank<rows[index-1].rank)||new Set(rows.map(r=>r.participantId)).size!==rows.length)fail('CHALLONGE_INVALID_STANDINGS');
  if(t.tieBreaks)assertSourceSettings(source,t);
  const selected=t.tieBreaks?orderedRows(t,source,rows,{requireDecision:true}):rows;
  if(rows[t.cut]&&rows[t.cut-1]?.rank===rows[t.cut].rank&&(!t.tieBreaks||!tieCases(t).some(c=>c.group===source.label&&c.order&&c.required)))fail('API_QUALIFIER_TIE_REQUIRES_RULING');
  groups.push(selected.slice(0,t.cut).map(r=>map.get(r.participantId)));
 }
 return Array.from({length:t.cut},(_,i)=>groups.map(group=>group[i])).flat();
}
export async function prepareFinal(t,provider,{generationToken=randomUUID(),seedOrder,onSource,onWriteAttempt}={}){
 const g=state(t);if(t.format!=='swiss_cut')fail('API_TWO_STAGE_REQUIRED');if(!['live','final_prepared'].includes(g.status))fail('API_SWISS_STAGE_REQUIRED');
 if(g.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 if(g.status==='final_prepared'&&g.finalSource&&scored(g.finalSource))fail('API_PREVIEW_ALREADY_SCORED');
 for(const source of g.sources){source.remote=await provider.read(source.slug);assertSource(source);}
 const selected=qualifiers(t),order=seedOrder||selected;
 if(order.length!==selected.length||new Set(order).size!==selected.length||order.some(id=>!selected.includes(id)))fail('API_INVALID_FINAL_SEEDS');
 if(order.length<2)fail('API_FINAL_AT_LEAST_TWO');
 const byID=new Map(t.entries.map(e=>[e.id,e]));
 const final=await newSource(t,provider,{label:'FINAL',kind:'elimination',entries:order.map(id=>byID.get(id)),fingerprint:hash(order),token:generationToken,onSource,onWriteAttempt});
 if(g.finalSource)g.retiredSources.push({label:'FINAL',slug:g.finalSource.slug,kind:'elimination',entryIds:g.finalSource.entryIds});
 Object.assign(g,{finalSource:final,status:'final_prepared',finalSeedOrder:order,previewFingerprint:previewFingerprint([final]),pendingSources:[]});
 return updateProjection(t);
}
export async function releaseFinal(t,provider,fingerprint){
 const g=state(t);if(g.status!=='final_prepared'||!fingerprint||fingerprint!==g.previewFingerprint)fail('API_PREVIEW_CHANGED');
 g.finalSource.remote=await provider.read(g.finalSource.slug);requireFreshPreview(g.finalSource,t);
 if(previewFingerprint([g.finalSource])!==fingerprint)fail('API_PREVIEW_CHANGED');
 assertNoSelfMatch(t,[g.finalSource]);
 g.status='final_live';return updateProjection(t);
}
export async function finalizeFinal(t,provider,{onWriteAttempt=()=>{}}={}){
 const g=state(t),standalone=t.format!=='swiss_cut';
 if(standalone?(g.status!=='live'||g.sources.length!==1||g.finalSource):g.status!=='final_live')fail('API_FINAL_STAGE_REQUIRED');
 if(g.dirty||g.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 const source=standalone?g.sources[0]:g.finalSource;source.remote=await provider.read(source.slug);assertSource(source);assertSourceSettings(source,t);
 if(!['awaiting_review','complete'].includes(source.remote.state)||source.remote.matches.some(m=>m.b&&m.status!=='complete'))fail('CHALLONGE_ROUND_INCOMPLETE');
 if(t.format==='swiss'&&t.tieBreaks)orderedRows(t,source,source.remote.standings?.rows?.filter(r=>r.stage==='final')??[],{requireDecision:true});
 if(source.remote.state!=='complete'){onWriteAttempt();await provider.control(source.slug,'finalize');}
 source.remote=await provider.read(source.slug);assertSource(source);if(source.remote.state!=='complete')fail('CHALLONGE_WRITE_NOT_VERIFIED');
 g.status='complete';return updateProjection(t);
}
