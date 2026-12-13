// Pure, server-side 3-on-3 deck scoring. Permissions, Stadium occupancy and
// final Challonge submission belong to the transactional caller.
import {randomUUID} from 'node:crypto';
export const FINISH_POINTS=Object.freeze({spin:1,over:2,burst:2,xtreme:3,draw:0});
const fail=code=>{throw Error(code);};
const side=value=>value==='a'||value==='b';
const validFinish=(finish,player)=>Object.hasOwn(FINISH_POINTS,finish)&&(finish==='draw'?player==null:side(player));
const clone=value=>structuredClone(value);
const safeID=value=>typeof value==='string'&&value.length>0&&value.length<=160;
const administrativeTypes=new Set(['no_show','withdrawal','disqualification']);
function validAdministrativeResult(value,target){return administrativeTypes.has(value?.rulingType)&&side(value.winner)&&[value.scoreA,value.scoreB].every(score=>Number.isInteger(score)&&score>=0&&score<=target+2)&&value.scoreA!==value.scoreB&&Math.max(value.scoreA,value.scoreB)>=target&&Math.min(value.scoreA,value.scoreB)<target&&(value.winner==='a'?value.scoreA>value.scoreB:value.scoreB>value.scoreA);}
function timestamp(now){const value=new Date(now);if(!Number.isFinite(value.getTime()))fail('INVALID_BATTLE_TIME');return value.toISOString();}
function targetValue(value){if(!Number.isInteger(value)||value<1||value>100)fail('INVALID_BATTLE_TARGET');return value;}
function battle(live){const b=live?.battle;if(!b||b.version!==1||!Array.isArray(b.events)||typeof b.arrivals?.a!=='boolean'||typeof b.arrivals?.b!=='boolean')fail('BATTLE_NOT_OPEN');return b;}
function sideSnapshot(value){
 if(!value||!safeID(value.leftParticipantId)||!safeID(value.rightParticipantId)||value.leftParticipantId===value.rightParticipantId||!Number.isSafeInteger(value.revision)||value.revision<0||value.viewpoint!=='judge_camera'||!['list_order','judge_swap'].includes(value.basis))fail('INVALID_BATTLE_SIDES');
 return {leftParticipantId:value.leftParticipantId,rightParticipantId:value.rightParticipantId,revision:value.revision,viewpoint:'judge_camera',basis:value.basis};
}
const sameSides=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
// Physical positions are independent of canonical A/B, scores and provider seeds.
// judge_camera means Judge facing the Stadium; no camera device is assumed.
export function physicalSides(match,live){
 if(!safeID(match?.a)||!safeID(match?.b)||match.a===match.b)return null;
 const stored=live?.battle?.sides;
 const value=stored?sideSnapshot(stored):{leftParticipantId:match.a,rightParticipantId:match.b,revision:0,viewpoint:'judge_camera',basis:'list_order'};
 if(![match.a,match.b].includes(value.leftParticipantId)||![match.a,match.b].includes(value.rightParticipantId))fail('INVALID_BATTLE_SIDES');
 return value;
}
function ledger(live){
 const b=battle(live),ids=new Set(),finishes=new Map(),voided=new Set(),administrative=new Map(),voidedAdministrative=new Set(),rows=[];let finishA=0,finishB=0,a=0,c=0,currentAdministrative=null,recordedSides=null;
 for(const event of b.events){
  if(!safeID(event.id)||ids.has(event.id))fail('INVALID_BATTLE_HISTORY');ids.add(event.id);
  if(event.type==='swap_sides'){
   const before=sideSnapshot(event.beforeSides),after=sideSnapshot(event.sides);
   if(recordedSides&&!sameSides(recordedSides,before)||after.revision!==before.revision+1||after.basis!=='judge_swap'||after.leftParticipantId!==before.rightParticipantId||after.rightParticipantId!==before.leftParticipantId)fail('INVALID_BATTLE_HISTORY');recordedSides=after;
  }else if(event.sides){const snapshot=sideSnapshot(event.sides);if(recordedSides&&!sameSides(recordedSides,snapshot))fail('INVALID_BATTLE_HISTORY');recordedSides=snapshot;}
  if(event.type==='finish'){
   if(!validFinish(event.finish,event.side))fail('INVALID_BATTLE_HISTORY');
   const points=FINISH_POINTS[event.finish];if(event.side==='a')finishA+=points;if(event.side==='b')finishB+=points;finishes.set(event.id,{side:event.side,points});
  }else if(event.type==='void_finish'){
   const previous=finishes.get(event.targetEventId);if(!previous||voided.has(event.targetEventId))fail('INVALID_BATTLE_HISTORY');voided.add(event.targetEventId);
   if(previous.side==='a')finishA-=previous.points;if(previous.side==='b')finishB-=previous.points;
  }else if(event.type==='administrative_result'){
   if(!Number.isInteger(event.target)||event.target<1||event.target>100||!validAdministrativeResult(event,event.target)||currentAdministrative)fail('INVALID_BATTLE_HISTORY');administrative.set(event.id,event);currentAdministrative=event;
  }else if(event.type==='void_administrative_result'){
   if(!administrative.has(event.targetEventId)||voidedAdministrative.has(event.targetEventId)||currentAdministrative?.id!==event.targetEventId)fail('INVALID_BATTLE_HISTORY');voidedAdministrative.add(event.targetEventId);currentAdministrative=null;
  }else if(!['open_match','arrival','call_player','complete_match','swap_sides'].includes(event.type))fail('INVALID_BATTLE_HISTORY');
  a=currentAdministrative?currentAdministrative.scoreA:finishA;c=currentAdministrative?currentAdministrative.scoreB:finishB;
  rows.push({event,scoreAfterA:a,scoreAfterB:c});
 }
 if(b.sides&&recordedSides&&!sameSides(sideSnapshot(b.sides),recordedSides))fail('INVALID_BATTLE_HISTORY');
 return {a,b:c,rows,finishes,voided,administrativeResult:currentAdministrative,voidedAdministrative};
}
export function battleScores(live){if(!live?.battle)return{a:0,b:0};const value=ledger(live);return{a:value.a,b:value.b};}
export function hasAdministrativeResult(live){return !!live?.battle&&!!ledger(live).administrativeResult;}
function completion(live,target){const scores=battleScores(live),targetReached=scores.a>=target||scores.b>=target;return{scores,targetReached,winner:targetReached?(scores.a>scores.b?'a':scores.b>scores.a?'b':null):null};}
function publicReason(reason){
 if(typeof reason!=='string')return undefined;const clean=reason.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,160);
 return /(?:https?:|www\.|\S+@\S+|\+?\d[\d ()-]{6,}\d)/i.test(clean)?'Correction':clean;
}
export function publicBattle(live,{target=4,match=null}={}){
 if(!live?.battle)return{enabled:false};target=targetValue(target);const b=battle(live),value=ledger(live),state=completion(live,target);
 const completed=live.status==='complete'||b.syncState==='verified'||!!b.completedAt;
 const events=value.rows.map(({event:e,scoreAfterA,scoreAfterB})=>{
  const out={id:e.id,type:e.type,scoreAfterA,scoreAfterB,createdAt:e.createdAt};
  for(const key of ['side','finish','present','targetEventId'])if(e[key]!==undefined)out[key]=e[key];
  if(e.sides)out.sides=sideSnapshot(e.sides);
  if(e.type==='swap_sides')out.beforeSides=sideSnapshot(e.beforeSides);
  if(e.sides&&safeID(e.stadiumId))out.stadiumId=e.stadiumId;
  if(e.type==='finish'){out.points=FINISH_POINTS[e.finish];out.voided=value.voided.has(e.id);}
  if(e.type==='void_finish'||e.type==='void_administrative_result')out.reason=publicReason(e.reason);
  if(e.type==='administrative_result'){out.rulingType=e.rulingType;out.winner=e.winner;out.scoreA=e.scoreA;out.scoreB=e.scoreB;out.reason=publicReason(e.reason);out.voided=value.voidedAdministrative.has(e.id);}
  return out;
 });
 const ruling=value.administrativeResult,administrativeResult=ruling?{id:ruling.id,rulingType:ruling.rulingType,winner:ruling.winner,scoreA:ruling.scoreA,scoreB:ruling.scoreB,reason:publicReason(ruling.reason)}:null;
 return{enabled:true,version:1,sides:match?physicalSides(match,live):b.sides?sideSnapshot(b.sides):null,canSwapSides:false,arrivals:clone(b.arrivals),scores:state.scores,scoreA:state.scores.a,scoreB:state.scores.b,target,targetReached:state.targetReached,winner:state.winner,administrativeResult,canComplete:state.targetReached&&(b.arrivals.a&&b.arrivals.b||!!ruling)&&!completed&&!b.completionRequested,completed,syncState:completed?'verified':b.syncState||'draft',events};
}
export function applyBattleCommand(match,live,command,{actorId,stadiumId,target=4,now=Date.now(),eventId=randomUUID(),recallCooldownMs=15000,canAdjudicate=false}={}){
 target=targetValue(target);if(!safeID(actorId))fail('BATTLE_ACTOR_REQUIRED');if(!safeID(eventId))fail('INVALID_BATTLE_EVENT_ID');
 if(!match?.id||!match.a||!match.b||['complete','bye','cancelled'].includes(match.status)||live?.status==='complete')fail('MATCH_UNAVAILABLE');
 if(!command||typeof command.type!=='string')fail('INVALID_BATTLE_COMMAND');
 const next=clone(live||{}),createdAt=timestamp(now);let completionRequested=false;
 if(command.type==='open_match'){
  if(!safeID(stadiumId))fail('STADIUM_REQUIRED');
  if([next.stadiumId,match.stadiumId].some(id=>id!=null&&id!==stadiumId))fail('MATCH_ALREADY_ASSIGNED');
  if(next.battle){const state=completion(next,target);return{live:next,scores:state.scores,canComplete:state.targetReached&&(next.battle.arrivals.a&&next.battle.arrivals.b||hasAdministrativeResult(next))&&!next.battle.completionRequested&&!next.battle.completedAt,completionRequested:false};}
  const called=next.status==='called',lastCall=called&&Number.isFinite(Date.parse(next.lastCalledAt))?next.lastCalledAt:createdAt;
  next.stadiumId=stadiumId;next.status='called';if(!called)next.callSequence=(next.callSequence||0)+1;next.lastCalledAt=lastCall;next.lastCalledSide=null;
  // The initial call is for both players. It must not consume either player's
  // first specific recall; only repeated calls to that same player cool down.
  const sides=physicalSides(match,next);
  next.battle={version:1,sides,arrivals:{a:false,b:false},events:[{id:eventId,type:'open_match',actorId,createdAt,stadiumId,sides:clone(sides)}],openedBy:actorId,openedAt:createdAt,lastCalls:{},syncState:'draft'};
 }else{
  const b=battle(next);if(b.completedAt||b.completionRequested||['pending','syncing','verified','needs_review'].includes(b.syncState))fail('BATTLE_COMPLETION_PENDING');
  const derived=ledger(next);if(derived.rows.some(row=>row.event.id===eventId))fail('DUPLICATE_BATTLE_EVENT');
  const add=event=>b.events.push({id:eventId,...event,actorId,createdAt});
  if(derived.administrativeResult&&!['complete_match','void_administrative_result'].includes(command.type))fail('ADMINISTRATIVE_RESULT_LOCKED');
  if(command.type==='administrative_result'){
   if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');if(command.confirmed!==true)fail('ADMINISTRATIVE_CONFIRMATION_REQUIRED');
   if(!validAdministrativeResult(command,target))fail('INVALID_ADMINISTRATIVE_RESULT');if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('ADMINISTRATIVE_REASON_REQUIRED');
   add({type:'administrative_result',rulingType:command.rulingType,winner:command.winner,scoreA:command.scoreA,scoreB:command.scoreB,target,reason:command.reason.trim()});
  }else if(command.type==='void_administrative_result'){
   if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');if(command.confirmed!==true)fail('ADMINISTRATIVE_CONFIRMATION_REQUIRED');
   if(!derived.administrativeResult||command.eventId!==derived.administrativeResult.id)fail('ADMINISTRATIVE_RESULT_NOT_FOUND');if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('ADMINISTRATIVE_REASON_REQUIRED');
   add({type:'void_administrative_result',targetEventId:command.eventId,reason:command.reason.trim()});
  }else if(command.type==='arrival'){
   if(!side(command.side)||typeof command.present!=='boolean')fail('INVALID_PLAYER_ARRIVAL');
   if(command.present===false&&b.events.some(event=>event.type==='finish'))fail('ARRIVAL_LOCKED');
   if(b.arrivals[command.side]!==command.present){b.arrivals[command.side]=command.present;add({type:'arrival',side:command.side,present:command.present});}
   next.status=b.arrivals.a&&b.arrivals.b?'in_progress':'called';
  }else if(command.type==='call_player'){
   if(!side(command.side))fail('INVALID_PLAYER_SIDE');if(b.arrivals[command.side])fail('PLAYER_ALREADY_PRESENT');
   if(!Number.isFinite(recallCooldownMs)||recallCooldownMs<0)fail('INVALID_RECALL_COOLDOWN');
   const previous=b.lastCalls?.[command.side];if(previous&&Date.parse(createdAt)-Date.parse(previous)<recallCooldownMs)fail('RECALL_COOLDOWN');
   b.lastCalls||={};b.lastCalls[command.side]=createdAt;next.status='called';next.callSequence=(next.callSequence||0)+1;next.lastCalledAt=createdAt;next.lastCalledSide=command.side;add({type:'call_player',side:command.side});
  }else if(command.type==='swap_sides'){
   if(!safeID(next.stadiumId)||!['called','in_progress'].includes(next.status))fail('BATTLE_NOT_OPEN');
   if(derived.a>=target||derived.b>=target)fail('TARGET_ALREADY_REACHED');
   const beforeSides=physicalSides(match,next);if(!beforeSides)fail('INVALID_BATTLE_SIDES');
   b.sides={...beforeSides,leftParticipantId:beforeSides.rightParticipantId,rightParticipantId:beforeSides.leftParticipantId,revision:beforeSides.revision+1,basis:'judge_swap'};
   add({type:'swap_sides',stadiumId:next.stadiumId,beforeSides:clone(beforeSides),sides:clone(b.sides)});
  }else if(command.type==='finish'){
   if(!b.arrivals.a||!b.arrivals.b||next.status!=='in_progress')fail('BOTH_PLAYERS_REQUIRED');
   if(derived.a>=target||derived.b>=target)fail('TARGET_ALREADY_REACHED');
   if(!validFinish(command.finish,command.side))fail('INVALID_FINISH');
   b.sides=physicalSides(match,next);add({type:'finish',side:command.finish==='draw'?null:command.side,finish:command.finish,points:FINISH_POINTS[command.finish],stadiumId:next.stadiumId,sides:clone(b.sides)});
  }else if(command.type==='void_finish'){
   if(!safeID(command.eventId)||!derived.finishes.has(command.eventId))fail('FINISH_NOT_FOUND');if(derived.voided.has(command.eventId))fail('FINISH_ALREADY_VOIDED');
   if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('CORRECTION_REASON_REQUIRED');
   add({type:'void_finish',targetEventId:command.eventId,reason:command.reason.trim()});
  }else if(command.type==='complete_match'){
   if(command.confirmed!==true)fail('RESULT_CONFIRMATION_REQUIRED');
   if(derived.administrativeResult){if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');}else if(!b.arrivals.a||!b.arrivals.b||next.status!=='in_progress')fail('BOTH_PLAYERS_REQUIRED');
   if(derived.a<target&&derived.b<target)fail('TARGET_NOT_REACHED');if(derived.a===derived.b)fail('MATCH_WINNER_REQUIRED');
   b.completionRequested=true;b.completionRequestedAt=createdAt;b.syncState='pending';completionRequested=true;add({type:'complete_match'});
  }else fail('INVALID_BATTLE_COMMAND');
 }
 const result=completion(next,target);
 return{live:next,scores:result.scores,canComplete:result.targetReached&&(next.battle.arrivals.a&&next.battle.arrivals.b||hasAdministrativeResult(next))&&!next.battle.completionRequested,completionRequested};
}
