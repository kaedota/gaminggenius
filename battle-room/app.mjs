import {matchPush} from '/glory/push.mjs';
import {receiveBattleSession} from './staff-session.mjs';
import {createBattleAPI} from './battle-transport.mjs';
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
let refreshSerial=0,appliedRefreshIdentity=null;
const errorText={AUTH_REQUIRED:'请先登录 GG 账号。',CHAT_APPROVAL_REQUIRED:'账号尚未通过本场发言资格／年龄保护确认，请联系工作人员。',USER_MUTED:'你暂时被禁言，请联系工作人员。',USER_BANNED:'此账号已被限制参与本场聊天室。',SLOW_MODE:'发言太快，请稍等再发送。',DUPLICATE_MESSAGE:'刚刚已发送相同内容。',EXTERNAL_LINK_BLOCKED:'本聊天室不允许发送外部链接。',PRIVATE_CONTACT_BLOCKED:'请勿公开邮箱或电话号码。',MODERATION_REVIEW_REQUIRED:'内容需要调整或由工作人员核对。',STADIUM_BUSY:'该 Stadium 仍被占用，请先完赛或安全转移。',PLAYER_BUSY:'这位选手另一 Slot 正在其他 Stadium，请先核对。',REVISION_CONFLICT:'现场状态已更新，请按最新状态重新操作。',JUDGE_HANDOVER_REQUIRED:'进行中的比赛更换主裁判须明确确认交接。',ARRIVAL_CONFIRMATION_REQUIRED:'请确认双方选手到齐。',RECALL_COOLDOWN:'请等15秒后再叫号。',SOURCE_MUTATION_NOT_CONFIGURED:'正式赛事控制尚未接入，此页面不能修改真实比赛。'};
Object.assign(errorText,{GG_BATTLE_REQUEST_UNCERTAIN:'连接中断，结果尚未确认。请以同一请求核对／重试，不要重新提交比分。',GG_REQUEST_TIMEOUT:'读取超时，正在重新连接。',GG_SESSION_CHANGED:'登录身份已变化，正在重新读取当前权限。',JUDGE_NOT_ASSIGNED:'你只能操作自己已认领 Stadium 的比赛。',STAFF_MFA_REQUIRED:'工作人员请先完成 GG 登录和验证器验证。',CHALLONGE_RATE_LIMITED:'Challonge API 额度暂不可用，已保留比赛状态。',TOURNAMENT_NOT_LIVE:'这场比赛尚未确认开赛，暂不能叫号、开始或录分。'});
Object.assign(errorText,{BOTH_PLAYERS_REQUIRED:'请先分别确认两位选手已到场。',TARGET_NOT_REACHED:'尚未达到本场目标分数，不能结束比赛。',TARGET_ALREADY_REACHED:'已有选手达到目标分数，请核对后结束比赛。',BATTLE_COMPLETION_PENDING:'赛果正在同步核对，得分记录已保留，暂不能继续修改。',ARRIVAL_LOCKED:'已经开始计分，不能撤销到场记录。',PLAYER_ALREADY_PRESENT:'这位选手已经确认到场。',FINISH_ALREADY_VOIDED:'这次得分已经撤销，请查看最新得分过程。',CORRECTION_REASON_REQUIRED:'请填写不超过160字的更正原因。',BATTLE_NOT_OPEN:'请先点击 Play 打开本场比赛。'});
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function btn(text,fn){const n=el('button',text);n.type='button';n.onclick=fn;return n;}
function note(text){for(const root of [$('#feedback'),$('#control-feedback'),$('#room-feedback'),$('#match-feedback'),$('#judge-feedback')].filter(Boolean)){root.textContent=text;if(pending)root.append(btn(pending.command.type==='send'?'重试上次发送':'核对／重试上次操作',()=>{if(pending)command(pending.command);}));}}
const api=createBattleAPI({getToken:()=>token,getRoomId:()=>roomId});
const push=matchPush({api,getToken:()=>token,button:$('#push-enable'),status:$('#push-status')});
async function command(c){
 if(busy)return;if(pending&&JSON.stringify(pending.command)!==JSON.stringify(c)){note('上一项操作结果尚未确认，请先重试原操作；不会用新按钮重复提交旧比分或消息。');return;}busy=true;if(!pending)pending={requestId:crypto.randomUUID(),expected:state.revision,command:c};
 $('#send').disabled=true;
 try{await api('command',pending);pending=null;note('');if(c.type==='player_binding')clearPlayerBindingDraft();if(c.type==='source'&&['administrative_result','void_administrative_result'].includes(c.operation?.type))administrativeDraft=null;if(c.type==='send'){$('#text').value='';replyTo=null;$('#reply-label').hidden=true;}await refresh();}
 catch(e){if(e.http)pending=null;note(errorText[e.message]||(!e.http?'连接中断，结果尚未确认；使用下方按钮以同一请求核对／重试。':e.message));if(e.http)await refresh();}
 finally{busy=false;$('#send').disabled=!state?.viewer?.canChat;renderMatchDialogs();}
}
function updateGrid(){if(!state)return;const cards=state.stadiums,root=$('#stadium-grid');root.style.setProperty('--columns',gridColumns(cards.length,root.clientWidth||innerWidth));root.replaceChildren();
 for(const s of cards){const card=el('article',undefined,'stadium '+s.colour+(!s.active?' inactive':''));card.dataset.stadium=s.id;card.append(el('strong','STADIUM '+(s.label||String(s.number).padStart(2,'0'))));if(s.judgeName)card.append(el('small','Judge '+s.judgeName,'judge-name'));const a=el('div',s.playerA,'player'),b=el('div',s.playerB,'player');a.title=s.playerA;b.title=s.playerB;card.append(a,el('span','VS','vs'),b);root.append(card);}
 $('#stadium-count').textContent='('+cards.length+')';
 const calls=state.myCalls||[],place=c=>'STADIUM '+(c.stadiumLabel||String(c.stadiumNumber).padStart(2,'0')),waiting=c=>c.status!=='in_progress',callKey=c=>`${c.matchId}:${c.callSequence}:${c.stadiumId}`;
 const own=$('#stadium-personal'),hasOwnCall=calls.length>0;own.hidden=!hasOwnCall;own.textContent=calls.map(c=>(waiting(c)?'轮到你了':'你的比赛进行中')+' · '+place(c)).join(' / ');
 $('#stadium-section').classList.toggle('your-match',hasOwnCall);
 const key=calls.map(c=>`${callKey(c)}:${c.status||'called'}:${c.stadiumLabel||c.stadiumNumber}`).join('|');
 if(key!==lastCall){if(!lastCall)announcedPersonalCalls.clear();const personal=$('#personal'),newCall=calls.some(c=>waiting(c)&&!announcedPersonalCalls.has(callKey(c)));personal.setAttribute('aria-live',newCall?'assertive':'polite');personal.replaceChildren();for(const c of calls){const isNewCall=waiting(c)&&!announcedPersonalCalls.has(callKey(c)),n=el('div',undefined,'call-alert');n.dataset.status=c.status||'called';n.setAttribute('role',isNewCall?'alert':'status');n.append(el('span',waiting(c)?'YOUR MATCH · 轮到你了':'YOUR MATCH IN PROGRESS · 你的比赛进行中'),el('b',place(c)));personal.append(n);if(waiting(c))announcedPersonalCalls.add(callKey(c));}lastCall=key;document.title=hasOwnCall?(calls.some(waiting)?'轮到你了':'你的比赛进行中')+' · Glory Go':'Glory Go';if(!hasOwnCall)announcedPersonalCalls.clear();}
}
function showReply(m){replyTo=m.id;$('#reply-label').textContent='回复 '+m.displayName+' · '+(m.text||m.emoteId);$('#reply-label').append(btn('×',()=>{$('#reply-label').hidden=true;replyTo=null;}));$('#reply-label').hidden=false;$('#text').focus();}
function drawMessages(){const root=$('#messages'),oldHeight=root.scrollHeight,oldTop=root.scrollTop;root.replaceChildren();
 const sorted=[...messages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1),rows=historyMode?sorted.slice(0,120):sorted.slice(-120);messages=new Map(rows.map(m=>[m.id,m]));oldest=rows[0]?.id||null;
 for(const m of rows){const row=el('article',undefined,'message '+(m.kind==='system'?'system':''));row.dataset.message=m.id;
  for(const b of m.badges)row.append(el('span',b,'badge'));row.append(el('span',m.displayName,'by'),el('time',new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})));
  if(m.replyTo)row.append(el('span','↳ Reply #'+m.replyTo,'reply'));
  if(m.kind==='emote'&&!m.deleted){const e=state.emotes.find(e=>e.id===m.emoteId);row.append(el('span',e?.glyph||'[Emote unavailable]','emote'));}else row.append(el('span',m.text));
  const tools=el('span',undefined,'tools');if(state.viewer&&!m.deleted){tools.append(btn('回复',()=>showReply(m)),btn('举报',()=>command({type:'report',messageId:m.id})));}
  if(['owner','admin','mc'].includes(state.viewer?.role))tools.append(btn('删除',()=>command({type:'moderate',action:'delete',messageId:m.id})));row.append(tools);root.append(row);
 }
 if(!rows.length)root.append(el('p',"THE BATTLE DOESN'T END IN THE STADIUM.",'empty'));
 if(scrollPinned)root.scrollTop=root.scrollHeight;else root.scrollTop=oldTop+(root.scrollHeight<oldHeight?root.scrollHeight-oldHeight:0);
}
function renderEmotes(){const root=$('#emotes');root.replaceChildren();for(const e of state.emotes){const b=btn(e.glyph,()=>sendEmote(e.id));b.title=e.name;root.append(b);}const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');$('#recent-emotes').replaceChildren();for(const id of recent.slice(0,6)){const e=state.emotes.find(e=>e.id===id);if(e)$('#recent-emotes').append(btn(e.glyph,()=>sendEmote(id)));}}
function sendEmote(id){const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');localStorage.setItem('gg-br-recent-emotes',JSON.stringify([id,...recent.filter(x=>x!==id)].slice(0,6)));command({type:'send',kind:'emote',emoteId:id,...(replyTo?{replyTo}:{})});}
function refreshIdentity(){const identity=JSON.stringify([roomId,token,previewToken,role]);if(typeof resetPlayerBindingDraftForIdentity==='function')resetPlayerBindingDraftForIdentity(identity);return identity;}
function refreshContext(){return JSON.stringify([refreshIdentity(),selectedGroup,competitionOffset,judgeMatchId||detailMatchId,matchOffset,memberOffset]);}
async function refresh(){
 clearTimeout(pollTimer);
 const serial=++refreshSerial,identity=refreshIdentity(),context=refreshContext(),current=()=>serial===refreshSerial&&context===refreshContext();
 try{
  const data=await api('state',{matchOffset,memberOffset,...(selectedGroup?{competitionGroup:selectedGroup}:{}),competitionOffset,...(judgeMatchId||detailMatchId?{detailMatchId:judgeMatchId||detailMatchId}:{})});
  if(!current())return;
  if(data.id!==roomId||!/^\d{1,30}$/.test(String(data.revision)))throw Error('INVALID_ROOM_STATE');
  if(appliedRefreshIdentity===identity&&state&&BigInt(data.revision)<BigInt(state.revision))return;
  state=data;appliedRefreshIdentity=identity;$('#title').textContent=data.title;$('#live').textContent=data.archived?'ARCHIVED':data.live?'● LIVE':['complete','ended'].includes(data.phase)?'ENDED':['prepared','draft','registration','final_prepared'].includes(data.phase)?'PREVIEW':'WAITING · 待核对';$('#round').textContent=data.phase?.startsWith('final')||data.phase==='elimination'?'ELIMINATION · 淘汰赛':`Swiss Round ${data.round} / ${data.rounds}`;$('#online').textContent=data.online+' room users';$('#network').textContent='Connected';
  $('#login').hidden=!!token;$('#logout').hidden=!token;$('#controls-toggle').hidden=!data.viewer?.staff;
  $('#send').disabled=!data.viewer?.canChat||busy;$('#text').disabled=!data.viewer?.canChat;$('#emote-toggle').disabled=!data.viewer?.canChat;
  $('#chat-permission').textContent=data.viewer?`${data.viewer.displayName} · ${data.viewer.canChat?'已获准发言':'Read-only · 等待工作人员确认发言资格'}`:'Spectator mode · GG 登录后可申请参与';
  latestData=data.messages;let added=0;for(const m of data.messages){if(BigInt(m.id)>latestSeen)added++;if(!historyMode||messages.has(m.id))messages.set(m.id,m);}if(data.messages.length)latestSeen=BigInt(data.messages.at(-1).id)>latestSeen?BigInt(data.messages.at(-1).id):latestSeen;if(!scrollPinned&&added){newCount+=added;$('#new-messages').textContent=newCount+' 条新消息 ↓';$('#new-messages').hidden=false;}
  for(const id of data.removedMessageIds||[]){const m=messages.get(id);if(m)messages.set(id,{...m,deleted:true,text:'[Message removed]',emoteId:null});}
  void push.update(data);updateGrid();drawMessages();renderEmotes();renderCompetition();renderMatchDialogs();if($('#controls').open&&!document.activeElement?.matches('#controls input,#controls select'))renderControls();
  workspaceNotice('gg-battle-room-state',{title:data.title,revision:String(data.revision),phase:data.phase});
 }catch(e){if(current()){$('#network').textContent='Disconnected · reconnecting';if(!state)note(errorText[e.message]||'赛事暂时未连接，请检查网络后重试。');}}
 finally{if(serial===refreshSerial){clearTimeout(pollTimer);pollTimer=setTimeout(refresh,document.visibilityState==='visible'?6000:20000);}}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refresh();});
const finishNames={spin:'Spin Finish',over:'Over Finish',burst:'Burst Finish',xtreme:'Xtreme Finish',draw:'Draw'},finishPoints={spin:1,over:2,burst:2,xtreme:3};
const rulingNames={no_show:'缺席判负',withdrawal:'弃权',disqualification:'取消资格 / DQ'};
let administrativeDraft=null;
Object.assign(errorText,{HEAD_JUDGE_REQUIRED:'此行政判决只能由 Owner／Admin／Head Judge 操作。',ADMINISTRATIVE_CONFIRMATION_REQUIRED:'请核对胜方、判决类型、比分及原因后明确确认。',INVALID_ADMINISTRATIVE_RESULT:'请输入本阶段合法的判决比分，胜方必须明确且达到目标分，负方不得达到目标分。',ADMINISTRATIVE_REASON_REQUIRED:'请填写1–160字的判决原因。',ADMINISTRATIVE_RESULT_LOCKED:'已有行政判决，请先由 Head Judge 撤销该判决再更正。',ADMINISTRATIVE_RESULT_NOT_FOUND:'行政判决已更新，请按最新记录操作。'});
function competitionMatches(){return state?.competition?.matches||[];}
function matchById(id){if(state?.matchDetail?.id===id)return state.matchDetail;return competitionMatches().find(m=>m.id===id)||state?.control?.matches.find(m=>m.id===id);}
function playerName(m,side){return m?.[side==='a'?'playerA':'playerB']||m?.[side]||'待定';}
function battleScore(m,side){const b=m.battle;return b?.[side==='a'?'scoreA':'scoreB']??b?.scores?.[side]??m[side==='a'?'scoreA':'scoreB']??null;}
function arrived(battle,side){return battle?.arrivals?.[side]===true||battle?.arrivals?.[side]?.present===true;}
function scoringAuthority(){return !!state?.viewer?.staff&&(['owner','admin','head_judge','judge'].includes(state.viewer.role));}
function ownStadiums(m){
 if(!scoringAuthority()||state.control?.ready===false)return [];
 const cfg=state.control?.config?.stadiums||[];
 return cfg.filter(s=>s.active&&s.available&&(!m.stadiumId||m.stadiumId===s.id)).filter(s=>{const live=state.stadiums.find(x=>x.id===s.id);return !live?.matchId||live.matchId===m.id;});
}
function canJudgeMatch(m){return scoringAuthority()&&state.control?.ready!==false&&!!ownStadiums(m).length&&!['complete','cancelled','bye'].includes(m.status)&&!!m.b;}
function matchStatus(m){return({pending:'待比赛',assigned:'已排场',called:'等待选手',in_progress:'进行中',complete:'已完成',bye:'BYE',cancelled:'已取消'})[m.status]||m.status;}
function activateRoom(view){if(!['competition','chat'].includes(view))return;if(view==='chat')for(const id of ['judge-dialog','match-dialog','controls'])if($('#'+id).open)$('#'+id).close();for(const key of ['competition','chat']){const active=key===view;$('#'+key+'-view').hidden=!active;$('#tab-room-'+key).setAttribute('aria-selected',String(active));$('#tab-room-'+key).tabIndex=active?0:-1;}if(view==='chat')drawMessages();workspaceNotice('gg-battle-view-changed',{view});}
$('#tab-room-competition').onclick=()=>activateRoom('competition');$('#tab-room-chat').onclick=()=>activateRoom('chat');
function renderCompetition(){
 const root=$('#competition-board'),tabs=$('#competition-groups'),scroll=root.scrollLeft;root.replaceChildren();tabs.replaceChildren();
 const data=state?.competition,matches=competitionMatches(),groups=data?.groups||[...new Set(matches.map(m=>String(m.groupId||'A')))];
 if(!selectedGroup||!groups.includes(selectedGroup))selectedGroup=data?.selectedGroup||groups[0]||null;
 for(const value of groups){const label=value==='final'?'淘汰赛 / 排位赛':'Group '+String(value).replace(/^Group\s+/i,'');const button=btn(label,()=>{selectedGroup=value;competitionOffset=0;void refresh();});button.className='group-tab';button.setAttribute('aria-pressed',String(selectedGroup===value));tabs.append(button);}
 if(competitionOffset>0)tabs.append(btn('上一页对局',()=>{competitionOffset=Math.max(0,competitionOffset-256);void refresh();}));
 if(data?.hasMore)tabs.append(btn('下一页对局',()=>{competitionOffset+=256;void refresh();}));
 if(!matches.length){root.append(el('p','尚无对阵。比赛生成后会在这里显示各轮选手。','empty'));return;}
 const swiss=matches.some(m=>m.stage==='swiss'),numbers=[...new Set(matches.map(m=>m.round||1))].sort((a,b)=>a-b),rounds=swiss?Array.from({length:Math.max(data?.swissRounds||state.rounds||1,...numbers)},(_,i)=>i+1):numbers;
 for(const number of rounds){const column=el('section',undefined,'swiss-column');column.append(el('h2',(swiss?'Swiss ':'Round ')+number));const rows=matches.filter(m=>(m.round||1)===number);
  if(!rows.length)column.append(el('p','等待本轮对阵','empty-round'));
  rows.forEach((m,index)=>{const row=btn('',()=>showMatch(m.id));row.className='swiss-match '+m.status+(state.myCalls?.some(c=>c.matchId===m.id)?' own-call':'');row.dataset.matchId=m.id;row.setAttribute('aria-label','查看 '+playerName(m,'a')+' VS '+playerName(m,'b'));row.append(el('small','#'+(m.identifier||index+1)+' · '+matchStatus(m),'match-meta'));
   for(const side of ['a','b']){const winner=m.status==='complete'&&Number(battleScore(m,side))>Number(battleScore(m,side==='a'?'b':'a')),line=el('span',undefined,'match-player'+(winner?' winner':''));line.append(el('span',playerName(m,side),'match-player-name'),el('b',battleScore(m,side)??'—','match-player-score'));row.append(line);}column.append(row);
  });root.append(column);
 }root.scrollLeft=scroll;
}
function historyList(m,{correct=false}={}){
 const root=el('section',undefined,'battle-history');root.append(el('h3','得分过程'));
 const events=m.battle?.events||[];
 if(!events.length){root.append(el('p',m.status==='complete'?'此赛果没有逐次得分记录，只保留已同步比分。':'还没有 Finish 得分记录。','muted'));return root;}
 for(const event of events){if(!['finish','void_finish','correction','administrative_result','void_administrative_result','complete_match'].includes(event.type))continue;const row=el('div',undefined,'battle-event'+(event.voided?' voided':''));const finish=finishNames[event.finish]||event.finish||'';
  if(event.type==='finish')row.append(el('span',playerName(m,event.side)+' · '+finish+' +'+event.points),el('b',(event.scoreAfterA??'?')+'–'+(event.scoreAfterB??'?')));
  else if(event.type==='administrative_result')row.append(el('span','行政判决 · '+(rulingNames[event.rulingType]||event.rulingType)+' · '+playerName(m,event.winner)+' 获判胜'+(event.reason?' · '+event.reason:'')),el('b',event.scoreA+'–'+event.scoreB));
  else row.append(el('span',event.reason?'更正：'+event.reason:event.type==='complete_match'?'比赛结束':'更正得分'));
  if(event.voided)row.append(el('small','已作废'));
  if(correct&&event.type==='finish'&&!event.voided){const undo=btn('撤销',()=>{const reason=prompt('请填写撤销这次得分的原因');if(reason?.trim())void command({type:'source',operation:{type:'void_finish',matchId:m.id,eventId:event.id,reason:reason.trim()}});});undo.disabled=busy||!!pending;row.append(undo);}root.append(row);
 }return root;
}
async function showMatch(id){if($('#judge-dialog').open)$('#judge-dialog').close();judgeMatchId=null;detailMatchId=id;selectedStadium=null;renderMatchDialogs();if(!$('#match-dialog').open)$('#match-dialog').showModal();await refresh();}
window.addEventListener('message',event=>{const data=event.data;if(parent===window||event.source!==parent||event.origin!==location.origin||data?.roomId!==roomId)return;if(data.type==='gg-battle-view'){if(gloryEmbedded&&['competition','chat'].includes(data.view))activateRoom(data.view);return;}if(data.type!=='gg-battle-open-match'||typeof data.matchId!=='string'||!data.matchId||data.matchId.length>200)return;activateRoom('competition');void showMatch(data.matchId);});
function renderMatchDialogs(){
 if(!state)return;
 if(detailMatchId&&$('#match-dialog').open){const m=matchById(detailMatchId),root=$('#match-detail');root.replaceChildren();if(m){root.append(el('h3',playerName(m,'a')+' VS '+playerName(m,'b')),el('p',matchStatus(m)+' · '+(battleScore(m,'a')??0)+'–'+(battleScore(m,'b')??0),'match-total'));const candidates=ownStadiums(m);
   if(scoringAuthority()&&!['complete','cancelled','bye'].includes(m.status)){const valid=candidates.some(s=>s.id===selectedStadium);if(!valid)selectedStadium=candidates.find(s=>s.id===m.stadiumId)?.id||candidates[0]?.id||null;
    const pick=select(candidates.map(s=>[s.id,'STADIUM '+(s.label||s.number)]),selectedStadium);pick.setAttribute('aria-label','本场计分 Stadium');pick.onchange=()=>selectedStadium=pick.value;root.append(pick);
    const play=btn('▶ Play',async()=>{if(!canJudgeMatch(m)||!selectedStadium)return;if(!m.battle?.enabled)await command({type:'source',operation:{type:'open_match',matchId:m.id,stadiumId:selectedStadium}});const fresh=matchById(m.id);if(fresh?.battle?.enabled){judgeMatchId=m.id;$('#match-dialog').close();$('#controls').close();renderJudgeDialog(fresh);$('#judge-dialog').showModal();}});play.disabled=busy||!!pending||!canJudgeMatch(m)||!selectedStadium;root.append(play);
    if(!candidates.length)root.append(el('p',state.control?.ready===false?'尚未确认开赛，暂不开放 Play。':'请先在控制台选择自己的 Stadium；只能操作分配给你的场地。','control-status'));
   }root.append(historyList(m));
  }else root.append(el('p','正在读取比赛详情…'));
 }
 if(judgeMatchId&&$('#judge-dialog').open){const m=matchById(judgeMatchId);if(m?.status==='complete'||m?.battle?.completed){$('#judge-dialog').close();judgeMatchId=null;}else if(m)renderJudgeDialog(m);}
}
function renderJudgeDialog(m){
 const root=$('#judge-scoreboard'),b=m.battle||{},target=b.target||4,allowed=canJudgeMatch(m)&&b.enabled===true,head=['owner','admin','head_judge'].includes(state.viewer?.role),active=allowed&&arrived(b,'a')&&arrived(b,'b')&&!b.targetReached&&!b.administrativeResult;
 if(!head)administrativeDraft=null;
 root.replaceChildren();root.append(el('p','STADIUM '+(state.stadiums.find(s=>s.id===m.stadiumId)?.label||state.stadiums.find(s=>s.id===m.stadiumId)?.number||'—')+' · '+target+' POINTS TO WIN','judge-meta'));
 const score=el('div',undefined,'live-score'),columns=el('div',undefined,'judge-players');
 for(const side of ['a','b']){const panel=el('section',undefined,'judge-player');panel.dataset.side=side;panel.append(el('h3',playerName(m,side)));score.append(el('strong',battleScore(m,side)??0));const present=arrived(b,side),arrival=btn(present?'✓ 已到场':'确认到场',()=>command({type:'source',operation:{type:'arrival',matchId:m.id,side,present:true}}));arrival.setAttribute('aria-label',playerName(m,side)+' 确认到场');arrival.disabled=busy||!!pending||!allowed||present||!!b.administrativeResult;panel.append(arrival);
  if(!present){const call=btn('叫号',()=>command({type:'source',operation:{type:'call_player',matchId:m.id,side}}));call.setAttribute('aria-label','叫号 '+playerName(m,side));call.disabled=busy||!!pending||!allowed||!!b.administrativeResult;panel.append(call);}
  const finishGrid=el('div',undefined,'finish-buttons');for(const finish of ['spin','over','burst','xtreme']){const button=btn(finishNames[finish]+' +'+finishPoints[finish],()=>command({type:'source',operation:{type:'finish',matchId:m.id,side,finish}}));button.setAttribute('aria-label',playerName(m,side)+' '+finishNames[finish]);button.disabled=busy||!!pending||!active;finishGrid.append(button);}panel.append(finishGrid);columns.append(panel);
 }root.append(score,columns);if(!b.administrativeResult&&(!arrived(b,'a')||!arrived(b,'b')))root.append(el('p','双方确认到场后自动进入比赛，并开放 Finish 计分。','control-status'));
 if(head&&allowed&&!b.completed&&!['pending','syncing','needs_review'].includes(b.syncState))renderAdministrativeControls(root,m,b);
 const end=btn('比赛结束',async()=>{if(!confirm('确认按'+(b.administrativeResult?'行政判决':'得分记录')+'结束比赛，并提交 '+battleScore(m,'a')+'–'+battleScore(m,'b')+'？'))return;await command({type:'source',operation:{type:'complete_match',matchId:m.id,confirmed:true}});});end.className='complete-battle';end.disabled=busy||!!pending||!allowed||b.canComplete!==true||!!b.administrativeResult&&!head;root.append(end);
 if(['pending','syncing','needs_review'].includes(b.syncState))root.append(el('p','赛果同步待核对，分数与得分记录已保留；请使用原操作核对／重试。','control-status'));
 else if(b.administrativeResult)root.append(el('p','行政判决已保存，尚未提交原引擎。请由 Head Judge 核对后点击「比赛结束」。','control-status'));
 else if(b.targetReached)root.append(el('p','已达到 '+target+' 分，请核对得分过程后点击「比赛结束」。','control-status'));
 root.append(historyList(m,{correct:allowed&&!b.completed&&!b.administrativeResult}));
}
function renderAdministrativeControls(root,m,b){
 const box=el('details',undefined,'administrative-controls'),summary=el('summary','Head Judge · 缺席／弃权／DQ');box.append(summary);
 if(b.administrativeResult){box.open=true;const record=b.administrativeResult;box.append(el('p',(rulingNames[record.rulingType]||record.rulingType)+' · '+playerName(m,record.winner)+' 获判胜 · '+record.scoreA+'–'+record.scoreB));const undo=btn('撤销未提交的行政判决',()=>{const reason=prompt('请填写撤销行政判决的原因');if(!reason?.trim()||!confirm('确认撤销这项未提交的行政判决，恢复原本 Finish 得分？'))return;void command({type:'source',operation:{type:'void_administrative_result',matchId:m.id,eventId:record.id,reason:reason.trim(),confirmed:true}});});undo.disabled=busy||!!pending;box.append(undo);root.append(box);return;}
 const identity=JSON.stringify([refreshIdentity(),m.id]),stamp=JSON.stringify([b.events?.map(event=>event.id),b.scoreA,b.scoreB,b.arrivals]);if(administrativeDraft?.identity!==identity)administrativeDraft={identity,rulingType:'',winner:'',scoreA:'',scoreB:'',reason:'',confirmed:false,open:false,stamp};const draft=administrativeDraft;if(draft.stamp!==stamp){draft.stamp=stamp;draft.confirmed=false;}box.open=draft.open;box.ontoggle=()=>draft.open=box.open;
 const type=select([['','请选择判决类型'],...Object.entries(rulingNames)],draft.rulingType),winner=select([['','请选择获判胜方'],['a',playerName(m,'a')],['b',playerName(m,'b')]],draft.winner),a=el('input'),c=el('input'),reason=el('textarea'),checked=el('input');
 type.setAttribute('aria-label','行政判决类型');winner.setAttribute('aria-label','行政判决胜方');for(const [input,key,label]of [[a,'scoreA','行政判决A比分'],[c,'scoreB','行政判决B比分']]){input.type='number';input.min='0';input.max=String((b.target||4)+2);input.step='1';input.value=draft[key];input.placeholder='手动输入';input.setAttribute('aria-label',label);input.oninput=()=>{draft[key]=input.value;draft.confirmed=false;checked.checked=false;};}reason.value=draft.reason;reason.maxLength=160;reason.setAttribute('aria-label','行政判决原因');reason.placeholder='必须填写判决原因';reason.oninput=()=>{draft.reason=reason.value;draft.confirmed=false;checked.checked=false;};type.onchange=()=>{draft.rulingType=type.value;draft.confirmed=false;checked.checked=false;};winner.onchange=()=>{draft.winner=winner.value;draft.confirmed=false;checked.checked=false;};checked.type='checkbox';checked.checked=draft.confirmed;checked.onchange=()=>draft.confirmed=checked.checked;checked.setAttribute('aria-label','已核对行政判决');const verify=el('label',undefined,'inline');verify.append(checked,document.createTextNode('已核对类型、获胜方、判决比分和原因'));
 const save=btn('保存行政判决',()=>{if(!draft.confirmed||!draft.rulingType||!draft.winner||draft.scoreA===''||draft.scoreB===''||!draft.reason.trim()){note('请完整填写并核对行政判决；比分必须由 Head Judge 手动输入。');return;}if(!confirm('行政判决：'+rulingNames[draft.rulingType]+'\n获判胜方：'+playerName(m,draft.winner)+'\n判决比分：'+draft.scoreA+'–'+draft.scoreB+'\n原因：'+draft.reason.trim()+'\n确认保存？此操作不会伪造 Finish，下一步仍需确认比赛结束。'))return;void command({type:'source',operation:{type:'administrative_result',matchId:m.id,rulingType:draft.rulingType,winner:draft.winner,scoreA:Number(draft.scoreA),scoreB:Number(draft.scoreB),reason:draft.reason.trim(),confirmed:true}});});save.disabled=busy||!!pending;box.append(el('p','仅Head Judge操作；不会自动倒计时判负，也不会默认4–0。双方未到齐也可按赛事规则作出明确判决。'),type,winner,a,c,reason,verify,save);root.append(box);
}
$('#match-dialog-close').onclick=()=>{$('#match-dialog').close();detailMatchId=null;};$('#judge-dialog-close').onclick=()=>{$('#judge-dialog').close();judgeMatchId=null;};
$('#match-dialog').addEventListener('close',()=>detailMatchId=null);$('#judge-dialog').addEventListener('close',()=>judgeMatchId=null);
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
$('#login-form').onsubmit=async e=>{e.preventDefault();$('#login-error').textContent='登录中…';const form=new FormData(e.target);try{const c=await authClient(),{data,error}=await c.auth.signInWithPassword({email:String(form.get('email')),password:String(form.get('password'))});if(error)throw error;token=data.session.access_token;e.target.reset();const assurance=await c.auth.mfa.getAuthenticatorAssuranceLevel();if(assurance.data?.currentLevel!=='aal2'){const factors=await c.auth.mfa.listFactors();judgeFactor=factors.data?.totp?.find(f=>f.status==='verified')?.id;if(judgeFactor){$('#judge-mfa').hidden=false;$('#login-error').textContent='裁判操作请完成验证器验证。';await refresh();return;}}$('#login-dialog').close();messages.clear();await refresh();await beat();}catch{$('#login-error').textContent='登录未完成，请检查现有 GG 账号；若需 Google 登录，请使用官网会员中心。';}};
$('#logout').onclick=async()=>{await push.stopAll();roomSessionBridge?.close();embeddedSession=false;previewToken=null;if(client)await client.auth.signOut({scope:'local'});token=null;pending=null;messages.clear();await refresh();};
$('#controls-toggle').onclick=()=>{renderControls();$('#controls').showModal();};$('#controls-close').onclick=()=>$('#controls').close();
function select(options,value){const n=el('select');for(const [id,label]of options){const o=el('option',label);o.value=id;if(String(value||'')===String(id))o.selected=true;n.append(o);}return n;}
function section(title){const n=el('section',undefined,'control-row');n.append(el('h3',title));return n;}
Object.assign(errorText,{PLAYER_BINDING_STAFF_REQUIRED:'选手绑定须由真实 GG Owner／Admin／Head Judge 完成验证器验证后操作。',PLAYER_BINDING_CONFIRM_REQUIRED:'请核对选手与 GG 玩家档案，并勾选确认。',PLAYER_MUST_LOGIN_THIS_ROOM:'请让该选手先用自己的 GG 账号打开本场比赛，再刷新候选名单。',PLAYER_BINDING_MATCH_ACTIVE:'选手已有未结束的排场／比赛，请先完成比赛或由 Head Judge 安全处理，再修改绑定。',PLAYER_SLOTS_BINDING_CONFLICT:'同一个人的其他 Slot 已绑定另一位 GG 玩家，请先一起核对并调整。'});
let playerBindingDraft=null;
function resetPlayerBindingDraftForIdentity(identity){if(playerBindingDraft&&playerBindingDraft.identity!==identity)playerBindingDraft=null;}
function clearPlayerBindingDraft(){playerBindingDraft=null;}
function bindingDraft(){const identity=refreshIdentity();if(!playerBindingDraft)playerBindingDraft={identity,selected:new Set(),search:'',targetKey:'',confirmed:false,selectionStamp:null};return playerBindingDraft;}
function bindingTargetKey(candidate){return JSON.stringify([candidate.accountId,candidate.playerId]);}
function renderPlayerBindingControls(root){
 const data=state.control?.playerBindings;if(!data)return;
 const draft=bindingDraft(),selected=draft.selected,panel=section('选手账号绑定 · 本场比赛'),search=el('input'),list=el('div'),summary=el('p'),confirmed=el('input');panel.dataset.playerBinding='true';
 const entries=data.entries||[],candidates=data.candidates||[],available=new Set(entries.filter(entry=>!entry.locked).map(entry=>entry.id));for(const id of selected)if(!available.has(id)){selected.delete(id);draft.confirmed=false;}
 const stamp=(items=entries)=>JSON.stringify(items.filter(entry=>selected.has(entry.id)).map(entry=>[entry.id,entry.bound,entry.boundName,entry.locked]).sort((a,b)=>a[0].localeCompare(b[0])));
 const selectedStamp=stamp();if(draft.selectionStamp!==null&&draft.selectionStamp!==selectedStamp)draft.confirmed=false;draft.selectionStamp=selectedStamp;
 if(draft.targetKey&&!candidates.some(candidate=>bindingTargetKey(candidate)===draft.targetKey)){draft.targetKey='';draft.confirmed=false;}
 search.type='search';search.placeholder='搜索参赛名字';search.value=draft.search;search.setAttribute('aria-label','搜索待绑定选手');confirmed.type='checkbox';confirmed.checked=draft.confirmed;confirmed.setAttribute('aria-label','确认选手绑定');
 const pick=select([['','请选择已登录本场的 GG 玩家'],...candidates.map(candidate=>[bindingTargetKey(candidate),candidate.displayName+' · '+candidate.accountName+' · '+candidate.accountId.slice(-6)])],draft.targetKey);pick.setAttribute('aria-label','绑定目标 GG 玩家');
 const unconfirm=()=>{draft.confirmed=false;confirmed.checked=false;draft.selectionStamp=stamp();};pick.onchange=()=>{if(draft.targetKey!==pick.value){draft.targetKey=pick.value;unconfirm();}};confirmed.onchange=()=>draft.confirmed=confirmed.checked;
 panel.append(el('p','选手先用自己的 GG 账号登录本场，再从这里选择已验证的玩家档案。可一次勾选同一人的 A／B Slot；绑定不会修改参赛名字或 Challonge 名单。'),search,pick,summary,list);
 const update=()=>{summary.textContent='已选 '+selected.size+' 个 Slot';};
 const draw=()=>{list.replaceChildren();const visible=entries.filter(entry=>entry.displayName.toLocaleLowerCase().includes(search.value.trim().toLocaleLowerCase()));for(const entry of visible.slice(0,100)){const row=el('div',undefined,'binding-entry'),check=el('input'),label=el('label',undefined,'inline');check.type='checkbox';check.checked=selected.has(entry.id);check.disabled=entry.locked;check.setAttribute('aria-label','绑定 Slot '+entry.displayName);check.onchange=()=>{if(check.checked)selected.add(entry.id);else selected.delete(entry.id);unconfirm();update();};label.append(check,document.createTextNode(entry.displayName+(entry.bound?' · '+entry.boundName:' · 尚未绑定')+(entry.locked?' · 已排场':'')));row.append(label);if(!entry.locked)row.append(btn('选此人的全部 Slot',()=>{const before=selected.size;for(const item of entries)if(item.personKey===entry.personKey&&!item.locked)selected.add(item.id);if(before!==selected.size)unconfirm();draw();}));list.append(row);}if(visible.length>100)list.append(el('p','显示前100个，请搜索名字缩小范围。'));update();};search.oninput=()=>{draft.search=search.value;draw();};draw();
 const confirmLabel=el('label',undefined,'inline');confirmLabel.append(confirmed,document.createTextNode('已核对这是正确选手及其 GG 玩家档案'));
 const act=action=>{if(bindingDraft()!==draft){note('登录身份已变化，请重新选择要绑定的选手。');return;}if(!selected.size){note('请先选择要处理的 Slot。');return;}const latest=state.control?.playerBindings;if(!latest||stamp(latest.entries)!==draft.selectionStamp||[...selected].some(id=>!latest.entries.some(entry=>entry.id===id&&!entry.locked))){unconfirm();note('选手资料或场地状态已更新，请重新核对。');return;}if(!draft.confirmed){note('请先核对并勾选确认。');return;}const target=latest.candidates.find(candidate=>bindingTargetKey(candidate)===draft.targetKey);if(action==='bind'&&!target){unconfirm();note('请选择已登录本场的 GG 玩家。');return;}void command({type:'player_binding',action,entryIds:[...selected],...(action==='bind'?{accountId:target.accountId,playerId:target.playerId}:{}),confirmed:true});};
 panel.append(confirmLabel,btn('绑定所选 Slot',()=>act('bind')),btn('解除所选绑定',()=>act('unbind')),btn('刷新本场候选',()=>refresh()));root.append(panel);
}
function renderControls(){
 const root=$('#admin-controls');root.replaceChildren();if(state.judgeClaim){const own=section('选择我本场的 Stadium'),pick=select([['','未参与本场裁判'],...state.judgeClaim.filter(s=>s.active&&s.available&&(!s.claimed||s.mine)).map(s=>[s.id,'STADIUM '+(s.label||s.number)])],state.judgeClaim.find(s=>s.mine)?.id||'');pick.setAttribute('aria-label','My Stadium');own.append(pick,btn('确认我的 Stadium',async()=>{try{await api('judge_claim',{stadiumId:pick.value||null,expected:state.revision});await refresh();note('本场 Stadium 已更新。');}catch(e){note(errorText[e.message]||e.message);}}),el('p','没有选择场地时无权录分。已被其他裁判认领的场地不可抢占；进行中的比赛须由 Head Judge 交接。'));root.append(own);}if(!state.control)return;const cfg=state.control.config,isAdmin=['owner','admin'].includes(state.viewer.role);
 const quantity=section('Stadium 配置'),count=el('input');count.type='number';count.min='1';count.max='12';count.value=cfg.stadiums.length;count.setAttribute('aria-label','Stadium Quantity');
 if(isAdmin){const directory=section('固定裁判名册'),link=el('a','管理固定 Judge / Head Judge');link.href='/glory/?manage=1&directory=1';link.target='_top';directory.append(link,el('p','裁判用现有 GG 账号登录，加入固定名册后自行选择本场 Stadium。'));root.append(directory);}
 quantity.append(count,btn('设置数量',()=>{const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>12){note('当前管理界面支持1–12个，底层可扩展。');return;}command({type:'quantity',quantity:n});}),el('p','本界面 1–12；底层以配置列表保存，可扩展16、20或更多。'));if(isAdmin)root.append(quantity);
 for(const s of (isAdmin?cfg.stadiums:[])){const row=section('STADIUM '+s.number),number=el('input');number.type='number';number.min='1';number.value=s.number;number.setAttribute('aria-label','Stadium Number '+s.number);
  const stadiumLabel=el('input');stadiumLabel.value=s.label||'';stadiumLabel.placeholder='A / B（可选）';stadiumLabel.maxLength=12;stadiumLabel.setAttribute('aria-label','Stadium Label '+s.number);const judges=[['','未安排'],...cfg.judges.filter(j=>j.active).map(j=>[j.id,j.displayName])],primary=select(judges,s.assignedJudge),backup=select(judges,s.backupJudge);primary.setAttribute('aria-label','Assigned Judge '+s.number);backup.setAttribute('aria-label','Backup Judge '+s.number);
  const active=el('input'),available=el('input'),handover=el('input');for(const x of [active,available,handover])x.type='checkbox';active.checked=s.active;available.checked=s.available;
  const label=(text,input)=>{const l=el('label',undefined,'inline');l.append(input,document.createTextNode(text));return l;};row.append(number,stadiumLabel,el('small',' Primary: '),primary,el('small',' Backup: '),backup,el('br'),label('Active',active),label('Available',available),label('已确认裁判交接',handover),btn('保存 Stadium',()=>command({type:'stadium_update',stadiumId:s.id,patch:{number:Number(number.value),label:stadiumLabel.value.trim(),active:active.checked,available:available.checked,assignedJudge:primary.value||null,backupJudge:backup.value||null},handoverConfirmed:handover.checked})));root.append(row);
 }
 renderPlayerBindingControls(root);
 const viewerRole=state.viewer.role,permissions=state.control.permissions||{},ready=state.control.ready!==false;
 const canArrange=permissions.canArrange??['owner','admin','head_judge','mc'].includes(viewerRole),canScoreAll=permissions.canScoreAll??['owner','admin','head_judge'].includes(viewerRole),canJudge=canScoreAll||viewerRole==='judge';
 const ops=section(viewerRole==='judge'?'我的 Stadium · Judge':viewerRole==='head_judge'?'Head Judge · 全部 Stadium':viewerRole==='mc'?'MC · 排场与叫号':'赛事现场控制');
 if(!ready)ops.append(el('p',['live','final_live'].includes(state.phase)?'上次同步结果待核对，现有进度已保留；暂不开放排场、叫号或录分。': ['ended','complete'].includes(state.phase)?'本场比赛已结束，保留赛果与聊天室记录。':'Glory Go 尚未确认开赛，暂不开放排场、叫号或录分。请先在比赛页面确认真实对手预览。','control-status'));
 else if(viewerRole==='judge'&&!state.control.matches.length)ops.append(el('p','本场暂无分配给你的对局。请先选择自己的 Stadium；没有分配 Stadium 时无法操作其他场地。','control-status'));
 const previous=btn('上一页对局',()=>{matchOffset=Math.max(0,matchOffset-50);refresh();}),next=btn('下一页对局',()=>{if(matchOffset+50<state.control.totalPending){matchOffset+=50;refresh();}});previous.disabled=matchOffset===0;next.disabled=matchOffset+50>=state.control.totalPending;
 ops.append(previous,el('small',`${state.control.matches.length?matchOffset+1:0}–${matchOffset+state.control.matches.length} / ${state.control.totalPending}`),next);
 for(const m of state.control.matches){const row=el('div',undefined,'control-row');row.dataset.matchId=m.id;row.append(el('h3',m.a+' VS '+m.b),el('small',m.id+' · '+m.status));
  const assigned=cfg.stadiums.find(s=>s.id===m.stadiumId),target=select(cfg.stadiums.filter(s=>s.active&&s.available).map(s=>[s.id,'STADIUM '+(s.label||s.number)]),m.stadiumId);target.setAttribute('aria-label','Stadium for '+m.a+' VS '+m.b);
  if(canArrange)row.append(target);else if(assigned)row.append(el('p','STADIUM '+(assigned.label||assigned.number),'assigned-stadium'));
  if(ready&&canArrange&&m.status==='pending')row.append(btn('MC 安排',()=>command({type:'source',operation:{type:'assign',matchId:m.id,stadiumId:target.value}})));
  if(ready&&(canArrange||canJudge)&&['assigned','called'].includes(m.status))row.append(btn('叫号',()=>command({type:'source',operation:{type:'call',matchId:m.id}})));
  if(ready&&canJudge&&['pending','assigned','called','in_progress'].includes(m.status)){const open=btn('打开比赛 · Play',()=>{$('#controls').close();void showMatch(m.id);});open.className='open-score';row.append(open);}
  if(ready&&canScoreAll&&m.stadiumId){const confirm=el('input');confirm.type='checkbox';const label=el('label',undefined,'inline');label.append(confirm,document.createTextNode('管理员已核对安全转场'));row.append(label,btn('转移至所选 Stadium',()=>command({type:'source',operation:{type:'transfer',matchId:m.id,stadiumId:target.value,confirmed:confirm.checked,reason:'Authorized staff confirmed safe transfer'}})));}ops.append(row);
 }root.append(ops);
 if(isAdmin){const mod=section('基本管理');mod.append(btn('慢速模式 5秒',()=>command({type:'settings',slowModeSeconds:5})),btn('归档／重新开放',()=>command({type:'settings',archived:!cfg.archived})));for(const member of state.control.members){const row=el('div',undefined,'control-row');row.append(el('small',member.profile.displayName),btn('禁言10分钟',()=>command({type:'member',action:'mute',accountId:member.account_id})),btn('封禁1小时',()=>command({type:'member',action:'ban',accountId:member.account_id})),btn('解除',()=>command({type:'member',action:'unmute',accountId:member.account_id})));if(!member.profile.canChat){const approval=select([['adult_verified','已核对成人资格'],['guardian_approved','已确认家长授权']],''),confirmed=el('input');confirmed.type='checkbox';const label=el('label',undefined,'inline');label.append(confirmed,document.createTextNode('已核对资格及授权'));row.append(approval,label,btn('允许本场发言',()=>command({type:'member',action:'approve_chat',accountId:member.account_id,ageApproval:approval.value,confirmed:confirmed.checked})));}mod.append(row);}root.append(mod);}
}
async function beat(){try{await api('heartbeat',{sessionId});}catch{}}
window.addEventListener('resize',updateGrid);window.visualViewport?.addEventListener('resize',()=>document.documentElement.style.setProperty('--visual-height',window.visualViewport.height+'px'));
try{const c=await authClient();token=(await c.auth.getSession()).data.session?.access_token||null;}catch{}
if(!token)roomSessionBridge=receiveBattleSession({roomId,onSession:next=>{if(next===token)return;embeddedSession=Boolean(next);token=next;pending=null;messages.clear();lastCall='';latestSeen=0n;void refresh();}});
await beat();await refresh();setInterval(beat,25000);workspaceNotice('gg-battle-ready');

$('#judge-mfa').onsubmit=async e=>{e.preventDefault();const code=String(new FormData(e.target).get('code'));e.target.reset();try{const c=await authClient(),result=await c.auth.mfa.challengeAndVerify({factorId:judgeFactor,code});if(result.error)throw result.error;token=(await c.auth.getSession()).data.session?.access_token||null;$('#judge-mfa').hidden=true;$('#login-dialog').close();await refresh();renderControls();$('#controls').showModal();}catch{$('#login-error').textContent='验证未完成，请检查验证器当前验证码。';}};
