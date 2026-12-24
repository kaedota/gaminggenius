import {createAPI as createGloryAPI} from '/glory/transport.mjs?v=20261215-region';
import {matchPush} from '/glory/push.mjs';
import {receiveBattleSession} from './staff-session.mjs';
import {createBattleAPI} from './battle-transport.mjs?v=20261215-instant';
import {stadiumTitle} from './stadium-names.mjs?v=20261214-stage-names';
import {gridColumns} from './stadiums.mjs';
const announcedPersonalCalls=new Set();
const $=s=>document.querySelector(s),roomId=new URLSearchParams(location.search).get('tournament')||(/^\/battle-room\/([a-zA-Z0-9_-]+)\/?$/.exec(location.pathname)?.[1])||'';
if(!/^[A-Za-z0-9_-]{1,100}$/.test(roomId)){location.replace('/glory/');throw Error('请选择正确赛事。');}
const gloryEmbedded=parent!==window&&new URLSearchParams(location.search).get('embed')==='1';
const workspaceEmbedded=gloryEmbedded&&new URLSearchParams(location.search).get('workspace')==='1';
if(workspaceEmbedded)document.documentElement.classList.add('glory-workspace-embed');
function workspaceNotice(type,detail={}){if(gloryEmbedded)parent.postMessage({type,roomId,...detail},location.origin);}
const sessionId=sessionStorage.getItem('gg-br-session')||crypto.randomUUID();sessionStorage.setItem('gg-br-session',sessionId);
let judgeFactor=null;let embeddedSession=false,roomSessionBridge=null;let state,client=null,token=null,previewToken=null,role='spectator',busy=false,pending=null,replyTo=null,lastCall='',pollTimer,scrollPinned=true,newCount=0;
let messages=new Map(),oldest=null,historyMode=false,latestData=[],latestSeen=0n,matchOffset=0,memberOffset=0,selectedGroup=null,competitionOffset=0,detailMatchId=null,judgeMatchId=null,selectedStadium=null;
let qxView;
let refreshSerial=0,appliedRefreshIdentity=null,detailLoading=false,detailLoadError='',openedAwaitingRead=null;
let requestedControls=false;let judgeDirectory=null,directoryLoading=false,directoryError='',directoryDraft={accountId:'',displayName:''};const assignmentDrafts=new Map();
const errorText={AUTH_REQUIRED:'请先登录 GG 账号。',VERIFIED_ACCOUNT_REQUIRED:'请先验证 GG 账号的邮箱。',ROOM_ARCHIVED:'本场聊天室已归档，只能阅读。',USER_MUTED:'你暂时被禁言，请联系工作人员。',USER_BANNED:'本场聊天室已封禁你的账号，只能阅读。',SLOW_MODE:'发言太快，请稍等再发送。',DUPLICATE_MESSAGE:'刚刚已发送相同内容。',EXTERNAL_LINK_BLOCKED:'本聊天室不允许发送外部链接。',PRIVATE_CONTACT_BLOCKED:'请勿公开邮箱或电话号码。',MODERATION_REVIEW_REQUIRED:'内容需要调整或由工作人员核对。',STADIUM_BUSY:'该 Stadium 仍被占用，请先完赛或安全转移。',PLAYER_BUSY:'这位选手另一 Slot 正在其他 Stadium，请先核对。',REVISION_CONFLICT:'现场状态已更新，请按最新状态重新操作。',JUDGE_HANDOVER_REQUIRED:'进行中的比赛更换主裁判须明确确认交接。',ARRIVAL_CONFIRMATION_REQUIRED:'请确认双方选手到齐。',RECALL_COOLDOWN:'请等15秒后再叫号。',SOURCE_MUTATION_NOT_CONFIGURED:'正式赛事控制尚未接入，此页面不能修改真实比赛。'};
Object.assign(errorText,{GG_BATTLE_REQUEST_UNCERTAIN:'连接中断，结果尚未确认。请以同一请求核对／重试，不要重新提交比分。',GG_REQUEST_TIMEOUT:'读取超时，正在重新连接。',GG_SESSION_CHANGED:'登录身份已变化，正在重新读取当前权限。',JUDGE_NOT_ASSIGNED:'你只能操作Admin 预先安排给你的 Stadium 比赛。',STAFF_MFA_REQUIRED:'工作人员请先完成 GG 登录和验证器验证。',CHALLONGE_RATE_LIMITED:'Challonge API 额度暂不可用，已保留比赛状态。',TOURNAMENT_NOT_LIVE:'这场比赛尚未确认开赛，暂不能叫号、开始或录分。'});
Object.assign(errorText,{BOTH_PLAYERS_REQUIRED:'请先分别确认两位选手已到场。',TARGET_NOT_REACHED:'尚未达到本场目标分数，不能结束比赛。',TARGET_ALREADY_REACHED:'已有选手达到目标分数，请核对后结束比赛。',BATTLE_COMPLETION_PENDING:'赛果正在同步核对，得分记录已保留，暂不能继续修改。',ARRIVAL_LOCKED:'已经开始计分，不能撤销到场记录。',PLAYER_ALREADY_PRESENT:'这位选手已经确认到场。',FINISH_ALREADY_VOIDED:'这次得分已经撤销，请查看最新得分过程。',CORRECTION_REASON_REQUIRED:'请填写不超过160字的更正原因。',BATTLE_NOT_OPEN:'请先点击 Play 打开本场比赛。'});
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function btn(text,fn){const n=el('button',text);n.type='button';n.onclick=fn;return n;}
const feedbackRoots=()=>['#feedback','#control-feedback','#room-feedback','#match-feedback','#judge-feedback'].map($).filter(Boolean);
let unsentNotice=null,requestIdentity=null;
function showUnsent(){
 if(!unsentNotice)return;
 for(const root of feedbackRoots()){
  const warning=el('span',unsentNotice,'control-status');
  warning.append(btn('已核对',()=>{
   unsentNotice=null;
   for(const parent of feedbackRoots())for(const n of parent.querySelectorAll('.unsent-notice'))n.remove();
  }));
  warning.className+=' unsent-notice';root.append(warning);
 }
}
function note(text,retry=true){
 for(const root of feedbackRoots()){
  root.textContent=text;
  if(!retry||!pending)continue;
  const request=pending,op=request.command.operation;
  const m=op?.matchId?matchById(op.matchId):null;
  const label=m?' · '+playerName(m,'a')+' vs '+playerName(m,'b'):'';
  root.append(btn(request.command.type==='send'?'重试上次发送':'核对／重试上次操作'+label,()=>{
   if(pending!==request||busy)return;
   if(op?.matchId&&((judgeMatchId||detailMatchId)!==op.matchId||!$('#judge-dialog').open&&!$('#match-dialog').open)){
    note('请在原对局核对上次操作后再重试。');activateRoom('competition');void showMatch(op.matchId);return;
   }
   void command(request.command);
  }));
 }
 showUnsent();
}
const api=createBattleAPI({getToken:()=>token,getRoomId:()=>roomId});
const push=matchPush({api,getToken:()=>token,button:$('#push-enable'),status:$('#push-status')});
const directoryAPI=createGloryAPI({getToken:()=>token});
const quickOps=new Set(['open_match','arrival','call_player','finish','void_finish','swap_sides','administrative_result','void_administrative_result']);
const stamps=new Map();
const versionedOps=new Set(['open_match','arrival','call_player','finish','void_finish','swap_sides']);
const validScoreVersion=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
let partialRoom=null,waitingForScore=null;
function changed(section,values){
 const key=JSON.stringify(values);
 if(stamps.get(section)===key)return false;
 stamps.set(section,key);return true;
}
function scheduleRead(delay=6000){
 clearTimeout(pollTimer);
 // Pause unattended polling. A visible tab always catches up on return.
 if(document.visibilityState==='visible')pollTimer=setTimeout(refresh,delay);
}
// Only merge a projected, committed server result for this request. Never
// invent scores, advance a round, or retry a timed-out write with a new ID.
function acceptScore(patch,request,identity){
 const id=request.command.operation?.matchId,m=patch?.matchDetail;
 if(!request.fastScore||identity!==refreshIdentity()||appliedRefreshIdentity!==identity||
    !m?.battle?.enabled||!id||m.id!==id||patch.roomId!==roomId||patch.requestId!==request.requestId||
    !/^\d{1,30}$/.test(String(patch.revision))||!/^\d{1,30}$/.test(String(request.expected))||
    BigInt(patch.revision)<=BigInt(request.expected)||String(state.revision)!==String(request.expected)||
    (judgeMatchId||detailMatchId)!==id||!scoringAuthority())return false;
 const old=matchById(id);
 if(!old||playerName(old,'a')!==playerName(m,'a')||playerName(old,'b')!==playerName(m,'b')||
    (old.playerAId&&old.playerAId!==m.playerAId)||(old.playerBId&&old.playerBId!==m.playerBId))return false;
 const skipped=BigInt(patch.revision)>BigInt(request.expected)+1n;
 if(request.scoreVersion){
  if(patch.acknowledgedVersion!==request.scoreVersion||old.scoreVersion!==request.scoreVersion||
     !validScoreVersion(m.scoreVersion)||m.scoreVersion===request.scoreVersion)return false;
 }else if(skipped)return false;
 // A single updated match does not make the rest of the room current.
 if(skipped&&!partialRoom)partialRoom={id,base:state.revision};
 state.revision=String(patch.revision);
 state.matchDetail=m;
 if(state.competition)state.competition.matches=competitionMatches().map(x=>x.id===id?m:x);
 if(state.control?.matches)state.control.matches=state.control.matches.map(x=>x.id===id?m:x);
 detailLoading=false;detailLoadError='';openedAwaitingRead=null;
 return true;
}
function markSaving(on){
 for(const sel of ['#judge-scoreboard','#match-detail']){
  const root=$(sel);root.inert=on;root.setAttribute('aria-busy',String(on));
 }
 $('#send').disabled=on||!state?.viewer?.canChat;
}
// The panel may collect the next Finish (or the other player's arrival)
// while a save is in flight. Nothing speculative enters state or the public board.
// Every following write requires the preceding receipt and its NEW scoreVersion.
let acceptJudgeTap=null,recentFinish=null;
function repeatedFinish(c){
 const op=c?.operation,m=state?.matchDetail,r=recentFinish;
 return c?.type==='source'&&op?.type==='finish'&&r&&m?.id===op.matchId&&m.id===r.op.matchId&&
   m.scoreVersion===r.version&&m.stadiumId===r.stadiumId&&refreshIdentity()===r.identity&&
   op.side===r.op.side&&op.finish===r.op.finish&&Date.now()-r.at<900;
}
function allowedJudgeTap(op,m){
 const b=m?.battle;
 if(!m||!op||op.matchId!==m.id||!['a','b'].includes(op.side)||!m.stadiumId||
    !$('#judge-dialog').open||judgeMatchId!==m.id||!canJudgeMatch(m)||!b?.enabled||
    b.completed||b.targetReached||b.administrativeResult||['pending','syncing','needs_review'].includes(b.syncState))return false;
 if(op.type==='arrival')return op.present===true&&!arrived(b,op.side);
 return op.type==='finish'&&arrived(b,'a')&&arrived(b,'b')&&Object.hasOwn(finishPoints,op.finish);
}
function stageJudgeTaps(request,series,identity){
 const op=request.command.operation,m=state.matchDetail;
 if(!request.scoreVersion||request.scoreVersion!==m?.scoreVersion||!allowedJudgeTap(op,m))return;
 const root=$('#judge-scoreboard'),line=root.querySelector('.live-score');
 const fields=Object.fromEntries(Array.from(line?.children||[]).map(n=>[n.dataset.side,n]));
 const base={a:battleScore(m,'a'),b:battleScore(m,'b')},target=m.battle.target||4;
 if(!Number.isSafeInteger(target)||target<1||['a','b'].some(side=>
    !Number.isSafeInteger(base[side])||base[side]<0||base[side]>=target||fields[side]?.textContent!==String(base[side])))return;
 const eligible=op.type==='finish'?'finish':'arrival';
 const buttons=Array.from(root.querySelectorAll('button')).filter(n=>n.dataset.tap===eligible&&!n.disabled);
 if(!buttons.length)return;
 const feedback=$('#judge-feedback'),ordered=[op,...series.followers.map(c=>c.operation)];
 const totals={...base},present=new Set(),atTarget=()=>totals.a>=target||totals.b>=target;
 const add=item=>{if(eligible==='finish')totals[item.side]+=finishPoints[item.finish];else present.add(item.side);};
 for(const item of ordered)add(item);
 if(!series.lastTap)series.lastTap={op,at:Date.now()};
 // Keep all other controls locked, including swap, corrections and completion.
 root.inert=false;
 for(const n of root.querySelectorAll('button'))n.disabled=true;
 for(const n of root.querySelectorAll('.administrative-controls'))n.inert=true;
 function draw(slow=false){
  const last=ordered.at(-1);
  for(const [side,field] of Object.entries(fields)){
   if(totals[side]!==base[side]){field.textContent=String(totals[side]);field.dataset.saving='true';}
  }
  for(const button of buttons){
   button.disabled=atTarget()||present.has(button.dataset.side);
   if(present.has(button.dataset.side))button.textContent='到场确认中…';
  }
  const detail=eligible==='finish'?finishNames[last.finish]+' +'+finishPoints[last.finish]+' · '+totals[last.side]+' 分':'确认到场';
  feedback.textContent=playerName(m,last.side)+' · '+detail+'（'+(ordered.length>1?ordered.length+' 笔':'')+
   (slow?'等待确认，请勿重复点击':'保存中')+'）';
 }
 acceptJudgeTap=c=>{
  const next=c?.operation,prev=series.lastTap;
  if(c?.type!=='source'||next?.type!==eligible||!allowedJudgeTap(next,m)||atTarget()||present.has(next.side)||
     pending!==request||identity!==refreshIdentity()||state.matchDetail!==m)return;
  const now=Date.now();
  if(prev.op.side===next.side&&prev.op.finish===next.finish&&now-prev.at<900)return;
  series.lastTap={op:next,at:now};series.followers.push(c);ordered.push(next);add(next);draw();
 };
 draw();
 const slow=setTimeout(()=>{if(pending===request&&judgeMatchId===m.id)draw(true);},1800);
 return ()=>{
  clearTimeout(slow);acceptJudgeTap=null;
  for(const [side,field] of Object.entries(fields)){delete field.dataset.saving;field.textContent=String(base[side]);}
  for(const button of buttons){button.disabled=true;if(eligible==='arrival')button.textContent='确认到场';}
  root.inert=true;stamps.delete('dialog');
 };
}
function canContinueJudgeTaps(request,before,after,identity){
 const op=request.command.operation;
 if(!request.scoreVersion||identity!==refreshIdentity()||!validScoreVersion(after?.scoreVersion)||
    before.stadiumId!==after.stadiumId||before.battle.target!==after.battle.target||
    physicalOrder(before).left!==physicalOrder(after).left)return false;
 for(const side of ['a','b']){
  const points=op.type==='finish'&&op.side===side?finishPoints[op.finish]:0;
  if(battleScore(after,side)!==battleScore(before,side)+points||
     arrived(after.battle,side)!==(arrived(before.battle,side)||op.type==='arrival'&&op.side===side))return false;
 }
 return true;
}
let awaitingScoreRead=false,waitingRevision=null;
async function command(c){
 if(busy){acceptJudgeTap?.(c);return;}
 if(!pending&&repeatedFinish(c))return false;
 if(pending&&requestIdentity!==refreshIdentity()){
  pending=null;note('登录已变化，请核对最新赛况。上次操作不会自动重试。',false);await refresh();return false;
 }
 const series={followers:[],lastTap:null,receipt:null};
 for(;;){
  series.receipt=null;
  const ok=await submitCommand(c,series);
  if(!series.followers.length)return ok;
  const receipt=series.receipt,next=series.followers[0];
  if(!ok||!receipt||busy||pending||awaitingScoreRead||receipt.identity!==refreshIdentity()||
     appliedRefreshIdentity!==receipt.identity||state.matchDetail?.scoreVersion!==receipt.version||
     !allowedJudgeTap(next.operation,state.matchDetail)){
   const count=series.followers.length;
   const details=series.followers.map(({operation:op})=>{
    const m=matchById(op.matchId),name=m?playerName(m,op.side):op.side.toUpperCase();
    return name+' '+(finishNames[op.finish]||'确认到场');
   }).join('、');
   unsentNotice='后续 '+count+' 笔未提交（'+details+'），请核对原场次。';
   showUnsent();
   return false;
  }
  c=series.followers.shift();
 }
}
async function submitCommand(c,series){
 if(awaitingScoreRead){note('已保存，正在重新读取最新比分，请勿重复计分。',false);await refresh();return false;}
 if(pending&&JSON.stringify(pending.command)!==JSON.stringify(c)){note('上一项操作结果尚未确认，请先重试原操作。');return false;}
 const source=c.type==='source',fastScore=source&&quickOps.has(c.operation?.type),retry=!!pending;
 if(!pending){
  requestIdentity=refreshIdentity();
  const id=source?c.operation?.matchId:null;
  const version=fastScore&&versionedOps.has(c.operation?.type)&&state.matchDetail?.id===id&&
   id===(judgeMatchId||detailMatchId)&&appliedRefreshIdentity===refreshIdentity()?state.matchDetail.scoreVersion:null;
  // Keep non-scoring edits on the last full room revision until reconciliation.
  const expected=partialRoom&&id!==partialRoom.id?partialRoom.base:state.revision;
  pending={requestId:crypto.randomUUID(),expected,command:c,...(fastScore?{fastScore:true}:{}),
   ...(validScoreVersion(version)?{scoreVersion:version}:{})};
 }
 const request=pending,identity=refreshIdentity();
 busy=true;markSaving(true);
 if(source){clearTimeout(pollTimer);refreshSerial++;}
 note(c.type==='send'?'发送中…':c.operation?.type==='complete_match'?'正在向 Challonge 提交赛果…':c.operation?.type==='finish'?'正在保存得分…':'正在保存…',false);
 let saved=false,quick=false,restore;
 try{
  const before=state?.matchDetail;
  if(fastScore&&!retry)restore=stageJudgeTaps(request,series,identity);
  let reply;
  try{reply=await api('command',request);}
  finally{restore?.();}
  if(identity!==refreshIdentity()||pending!==request)return false;
  saved=true;pending=null;
  if(source&&c.operation?.type==='open_match')openedAwaitingRead=c.operation.matchId;
  if(c.type==='player_binding')clearPlayerBindingDraft();
  if(source&&['administrative_result','void_administrative_result'].includes(c.operation?.type))administrativeDraft=null;
  if(c.type==='send'){
   if(c.kind==='text'&&$('#text').value===c.text)$('#text').value='';
   if((c.replyTo||null)===replyTo){replyTo=null;$('#reply-label').hidden=true;}
  }
  quick=acceptScore(reply?.scoreUpdate,request,identity);
  if(quick){
   if(restore&&canContinueJudgeTaps(request,before,state.matchDetail,identity)){
    series.receipt={identity,version:state.matchDetail.scoreVersion};
    if(!series.followers.length&&c.operation.type==='finish')
     recentFinish={...series.lastTap,...series.receipt,stadiumId:before.stadiumId};
   }
   note('');return true;
  }
  awaitingScoreRead=source;
  waitingRevision=fastScore?String(request.expected):null;
  waitingForScore=request.scoreVersion&&['finish','void_finish','call_player','swap_sides'].includes(c.operation?.type)
   ?{id:c.operation.matchId,version:request.scoreVersion}:null;
  note(source?'已保存，正在更新赛表…':'',false);
  await refresh();
  if(awaitingScoreRead)note('已保存，等待服务器返回最新比分，请勿重复计分。',false);
  return !awaitingScoreRead;
 }catch(e){
  if(saved){awaitingScoreRead=source;waitingRevision=fastScore?String(request.expected):null;note('已保存，正在核对最新状态。',false);return false;}
  if(e.http||identity!==refreshIdentity())pending=null;
  note(errorText[e.message]||(!e.http?'连接中断，结果尚未确认，请核对原操作。':e.message));
  if(e.http)await refresh();return false;
 }finally{
  busy=false;markSaving(false);
  if(quick)scheduleRead(partialRoom?200:c.operation?.type==='finish'?3000:650);
  else if(source)scheduleRead(awaitingScoreRead?1000:6000);
  if(source){
   renderMatchDialogs();
   if(quick)renderCompetition();
  }
 }
}
function updateGrid(){if(!state)return;const cards=state.stadiums,root=$('#stadium-grid');root.style.setProperty('--columns',gridColumns(cards.length,root.clientWidth||innerWidth));root.replaceChildren();
 for(const s of cards){const card=el('article',undefined,'stadium '+s.colour+(!s.active?' inactive':''));card.dataset.stadium=s.id;card.append(el('strong',stadiumTitle(s,true),s.label==='STAGE'?'stage-title':undefined));if(s.judgeName)card.append(el('small','Judge '+s.judgeName,'judge-name'));const a=el('div',s.playerA,'player'),b=el('div',s.playerB,'player');a.title=s.playerA;b.title=s.playerB;card.append(a,el('span','VS','vs'),b);root.append(card);}
 $('#stadium-count').textContent='('+cards.length+')';
 const calls=state.myCalls||[],place=c=>stadiumTitle({label:c.stadiumLabel,number:c.stadiumNumber},true),waiting=c=>c.status!=='in_progress',callKey=c=>`${c.matchId}:${c.callSequence}:${c.stadiumId}`;
 const own=$('#stadium-personal'),hasOwnCall=calls.length>0;own.hidden=!hasOwnCall;own.textContent=calls.map(c=>(waiting(c)?'轮到你了':'你的比赛进行中')+' · '+place(c)).join(' / ');
 $('#stadium-section').classList.toggle('your-match',hasOwnCall);
 const key=calls.map(c=>`${callKey(c)}:${c.status||'called'}:${c.stadiumLabel||c.stadiumNumber}`).join('|');
 if(key!==lastCall){if(!lastCall)announcedPersonalCalls.clear();const personal=$('#personal'),newCall=calls.some(c=>waiting(c)&&!announcedPersonalCalls.has(callKey(c)));personal.setAttribute('aria-live',newCall?'assertive':'polite');personal.replaceChildren();for(const c of calls){const isNewCall=waiting(c)&&!announcedPersonalCalls.has(callKey(c)),n=el('div',undefined,'call-alert');n.dataset.status=c.status||'called';n.setAttribute('role',isNewCall?'alert':'status');n.append(el('span',waiting(c)?'YOUR MATCH · 轮到你了':'YOUR MATCH IN PROGRESS · 你的比赛进行中'),el('b',place(c)));personal.append(n);if(waiting(c))announcedPersonalCalls.add(callKey(c));}lastCall=key;document.title=hasOwnCall?(calls.some(waiting)?'轮到你了':'你的比赛进行中')+' · Glory Go':'Glory Go';if(!hasOwnCall)announcedPersonalCalls.clear();}
}
function renderChatPermission({viewer,archived}){
 const blocked=archived?'ROOM_ARCHIVED':viewer?.chatBlock;
 const enabled=!!viewer?.canChat&&!blocked;
 $('#send').disabled=!enabled||busy;
 if(!changed('chat-permission',[viewer?.accountId,viewer?.displayName,enabled,blocked]))return;
 const hint=$('#chat-permission');
 $('#text').disabled=!enabled;
 $('#emote-toggle').disabled=!enabled;
 if(!enabled){
  $('#emote-picker').hidden=true;
  $('#reply-label').hidden=true;
  replyTo=null;
 }
 if(!viewer&&!blocked){
  $('#text').placeholder='登录 GG 即可聊天';
  hint.replaceChildren(btn('GG 登录',()=>$('#login').click()),document.createTextNode('游客可以阅读，登录即可发言。'));
 }else if(!enabled){
  $('#text').placeholder='聊天室只读';
  hint.textContent=errorText[blocked]||'暂时无法发言，请稍后重试。';
 }else{
  $('#text').placeholder='说点什么…';
  hint.textContent=viewer.displayName+' · 已登录';
 }
}
function showReply(m){replyTo=m.id;$('#reply-label').textContent='回复 '+m.displayName+' · '+(m.text||m.emoteId);$('#reply-label').append(btn('×',()=>{$('#reply-label').hidden=true;replyTo=null;}));$('#reply-label').hidden=false;$('#text').focus();}
const messageTime=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit'});
let messageRows=new Map();
function drawMessages(){const root=$('#messages'),oldHeight=root.scrollHeight,oldTop=root.scrollTop;
 const sorted=[...messages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1),rows=historyMode?sorted.slice(0,120):sorted.slice(-120);messages=new Map(rows.map(m=>[m.id,m]));oldest=rows[0]?.id||null;
 const next=new Map(),nodes=[],viewer=state.viewer;
 for(const m of rows){
  const stamp=JSON.stringify([m,!!viewer,viewer?.accountId,viewer?.role,viewer?.canChat,viewer?.staff,m.kind==='emote'?state.emotes:null]);
  const old=messageRows.get(m.id);
  if(old?.stamp===stamp){next.set(m.id,old);nodes.push(old.row);continue;}
  const row=el('article',undefined,'message '+(m.kind==='system'?'system':''));row.dataset.message=m.id;
  const when=new Date(m.createdAt);
  for(const b of m.badges)row.append(el('span',b,'badge'));row.append(el('span',m.displayName,'by'),el('time',Number.isFinite(when.getTime())?messageTime.format(when):''));
  if(m.replyTo)row.append(el('span','↳ Reply #'+m.replyTo,'reply'));
  if(m.kind==='emote'&&!m.deleted){const e=state.emotes.find(e=>e.id===m.emoteId);row.append(el('span',e?.glyph||'[Emote unavailable]','emote'));}else row.append(el('span',m.text));
  const tools=el('span',undefined,'tools');if(viewer&&!m.deleted){
   if(viewer.canChat)tools.append(btn('回复',()=>showReply(m)));
   tools.append(btn('举报',()=>command({type:'report',messageId:m.id})));
  }
  if(viewer?.staff&&['owner','admin','mc'].includes(viewer.role))tools.append(btn('删除',()=>command({type:'moderate',action:'delete',messageId:m.id})));row.append(tools);
  next.set(m.id,{row,stamp});nodes.push(row);
 }
 messageRows=next;
 if(!rows.length)root.replaceChildren(el('p',"THE BATTLE DOESN'T END IN THE STADIUM.",'empty'));
 else if(root.children.length<=nodes.length&&Array.from(root.children).every((row,i)=>row===nodes[i])){
  if(nodes.length>root.children.length)root.append(...nodes.slice(root.children.length));
 }else root.replaceChildren(...nodes);
 if(scrollPinned)root.scrollTop=root.scrollHeight;else root.scrollTop=oldTop+(root.scrollHeight<oldHeight?root.scrollHeight-oldHeight:0);
}
function renderEmotes(){const root=$('#emotes');root.replaceChildren();for(const e of state.emotes){const b=btn(e.glyph,()=>sendEmote(e.id));b.title=e.name;root.append(b);}const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');$('#recent-emotes').replaceChildren();for(const id of recent.slice(0,6)){const e=state.emotes.find(e=>e.id===id);if(e)$('#recent-emotes').append(btn(e.glyph,()=>sendEmote(id)));}}
function sendEmote(id){const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');localStorage.setItem('gg-br-recent-emotes',JSON.stringify([id,...recent.filter(x=>x!==id)].slice(0,6)));command({type:'send',kind:'emote',emoteId:id,...(replyTo?{replyTo}:{})});}
function refreshIdentity(){const identity=JSON.stringify([roomId,token,previewToken,role]);if(typeof resetPlayerBindingDraftForIdentity==='function')resetPlayerBindingDraftForIdentity(identity);return identity;}
function refreshContext(){return JSON.stringify([refreshIdentity(),selectedGroup,competitionOffset,judgeMatchId||detailMatchId,matchOffset,memberOffset]);}
async function refresh(){
 // A focus/visibility event must not start an obsolete read during a write.
 if(busy&&pending?.command.type==='source'&&['finish','arrival'].includes(pending.command.operation?.type))return;
 clearTimeout(pollTimer);
 const serial=++refreshSerial,identity=refreshIdentity(),context=refreshContext(),current=()=>serial===refreshSerial&&context===refreshContext();
 try{
  const data=await api('state',{includeGroups:true,matchOffset,memberOffset,...(selectedGroup?{competitionGroup:selectedGroup}:{}),competitionOffset,...(judgeMatchId||detailMatchId?{detailMatchId:judgeMatchId||detailMatchId}:{})});
  if(!current())return;
  if(data.id!==roomId||!/^\d{1,30}$/.test(String(data.revision)))throw Error('INVALID_ROOM_STATE');
  if(appliedRefreshIdentity===identity&&state&&BigInt(data.revision)<BigInt(state.revision))return;
  if(awaitingScoreRead&&appliedRefreshIdentity===identity&&waitingRevision!==null&&BigInt(data.revision)<=BigInt(waitingRevision))return;
  if(awaitingScoreRead&&appliedRefreshIdentity===identity&&waitingForScore&&
     data.matchDetail?.id===waitingForScore.id&&data.matchDetail.scoreVersion===waitingForScore.version)return;
  if(appliedRefreshIdentity!==identity)stamps.clear();
  partialRoom=null;waitingForScore=null;
  state=data;appliedRefreshIdentity=identity;
  if(awaitingScoreRead){awaitingScoreRead=false;waitingRevision=null;note('');}
  if(changed('header',[data.title,data.archived,data.live,data.phase,data.round,data.rounds,data.online])){$('#title').textContent=data.title;$('#live').textContent=data.archived?'ARCHIVED':data.live?'● LIVE':['complete','ended'].includes(data.phase)?'ENDED':['prepared','draft','registration','final_prepared'].includes(data.phase)?'PREVIEW':'WAITING · 待核对';$('#round').textContent=data.phase?.startsWith('final')||data.phase==='elimination'?'ELIMINATION · 淘汰赛':`Swiss Round ${data.round} / ${data.rounds}`;$('#online').textContent=data.online+' room users';}if($('#network').textContent!=='Connected')$('#network').textContent='Connected';
  $('#login').hidden=!!token;$('#logout').hidden=!token;$('#controls-toggle').hidden=!data.viewer?.staff||!['owner','admin'].includes(data.viewer.role);if(changed('judge-name',[data.viewer,data.control?.playStadium,data.control?.playBlockedReason,data.control?.config?.judges]))renderJudgeIdentity();if(requestedControls&&manager()){requestedControls=false;renderControls();$('#controls').showModal();if(!state.queuex)void loadJudgeDirectory();}if(detailMatchId){detailLoading=false;detailLoadError='';}if(data.matchDetail?.battle?.enabled&&openedAwaitingRead===data.matchDetail.id)openedAwaitingRead=null;
  renderChatPermission(data);
  latestData=data.messages;let added=0;for(const m of data.messages){if(BigInt(m.id)>latestSeen)added++;if(!historyMode||messages.has(m.id))messages.set(m.id,m);}if(data.messages.length)latestSeen=BigInt(data.messages.at(-1).id)>latestSeen?BigInt(data.messages.at(-1).id):latestSeen;if(!scrollPinned&&added){newCount+=added;$('#new-messages').textContent=newCount+' 条新消息 ↓';$('#new-messages').hidden=false;}
  for(const id of data.removedMessageIds||[]){const m=messages.get(id);if(m)messages.set(id,{...m,deleted:true,text:'[Message removed]',emoteId:null});}
  if(data.queuex){
   if(!qxView){
    const {attachQX}=await import('../glory/qx-room.mjs?v=20261225-rounds2');
    if(!current())return;
    qxView=attachQX();
    activateRoom('chat');
   }
   void qxView(data);
  }else if(qxView){void qxView(null);location.reload();return;}else void push.update(data);
  if(!data.queuex&&changed('stadiums',[data.stadiums,data.myCalls]))updateGrid();
  if(changed('messages',[...messages.values(),data.viewer?.role,data.viewer?.canChat,data.viewer?.staff,data.emotes,historyMode]))drawMessages();
  if(changed('emotes',[data.emotes,localStorage.getItem('gg-br-recent-emotes')]))renderEmotes();
  if(!data.queuex)renderCompetition();
  if(!data.queuex&&(!busy||!$('#judge-dialog').open))renderMatchDialogs();
  if($('#controls').open&&(!manager()||!document.activeElement?.matches('#controls input,#controls select,#controls textarea'))&&
     changed('controls',[data.viewer?.role,data.control?.config,data.control?.playerBindings,data.control?.members,data.control?.memberOffset,data.control?.members?.map(member=>memberRestriction(member.profile)),judgeDirectory]))renderControls();
  if(changed('host',[data.title,data.revision,data.phase]))workspaceNotice('gg-battle-room-state',{title:data.title,revision:String(data.revision),phase:data.phase});
 }catch(e){if(current()){
  if(qxView)void qxView(null);
  if(e.message==='PUBLIC_EVENT_REQUIRED'&&state?.queuex?.auto){
   messages.clear();
   $('#messages').replaceChildren();
   $('#composer').hidden=true;
   location.replace('/glorygo/?list=1');
   return;
  }
  if(e.message==='PUBLIC_EVENT_REQUIRED'&&!state&&!gloryEmbedded){
   note('这场赛事目前未公开。');
   const back=el('a','查看所有公开赛事');back.href='/glorygo/?list=1';
   $('#room-feedback').append(back);
   return;
  }
  $('#network').textContent='Disconnected · reconnecting';if(detailMatchId){detailLoading=false;detailLoadError='详情暂时未能更新，已保留已读取的对局。';renderMatchDialogs();}if(!state)note(errorText[e.message]||'赛事暂时未连接，请检查网络后重试。');}}
 finally{
  if(serial===refreshSerial){
   const refresh=state?.queuexBoard?.nextRefreshAt,remaining=refresh-Date.now();
   const interval=remaining>0 ? Math.max(1000,Math.min(3500,remaining+100)) : 3500;
   scheduleRead(awaitingScoreRead?1400:state?.queuex?interval:6000);
  }
 }
}
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='visible')void refresh();
 else clearTimeout(pollTimer);
});
const finishNames={spin:'Spin Finish',over:'Over Finish',burst:'Burst Finish',xtreme:'Xtreme Finish',draw:'Draw'},finishPoints={spin:1,over:2,burst:2,xtreme:3};
const rulingNames={no_show:'缺席判负',withdrawal:'弃权',disqualification:'取消资格 / DQ'};
let administrativeDraft=null;
Object.assign(errorText,{HEAD_JUDGE_REQUIRED:'此行政判决只能由 Owner／Admin／Head Judge 操作。',ADMINISTRATIVE_CONFIRMATION_REQUIRED:'请核对胜方、判决类型、比分及原因后明确确认。',INVALID_ADMINISTRATIVE_RESULT:'请输入本阶段合法的判决比分，胜方必须明确且达到目标分，负方不得达到目标分。',ADMINISTRATIVE_REASON_REQUIRED:'请填写1–160字的判决原因。',ADMINISTRATIVE_RESULT_LOCKED:'已有行政判决，请先由 Head Judge 撤销该判决再更正。',ADMINISTRATIVE_RESULT_NOT_FOUND:'行政判决已更新，请按最新记录操作。'});
function competitionMatches(){return state?.competition?.matches||[];}
function matchById(id){if(state?.matchDetail?.id===id)return state.matchDetail;return competitionMatches().find(m=>m.id===id)||state?.control?.matches.find(m=>m.id===id);}
function playerName(m,side){return m?.[side==='a'?'playerA':'playerB']||m?.[side]||'待定';}
function battleScore(m,side){const b=m.battle;return b?.[side==='a'?'scoreA':'scoreB']??b?.scores?.[side]??m[side==='a'?'scoreA':'scoreB']??null;}
function arrived(battle,side){return battle?.arrivals?.[side]===true||battle?.arrivals?.[side]?.present===true;}
function physicalOrder(m,snapshot,recordedOnly=false){if(snapshot===undefined&&!recordedOnly)snapshot=m.battle?.sides||m.sides;const a=m.playerAId||m.a,b=m.playerBId||m.b;if(a&&b&&a!==b&&snapshot?.leftParticipantId===a&&snapshot.rightParticipantId===b)return{left:'a',right:'b'};if(a&&b&&a!==b&&snapshot?.leftParticipantId===b&&snapshot.rightParticipantId===a)return{left:'b',right:'a'};return recordedOnly?null:{left:'a',right:'b'};}
function physicalSideText(m,snapshot=m.battle?.sides||m.sides){const order=physicalOrder(m,snapshot);return '左侧：'+playerName(m,order.left)+' · 右侧：'+playerName(m,order.right);}
function scoringAuthority(){return !!state?.viewer?.staff&&(['owner','admin','head_judge','judge'].includes(state.viewer.role));}
function canChooseStadium(){return state?.control?.permissions?.canChooseStadium===true;}
function ownStadiums(m){
 if(!scoringAuthority()||state.control?.ready===false)return [];
 const cfg=state.control?.config?.stadiums||[],assigned=state.control?.playStadium;
 const candidates=canChooseStadium()?cfg:assigned?[cfg.find(s=>s.id===assigned.id)||{...assigned,active:true,available:true}]:[];
 return candidates.filter(s=>s.active&&s.available&&(!m.stadiumId||m.stadiumId===s.id)).filter(s=>{const live=state.stadiums.find(x=>x.id===s.id);return !live?.matchId||live.matchId===m.id;});
}
function canJudgeMatch(m){return scoringAuthority()&&state.control?.ready!==false&&m.canPlay!==false&&!!ownStadiums(m).length&&!['complete','cancelled','bye'].includes(m.status)&&!!m.b;}
function playMessage(code){return({JUDGE_NOT_ASSIGNED:'后台尚未为你安排今天的 Stadium，请联系 Admin。',STADIUM_SELECTION_REQUIRED:canChooseStadium()?'请先选择本场使用的 Stadium。':'后台为你安排了多个场地，请 Admin 调整为一个。',STADIUM_UNAVAILABLE:'已安排的 Stadium 暂不可用，请联系 Admin。',STADIUM_BUSY:'你的 Stadium 正在处理另一场比赛，请先完成该场。',PLAYER_BUSY:'其中一位选手正在另一场比赛，请先等该场结束。',TOURNAMENT_NOT_LIVE:'比赛尚未确认开始，暂不能 Play。',JUDGE_SELF_ASSIGNMENT_DISABLED:'Stadium 由 Admin 赛前安排，Judge 不需要自行认领。',JUDGE_NOT_ASSIGNED_TO_STADIUM:'你只能操作后台为你安排的 Stadium。'})[code]||errorText[code]||'本场暂不能操作，请核对后台场地安排。';}
function judgeVerificationNeeded(){
 const viewer=state?.viewer;
 return !!token&&viewer?.staff===false&&(state.queuex?['owner','admin']:['judge','head_judge','owner','admin']).includes(viewer.role);
}
function canOpenJudgeControls(m){
 if(!scoringAuthority())return false;
 if(state.viewer.role!=='judge')return true;
 const place=state.control?.playStadium;
 return !!place&&(!m?.stadiumId||m.stadiumId===place.id);
}
function renderJudgeIdentity(){
 const root=$('#judge-assignment');
 $('#judge-verify').hidden=!judgeVerificationNeeded();
 if(state.queuex){
  $('#judge-verify').textContent='验证管理员身份 · 聊天室管理';
  $('#judge-mfa button').textContent='验证并打开聊天室管理';
 }
 root.hidden=!scoringAuthority();
 if(root.hidden){root.textContent='';return;}
 const place=state.control?.playStadium,reason=state.control?.playBlockedReason;
 const judgeName=state.control?.config?.judges?.find(judge=>judge.id===state.viewer.accountId)?.displayName||state.viewer.displayName;
 if(state.viewer.role==='judge'){
  const unavailable=['STADIUM_UNAVAILABLE','STADIUM_SELECTION_REQUIRED'].includes(reason);
  root.textContent=place?'Judge '+judgeName+' · '+stadiumTitle(place):unavailable?playMessage(reason):'尚未安排 Stadium，请联系管理员。';
 }else root.textContent=(state.viewer.role==='head_judge'?'Head Judge':'Owner / Admin')+' · 可选择任意 Stadium 处理比赛。';
}
function matchStatus(m){return({pending:'待比赛',assigned:'已排场',called:'等待选手',in_progress:'进行中',complete:'已完成',bye:'BYE',cancelled:'已取消'})[m.status]||m.status;}
function activateRoom(view){if(state?.queuex)view='chat';if(!['competition','chat'].includes(view))return;if(view==='chat')for(const id of ['judge-dialog','match-dialog','controls'])if($('#'+id).open)$('#'+id).close();for(const key of ['competition','chat']){const active=key===view;$('#'+key+'-view').hidden=!active;$('#tab-room-'+key).setAttribute('aria-selected',String(active));$('#tab-room-'+key).tabIndex=active?0:-1;}if(view==='chat')drawMessages();workspaceNotice('gg-battle-view-changed',{view});}
$('#tab-room-competition').onclick=()=>activateRoom('competition');$('#tab-room-chat').onclick=()=>activateRoom('chat');
let boardRows=new Map();
function chooseBoard(group,offset=0){
 const current=state?.competition;
 if(!current)return;
 const local=offset===0&&!current.offset&&!current.hasMore&&appliedRefreshIdentity===refreshIdentity();
 if(local&&current.selectedGroup===group&&selectedGroup===group&&competitionOffset===0)return;
 selectedGroup=group;competitionOffset=offset;
 const next=local&&current.otherGroups?.find(item=>item.group===group);
 if(next&&Array.isArray(next.matches)){
  // All groups here came from a single permission-checked room snapshot.
  // Keep the modified board when a confirmed score arrives before the next poll.
  current.otherGroups=current.otherGroups.map(item=>item===next?{group:current.selectedGroup,matches:current.matches}:item);
  current.selectedGroup=group;current.matches=next.matches;current.totalMatches=next.matches.length;
  renderCompetition();return;
 }
 const root=$('#competition-board');
 root.inert=true;root.setAttribute('aria-busy','true');
 root.replaceChildren(el('p','正在读取最新对阵…','empty'));
 boardRows.clear();stamps.delete('board-structure');
 void refresh();
}
function renderCompetition(){
 const root=$('#competition-board'),tabs=$('#competition-groups');
 if(root.inert){root.inert=false;root.setAttribute('aria-busy','false');}
 const data=state?.competition,matches=competitionMatches(),groups=data?.groups||[...new Set(matches.map(m=>String(m.groupId||'A')))];
 if(!selectedGroup||!groups.includes(selectedGroup))selectedGroup=data?.selectedGroup||groups[0]||null;
 const mine=new Set(state.myCalls?.map(c=>c.matchId));
 const fields=m=>[m.id,m.stage,m.round,m.status,m.identifier,playerName(m,'a'),playerName(m,'b'),battleScore(m,'a'),battleScore(m,'b'),mine.has(m.id)];
 const structureUpdated=changed('board-structure',[groups,selectedGroup,competitionOffset,data?.hasMore,data?.swissRounds,state.rounds,matches.map(m=>[m.id,m.stage,m.round])]);
 const rowsUpdated=changed('board',[...matches.map(fields)]);
 if(!structureUpdated){
  if(rowsUpdated)for(const m of matches){
   const saved=boardRows.get(m.id),stamp=JSON.stringify(fields(m));
   if(saved&&saved.stamp!==stamp){fillRow(saved.row,m,saved.index);saved.stamp=stamp;}
  }
  return;
 }
 function fillRow(row,m,index){
  row.replaceChildren();row.className='swiss-match '+m.status+(mine.has(m.id)?' own-call':'');row.dataset.matchId=m.id;
  row.setAttribute('aria-label','查看 '+playerName(m,'a')+' VS '+playerName(m,'b'));row.append(el('small','#'+(m.identifier||index+1)+' · '+matchStatus(m),'match-meta'));
  for(const side of ['a','b']){
   const winner=m.status==='complete'&&Number(battleScore(m,side))>Number(battleScore(m,side==='a'?'b':'a')),line=el('span',undefined,'match-player'+(winner?' winner':''));
   line.append(el('span',playerName(m,side),'match-player-name'),el('b',battleScore(m,side)??'—','match-player-score'));row.append(line);
  }
 }
 const scroll=root.scrollLeft,top=root.scrollTop;
 boardRows.clear();root.replaceChildren();tabs.replaceChildren();
 for(const value of groups){const label=value==='final'?'淘汰赛 / 排位赛':'Group '+String(value).replace(/^Group\s+/i,'');const button=btn(label,()=>chooseBoard(value));button.className='group-tab';button.setAttribute('aria-pressed',String(selectedGroup===value));tabs.append(button);}
 if(competitionOffset>0)tabs.append(btn('上一页对局',()=>chooseBoard(selectedGroup,Math.max(0,competitionOffset-256))));
 if(data?.hasMore)tabs.append(btn('下一页对局',()=>chooseBoard(selectedGroup,competitionOffset+256)));
 if(!matches.length){root.append(el('p','尚无对阵。比赛生成后会在这里显示各轮选手。','empty'));return;}
 const swiss=matches.some(m=>m.stage==='swiss'),numbers=[...new Set(matches.map(m=>m.round||1))].sort((a,b)=>a-b),rounds=swiss?Array.from({length:Math.max(data?.swissRounds||state.rounds||1,...numbers)},(_,i)=>i+1):numbers;
 for(const number of rounds){const column=el('section',undefined,'swiss-column');column.append(el('h2',(swiss?'Swiss ':'Round ')+number));const rows=matches.filter(m=>(m.round||1)===number);
  if(!rows.length)column.append(el('p','等待本轮对阵','empty-round'));
  rows.forEach((m,index)=>{
   const row=btn('',()=>showMatch(m.id));fillRow(row,m,index);
   boardRows.set(m.id,{row,index,stamp:JSON.stringify(fields(m))});column.append(row);
  });root.append(column);
 }root.scrollLeft=scroll;root.scrollTop=top;
}
function historyList(m,{correct=false}={}){
 const root=el('section',undefined,'battle-history');root.append(el('h3','得分过程'));
 const events=m.battle?.events||[];
 if(!events.length){root.append(el('p',m.status==='complete'?'此赛果没有逐次得分记录，只保留已同步比分。':'还没有 Finish 得分记录。','muted'));return root;}
 root.append(el('p','历史比分按赛表顺序显示：'+playerName(m,'a')+' – '+playerName(m,'b')+'。','history-order'));
 for(const event of events){if(!['finish','void_finish','correction','administrative_result','void_administrative_result','complete_match','swap_sides'].includes(event.type))continue;const row=el('div',undefined,'battle-event'+(event.voided?' voided':''));const finish=finishNames[event.finish]||event.finish||'';
  if(event.type==='finish'){const draw=event.finish==='draw'||event.side==null,when=draw?null:physicalOrder(m,event.sides,true),position=when?' · '+(when.left===event.side?'当时左侧':'当时右侧'):'';row.append(el('span',(draw?'双方平局':playerName(m,event.side)+position)+' · '+finish+' +'+event.points),el('b',(event.scoreAfterA??'?')+'–'+(event.scoreAfterB??'?')));}
  else if(event.type==='swap_sides'){row.append(el('span','交换左右位置 · '+physicalSideText(m,event.sides)));if(Number.isFinite(Date.parse(event.createdAt)))row.append(el('time',new Date(event.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})));}
  else if(event.type==='administrative_result')row.append(el('span','行政判决 · '+(rulingNames[event.rulingType]||event.rulingType)+' · '+playerName(m,event.winner)+' 获判胜'+(event.reason?' · '+event.reason:'')),el('b',event.scoreA+'–'+event.scoreB));
  else row.append(el('span',event.reason?'更正：'+event.reason:event.type==='complete_match'?'比赛结束':'更正得分'));
  if(event.voided)row.append(el('small','已作废'));
  if(correct&&event.type==='finish'&&!event.voided){const undo=btn('撤销',()=>{const reason=prompt('请填写撤销这次得分的原因');if(reason?.trim())void command({type:'source',operation:{type:'void_finish',matchId:m.id,eventId:event.id,reason:reason.trim()}});});undo.disabled=busy||!!pending;row.append(undo);}root.append(row);
 }return root;
}
async function showMatch(id){
 if($('#judge-dialog').open)$('#judge-dialog').close();judgeMatchId=null;detailMatchId=id;selectedStadium=null;detailLoading=true;detailLoadError='';
 stamps.delete('dialog');if(!$('#match-dialog').open)$('#match-dialog').showModal();
 // Populate cached public match data immediately; a slow/failed read cannot
 // leave an empty modal and never opens/assigns the match as a side effect.
 renderMatchDialogs();await refresh();
}
window.addEventListener('message',event=>{const data=event.data;if(parent===window||event.source!==parent||event.origin!==location.origin||data?.roomId!==roomId)return;if(data.type==='gg-battle-view'){if(gloryEmbedded&&['competition','chat'].includes(data.view))activateRoom(data.view);return;}if(data.type==='gg-battle-open-controls'){requestedControls=true;if(manager()){requestedControls=false;renderControls();$('#controls').showModal();if(!state.queuex)void loadJudgeDirectory();}return;}if(data.type!=='gg-battle-open-match'||typeof data.matchId!=='string'||!data.matchId||data.matchId.length>200)return;activateRoom('competition');void showMatch(data.matchId);});
function renderMatchDialogs(){
 const activeId=judgeMatchId||detailMatchId;
 if(!activeId){stamps.delete('dialog');return;}
 const match=matchById(activeId),ctrl=state?.control;
 const visibleStadiums=match?.stadiumId?state?.stadiums?.filter(s=>s.id===match.stadiumId):state?.stadiums;
 if(!changed('dialog',[judgeMatchId,detailMatchId,selectedStadium,match,detailLoading,detailLoadError,openedAwaitingRead,
    !!pending,busy,awaitingScoreRead,state?.viewer?.staff,state?.viewer?.role,ctrl?.ready,ctrl?.permissions,
    ctrl?.playStadium,ctrl?.playBlockedReason,ctrl?.config?.stadiums,visibleStadiums]))return;
 if(detailMatchId&&$('#match-dialog').open){const m=matchById(detailMatchId),root=$('#match-detail');root.replaceChildren();
  if(m){root.append(el('h3',playerName(m,'a')+' VS '+playerName(m,'b')),el('p',matchStatus(m)+' · '+(battleScore(m,'a')??0)+'–'+(battleScore(m,'b')??0),'match-total'));
   const stadium=state?.stadiums?.find(s=>s.id===m.stadiumId);if(stadium)root.append(el('p',stadiumTitle(stadium)+(stadium.judgeName?' · Judge '+stadium.judgeName:''),'judge-meta'));
   if(m.battle?.enabled)root.append(el('p',physicalSideText(m)+'（Judge 面向 Stadium 的视角）','physical-sides'));
   if(canOpenJudgeControls(m)&&!['complete','cancelled','bye'].includes(m.status)){
    const candidates=ownStadiums(m),canChoose=canChooseStadium();if(!candidates.some(s=>s.id===selectedStadium))selectedStadium=candidates.find(s=>s.id===m.stadiumId)?.id||candidates.find(s=>s.id===state.control?.playStadium?.id)?.id||(!canChoose?candidates[0]?.id:null)||null;
    if(canChoose){const pick=select([['','请选择 Stadium'],...candidates.map(s=>[s.id,stadiumTitle(s)])],selectedStadium);pick.setAttribute('aria-label','本场计分 Stadium');pick.onchange=()=>{selectedStadium=pick.value||null;renderMatchDialogs();};root.append(pick);}else if(state.control?.playStadium)root.append(el('p','你的场地：'+stadiumTitle(state.control.playStadium),'assigned-stadium'));
    const play=btn(openedAwaitingRead===m.id?'重新读取计分台':'▶ Play',async()=>{
     if(openedAwaitingRead===m.id){await refresh();return;}if(!canJudgeMatch(m)||!selectedStadium)return;
     if(!m.battle?.enabled){const operation={type:'open_match',matchId:m.id,...(canChoose?{stadiumId:selectedStadium}:{})};if(await command({type:'source',operation})!==true)return;}
     const fresh=matchById(m.id);if(fresh?.battle?.enabled){judgeMatchId=m.id;$('#match-dialog').close();$('#controls').close();$('#judge-dialog').showModal();renderMatchDialogs();}else note('本场已打开，计分台正在读取。请重试读取，无需重复 Play。');
    });play.disabled=busy||!!pending||(openedAwaitingRead!==m.id&&(!canJudgeMatch(m)||!selectedStadium));root.append(play);
    if(!canJudgeMatch(m)||!selectedStadium)root.append(el('p',playMessage(m.playBlockedReason||state.control?.playBlockedReason||(!selectedStadium?'STADIUM_SELECTION_REQUIRED':'JUDGE_NOT_ASSIGNED')),'control-status'));
    const occupied=state.control?.playStadium&&state.stadiums.find(s=>s.id===state.control.playStadium.id&&s.matchId&&s.matchId!==m.id);if(occupied)root.append(btn('返回当前场地比赛',()=>showMatch(occupied.matchId)));
   }
   const history=el('details',undefined,'score-history');history.append(el('summary','得分过程'),historyList(m));root.append(history);
  }else root.append(el('p',detailLoading?'正在读取这场比赛的选手与比分…':'暂时无法读取这场比赛，请重试。','match-loading'));
  if(detailLoading)root.append(el('p','正在更新比赛详情…','match-loading'));
  if(detailLoadError){root.append(el('p',detailLoadError,'control-status'),btn('重试读取详情',()=>{detailLoading=true;detailLoadError='';renderMatchDialogs();void refresh();}));}
 }
 if(judgeMatchId&&$('#judge-dialog').open){const m=matchById(judgeMatchId);if(!canOpenJudgeControls(m)||m?.status==='complete'||m?.battle?.completed){$('#judge-dialog').close();judgeMatchId=null;}else if(m)renderJudgeDialog(m);else $('#judge-scoreboard').replaceChildren(el('p','正在读取计分台…'));}
}
function renderJudgeDialog(m){
 const root=$('#judge-scoreboard'),historyOpen=!!root.querySelector('.score-history')?.open,b=m.battle||{},target=b.target||4,allowed=canJudgeMatch(m)&&b.enabled===true,head=['owner','admin','head_judge'].includes(state.viewer?.role),active=allowed&&arrived(b,'a')&&arrived(b,'b')&&!b.targetReached&&!b.administrativeResult;
 if(!head)administrativeDraft=null;
 root.replaceChildren();root.append(el('p',stadiumTitle(state.stadiums.find(s=>s.id===m.stadiumId)||{number:'—'})+' · '+target+' POINTS TO WIN','judge-meta'));
 const sides=physicalOrder(m);root.append(el('p','左右以 Judge 面向 Stadium 的视角为准。默认按名单顺序，Judge 核对后换位。','side-viewpoint'));
 const swapAllowed=allowed&&b.canSwapSides===true&&!b.completed&&!b.targetReached&&!['pending','syncing','needs_review'].includes(b.syncState),swap=btn('交换左右位置',async()=>{if(!swapAllowed||busy||pending)return;swap.disabled=true;await command({type:'source',operation:{type:'swap_sides',matchId:m.id}});});swap.className='swap-sides';swap.title='仅交换实际站位，选手身份及比分不变';swap.disabled=busy||!!pending||!swapAllowed;root.append(swap);
 const score=el('div',undefined,'live-score'),columns=el('div',undefined,'judge-players');
 for(const [position,side]of [['left',sides.left],['right',sides.right]]){const panel=el('section',undefined,'judge-player');panel.dataset.side=side;panel.dataset.position=position;panel.append(el('span',position==='left'?'左侧':'右侧','physical-side-label'),el('h3',playerName(m,side)));const value=el('strong',battleScore(m,side)??0);value.dataset.side=side;value.setAttribute('aria-label',playerName(m,side)+' 比分');score.append(value);const present=arrived(b,side),arrival=btn(present?'✓ 已到场':'确认到场',()=>command({type:'source',operation:{type:'arrival',matchId:m.id,side,present:true}}));arrival.dataset.tap='arrival';arrival.dataset.side=side;arrival.setAttribute('aria-label',playerName(m,side)+' 确认到场');arrival.disabled=busy||!!pending||!allowed||present||!!b.administrativeResult;panel.append(arrival);
  if(!present){const call=btn('叫号',()=>command({type:'source',operation:{type:'call_player',matchId:m.id,side}}));call.setAttribute('aria-label','叫号 '+playerName(m,side));call.disabled=busy||!!pending||!allowed||!!b.administrativeResult;panel.append(call);}
  const finishGrid=el('div',undefined,'finish-buttons');for(const finish of ['spin','over','burst','xtreme']){const button=btn(finishNames[finish]+' +'+finishPoints[finish],()=>command({type:'source',operation:{type:'finish',matchId:m.id,side,finish}}));button.dataset.tap='finish';button.dataset.side=side;button.setAttribute('aria-label',playerName(m,side)+' '+finishNames[finish]);button.disabled=busy||!!pending||!active;finishGrid.append(button);}panel.append(finishGrid);columns.append(panel);
 }root.append(score,columns);if(!b.administrativeResult&&(!arrived(b,'a')||!arrived(b,'b')))root.append(el('p','双方确认到场后自动进入比赛，并开放 Finish 计分。','control-status'));
 if(head&&allowed&&!b.completed&&!['pending','syncing','needs_review'].includes(b.syncState))renderAdministrativeControls(root,m,b);
 const end=btn('比赛结束',async()=>{if(!confirm('确认按'+(b.administrativeResult?'行政判决':'得分记录')+'结束比赛，并提交 '+playerName(m,'a')+' '+battleScore(m,'a')+' – '+playerName(m,'b')+' '+battleScore(m,'b')+'？'))return;await command({type:'source',operation:{type:'complete_match',matchId:m.id,confirmed:true}});});end.className='complete-battle';end.disabled=busy||!!pending||!allowed||b.canComplete!==true||!!b.administrativeResult&&!head;end.hidden=b.canComplete!==true;root.append(end);
 if(['pending','syncing','needs_review'].includes(b.syncState))root.append(el('p','赛果同步待核对，分数与得分记录已保留；请使用原操作核对／重试。','control-status'));
 else if(b.administrativeResult)root.append(el('p','行政判决已保存，尚未提交原引擎。请由 Head Judge 核对后点击「比赛结束」。','control-status'));
 else if(b.targetReached)root.append(el('p','已达到 '+target+' 分，请核对得分过程后点击「比赛结束」。','control-status'));
 const history=el('details',undefined,'score-history');history.open=historyOpen;history.append(el('summary','得分过程 / 更正'),historyList(m,{correct:allowed&&!b.completed&&!b.administrativeResult}));root.append(history);
}
function renderAdministrativeControls(root,m,b){
 const box=el('details',undefined,'administrative-controls'),summary=el('summary','Head Judge · 缺席／弃权／DQ');box.append(summary);
 if(b.administrativeResult){const record=b.administrativeResult;box.append(el('p',(rulingNames[record.rulingType]||record.rulingType)+' · '+playerName(m,record.winner)+' 获判胜 · '+record.scoreA+'–'+record.scoreB));const undo=btn('撤销未提交的行政判决',()=>{const reason=prompt('请填写撤销行政判决的原因');if(!reason?.trim()||!confirm('确认撤销这项未提交的行政判决，恢复原本 Finish 得分？'))return;void command({type:'source',operation:{type:'void_administrative_result',matchId:m.id,eventId:record.id,reason:reason.trim(),confirmed:true}});});undo.disabled=busy||!!pending;box.append(undo);root.append(box);return;}
 const identity=JSON.stringify([refreshIdentity(),m.id]),stamp=JSON.stringify([b.events?.map(event=>event.id),b.scoreA,b.scoreB,b.arrivals]);if(administrativeDraft?.identity!==identity)administrativeDraft={identity,rulingType:'',winner:'',scoreA:'',scoreB:'',reason:'',confirmed:false,open:false,stamp};const draft=administrativeDraft;if(draft.stamp!==stamp){draft.stamp=stamp;draft.confirmed=false;}box.open=draft.open;box.ontoggle=()=>draft.open=box.open;
 const type=select([['','请选择判决类型'],...Object.entries(rulingNames)],draft.rulingType),winner=select([['','请选择获判胜方'],['a',playerName(m,'a')],['b',playerName(m,'b')]],draft.winner),a=el('input'),c=el('input'),reason=el('textarea'),checked=el('input');
 type.setAttribute('aria-label','行政判决类型');winner.setAttribute('aria-label','行政判决胜方');for(const [input,key,label]of [[a,'scoreA','行政判决A比分'],[c,'scoreB','行政判决B比分']]){input.type='number';input.min='0';input.max=String((b.target||4)+2);input.step='1';input.value=draft[key];input.placeholder='手动输入';input.setAttribute('aria-label',label);input.oninput=()=>{draft[key]=input.value;draft.confirmed=false;checked.checked=false;};}reason.value=draft.reason;reason.maxLength=160;reason.setAttribute('aria-label','行政判决原因');reason.placeholder='必须填写判决原因';reason.oninput=()=>{draft.reason=reason.value;draft.confirmed=false;checked.checked=false;};type.onchange=()=>{draft.rulingType=type.value;draft.confirmed=false;checked.checked=false;};winner.onchange=()=>{draft.winner=winner.value;draft.confirmed=false;checked.checked=false;};checked.type='checkbox';checked.checked=draft.confirmed;checked.onchange=()=>draft.confirmed=checked.checked;checked.setAttribute('aria-label','已核对行政判决');const verify=el('label',undefined,'inline');verify.append(checked,document.createTextNode('已核对类型、获胜方、判决比分和原因'));
 const save=btn('保存行政判决',()=>{if(!draft.confirmed||!draft.rulingType||!draft.winner||draft.scoreA===''||draft.scoreB===''||!draft.reason.trim()){note('请完整填写并核对行政判决；比分必须由 Head Judge 手动输入。');return;}if(!confirm('行政判决：'+rulingNames[draft.rulingType]+'\n获判胜方：'+playerName(m,draft.winner)+'\n判决比分：'+draft.scoreA+'–'+draft.scoreB+'\n原因：'+draft.reason.trim()+'\n确认保存？此操作不会伪造 Finish，下一步仍需确认比赛结束。'))return;void command({type:'source',operation:{type:'administrative_result',matchId:m.id,rulingType:draft.rulingType,winner:draft.winner,scoreA:Number(draft.scoreA),scoreB:Number(draft.scoreB),reason:draft.reason.trim(),confirmed:true}});});save.disabled=busy||!!pending;box.append(el('p','仅Head Judge操作；不会自动倒计时判负，也不会默认4–0。双方未到齐也可按赛事规则作出明确判决。'),type,winner,a,c,reason,verify,save);root.append(box);
}
$('#match-dialog-close').onclick=()=>{$('#match-dialog').close();detailMatchId=null;};$('#judge-dialog-close').onclick=()=>{$('#judge-dialog').close();judgeMatchId=null;};
$('#match-dialog').addEventListener('close',()=>{if(!$('#match-dialog').open)detailMatchId=null;});$('#judge-dialog').addEventListener('close',()=>{if(!$('#judge-dialog').open)judgeMatchId=null;});
$('#messages').onscroll=()=>{const r=$('#messages');scrollPinned=r.scrollHeight-r.scrollTop-r.clientHeight<60;if(scrollPinned){newCount=0;$('#new-messages').hidden=true;}};
$('#new-messages').onclick=()=>{scrollPinned=true;historyMode=false;messages=new Map(latestData.map(m=>[m.id,m]));drawMessages();$('#messages').scrollTop=$('#messages').scrollHeight;newCount=0;$('#new-messages').hidden=true;};
$('#older').onclick=async()=>{if(!oldest)return;try{const data=await api('state',{before:oldest});const root=$('#messages'),height=root.scrollHeight,top=root.scrollTop;historyMode=true;for(const m of data.messages)messages.set(m.id,m);const rows=[...messages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1).slice(0,120);messages=new Map(rows.map(m=>[m.id,m]));scrollPinned=false;drawMessages();root.scrollTop=top+root.scrollHeight-height;}catch{note('暂时无法加载历史消息。');}};
$('#composer').onsubmit=e=>{e.preventDefault();command({type:'send',kind:'text',text:$('#text').value,...(replyTo?{replyTo}:{})});};
$('#text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#composer').requestSubmit();}};
$('#stadium-section').open=localStorage.getItem('gg-br-grid-expanded-v2')==='1';
function gridToggleLabel(){$('#stadium-section .collapse-hint').textContent=$('#stadium-section').open?'收起 ▴':'展开 ▾';}
gridToggleLabel();$('#stadium-section summary').addEventListener('click',()=>localStorage.setItem('gg-br-grid-expanded-v2',$('#stadium-section').open?'0':'1'));$('#stadium-section').ontoggle=()=>{localStorage.setItem('gg-br-grid-expanded-v2',$('#stadium-section').open?'1':'0');gridToggleLabel();};
$('#emote-toggle').onclick=()=>{$('#emote-picker').hidden=!$('#emote-picker').hidden;};$('#close-emotes').onclick=()=>$('#emote-picker').hidden=true;
async function authClient(){if(!client){const {connect}=await import('/member-test/api.js');client=await connect();client.auth.onAuthStateChange((event,session)=>{if(embeddedSession&&!session&&event!=='SIGNED_OUT')return;if(session||event==='SIGNED_OUT'){roomSessionBridge?.close();embeddedSession=false;}token=session?.access_token||null;});}return client;}
function resetLoginDialog(){
 judgeFactor=null;$('#login-error').textContent='';
 $('#login-form').reset();$('#login-form').hidden=false;
 $('#judge-mfa').reset();$('#judge-mfa').hidden=true;
}
$('#login').onclick=()=>{resetLoginDialog();$('#login-dialog').showModal();};
$('#login-close').onclick=()=>$('#login-dialog').close();
$('#login-dialog').onclose=resetLoginDialog;
async function verifyJudgeSession(){
 const button=$('#judge-verify'),accountId=state?.viewer?.accountId;
 if(button.disabled||!accountId||!judgeVerificationNeeded())return;
 button.disabled=true;
 try{
  const c=await authClient(),{data,error}=await c.auth.getSession();
  if(error||!data.session||data.session.user?.id!==accountId||data.session.access_token!==token){
   note('请用本人的 GG 账号重新登录。');return;
  }
  const factors=await c.auth.mfa.listFactors();
  if(!judgeVerificationNeeded()||accountId!==state.viewer.accountId||token!==data.session.access_token)return;
  if(factors.error)throw factors.error;
  const factor=factors.data?.totp?.find(f=>f.status==='verified');
  if(!factor?.id){note('此账号尚未绑定验证器，请联系管理员。');return;}
  resetLoginDialog();judgeFactor={id:factor.id,accountId};
  $('#login-form').hidden=true;$('#judge-mfa').hidden=false;
  const dialog=$('#login-dialog');if(!dialog.open)dialog.showModal();
  $('#judge-mfa input').focus();
 }catch{note('暂时无法读取验证状态，请重试。');}
 finally{button.disabled=false;}
}
$('#judge-verify').onclick=verifyJudgeSession;
$('#login-form').onsubmit=async e=>{
 e.preventDefault();$('#login-error').textContent='登录中…';const form=new FormData(e.target);
 try{
  const c=await authClient(),{data,error}=await c.auth.signInWithPassword({email:String(form.get('email')),password:String(form.get('password'))});
  if(error)throw error;
  token=data.session.access_token;messages.clear();$('#login-dialog').close();await refresh();await beat();
 }catch{$('#login-error').textContent='登录未完成，请检查已有 GG 账号。Google 登录请使用官网会员中心。';}
};
$('#logout').onclick=async()=>{memberOffset=0;$('#text').value='';if(qxView)void qxView(null);await push.stopAll();roomSessionBridge?.close();embeddedSession=false;previewToken=null;if(client)await client.auth.signOut({scope:'local'});token=null;pending=null;messages.clear();judgeDirectory=null;assignmentDrafts.clear();await refresh();$('#login-dialog').showModal();};
$('#controls-toggle').onclick=()=>{renderControls();$('#controls').showModal();if(!state.queuex)void loadJudgeDirectory();};$('#controls-close').onclick=()=>$('#controls').close();
function select(options,value){const n=el('select');for(const [id,label]of options){const o=el('option',label);o.value=id;if(String(value||'')===String(id))o.selected=true;n.append(o);}return n;}
function section(title){const n=el('section',undefined,'control-row');n.append(el('h3',title));return n;}
Object.assign(errorText,{PLAYER_BINDING_STAFF_REQUIRED:'选手绑定须由真实 GG Owner／Admin／Head Judge 完成验证器验证后操作。',PLAYER_BINDING_CONFIRM_REQUIRED:'请核对选手与 GG 玩家档案，并勾选确认。',PLAYER_MUST_LOGIN_THIS_ROOM:'请让该选手先用自己的 GG 账号打开本场比赛，再刷新候选名单。',PLAYER_BINDING_MATCH_ACTIVE:'选手已有未结束的排场／比赛，请先完成比赛或由 Head Judge 安全处理，再修改绑定。',PLAYER_SLOTS_BINDING_CONFLICT:'同一个人的其他 Slot 已绑定另一位 GG 玩家，请先一起核对并调整。'});
let playerBindingDraft=null;
function resetPlayerBindingDraftForIdentity(identity){if(playerBindingDraft&&playerBindingDraft.identity!==identity)playerBindingDraft=null;}
function clearPlayerBindingDraft(){playerBindingDraft=null;}
function bindingDraft(){const identity=refreshIdentity();if(!playerBindingDraft)playerBindingDraft={identity,selected:new Set(),search:'',targetKey:'',confirmed:false,selectionStamp:null};return playerBindingDraft;}
function bindingTargetKey(candidate){return JSON.stringify([candidate.accountId,candidate.playerId]);}
function renderPlayerBindingControls(root){
 const data=state.control?.playerBindings,qx=!!state.queuex;if(!data||(qx&&!manager()))return;
 const draft=bindingDraft(),selected=draft.selected,panel=section('选手账号绑定 · 本场比赛'),search=el('input'),list=el('div'),summary=el('p'),confirmed=el('input');panel.dataset.playerBinding='true';
 const entries=data.entries||[],candidates=data.candidates||[],available=new Set(entries.filter(entry=>!entry.locked).map(entry=>entry.id));for(const id of selected)if(!available.has(id)){selected.delete(id);draft.confirmed=false;}
 const stamp=(items=entries)=>JSON.stringify(items.filter(entry=>selected.has(entry.id)).map(entry=>[entry.id,entry.bound,entry.boundName,entry.locked]).sort((a,b)=>a[0].localeCompare(b[0])));
 const selectedStamp=stamp();if(draft.selectionStamp!==null&&draft.selectionStamp!==selectedStamp)draft.confirmed=false;draft.selectionStamp=selectedStamp;
 if(draft.targetKey&&!candidates.some(candidate=>bindingTargetKey(candidate)===draft.targetKey)){draft.targetKey='';draft.confirmed=false;}
 search.type='search';search.placeholder=qx?'搜索参赛名字或 QX 参赛编号':'搜索参赛名字';search.value=draft.search;search.setAttribute('aria-label',qx?search.placeholder:'搜索待绑定选手');confirmed.type='checkbox';confirmed.checked=draft.confirmed;confirmed.setAttribute('aria-label','确认选手绑定');
 const pick=select([['','请选择已登录本场的 GG 玩家'],...candidates.map(candidate=>[bindingTargetKey(candidate),candidate.displayName+' · '+candidate.accountName+' · '+candidate.accountId.slice(-6)])],draft.targetKey);pick.setAttribute('aria-label','绑定目标 GG 玩家');
 const unconfirm=()=>{draft.confirmed=false;confirmed.checked=false;draft.selectionStamp=stamp();};pick.onchange=()=>{if(draft.targetKey!==pick.value){draft.targetKey=pick.value;unconfirm();}};confirmed.onchange=()=>draft.confirmed=confirmed.checked;
 panel.append(el('p',state.queuex?'请先核对选手的 GG 账号和 QX 参赛编号。可以勾选同一人的两个名额。绑定只用于 GG 提醒，不会更改 QX 个人战绩。':'选手先用自己的 GG 账号登录本场，再从这里选择已验证的玩家档案。可一次勾选同一人的 A／B Slot；绑定不会修改参赛名字或 Challonge 名单。'),search,pick,summary,list);
 const update=()=>{summary.textContent='已选 '+selected.size+' 个 Slot';};
 // Only the staff list exposes the QX entry number. Identical names need not be the same person.
 const entryLabel=entry=>qx?entry.displayName+' · '+entry.id:entry.displayName;
 const draw=()=>{
  list.replaceChildren();
  const query=search.value.trim().toLocaleLowerCase(),visible=query?entries.filter(entry=>entryLabel(entry).toLocaleLowerCase().includes(query)):entries;
  for(const entry of visible.slice(0,100)){
   const row=el('div',undefined,'binding-entry'),check=el('input'),label=el('label',undefined,'inline'),name=entryLabel(entry);
   check.type='checkbox';check.checked=selected.has(entry.id);check.disabled=entry.locked;check.setAttribute('aria-label','绑定 Slot '+name);
   check.onchange=()=>{if(check.checked)selected.add(entry.id);else selected.delete(entry.id);unconfirm();update();};
   label.append(check,document.createTextNode(name+(entry.bound?' · '+entry.boundName:' · 尚未绑定')+(entry.locked?' · 已排场':'')));
   row.append(label);
   if(!qx&&!entry.locked)row.append(btn('选此人的全部 Slot',()=>{const before=selected.size;for(const item of entries)if(item.personKey===entry.personKey&&!item.locked)selected.add(item.id);if(before!==selected.size)unconfirm();draw();}));
   list.append(row);
  }
  if(visible.length>100)list.append(el('p',qx?'显示前100个，请搜索名字或 QX 参赛编号缩小范围。':'显示前100个，请搜索名字缩小范围。'));
  update();
 };let filterTimer;
 search.oninput=e=>{draft.search=search.value;clearTimeout(filterTimer);if(!e?.isComposing)filterTimer=setTimeout(()=>{if(search.isConnected!==false)draw();},100);};
 search.oncompositionend=()=>search.oninput();draw();
 const confirmLabel=el('label',undefined,'inline');confirmLabel.append(confirmed,document.createTextNode('已核对这是正确选手及其 GG 玩家档案'));
 const act=action=>{if(bindingDraft()!==draft){note('登录身份已变化，请重新选择要绑定的选手。');return;}if(!selected.size){note('请先选择要处理的 Slot。');return;}const latest=state.control?.playerBindings;if(!latest||stamp(latest.entries)!==draft.selectionStamp||[...selected].some(id=>!latest.entries.some(entry=>entry.id===id&&!entry.locked))){unconfirm();note('选手资料或场地状态已更新，请重新核对。');return;}if(!draft.confirmed){note('请先核对并勾选确认。');return;}const target=latest.candidates.find(candidate=>bindingTargetKey(candidate)===draft.targetKey);if(action==='bind'&&!target){unconfirm();note('请选择已登录本场的 GG 玩家。');return;}void command({type:'player_binding',action,entryIds:[...selected],...(action==='bind'?{accountId:target.accountId,playerId:target.playerId}:{}),confirmed:true});};
 panel.append(confirmLabel,btn('绑定所选 Slot',()=>act('bind')),btn('解除所选绑定',()=>act('unbind')),btn('刷新本场候选',()=>refresh()));root.append(panel);
}
function manager(){return state?.viewer?.staff&&['owner','admin'].includes(state.viewer.role);}
function candidateLabels(candidates){const counts=new Map();for(const candidate of candidates){const name=candidate.profile?.displayName||'GG 账号';counts.set(name,(counts.get(name)||0)+1);}return candidates.map(candidate=>[candidate.account_id,(candidate.profile?.displayName||'GG 账号')+(counts.get(candidate.profile?.displayName||'GG 账号')>1?' · '+candidate.account_id.slice(-6):'')]);}
async function loadJudgeDirectory(){
 if(!manager()||directoryLoading)return;directoryLoading=true;directoryError='';const identity=token;
 try{const result=await directoryAPI('directory');if(identity!==token||!manager())return;judgeDirectory=result;}
 catch(error){if(identity===token)directoryError=error.message;}
 finally{directoryLoading=false;if($('#controls').open&&manager())renderControls();}
}
function renderDirectory(root){
 const box=section('固定 Judge 名册');box.append(el('p','名册长期保留。待验证的裁判可先安排场地，验证后才能计分。'));
 if(directoryLoading&&!judgeDirectory)box.append(el('p','正在读取现有 GG 账号…'));if(directoryError)box.append(el('p','名册暂未读取，请重试。'),btn('重试读取名册',()=>void loadJudgeDirectory()));
 if(judgeDirectory?.canManage){
  const form=el('form'),pick=select([['','选择现有 GG 账号'],...candidateLabels(judgeDirectory.candidates||[])],directoryDraft.accountId),name=el('input');pick.setAttribute('aria-label','现有 GG 账号');name.value=directoryDraft.displayName;name.placeholder='裁判显示名称，例如 JL';name.required=true;name.maxLength=80;name.setAttribute('aria-label','裁判显示名称');pick.onchange=()=>directoryDraft.accountId=pick.value;name.oninput=()=>directoryDraft.displayName=name.value;const submit=el('button','加入固定 Judge');submit.type='submit';form.className='judge-directory-form';form.append(pick,name,submit);
  form.onsubmit=async event=>{event.preventDefault();if(!pick.value||!name.value.trim()){note('请选择现有 GG 账号并填写裁判名称。');return;}submit.disabled=true;try{await directoryAPI('directory_update',{operation:'add',accountId:pick.value,displayName:name.value.trim(),headJudge:false});directoryDraft={accountId:'',displayName:''};await refresh();await loadJudgeDirectory();note('固定 Judge 已加入，可在上方安排今天的 Stadium。');}catch(error){note(error.message);}finally{submit.disabled=false;}};box.append(form);
 }
 const list=el('div',undefined,'judge-directory-list');for(const judge of judgeDirectory?.judges||[])list.append(el('span',judge.profile.displayName+(judge.profile.pending===true?' · 待验证':judge.profile.headJudge?' · Head Judge':'')+(judge.profile.active?'':' · 已停用'),'judge-tag'));if(!judgeDirectory?.judges?.length&&!directoryLoading)list.append(el('p','还没有固定 Judge，请先添加。'));box.append(list);root.append(box);
}
function renderControls(){
 const root=$('#admin-controls');root.replaceChildren();if(!manager()||!state.control){root.append(el('p','比赛与计分请直接点击赛表中的对局卡。'));return;}
 if(state.queuex){
  renderChatModeration(root);
  renderPlayerBindingControls(root);
  return;
 }
 const cfg=state.control.config,settings=section('今天的 Judge 场地设置');settings.classList.add('today-judge-settings');settings.append(el('p','Admin 赛前选 Judge 后明确保存。MC 口头叫选手；Judge 登录后直接点对局卡 → Play，不用认领场地。'));
 const judges=(cfg.judges||[]).filter(judge=>judge.active).map(judge=>judge.pending===true?{...judge,displayName:judge.displayName+' · 待验证'}:judge);
 for(const stadium of cfg.stadiums){
  let draft=assignmentDrafts.get(stadium.id);if(!draft||draft.base!==(stadium.assignedJudge||null)){draft={base:stadium.assignedJudge||null,value:stadium.assignedJudge||null};assignmentDrafts.set(stadium.id,draft);}
  const row=el('div',undefined,'judge-quick-row');row.dataset.stadiumConfig=stadium.id;row.append(el('strong',stadiumTitle(stadium)));const choices=el('div',undefined,'judge-chips');
  for(const [value,label]of [[null,'未安排'],...judges.map(judge=>[judge.id,judge.displayName])]){
   const occupied=value&&cfg.stadiums.find(other=>other.id!==stadium.id&&other.active&&((assignmentDrafts.get(other.id)?.value??other.assignedJudge)===value||other.backupJudge===value));
   const chip=btn(label,()=>{draft.value=value;renderControls();});chip.className='judge-chip';chip.setAttribute('aria-pressed',String(draft.value===value));chip.setAttribute('aria-label',stadiumTitle(stadium)+' Judge '+label);chip.disabled=!!occupied||!stadium.active;chip.title=occupied?'已在 '+stadiumTitle(occupied)+' 担任主裁判或候补，请先在高级设置调整。':stadium.backupJudge===value&&value?'当前为本场候补；明确保存后改为主裁判。':label;choices.append(chip);
  }
  const live=state.stadiums.find(item=>item.id===stadium.id&&item.matchId),save=btn('保存',async()=>{if(draft.value===stadium.assignedJudge)return;const value=draft.value;await command({type:'stadium_update',stadiumId:stadium.id,patch:{assignedJudge:value,...(value&&stadium.backupJudge===value?{backupJudge:null}:{})}});if(state.control?.config?.stadiums.find(item=>item.id===stadium.id)?.assignedJudge===value)assignmentDrafts.delete(stadium.id);renderControls();});save.disabled=busy||!!pending||draft.value===draft.base||!!live;save.setAttribute('aria-label','保存 '+stadiumTitle(stadium)+' Judge');row.append(choices,save);if(draft.value&&stadium.backupJudge===draft.value)row.append(el('small','保存后会将本场候补改为主裁判，并清空本场的重复候补。'));if(live)row.append(el('small','此场地正在比赛；换裁判请先完赛或在高级设置确认交接。'));settings.append(row);
 }
 if(!judges.length)settings.append(el('p','还没有可安排的 Judge。请在下面把现有 GG 账号加入固定名册。'));root.append(settings);renderDirectory(root);
 const test=section('自己测试 / 切换账号');test.append(el('p','Owner / Head Judge 保留全场权限；普通 Judge 用自己的 GG 账号登录后，按后台预先安排的场地操作。'),btn('回到赛表试一下',()=>{$('#controls').close();activateRoom('competition');}),btn('切换到其他 GG 账号',()=>{$('#controls').close();$('#logout').click();}));root.append(test);
 const advanced=el('details',undefined,'advanced-staff-settings');advanced.append(el('summary','高级设置 · 场地、候补、账号绑定与聊天室管理'));
 const quantity=section('Stadium 数量'),count=el('input');count.type='number';count.min='1';count.max='12';count.value=cfg.stadiums.length;count.setAttribute('aria-label','Stadium Quantity');quantity.append(count,btn('设置数量',()=>{const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>12){note('当前界面支持1–12个 Stadium。');return;}void command({type:'quantity',quantity:n});}));advanced.append(quantity);
 for(const stadium of cfg.stadiums){const row=section(stadiumTitle(stadium)),number=el('input'),label=el('input');number.type='number';number.min='1';number.value=stadium.number;number.setAttribute('aria-label','Stadium Number · '+stadiumTitle(stadium));label.value=stadium.label||'';label.maxLength=12;label.placeholder='场地标签 STAGE / A / B';label.setAttribute('aria-label','Stadium Label · '+stadiumTitle(stadium));const options=[['','未安排'],...judges.map(judge=>[judge.id,judge.displayName])],primary=select(options,stadium.assignedJudge),backup=select(options,stadium.backupJudge);primary.setAttribute('aria-label','Assigned Judge · '+stadiumTitle(stadium));backup.setAttribute('aria-label','Backup Judge · '+stadiumTitle(stadium));const active=el('input'),available=el('input'),handover=el('input');for(const input of [active,available,handover])input.type='checkbox';active.checked=stadium.active;available.checked=stadium.available;const wrap=(text,input)=>{const node=el('label',undefined,'inline');node.append(input,document.createTextNode(text));return node;};row.append(number,label,el('span','主裁判'),primary,el('span','候补'),backup,wrap('启用',active),wrap('可用',available),wrap('已明确确认进行中的裁判交接',handover),btn('保存高级场地设置',()=>command({type:'stadium_update',stadiumId:stadium.id,patch:{number:Number(number.value),label:label.value.trim(),active:active.checked,available:available.checked,assignedJudge:primary.value||null,backupJudge:backup.value||null},handoverConfirmed:handover.checked})));advanced.append(row);}
 renderPlayerBindingControls(advanced);
 if(judgeDirectory?.canManage){const roles=section('名册角色 / 启停');for(const judge of judgeDirectory.judges||[]){const row=el('div',undefined,'control-row');row.append(el('strong',judge.profile.displayName),btn(judge.profile.active?'停用':'启用',async()=>{await directoryAPI('directory_update',{operation:judge.profile.active?'deactivate':'activate',accountId:judge.account_id});await refresh();await loadJudgeDirectory();}),btn(judge.profile.headJudge?'设为普通 Judge':'设为 Head Judge',async()=>{await directoryAPI('directory_update',{operation:judge.profile.headJudge?'judge':'head',accountId:judge.account_id});await refresh();await loadJudgeDirectory();}));roles.append(row);}advanced.append(roles);}
 renderChatModeration(advanced);root.append(advanced);
}
function memberRestriction(profile){
 if(profile.bannedUntil==='permanent')return '永久封禁';
 if(Date.parse(profile.bannedUntil)>Date.now())return '封禁中';
 if(profile.mutedUntil==='permanent')return '永久禁言';
 if(Date.parse(profile.mutedUntil)>Date.now())return '禁言中';
 return '';
}
function renderChatModeration(advanced){
 const mod=section('聊天室管理');
 const {members=[],memberOffset:offset=0}=state.control;
 mod.append(btn('慢速模式5秒',()=>command({type:'settings',slowModeSeconds:5})));
 // QX rooms are published by the event directory. Archiving hides the whole room.
 if(!state.queuex)mod.append(btn('归档 / 重新开放',()=>command({type:'settings',archived:!state.control.config.archived})));
 mod.append(el('p','登录 GG 即可发言。禁言与封禁仅对本场生效。'));
 if(offset||members.length===50){
  const page=el('div',undefined,'row');
  const go=async delta=>{
   if(!manager()||busy||offset!==state.control?.memberOffset)return;
   memberOffset=offset+delta;
   await refresh();
  };
  if(offset)page.append(btn('上一页',()=>go(-50)));
  page.append(el('span',members.length?(offset+1)+'–'+(offset+members.length):'没有更多成员'));
  if(members.length===50)page.append(btn('下一页',()=>go(50)));
  mod.append(page);
 }
 for(const member of members){
  const row=el('div',undefined,'control-row');
  const restriction=memberRestriction(member.profile);
  const act=action=>command({type:'member',action,accountId:member.account_id});
  row.append(el('strong',member.profile.displayName+' · '+member.account_id.slice(-6)));
  if(restriction)row.append(el('span',' · '+restriction));
  const actions=el('div',undefined,'row');
  actions.append(btn('禁言10分钟',()=>act('mute')),btn('封禁1小时',()=>act('ban')),btn('解除',()=>act('unmute')));
  row.append(actions);
  mod.append(row);
 }
 advanced.append(mod);
}
async function beat(){try{await api('heartbeat',{sessionId});}catch{}}
window.addEventListener('resize',()=>{if(state){const grid=$('#stadium-grid');grid.style.setProperty('--columns',gridColumns(state.stadiums.length,grid.clientWidth||innerWidth));}});window.visualViewport?.addEventListener('resize',()=>document.documentElement.style.setProperty('--visual-height',window.visualViewport.height+'px'));
try{const c=await authClient();token=(await c.auth.getSession()).data.session?.access_token||null;}catch{}
if(!token)roomSessionBridge=receiveBattleSession({roomId,onSession:next=>{if(next===token)return;embeddedSession=Boolean(next);token=next;pending=null;messages.clear();lastCall='';latestSeen=0n;void refresh();}});
await refresh();void beat();setInterval(()=>{if(document.visibilityState==='visible'&&!busy)void beat();},25000);workspaceNotice('gg-battle-ready');

$('#judge-mfa').onsubmit=async e=>{
 e.preventDefault();
 const code=String(new FormData(e.target).get('code')),factor=judgeFactor;
 e.target.reset();
 if(!factor||!judgeVerificationNeeded()||state.viewer.accountId!==factor.accountId){$('#login-dialog').close();return;}
 try{
  const c=await authClient(),session=(await c.auth.getSession()).data?.session;
  if(!session||session.user?.id!==factor.accountId||session.access_token!==token||factor!==judgeFactor){$('#login-dialog').close();return;}
  const result=await c.auth.mfa.challengeAndVerify({factorId:factor.id,code});
  if(result.error)throw result.error;
  const verified=(await c.auth.getSession()).data?.session;
  if(!verified||verified.user?.id!==factor.accountId)throw Error();
  token=verified.access_token;$('#login-dialog').close();
  const manageChat=!!state?.queuex;
  await refresh();
  if(manageChat){
   if(manager()&&state.viewer.accountId===factor.accountId&&appliedRefreshIdentity===refreshIdentity()&&!$('#controls').open)$('#controls-toggle').click();
  }else activateRoom('competition');
 }catch{$('#login-error').textContent='验证未完成，请检查验证器当前验证码。';}
};
