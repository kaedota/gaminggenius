import {gridColumns} from './stadiums.mjs';
const $=s=>document.querySelector(s),roomId=new URLSearchParams(location.search).get('tournament')||(/^\/battle-room\/([a-zA-Z0-9_-]+)\/?$/.exec(location.pathname)?.[1])||'weekly-preview';
const sessionId=sessionStorage.getItem('gg-br-session')||crypto.randomUUID();sessionStorage.setItem('gg-br-session',sessionId);
let judgeFactor=null;let state,client=null,token=null,role='spectator',busy=false,pending=null,replyTo=null,lastCall='',pollTimer,scrollPinned=true,newCount=0;
let messages=new Map(),oldest=null,historyMode=false,latestData=[],latestSeen=0n,matchOffset=0,memberOffset=0;
const errorText={AUTH_REQUIRED:'请先登录 GG 账号。',CHAT_APPROVAL_REQUIRED:'账号尚未通过本场发言资格／年龄保护确认，请联系工作人员。',USER_MUTED:'你暂时被禁言，请联系工作人员。',USER_BANNED:'此账号已被限制参与本场聊天室。',SLOW_MODE:'发言太快，请稍等再发送。',DUPLICATE_MESSAGE:'刚刚已发送相同内容。',EXTERNAL_LINK_BLOCKED:'本聊天室不允许发送外部链接。',PRIVATE_CONTACT_BLOCKED:'请勿公开邮箱或电话号码。',MODERATION_REVIEW_REQUIRED:'内容需要调整或由工作人员核对。',STADIUM_BUSY:'该 Stadium 仍被占用，请先完赛或安全转移。',PLAYER_BUSY:'这位选手另一 Slot 正在其他 Stadium，请先核对。',REVISION_CONFLICT:'现场状态已更新，请按最新状态重新操作。',JUDGE_HANDOVER_REQUIRED:'进行中的比赛更换主裁判须明确确认交接。',ARRIVAL_CONFIRMATION_REQUIRED:'请确认双方选手到齐。',RECALL_COOLDOWN:'请等15秒后再叫号。',SOURCE_MUTATION_NOT_CONFIGURED:'正式赛事控制尚未接入，此页面不能修改真实比赛。'};
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;}
function btn(text,fn){const n=el('button',text);n.type='button';n.onclick=fn;return n;}
function note(text){$('#feedback').textContent=text;$('#control-feedback').textContent=text;}
async function api(action,data={}){
 const headers={'Content-Type':'application/json'};if(token)headers.Authorization='Bearer '+token;
 const r=await fetch('/battle-room/api/'+action,{method:'POST',headers,credentials:'same-origin',cache:'no-store',body:JSON.stringify({roomId,...data})});
 const body=await r.json();if(!r.ok)throw Object.assign(Error(body.error),{http:true});return body;
}
async function command(c){
 if(busy)return;busy=true;if(!pending)pending={requestId:crypto.randomUUID(),expected:state.revision,command:c};
 $('#send').disabled=true;
 try{await api('command',pending);pending=null;note('');if(c.type==='send'){$('#text').value='';replyTo=null;$('#reply-label').hidden=true;}await refresh();}
 catch(e){note(errorText[e.message]||(!e.http?'连接中断，点击发送会以同一请求重试。':e.message));if(e.http){pending=null;await refresh();}}
 finally{busy=false;$('#send').disabled=!state?.viewer?.canChat;}
}
function updateGrid(){if(!state)return;const cards=state.stadiums,root=$('#stadium-grid');root.style.setProperty('--columns',gridColumns(cards.length,root.clientWidth||innerWidth));root.replaceChildren();
 for(const s of cards){const card=el('article',undefined,'stadium '+s.colour+(!s.active?' inactive':''));card.dataset.stadium=s.id;card.append(el('strong','STADIUM '+String(s.number).padStart(2,'0')+(s.judgeName?' · Judge '+s.judgeName:'')));const a=el('div',s.playerA,'player'),b=el('div',s.playerB,'player');a.title=s.playerA;b.title=s.playerB;card.append(a,el('span','VS','vs'),b);root.append(card);}
 $('#stadium-count').textContent='('+cards.length+')';
 const own=$('#stadium-personal'),hasOwnCall=state.myCalls.length>0;own.hidden=!hasOwnCall;own.textContent=hasOwnCall?'轮到你了 · STADIUM '+state.myCalls.map(c=>String(c.stadiumNumber).padStart(2,'0')).join(' / '):'';
 $('#stadium-section').classList.toggle('your-match',hasOwnCall);
 const key=state.myCalls.map(c=>`${c.matchId}:${c.callSequence}`).join('|');
 if(key!==lastCall){$('#personal').replaceChildren();for(const c of state.myCalls){const n=el('div',undefined,'call-alert');n.setAttribute('role','alert');n.append(el('span','YOUR MATCH · 轮到你了'),el('b','STADIUM '+String(c.stadiumNumber).padStart(2,'0')));$('#personal').append(n);}lastCall=key;document.title=key?'轮到你了 · GG Battle Room':'GG Battle Room';}
}
function showReply(m){replyTo=m.id;$('#reply-label').textContent='回复 '+m.displayName+' · '+(m.text||m.emoteId);$('#reply-label').append(btn('×',()=>{$('#reply-label').hidden=true;replyTo=null;}));$('#reply-label').hidden=false;$('#text').focus();}
function drawMessages(){const root=$('#messages'),oldHeight=root.scrollHeight,oldTop=root.scrollTop;root.replaceChildren();
 const sorted=[...messages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1),rows=historyMode?sorted.slice(0,120):sorted.slice(-120);messages=new Map(rows.map(m=>[m.id,m]));oldest=rows[0]?.id||null;
 for(const m of rows){const row=el('article',undefined,'message '+(m.kind==='system'?'system':''));row.dataset.message=m.id;
  for(const b of m.badges)row.append(el('span',b,'badge'));row.append(el('span',m.displayName,'by'),el('time',new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})));
  if(m.replyTo)row.append(el('span','↳ Reply #'+m.replyTo,'reply'));
  if(m.kind==='emote'&&!m.deleted){const e=state.emotes.find(e=>e.id===m.emoteId);row.append(el('span',e?.glyph||'[Emote unavailable]','emote'));}else row.append(el('span',m.text));
  const tools=el('span',undefined,'tools');if(state.viewer&&!m.deleted){tools.append(btn('回复',()=>showReply(m)),btn('举报',()=>command({type:'report',messageId:m.id})));}
  if(state.viewer?.staff)tools.append(btn('删除',()=>command({type:'moderate',action:'delete',messageId:m.id})));row.append(tools);root.append(row);
 }
 if(!rows.length)root.append(el('p',"THE BATTLE DOESN'T END IN THE STADIUM.",'empty'));
 if(scrollPinned)root.scrollTop=root.scrollHeight;else root.scrollTop=oldTop+(root.scrollHeight<oldHeight?root.scrollHeight-oldHeight:0);
}
function renderEmotes(){const root=$('#emotes');root.replaceChildren();for(const e of state.emotes){const b=btn(e.glyph,()=>sendEmote(e.id));b.title=e.name;root.append(b);}const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');$('#recent-emotes').replaceChildren();for(const id of recent.slice(0,6)){const e=state.emotes.find(e=>e.id===id);if(e)$('#recent-emotes').append(btn(e.glyph,()=>sendEmote(id)));}}
function sendEmote(id){const recent=JSON.parse(localStorage.getItem('gg-br-recent-emotes')||'[]');localStorage.setItem('gg-br-recent-emotes',JSON.stringify([id,...recent.filter(x=>x!==id)].slice(0,6)));command({type:'send',kind:'emote',emoteId:id,...(replyTo?{replyTo}:{})});}
async function refresh(){
 try{
  const data=await api('state',{matchOffset,memberOffset});state=data;$('#title').textContent=data.title;$('#live').textContent=data.live?'● LIVE':'ARCHIVED';$('#round').textContent=`Swiss Round ${data.round} / ${data.rounds}`;$('#online').textContent=data.online+' room users';$('#network').textContent='Connected';
  $('#login').hidden=!!token;$('#logout').hidden=!token;$('#controls-toggle').hidden=!data.viewer?.staff;
  $('#send').disabled=!data.viewer?.canChat||busy;$('#text').disabled=!data.viewer?.canChat;$('#emote-toggle').disabled=!data.viewer?.canChat;
  $('#chat-permission').textContent=data.viewer?`${data.viewer.displayName} · ${data.viewer.canChat?'已获准发言':'Read-only · 等待工作人员确认发言资格'}`:'Spectator mode · GG 登录后可申请参与';
  latestData=data.messages;let added=0;for(const m of data.messages){if(BigInt(m.id)>latestSeen)added++;if(!historyMode||messages.has(m.id))messages.set(m.id,m);}if(data.messages.length)latestSeen=BigInt(data.messages.at(-1).id)>latestSeen?BigInt(data.messages.at(-1).id):latestSeen;if(!scrollPinned&&added){newCount+=added;$('#new-messages').textContent=newCount+' 条新消息 ↓';$('#new-messages').hidden=false;}
  for(const id of data.removedMessageIds||[]){const m=messages.get(id);if(m)messages.set(id,{...m,deleted:true,text:'[Message removed]',emoteId:null});}
  updateGrid();drawMessages();renderEmotes();if($('#controls').open&&!document.activeElement?.matches('#controls input,#controls select'))renderControls();
 }catch(e){$('#network').textContent='Disconnected · reconnecting';if(!state)note(errorText[e.message]||'测试服务未连接。此页面不会改动正式赛事。');}
 finally{clearTimeout(pollTimer);pollTimer=setTimeout(refresh,2500);}
}
$('#messages').onscroll=()=>{const r=$('#messages');scrollPinned=r.scrollHeight-r.scrollTop-r.clientHeight<60;if(scrollPinned){newCount=0;$('#new-messages').hidden=true;}};
$('#new-messages').onclick=()=>{scrollPinned=true;historyMode=false;messages=new Map(latestData.map(m=>[m.id,m]));drawMessages();$('#messages').scrollTop=$('#messages').scrollHeight;newCount=0;$('#new-messages').hidden=true;};
$('#older').onclick=async()=>{if(!oldest)return;try{const data=await api('state',{before:oldest});const root=$('#messages'),height=root.scrollHeight,top=root.scrollTop;historyMode=true;for(const m of data.messages)messages.set(m.id,m);const rows=[...messages.values()].sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1).slice(0,120);messages=new Map(rows.map(m=>[m.id,m]));scrollPinned=false;drawMessages();root.scrollTop=top+root.scrollHeight-height;}catch{note('暂时无法加载历史消息。');}};
$('#composer').onsubmit=e=>{e.preventDefault();if(pending)return command(pending.command);command({type:'send',kind:'text',text:$('#text').value,...(replyTo?{replyTo}:{})});};
$('#text').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#composer').requestSubmit();}};
$('#stadium-section').open=localStorage.getItem('gg-br-grid-expanded-v2')==='1';
function gridToggleLabel(){$('#stadium-section .collapse-hint').textContent=$('#stadium-section').open?'收起 ▴':'展开 ▾';}
gridToggleLabel();$('#stadium-section summary').addEventListener('click',()=>localStorage.setItem('gg-br-grid-expanded-v2',$('#stadium-section').open?'0':'1'));$('#stadium-section').ontoggle=()=>{localStorage.setItem('gg-br-grid-expanded-v2',$('#stadium-section').open?'1':'0');gridToggleLabel();};
$('#emote-toggle').onclick=()=>{$('#emote-picker').hidden=!$('#emote-picker').hidden;};$('#close-emotes').onclick=()=>$('#emote-picker').hidden=true;
$('#demo-toggle').onclick=()=>$('#demo-dialog').showModal();$('#demo-close').onclick=()=>$('#demo-dialog').close();
for(const [id,name]of[['spectator','观众'],['player','选手1'],['other','选手2'],['admin','Admin'],['mc','MC'],['judge','Judge']])$('#demo-roles').append(btn(name,async()=>{try{token=null;if(client)await client.auth.signOut({scope:'local'});await api('demo',{role:id});role=id;messages.clear();lastCall='';$('#demo-dialog').close();await refresh();await beat();}catch{note('此环境未开放示范身份。');}}));
$('#login').onclick=()=>$('#login-dialog').showModal();$('#login-close').onclick=()=>$('#login-dialog').close();
async function authClient(){if(!client){const {connect}=await import('../member-test/api.js');client=await connect();client.auth.onAuthStateChange((_event,session)=>{token=session?.access_token||null;});}return client;}
$('#login-form').onsubmit=async e=>{e.preventDefault();$('#login-error').textContent='登录中…';const form=new FormData(e.target);try{const c=await authClient(),{data,error}=await c.auth.signInWithPassword({email:String(form.get('email')),password:String(form.get('password'))});if(error)throw error;token=data.session.access_token;e.target.reset();const assurance=await c.auth.mfa.getAuthenticatorAssuranceLevel();if(assurance.data?.currentLevel!=='aal2'){const factors=await c.auth.mfa.listFactors();judgeFactor=factors.data?.totp?.find(f=>f.status==='verified')?.id;if(judgeFactor){$('#judge-mfa').hidden=false;$('#login-error').textContent='裁判操作请完成验证器验证。';await refresh();return;}}$('#login-dialog').close();messages.clear();await refresh();await beat();}catch{$('#login-error').textContent='登录未完成，请检查现有 GG 账号；若需 Google 登录，请使用官网会员中心。';}};
$('#logout').onclick=async()=>{if(client)await client.auth.signOut({scope:'local'});token=null;await api('demo',{role:'spectator'}).catch(()=>{});messages.clear();await refresh();};
$('#controls-toggle').onclick=()=>{renderControls();$('#controls').showModal();};$('#controls-close').onclick=()=>$('#controls').close();
function select(options,value){const n=el('select');for(const [id,label]of options){const o=el('option',label);o.value=id;if(String(value||'')===String(id))o.selected=true;n.append(o);}return n;}
function section(title){const n=el('section',undefined,'control-row');n.append(el('h3',title));return n;}
function renderControls(){
 const root=$('#admin-controls');root.replaceChildren();if(state.judgeClaim){const own=section('选择我本场的 Stadium'),pick=select([['','未参与本场裁判'],...state.judgeClaim.filter(s=>s.active&&s.available&&(!s.claimed||s.mine)).map(s=>[s.id,'STADIUM '+s.number])],state.judgeClaim.find(s=>s.mine)?.id||'');pick.setAttribute('aria-label','My Stadium');own.append(pick,btn('确认我的 Stadium',async()=>{try{await api('judge_claim',{stadiumId:pick.value||null,expected:state.revision});await refresh();note('本场 Stadium 已更新。');}catch(e){note(errorText[e.message]||e.message);}}),el('p','没有选择场地时无权录分。已被其他裁判认领的场地不可抢占；进行中的比赛须由 Head Judge 交接。'));root.append(own);}if(!state.control)return;const cfg=state.control.config,isAdmin=['owner','admin'].includes(state.viewer.role);
 const quantity=section('Stadium 配置'),count=el('input');count.type='number';count.min='1';count.max='12';count.value=cfg.stadiums.length;count.setAttribute('aria-label','Stadium Quantity');
 if(isAdmin){const roster=section('Judge 名册 · 与 Stadium 数量独立'),id=el('input');id.placeholder='demo-judge-5';id.setAttribute('aria-label','Preview Judge ID');roster.append(id,btn('加入示范 Judge',()=>command({type:'judge_roster',action:'add',judgeId:id.value.trim()})));for(const judge of cfg.judges)roster.append(el('p',judge.displayName+' · '+(judge.active?'Active':'Inactive')),btn(judge.active?'停用 '+judge.displayName:'启用 '+judge.displayName,()=>command({type:'judge_roster',action:judge.active?'deactivate':'activate',judgeId:judge.id})));roster.append(el('p','示范资料；正式版从既有 GG 工作人员名册选择，不在此建立新账号。'));root.append(roster);}
 quantity.append(count,btn('设置数量',()=>{const n=Number(count.value);if(!Number.isInteger(n)||n<1||n>12){note('当前管理界面支持1–12个，底层可扩展。');return;}command({type:'quantity',quantity:n});}),el('p','本界面 1–12；底层以配置列表保存，可扩展16、20或更多。'));if(isAdmin)root.append(quantity);
 for(const s of (isAdmin?cfg.stadiums:[])){const row=section('STADIUM '+s.number),number=el('input');number.type='number';number.min='1';number.value=s.number;number.setAttribute('aria-label','Stadium Number '+s.number);
  const judges=[['','未安排'],...cfg.judges.filter(j=>j.active).map(j=>[j.id,j.displayName])],primary=select(judges,s.assignedJudge),backup=select(judges,s.backupJudge);primary.setAttribute('aria-label','Assigned Judge '+s.number);backup.setAttribute('aria-label','Backup Judge '+s.number);
  const active=el('input'),available=el('input'),handover=el('input');for(const x of [active,available,handover])x.type='checkbox';active.checked=s.active;available.checked=s.available;
  const label=(text,input)=>{const l=el('label',undefined,'inline');l.append(input,document.createTextNode(text));return l;};row.append(number,el('small',' Primary: '),primary,el('small',' Backup: '),backup,el('br'),label('Active',active),label('Available',available),label('已确认裁判交接',handover),btn('保存 Stadium',()=>command({type:'stadium_update',stadiumId:s.id,patch:{number:Number(number.value),active:active.checked,available:available.checked,assignedJudge:primary.value||null,backupJudge:backup.value||null},handoverConfirmed:handover.checked})));root.append(row);
 }
 const ops=section(state.viewer.role==='judge'?'我的 Stadium · Judge':'MC / Judge · 测试赛事');ops.append(btn('上一页对局',()=>{matchOffset=Math.max(0,matchOffset-50);refresh();}),el('small',`${matchOffset+1}–${matchOffset+state.control.matches.length} / ${state.control.totalPending}`),btn('下一页对局',()=>{if(matchOffset+50<state.control.totalPending){matchOffset+=50;refresh();}}));for(const m of state.control.matches){const row=el('div',undefined,'control-row');row.append(el('h3',m.a+' VS '+m.b),el('small',m.id+' · '+m.status));
  const target=select(cfg.stadiums.filter(s=>s.active&&s.available).map(s=>[s.id,'Stadium '+s.number]),m.stadiumId);row.append(target);
  if(m.status==='pending')row.append(btn('MC 安排',()=>command({type:'source',operation:{type:'assign',matchId:m.id,stadiumId:target.value}})));
  if(['assigned','called'].includes(m.status))row.append(btn('叫号',()=>command({type:'source',operation:{type:'call',matchId:m.id}})));
  if(m.status==='called'){const arrived=el('input');arrived.type='checkbox';const label=el('label',undefined,'inline');label.append(arrived,document.createTextNode('双方已到场'));row.append(label,btn('开始比赛 · 进行中',()=>command({type:'source',operation:{type:'start',matchId:m.id,arrivalConfirmed:arrived.checked}})));}
  if(m.status==='in_progress'){const a=el('input'),b=el('input');for(const x of [a,b]){x.type='number';x.min='0';x.max='102';x.step='1';}a.setAttribute('aria-label',m.a+' 得分');b.setAttribute('aria-label',m.b+' 得分');row.append(a,el('span',' – '),b,btn('确认比赛结果',()=>{if(!a.value||!b.value){note('请填写双方比分。');return;}if(!confirm('确认提交 '+a.value+'–'+b.value+'？已绑定赛事会写入 Challonge。'))return;command({type:'source',operation:{type:'confirm_result',matchId:m.id,a:Number(a.value),b:Number(b.value)}});}));}
  if(isAdmin&&m.stadiumId){const confirm=el('input');confirm.type='checkbox';const label=el('label',undefined,'inline');label.append(confirm,document.createTextNode('管理员已核对安全转场'));row.append(label,btn('转移至所选 Stadium',()=>command({type:'source',operation:{type:'transfer',matchId:m.id,stadiumId:target.value,confirmed:confirm.checked,reason:'Admin confirmed preview transfer'}})));}ops.append(row);
 }root.append(ops);
 if(isAdmin){const binding=section('绑定现有 GG 裁判账号');const accounts=state.control.members.filter(m=>/^[0-9a-f-]{36}$/i.test(m.account_id)&&!cfg.judges.some(j=>j.id===m.account_id));const pick=select(accounts.map(m=>[m.account_id,m.profile.displayName]),'');binding.append(el('p','裁判先登录本场，再加入名册，然后在 Stadium 选择主裁判或候补。'),pick,btn('加入裁判名册',()=>command({type:'judge_roster',action:'bind_account',accountId:pick.value})));root.append(binding);const mod=section('基本管理');mod.append(btn('慢速模式 5秒',()=>command({type:'settings',slowModeSeconds:5})),btn('归档／重新开放',()=>command({type:'settings',archived:!cfg.archived})));for(const member of state.control.members){const row=el('div',undefined,'control-row');row.append(el('small',member.profile.displayName),btn('禁言10分钟',()=>command({type:'member',action:'mute',accountId:member.account_id})),btn('封禁1小时',()=>command({type:'member',action:'ban',accountId:member.account_id})),btn('解除',()=>command({type:'member',action:'unmute',accountId:member.account_id})));if(!member.profile.canChat){const approval=select([['adult_verified','已核对成人资格'],['guardian_approved','已确认家长授权']],''),confirmed=el('input');confirmed.type='checkbox';const label=el('label',undefined,'inline');label.append(confirmed,document.createTextNode('已核对资格及授权'));row.append(approval,label,btn('允许本场发言',()=>command({type:'member',action:'approve_chat',accountId:member.account_id,ageApproval:approval.value,confirmed:confirmed.checked})));}mod.append(row);}root.append(mod);}
}
async function beat(){try{await api('heartbeat',{sessionId});}catch{}}
window.addEventListener('resize',updateGrid);window.visualViewport?.addEventListener('resize',()=>document.documentElement.style.setProperty('--visual-height',window.visualViewport.height+'px'));
try{const c=await authClient();token=(await c.auth.getSession()).data.session?.access_token||null;}catch{}
await beat();await refresh();setInterval(beat,25000);

$('#judge-mfa').onsubmit=async e=>{e.preventDefault();const code=String(new FormData(e.target).get('code'));e.target.reset();try{const c=await authClient(),result=await c.auth.mfa.challengeAndVerify({factorId:judgeFactor,code});if(result.error)throw result.error;token=(await c.auth.getSession()).data.session?.access_token||null;$('#judge-mfa').hidden=true;$('#login-dialog').close();await refresh();renderControls();$('#controls').showModal();}catch{$('#login-error').textContent='验证未完成，请检查验证器当前验证码。';}};
