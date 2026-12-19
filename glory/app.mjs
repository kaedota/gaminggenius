import {defaultStadiumLabel,stadiumTitle} from '../battle-room/stadium-names.mjs?v=20261214-stage-names';
import {renderTieRulings} from './manual-ties.mjs?v=20261214-four-ties';
import {hostBattleSession} from '/battle-room/staff-session.mjs';
import './pwa.mjs';
import {parseRoster} from './roster.mjs';
import {renderTieBreakFields,renderTieBreakStatus,initializeTieBreakFields,tieBreaksFromForm,swissSaveNotice,swissRoundSummary,hasSwissChanges} from './tie-break-ui.mjs?v=20261214-four-ties';
import {createAPI} from './transport.mjs?v=20261215-region';
import {decorateGroupPlanner,previewReadiness} from './group-plan-ui.mjs?v=20261215-region';
import {organizeTournament} from './layout.mjs?v=20261219-responsive';
const workspaceRoom=new URLSearchParams(location.search).get('room');
if(workspaceRoom!==null){
 const {mountRoomWorkspace}=await import('./room-workspace.mjs?v=20261219-responsive');
 mountRoomWorkspace(workspaceRoom);
}else if(!location.hash&&new URLSearchParams(location.search).get('manage')!=='1'){
 const {mountLobby}=await import('./lobby.mjs?v=20261214-player-sides');await mountLobby();
}else{
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let current=null,busy=false,retry=null,client=null,token=null,factorId=null,connectionMode=null,keyConfigured=false,handoffReceived=false,apiReviewRequired=false;
const battleSessionHost=hostBattleSession({getToken:()=>token,getRoomId:()=>current?.state.id});
const api=createAPI({getToken:()=>token});
let canConfirmSourceContext=false,recoveryConfirmation=null;
const errors={CHECKIN_AT_LEAST_TWO:'请先在「名单与签到」确认至少2个参赛 Slot 已签到，再生成对手预览。',CHALLONGE_RATE_LIMITED:'Challonge API 额度已用完或暂时限流；已保留比赛状态，请先检查开发者方案额度，不要重复提交比分。',CHALLONGE_SOURCE_FORMAT_UNVERIFIED:'Challonge 尚未确认请求的赛制，已停止生成可用预览。',CHALLONGE_SWISS_SETTINGS_UNVERIFIED:'Challonge 返回的 Swiss 轮数或积分规则尚未与设置一致，已停止开赛，请核对设置。',CHALLONGE_PLACEMENT_SETTING_UNVERIFIED:'Challonge 尚未确认淘汰赛排位设置，已停止开赛，请先核对设置。',API_SOURCE_ROSTER_MISMATCH:'Challonge 回传名单与本场分组不一致，已停止操作。',API_SOURCE_SEED_UNVERIFIED:'原引擎尚未返回完整种子顺序，请刷新后核对。',API_SOURCE_SEED_CHANGED:'原引擎种子顺序已变化，请重新生成预览。',API_PREVIEW_ALREADY_SCORED:'这个预览数据源已有真实比分，不能再当作未开赛预览修改。',API_PREVIEW_ROSTER_MISMATCH:'首轮对阵名单不完整或重复，已停止开赛。',API_PREVIEW_NOT_AVAILABLE:'Challonge 还没有返回完整的真实首轮对阵，请稍后刷新。',CHALLONGE_BYE_SETTING_UNVERIFIED:'原引擎返回的轮空积分与设置不符，已停止开赛，请先核对设置。',API_SOURCE_OPERATION_NEEDS_REVIEW:'上次 API 操作结果待核对，请先核对并恢复，避免重复创建比赛。',API_MATCHES_NOT_RELEASED:'Glory Go 尚未确认开赛，暂不开放录分。',CHALLONGE_STANDINGS_REQUIRED:'原引擎排名尚未完整同步，请先刷新比赛及排名。',API_QUALIFIER_TIE_REQUIRES_RULING:'Challonge 尚未给出可确认的唯一晋级顺序，请同步核对官方最终排名后再继续。',API_INVALID_FINAL_SEEDS:'淘汰赛种子名单必须包含每位晋级选手，且不能重复。',API_FINAL_AT_LEAST_TWO:'淘汰赛至少需要两位晋级选手。',API_GROUPS_DIRTY:'分组或位置已修改，请重新生成真实对手预览。',API_PREVIEW_CHANGED:'Challonge 的实际对阵已变化，请重新生成预览后再确认开赛。',API_GROUPS_NOT_PREPARED:'请先生成真实对手预览，再确认开始比赛。',API_PREVIEW_REQUIRED:'请先生成真实对手预览，再确认开始比赛。',API_GROUPS_NOT_LIVE:'Glory Go 尚未开赛，暂不开放录分。',API_GROUPS_ROUND_INCOMPLETE:'小组赛还有未完成的比赛，请先打完全部 Swiss 轮次。',API_GROUPS_QUALIFIER_TIE:'Challonge 尚未给出可确认的唯一晋级顺序，请同步核对官方最终排名后再继续。',API_STANDINGS_REQUIRED:'原引擎排名尚未完整同步，请先刷新比赛及排名。',API_GROUPS_REVIEW_REQUIRED:'上次 API 操作结果待核对，请先核对原引擎，避免重复提交。',CHALLONGE_ROSTER_UPLOAD_INCOMPLETE:'上次名单上传尚未完整核对，原名单已保留；系统不会用空名单覆盖，也不会重复创建比赛。请先核对并恢复上次上传。',NATIVE_WRONG_OWNER_ACCOUNT:'Challonge 当前主办账号不符，请使用 GamingGenius 主办账号连接。',SELF_SLOT_RULING_REQUIRED:'预览中同一选手的两个 Slot 遇到自己，请先调整分组或位置，再重新预览。',GROUP_ASSIGNMENT_REQUIRED:'请先为所有已签到选手选择组别，再生成小组赛。',GROUP_CAPACITY_EXCEEDED:'有组别超过设定人数上限，请调整分组或人数上限。',GROUP_TOO_SMALL:'有组别人数不足以完成设定轮数或晋级人数，请调整后再生成。',NATIVE_HUMAN_VERIFICATION_REQUIRED:'Challonge 的安全验证尚未放行；没有提交分组，也没有开赛。请在主办方浏览器完成验证；程序不会自动处理验证。',NATIVE_ORGANIZER_NOT_READY:'原站管理页面未就绪；未提交分组。请检查主办账号连接。',NATIVE_REVIEW_CONFIRM_REQUIRED:'请确认只读核对原引擎当前状态后再恢复同步。',NATIVE_OWNER_CONNECTION_REQUIRED:'主办方浏览器尚未连接；尚未提交分组或开赛。',NATIVE_OWNER_LOGIN_REQUIRED:'主办方浏览器登录失效，请重新连接主办账号。',NATIVE_PREVIEW_CHANGED:'原引擎预览已变化，请重新保存分组并核对预览。',NATIVE_DRAFT_ONLY:'原引擎已经开赛，不能再修改开赛前分组。',GG_REQUEST_TIMEOUT:'连接超时，请检查网络后再读取。',GG_CONNECTION_FAILED:'连接未完成，请检查网络连接。',GG_REQUEST_UNCERTAIN:'请求中断，保存结果待确认；请先刷新核对，不要重复添加。',CHALLONGE_MANUAL_GROUP_SYNC_UNAVAILABLE:'已保存的手动分组还不能通过公开 API 写入 Challonge；已停止发布，未创建或开始赛事。',GROUP_STILL_HAS_ENTRIES:'请先移走被删除组别的选手，再减少组数。',REAL_GG_STAFF_MFA_REQUIRED:'请先使用真实 GG 员工账号登录，并完成验证器验证。服务器会核对员工权限。',STAFF_MFA_REQUIRED:'请先登录有权限的 GG 员工账号。',CHALLONGE_SERVER_KEY_REQUIRED:'Challonge 服务器连接尚未配置，请联系 Owner。',CHALLONGE_ACCESS_DENIED:'Challonge 不接受此密钥，或账号没有该赛事权限。',CHALLONGE_OPERATION_NEEDS_REVIEW:'上次操作结果待核对。请先刷新核对原引擎赛表，不要重复提交。',CHALLONGE_NETWORK_UNCERTAIN:'连接中断，尚无法确认 Challonge 是否已保存。请先核对原赛事，不要重复提交。',CHALLONGE_SYNC_BUSY:'此比赛正在同步，请稍后再试。',CHALLONGE_STALE_MATCH:'Challonge 对局已有更新，请刷新后重新核对比分。',REVISION_CONFLICT:'比赛状态已更新，请刷新后重新操作。',CHALLONGE_ALREADY_BOUND:'这场比赛已绑定 Challonge，请使用刷新或原引擎控制按钮。',JUDGE_NOT_IN_DIRECTORY:'此 GG 账号尚未加入固定裁判名册。',JUDGE_HANDOVER_REQUIRED:'场地有未完成比赛，请由 Head Judge 确认交接。',STADIUM_JUDGE_ALREADY_CLAIMED:'这个场地已有后台裁判安排，请核对场地设置。',CHALLONGE_ROUND_INCOMPLETE:'小组赛仍有未完成对局，请先完成所有 Swiss 轮次。'};
Object.assign(errors,{
 API_QUALIFIER_TIE_REQUIRES_RULING:'晋级或最终名次仍有同分，请到「排名」确认同分顺序。若名单未更新，请先刷新比赛及排名。',
 API_MANUAL_TIE_NOT_ENABLED:'当前赛段无法修改同分裁定。',
 API_MANUAL_TIE_CASE_CHANGED:'同分名单已变动，请刷新排名后重新核对。',
 API_INVALID_TIE_ORDER:'只能排列本组同分的选手，每个名额各出现一次。',
 CHALLONGE_SWISS_ROUNDS_UNVERIFIED:'Challonge 未确认设定的 Swiss 轮数。请核对赛事设置与原引擎的轮数，确认后再继续。',
 CHALLONGE_SWISS_EXTRA_ROUND:'Challonge 产生了超过设定轮数的对阵。请暂停录分并核对赛程，不要提交额外轮次的比分。',
 CHALLONGE_INVALID_STANDINGS:'排名资料不完整，请先刷新比赛及排名。'
});
function note(s){$('#message').textContent=errors[s]||s;}
Object.assign(errors,{INVALID_TIE_BREAKS:'请选择四个不同的同分规则。第 4 项也可选人工裁定。',CHALLONGE_TIE_BREAKS_UNVERIFIED:'原引擎尚未确认本场同分顺序，已停止开赛。请核对设置并重新生成预览。',API_SOURCE_ABSENCE_UNCERTAIN:'原创建结果仍不确定，名单及记录已保留；系统不会重新创建，请联系 Owner 核对。',API_SOURCE_OPERATION_BUSY:'原创建请求可能仍在处理中，请稍后再手动核对；本次不会修改记录，也不会重复创建。',API_SOURCE_CONTEXT_CONFIRM_REQUIRED:'旧记录没有连接标识。请 Owner 核实仍是原 Challonge 主办账号与应用，再明确确认核对；本次未自动重建或开赛。',API_SOURCE_CONTEXT_MISMATCH:'当前 Challonge 连接与原创建记录不同，请恢复原连接。不能强行确认，原记录已保留。',API_SOURCE_CHECKPOINT_MISMATCH:'原来源检查点与本场赛事或请求不符，原记录已保留；请联系 Owner，不能强行重建。',API_SOURCE_CONTEXT_UNAVAILABLE:'服务器尚未提供可核对的原连接标识，原记录已保留，请联系 Owner。',API_SOURCE_INSPECTION_UNCERTAIN:'尚不能确认原来源结果，记录已保留；本次没有重新上传、创建或开赛。',API_SOURCE_EXISTS_NEEDS_ATTENTION:'原来源已存在，但名单、设置或预览还需核对；记录已保留，不会重复上传或开赛。'});
function usesAPI(t=current?.state){return t?.engineMode==='api-groups'||t?.apiGroups?.mode==='challonge-api-groups'||!t?.sourceSlug&&connectionMode==='api-groups';}
function updateConnectionNavigation(){
 const mode=usesAPI();
 for(const button of document.querySelectorAll('main>nav button'))if(/连接主办方浏览器|主办账号已连接/.test(button.textContent))button.hidden=mode;
 for(const link of document.querySelectorAll('main>nav a[href]'))if(link.href.startsWith('https://challonge.com/'))link.hidden=mode;
}
async function publicConnectionMode(){
 try{const response=await fetch('/glory/config.json',{cache:'no-store'});if(response.ok){const settings=await response.json();if(settings.engineMode==='api-groups')connectionMode='api-groups';}}catch{}
 updateConnectionNavigation();
}
async function bootstrapConnection(){
 try{const out=await api('connection');connectionMode=out.engineMode||connectionMode;keyConfigured=out.configured===true;canConfirmSourceContext=out.canConfirmSourceContext===true;updateConnectionNavigation();return out;}catch{canConfirmSourceContext=false;return null;}
}
function recoveryForm(t){
 if(!recoveryConfirmation||recoveryConfirmation.id!==t.id||recoveryConfirmation.identity!==token)return null;
 const root=document.createElement('section'),heading=document.createElement('h3'),explain=document.createElement('p');root.id='source-context-confirmation';heading.textContent='核实原 Challonge 连接';explain.textContent='仅 Owner 完成 GG 双重验证后可确认。请先核实当前仍使用原来的 Challonge 主办账号与应用；不确定时请勿提交。';root.append(heading,explain);
 if(!canConfirmSourceContext){const message=document.createElement('p');message.textContent='当前账号无权确认旧连接，请由 Owner 登录并完成验证器验证后再核对。';root.append(message);return root;}
 const form=document.createElement('form'),label=document.createElement('label'),checked=document.createElement('input'),reasonLabel=document.createElement('label'),reason=document.createElement('textarea'),submit=document.createElement('button');form.id='source-context-form';checked.type='checkbox';checked.required=true;checked.checked=recoveryConfirmation.checked===true;checked.setAttribute('aria-label','确认仍使用原 Challonge 主办账号与应用');label.className='check';label.append(checked,document.createTextNode('我已核实，当前仍使用原 Challonge 主办账号与应用。'));
 reason.minLength=8;reason.maxLength=200;reason.required=true;reason.value=recoveryConfirmation.reason||'';reason.setAttribute('aria-label','原连接核实说明');reason.placeholder='请填写8–200字核实说明；不要填写 API Key 或密码。';reasonLabel.append(document.createTextNode('核实说明（8–200字）'),reason);checked.onchange=()=>recoveryConfirmation.checked=checked.checked;reason.oninput=()=>{recoveryConfirmation.reason=reason.value;recoveryConfirmation.checked=false;checked.checked=false;};submit.type='submit';submit.textContent='确认同一连接 · 只读核对';form.append(label,reasonLabel,submit);
 form.onsubmit=async event=>{event.preventDefault();event.stopPropagation();const statement=reason.value.trim();if(!canConfirmSourceContext||recoveryConfirmation?.id!==t.id||recoveryConfirmation.identity!==token||!checked.checked||statement.length<8||statement.length>200||/[\u0000-\u001f\u007f]/.test(statement)){note('请由 Owner 核实原连接，填写8–200字说明，并勾选确认；尚未发送核对请求。');return;}await source('api_review',{confirmed:true,sameConnectionConfirmed:true,connectionConfirmationReason:statement});};root.append(form);return root;
}
function updateConfigMode(){
 for(const form of document.querySelectorAll('#config'))initializeTieBreakFields(form);
 if(!usesAPI())return;
 for(const form of document.querySelectorAll('#config')){
  const single=['swiss','elimination'].includes(form.elements.format?.value);
  const elimination=form.elements.format?.value==='elimination';
  const scoring=[...form.querySelectorAll('section.card')].find(section=>section.querySelector('h2')?.textContent==='Swiss 积分规则');if(scoring)scoring.hidden=elimination;
  for(const name of ['groupCount','cut']){const input=form.elements[name];if(!input)continue;input.readOnly=single;if(single)input.value='1';}
 }
}
function decorateAPIControls(t){
 updateConnectionNavigation();if(!usesAPI(t))return;
 const root=$('#content'),section=[...root.querySelectorAll('section.card')].find(el=>el.querySelector('h2')?.textContent==='Challonge 原引擎连接');
 if(section){
  const keyDetails='';
  section.innerHTML='<h2>Challonge 原引擎连接</h2><p class="muted">各组 Swiss 和淘汰赛均使用 Challonge 官方 API。分组、预览和开赛都在 Glory Go 完成。</p><p>'+esc(keyConfigured?'服务器已保存 API Key；实际赛事权限会在读取时核对。':'请配置一次 API Key，之后无需为每场比赛重复填写。')+'</p><button id="connection">检查连接</button>'+keyDetails;
 }
 root.querySelectorAll('p.muted').forEach(el=>{if(el.textContent.includes('每60秒刷新一次'))el.textContent='每次提交后自动读回 Challonge；需要最新对阵或排名时，点击「刷新比赛及排名」。';});
 const apiState=t.apiGroups||{},state=apiState.status,pending=Boolean(apiState.pendingSources?.length),dirty=apiState.dirty===true;
 const groupPreview=state==='prepared'&&!pending&&!dirty&&Boolean(apiState.previewFingerprint)&&Boolean(apiState.sources?.length)&&Boolean(t.remote?.matches?.some(match=>match.stage===(t.format==='elimination'?'elimination':'swiss')));
 const finalPreview=state==='final_prepared'&&!pending&&!dirty&&Boolean(apiState.previewFingerprint)&&Boolean(apiState.finalSource?.slug)&&Boolean(t.remote?.matches?.some(match=>match.stage==='elimination'));
 if(!state&&!apiReviewRequired)return;
 const card=document.createElement('section');card.className='card api-workflow';
 const title=document.createElement('h2');title.textContent='比赛控制';card.append(title);
 const detail=document.createElement('p');detail.className='muted';detail.textContent='每组对阵与积分均由 Challonge 产生。'+(pending?'上次创建结果尚待核对，暂未取得完整的真实对阵。':dirty?'分组已修改，请重新生成预览。':groupPreview||finalPreview?'真实对手已生成；确认预览后，Glory Go 才开放录分。':state==='prepared'||state==='final_prepared'?'尚未取得完整的真实对阵，请先完成生成并核对结果。':'比分保存后会读回原引擎核对。');card.append(detail);
 const actions=document.createElement('div');actions.className='actions';
 const add=(label,operation,view)=>{const button=document.createElement('button');button.type='button';button.textContent=label;if(operation)button.dataset.source=operation;if(view)button.dataset.view=view;actions.append(button);};
 add('刷新比赛及排名','api_refresh');if(apiReviewRequired||t.apiGroups?.pendingSources?.length)add('核对原引擎结果','api_review');
 if(groupPreview)add('查看对手预览',null,t.format==='elimination'?'finals':'groups');
 if(state==='live')add(t.format==='swiss_cut'?'小组赛完成 · 生成淘汰赛预览':t.format==='swiss'?'确认结束 Swiss':'确认比赛结束',t.format==='swiss_cut'?'api_final_prepare':'api_finalize');
 if(finalPreview)add('查看淘汰赛预览',null,'finals');
 if(state==='final_live')add('确认比赛结束','api_finalize');
 if(state==='complete'){const ended=document.createElement('p');ended.textContent='比赛已结束，排名已由原引擎确认。';card.append(ended);}
 card.append(actions);const confirmation=recoveryForm(t);if(confirmation)card.append(confirmation);root.querySelector('.actions')?.after(card);
}
let savedReadPending=null,lastLoadError=null,savedSwissConfig=null;
function unsavedSwiss(quiet=false){
 if(!hasSwissChanges($('#config')))return false;
 if(!quiet){
  note('Swiss 设置尚未保存，请先保存设置，再继续操作。');
  $('#tab-settings')?.click();
  const section=$('#config')?.closest('details');if(section)section.open=true;
 }
 return true;
}
function savedReadNotice(id){return '赛事已保存，但暂时无法读取最新资料。请点「刷新」恢复本场，无需再次创建。赛事编号：'+id;}
// A second roster change during a write used to look successful, then vanish
// on readback. Lock just the editors until that same request is reconciled.
function beginDraftSave(command){
 const editors=[$('#config'),$('#view-participants')].filter(element=>element&&!element.inert);
 for(const editor of editors){editor.inert=true;editor.setAttribute('aria-busy','true');}
 const message=$('#message');
 // The normal inline status sits above the roster and can be off-screen.
 message.style.cssText='position:sticky;top:8px;z-index:5;background:var(--gold);color:#101319;padding:8px 12px;pointer-events:none';
 note(command.config?'正在保存赛事设置…':command.type==='manual_tie'?'正在保存同分顺序…':'正在保存参赛名单与分组…');
 return ()=>{
  message.style.cssText='';
  for(const editor of editors)if(editor.isConnected){editor.inert=false;editor.removeAttribute('aria-busy');}
 };
}
async function mutate(command,id=current?.state.id){
 if(busy){note('正在保存上一项修改，请稍候。');return false;}
 if(!command.config&&unsavedSwiss())return false;
 const payload=JSON.stringify({id,command});
 if(retry?.command?.type==='create'&&retry.payload!==payload){note('上次创建结果尚未确认，原输入已保留。请先刷新核对原赛事，或重试原本的创建请求；不会另建重复赛事。');return false;}
 if(!retry||retry.payload!==payload)retry={payload,id,command,requestId:crypto.randomUUID(),expected:current?.revision||'0'};
 const finishSave=beginDraftSave(command);
 busy=true;const startedHash=location.hash,startedIdentity=token;
 try{
  const out=await api('command',retry);retry=null;
  if(startedIdentity!==token||startedHash!==location.hash)return false;
  savedReadPending=out.id;savedSwissConfig=command.config;
  // Updating the URL must not launch a competing hashchange read.
  if(location.hash.slice(1)!==out.id)history.replaceState(history.state,'','#'+out.id);
  const loaded=await load();
  if(loaded&&!command.config)note(command.type==='manual_tie'?'同分顺序已保存，原始比分保持不变。':'赛事草稿已保存。确认真实对手预览后才开放录分。');
  else if(savedReadPending===out.id&&location.hash.slice(1)===out.id)note(savedReadNotice(out.id));
  return loaded;
 }catch(e){if(e.serverResponse)retry=null;if(startedIdentity===token&&startedHash===location.hash)note(e.message);if(e.message==='REVISION_CONFLICT'){retry=null;if(!unsavedSwiss(true))await load();}return false;}
 finally{busy=false;finishSave();}
}
const field=(label,name,value,type='number',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function previewStadiums(quantity){
 const count=Number(quantity);
 if(!Number.isInteger(count)||count<1||count>12)return '<small>请输入 1 至 12 个场地。</small>';
 return Array.from({length:count},(_,i)=>'<span>'+stadiumTitle({label:defaultStadiumLabel(i+1)})+'</span>').join('');
}
$('#content').addEventListener('input',event=>{
 if(event.target.name!=='stadiumQuantity')return;
 const preview=event.target.form?.querySelector('[data-stadium-preview]');
 if(preview)preview.innerHTML=previewStadiums(event.target.value);
});
function form(t={}){return `<form id="config"><section class="card"><span class="badge">01 / BASIC INFO</span><h2>赛事基本资料</h2><p class="muted">Host：Gaming Genius Station</p>${field('Tournament name · 赛事名称','title',t.title||'','text','required maxlength="120"')}${field('URL 标识（只使用英文、数字及横线）','slug',t.slug||'','text','pattern="[A-Za-z0-9_-]*" maxlength="80"')}<label>Description · 比赛说明<textarea name="description" maxlength="5000">${esc(t.description||'')}</textarea></label>${field('Game · 游戏项目','game',t.game||'Beyblade X','text','required maxlength="100"')}</section><section class="card"><span class="badge">02 / GAME INFO · CHALLONGE ENGINE</span><h2>赛制及分组</h2><label>Type · 比赛类型<select name="format"><option value="swiss_cut" ${t.format==='swiss_cut'?'selected':''}>Two Stage · Swiss → Single Elimination</option><option value="swiss" ${t.format==='swiss'?'selected':''}>Single Stage · Swiss</option><option value="elimination" ${t.format==='elimination'?'selected':''} >Single Stage · Single Elimination</option></select></label><p class="muted">支持 Swiss、Swiss 小组晋级淘汰赛，以及单阶段淘汰赛。</p><p class="muted">Group Stage：Swiss；Final Stage：Single Elimination。在 Glory Go 设置分组；配对、积分和排名由 Challonge 计算。</p><div class="grid">${field('Group Quantity · 分组数量','groupCount',t.groupCount||2,'number','min="1" max="128" required')}${field('Participants per Group · 每组人数上限','groupCapacity',t.groupCapacity||40,'number','min="2" max="4096" required')}${field('Participants Advance per Group · 每组晋级人数','cut',t.cut||4,'number','min="1" max="4095" required')}${field('Swiss Rounds · 轮数','swissRounds',t.swissRounds??4,'number','min="1" max="20" required')}</div><p class="badge" data-swiss-unsaved hidden>设置有改动，记得在下方保存。</p><p class="muted">${usesAPI()?'每个组独立使用 Challonge Swiss 引擎，可以设置人数不相等的组别；确认实际对手预览后才开放比赛录分。':'实际人数不足满组时，提交的 group_size 按「签到人数 ÷ 分组数，向上取整」计算，不超过上限。手动分组允许人数不相等；系统会在 Glory Go 显示原引擎的实际对手预览。'}</p></section><section class="card"><span class="badge">03 / SCORING</span><h2>Swiss 积分规则</h2><div class="grid">${field('Points per Match Win · 每场获胜','win',t.points?.win??4,'number','min="0" step="0.1" required')}${field('Points per Match Tie · 每场平局','tie',t.points?.tie??0,'number','min="0" step="0.1" required')}${field('Points per Game / Set Win · 每局获胜','gameWin',t.points?.gameWin??0,'number','min="0" step="0.1" required')}${field('Points per Game / Set Tie · 每局平局','gameTie',t.points?.gameTie??0,'number','min="0" step="0.1" required')}${field('Points per Bye · 轮空积分','bye',t.points?.bye??4,'number','min="0" step="0.1" required')}${field('Swiss Target Score · Swiss 获胜分数','targetScore',t.targetScore||4,'number','min="1" max="100" required')}</div><label class="check"><input type="checkbox" name="allowDraws" ${t.allowDraws?'checked':''}>允许 Swiss 完赛平局</label><p class="muted">陀螺单次得分不是 Game／Set 胜场。所有积分参数提交原引擎；同分排序与实时排名以 Challonge 为准，不重新计算另一套。同分顺序见下方高级设置。</p>${renderTieBreakFields(t)}</section><section class="card"><span class="badge">04 / FINAL STAGE</span><h2>单败决赛与排位赛</h2><div class="grid">${field('Final Target Score · 淘汰阶段获胜分数','finalTargetScore',t.finalTargetScore||4,'number','min="1" max="100" required')}${field('Break ties through this place · 决出至第几名（0关闭）','placementThrough',t.placementThrough??8,'number','min="0" max="16" required')}</div><p class="muted">决赛、轮空和排位赛由 Challonge 生成。</p></section><section class="card stadium-setup"><span class="badge">05 / STADIUMS</span><h2>场地与裁判</h2>${t.id?'<button type="button" data-open-workspace data-settings>今天的Judge场地设置</button><p class="muted">在场地设置里调整数量、名称和裁判。</p>':`${field('Stadium Quantity · 场地数量','stadiumQuantity',6,'number','min="1" max="12" required')}<div class="stadium-names" data-stadium-preview aria-live="polite">${previewStadiums(6)}</div><p class="muted">舞台计入场地总数。创建草稿后，点击「今天的Judge场地设置」为各场地选裁判。</p>`}<button type="submit">${t.id?'保存设置':'创建比赛草稿'}</button></section></form>`;}
let pageSerial=0,pageMode='tournament';
function pageRequest(mode){const serial=++pageSerial,hash=location.hash,identity=token;pageMode=mode;return()=>serial===pageSerial&&hash===location.hash&&identity===token;}
async function load({background=false}={}){const valid=pageRequest('tournament'),id=location.hash.slice(1)||(retry?.command?.type==='create'?retry.id:'');try{if(!id){current=null;$('#content').innerHTML=form();updateConnectionNavigation();updateConfigMode();return true;}const result=await api('read',{id});if(!valid()||background&&(busy||unsavedSwiss(true)||!localScoreView()||document.activeElement?.matches('input,textarea,select')))return false;if(!result?.state||result.state.id!==id)throw Error('INVALID_EVENT_RESPONSE');if(background&&current?.state.id===id&&current.revision===result.revision)return true;current=result;if(!location.hash)history.replaceState(history.state,'','#'+id);if(!current.state.sourceSlug&&connectionMode==='api-groups')current.state.engineMode='api-groups';render();decorateAPIControls(current.state);updateConfigMode();decorateGroupPlanner(document.querySelector('#content'),current.state);organizeTournament(document.querySelector('#content'),current.state,{renderMatch:matchCard});renderTieRulings($('#view-standings'),current,mutate);if(savedReadPending===id){savedReadPending=null;note(swissSaveNotice(savedSwissConfig,current.state)||'已恢复本场赛事，资料读取完成。');savedSwissConfig=null;}else if(lastLoadError!==null&&$('#message').textContent===lastLoadError)note('资料读取完成。');lastLoadError=null;return true;}catch(e){if(valid()){note(savedReadPending===id?savedReadNotice(id):e.message);lastLoadError=$('#message').textContent;}return false;}}
const entryLabels=new WeakMap();
function name(id){
 const entries=current.state.entries;
 let labels=entryLabels.get(entries);
 if(!labels){
  labels=new Map(entries.map(e=>[e.id,e.name+(e.slot?' · '+e.slot:'')]));
  entryLabels.set(entries,labels);
 }
 return labels.get(id)??'BYE';
}
function matchCard(m){
 const live=current.state.liveMatches?.[m.id],battle=current.matchBattles?.[m.id],status=live?.status||m.status;
 const a=m.status==='complete'?m.scoreA:battle?.scoreA,b=m.status==='complete'?m.scoreB:battle?.scoreB;
 const labels={pending:'待安排',assigned:'已排场',called:'等待选手',in_progress:'比赛中',complete:'已完成',bye:'BYE'};
 return `<button type="button" class="match glory-match-row status-${esc(status)}" data-open-battle="${esc(m.id)}" aria-label="${esc(name(m.a))} VS ${esc(name(m.b))} · 查看比赛"><span class="entry-line ${m.status==='complete'&&m.winner===m.a?'winner':''}"><span>${esc(name(m.a))}</span><b>${a??'–'}</b></span><span class="entry-line ${m.status==='complete'&&m.winner===m.b?'winner':''}"><span>${esc(name(m.b))}</span><b>${b??'–'}</b></span><small>${esc(labels[status]||status)} · 点击查看</small></button>`;
}
// organizeTournament mounts the authoritative match boards and standings.
// Avoid building duplicate hidden tables that nativeTournamentViews discards.
function render(){const t=current.state,remote=t.remote,editable=t.status==='draft'&&!t.sourceSlug;$('#content').innerHTML=`<h1>${esc(t.title)}</h1><p class="badge">CHALLONGE ENGINE · ${esc(t.status)} · ${t.entries.length} SLOTS</p>${swissRoundSummary(t)?'<p class="badge" data-swiss-summary>'+esc(swissRoundSummary(t))+'</p>':''}<div class="actions"><button type="button" data-open-workspace>比赛 / 聊天室</button><button type="button" data-open-workspace data-settings>今天的Judge场地设置</button><button id="export">导出同步数据 JSON</button></div><details><summary>赛事设置${editable?'（可修改）':''}</summary>${editable?form(t):`${renderTieBreakStatus(t)}<pre>${esc(JSON.stringify(remote?.settings||t,null,2))}</pre>`}</details><section class="card"><h2>Challonge 原引擎连接</h2><p class="muted">Challonge 负责所有配对、积分、晋级、淘汰及排位赛。Glory Go 负责界面与现场管理。</p><button id="connection">检查连接</button><p>${t.sourceSlug?'已绑定：'+esc(t.sourceSlug)+' · '+esc(remote?.state):'尚未绑定；先添加名单并签到，或绑定已有的本场赛事。'}</p><div class="actions">${!t.sourceSlug?'<button data-source="publish">上传设置与签到名单（尚不开赛）</button>':'<button data-source="refresh">从 Challonge 刷新</button><a target="_blank" rel="noopener" href="https://challonge.com/'+encodeURIComponent(t.sourceSlug)+'">打开同一场 Challonge ↗</a>'}${t.sourceSlug&&t.status==='draft'&&t.format!=='swiss_cut'&&!t.groupPlanReference?.length&&!t.organizerPlan?.length?'<button data-source="control" data-state="'+(t.format==='swiss_cut'?'start_group_stage':'start')+'">通过 Challonge 开始比赛</button>':''}${remote?.state==='group_stages_underway'?'<button data-source="control" data-state="finalize_group_stage">小组赛完成 · Challonge 确认晋级</button>':''}${remote?.state==='group_stages_finalized'?'<button data-source="control" data-state="start">Challonge 开始淘汰赛</button>':''}${remote?.state==='awaiting_review'?'<button data-source="control" data-state="finalize">Challonge 确认最终名次</button>':''}</div>${!t.sourceSlug?'<form id="sync"><label>绑定现有 Challonge 赛事<input name="slug" placeholder="https://challonge.com/event-slug" required></label><button>绑定并读取</button></form>':''}</section>${editable?`<section class="card"><h2>参赛名单</h2><form id="roster"><p class="muted">每行一个 Slot，例如 AH BEAN A、AH BEAN B；末尾 A／B 会识别为同一人的两个 Slot。也支持 名字 | Player ID | Slot。</p><textarea name="entries" required placeholder="Ah Bean | player-1 | A"></textarea><button>添加参赛条目</button></form><div class="actions"><button data-command="checkin_all">全部签到（主办方确认）</button></div><details><summary>种子顺序</summary><form id="seeds"><textarea name="ids">${esc((t.seedOrder.length?t.seedOrder:t.entries.map(e=>e.id)).join('\n'))}</textarea><button>保存种子顺序</button></form></details></section>`:''}<section class="card"><h2>名单与签到</h2><div class="scroll"><table><thead><tr><th>名字 / Slot</th><th>Group</th><th>签到</th><th hidden>条目 ID</th></tr></thead><tbody>${t.entries.map(e=>`<tr><td>${esc(name(e.id))}</td><td>${esc(e.group||(t.sourceSlug?'以原版赛表为准':'待分组'))}</td><td>${e.checkedIn?'已签到':'未签到'} ${editable?`<button data-command="checkin" data-id="${esc(e.id)}" data-value="${!e.checkedIn}">${e.checkedIn?'取消':'签到'}</button>`:''}</td><td hidden>${esc(e.id)}</td></tr>`).join('')}</tbody></table></div></section><p class="muted">下一轮、晋级及淘汰签位由 Challonge 产生；每次提交后自动读回，页面空闲时每60秒刷新一次。</p>`;}
async function source(operation,data={},quiet=false){if(unsavedSwiss(quiet))return false;if(busy){if(!quiet)note('正在处理上一项操作，请稍候；不要重复提交。');return;}if(['api_prepare','prepare'].includes(operation)){const readiness=previewReadiness(current?.state);if(readiness.issues.length){note(readiness.summary+' '+readiness.issues.join(' '));return false;}}busy=true;const root=$('#content'),controls=[...root.querySelectorAll('[data-source],.score button,#sync button')].filter(b=>!b.disabled),started=performance.now();controls.forEach(b=>b.disabled=true);root.setAttribute('aria-busy','true');root.setAttribute('inert','');if(!quiet)note(operation==='api_review'?'正在只读核对原引擎结果；不会创建、上传或开赛…':['refresh','api_refresh'].includes(operation)?'正在读取 Challonge 最新比赛…':operation==='bind'?'正在连接 Challonge，并读取比赛…':'正在提交到 Challonge，并读回核对结果…');try{const out=await api('remote',{id:current.state.id,operation,expected:current.revision,requestId:crypto.randomUUID(),...data});if(!quiet)note(out.message+'（'+((performance.now()-started)/1000).toFixed(1)+'秒）');if(operation==='api_review'){apiReviewRequired=false;recoveryConfirmation=null;}await load();if(['prepare','native_prepare','api_prepare'].includes(operation))document.querySelector(current?.state.format==='elimination'?'#tab-finals':'#tab-groups')?.click();if(operation==='api_final_prepare')document.querySelector('#tab-finals')?.click();}catch(e){if(operation==='api_review'){recoveryConfirmation=null;if(e.message==='API_SOURCE_CONTEXT_CONFIRM_REQUIRED'){await bootstrapConnection();recoveryConfirmation={id:current.state.id,identity:token,checked:false,reason:''};}}if(usesAPI()&&/NEEDS_REVIEW|OPERATION_NEEDS_REVIEW|NETWORK_UNCERTAIN|API_SOURCE_/.test(e.message))apiReviewRequired=true;await load();if(e.message==='API_QUALIFIER_TIE_REQUIRES_RULING')$('#tab-standings')?.click();note(operation==='api_review'&&e.message==='CHALLONGE_RATE_LIMITED'?'Challonge 额度暂不可用，名单和原请求已保留。恢复额度后再手动核对；不会自动重试，也无需重新签到或分组。':(errors[e.message]||e.message)+(e.providerStatus?' (HTTP '+e.providerStatus+')':'')+(e.providerDetail?' '+e.providerDetail:''));}finally{busy=false;root.removeAttribute('aria-busy');root.removeAttribute('inert');controls.forEach(b=>{if(b.isConnected)b.disabled=false;});}}
$('#new').onclick=()=>{pageRequest('tournament');location.hash='';current=null;$('#content').innerHTML=form();updateConnectionNavigation();updateConfigMode();};$('#refresh').onclick=()=>{if(!busy&&(!unsavedSwiss(true)||confirm('刷新将放弃尚未保存的 Swiss 设置。确认刷新？')))return load();};$('#list').onclick=async()=>{const valid=pageRequest('list');try{const d=await api('list');if(!valid())return;$('#content').innerHTML='<h1>赛事列表</h1>'+d.events.map(e=>`<section class="card"><a href="#${e.id}">${esc(e.title)}</a><p>${esc(e.status)} · ${e.entries} slots</p></section>`).join('');}catch(e){if(valid())note(e.message);}};
$('#content').addEventListener('submit',async e=>{e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f));try{if(f.id==='config'){const config={...d};for(const key of ['tieBreak1','tieBreak2','tieBreak3','tieBreak4'])delete config[key];if(config.format!=='elimination')config.tieBreaks=tieBreaksFromForm(d);for(const k of ['groupCount','groupCapacity','cut','swissRounds','targetScore','finalTargetScore','placementThrough'])config[k]=Number(d[k]);if(config.format==='elimination'||usesAPI()&&config.format==='swiss')config.groupCount=1;config.points=Object.fromEntries(['win','tie','gameWin','gameTie','bye'].map(k=>[k,Number(d[k])]));config.allowDraws=d.allowDraws==='on';if(usesAPI())config.engineMode='api-groups';if(!current&&location.hash){await load();return;}const draftId=current?.state.id||(f.dataset.draftId||=crypto.randomUUID());await mutate({type:current?'edit':'create',config,...(current?{}:{stadiumQuantity:Number(d.stadiumQuantity)})},draftId);}else if(f.id==='roster')await mutate({type:'add',entries:parseRoster(d.entries,current.state.entries)});else if(f.id==='seeds')await mutate({type:'seeds',ids:d.ids.split('\n').map(s=>s.trim()).filter(Boolean)});else if(f.classList.contains('score'))await source(usesAPI()?'api_score':'score',{matchId:f.dataset.id,a:Number(d.a),b:Number(d.b)});else if(f.id==='key-form'){f.reset();throw Error('连接密钥仅在服务器管理。');}else if(f.id==='sync'){await source('bind',{slug:d.slug});}}catch(e){note(e.message);}});
$('#content').addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.view){document.querySelector('#tab-'+b.dataset.view)?.click();return;}if(b.dataset.source){if(!['refresh','prepare','api_refresh','api_prepare','api_review'].includes(b.dataset.source)&&!confirm(['api_start','api_final_start'].includes(b.dataset.source)?'确认按当前真实对阵，在 Glory Go 开始比赛并开放叫号和录分？':b.dataset.source==='api_final_prepare'?'确认按小组排名和已保存的同分裁定生成淘汰赛对手预览？此步骤尚不开放淘汰赛录分。':b.dataset.source==='api_finalize'?'确认所有对局已经完成，由 Challonge 确认最终名次并结束比赛？':b.dataset.source==='publish'&&current.state.manualGroupPlan?'上传设置和签到名单后，继续在 Glory Go 保存真实分组、预览对手，再确认开赛。现在不会开始比赛。确认上传？':'此操作会通过 Challonge 更新本场赛事。确认继续？'))return;await source(b.dataset.source,{state:b.dataset.state,previewFingerprint:b.dataset.previewFingerprint||current.state.apiGroups?.previewFingerprint||current.state.nativePrepared?.fingerprint,confirmed:['native_review','api_review'].includes(b.dataset.source),manualGroupsAcknowledged:b.dataset.source==='publish'&&current.state.manualGroupPlan===true});return;}if(b.id==='connection'){note('正在检查服务器连接状态…');b.disabled=true;try{const out=await api('connection');connectionMode=out.engineMode||connectionMode;keyConfigured=out.configured===true;updateConnectionNavigation();note(out.configured?'服务器已保存密钥；实际权限会在读取时验证。':'服务器尚未配置连接，请联系 Owner。');}catch(e){note(e.message);}finally{b.disabled=false;}return;}if(b.dataset.command){if(b.dataset.command==='checkin_all'&&!confirm('确认本场所有条目签到？'))return;await mutate({type:b.dataset.command,id:b.dataset.id,value:b.dataset.value==='true'});}if(b.id==='export'){const blob=new Blob([JSON.stringify(current,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='glory-go-'+current.state.id+'.json';a.click();URL.revokeObjectURL(a.href);}});
async function authClient(){if(!client){const {connect}=await import('/member-test/api.js');client=await connect();client.auth.onAuthStateChange((event,session)=>{if(handoffReceived&&!session&&event!=='SIGNED_OUT')return;token=session?.access_token||null;$('#signout').hidden=!token;battleSessionHost.publish();if(event==='SIGNED_OUT'){pageRequest('signed-out');current=null;$('#content').replaceChildren();note('已退出员工账号。');}});}return client;}
$('#signout').onclick=async()=>{if(client)await client.auth.signOut({scope:'local'});token=null;battleSessionHost.publish();current=null;$('#content').replaceChildren();$('#signout').hidden=true;note('已退出员工账号。');};
$('#account').onclick=()=>{$('#mfa-form').hidden=true;$('#auth-note').textContent='';$('#auth-dialog').showModal();};$('#auth-close').onclick=()=>$('#auth-dialog').close();
$('#auth-form').onsubmit=async e=>{e.preventDefault();const f=e.target,d=Object.fromEntries(new FormData(f));f.reset();try{const c=await authClient(),result=await c.auth.signInWithPassword({email:d.email,password:d.password});if(result.error)throw result.error;token=result.data.session.access_token;const levels=await c.auth.mfa.getAuthenticatorAssuranceLevel();if(levels.data?.currentLevel!=='aal2'){const factors=await c.auth.mfa.listFactors();factorId=factors.data?.totp?.find(f=>f.status==='verified')?.id;if(!factorId)throw Error('请先在原官网为员工账号完成双重验证设置。');$('#mfa-form').hidden=false;$('#auth-note').textContent='输入验证器中的6位验证码。';}else{$('#auth-dialog').close();note('GG 已登录；服务器会核对 Owner／Admin 权限。');await bootstrapConnection();await load();}}catch(e){$('#auth-note').textContent=e.message;}};
$('#mfa-form').onsubmit=async e=>{e.preventDefault();const code=new FormData(e.target).get('code');e.target.reset();try{const c=await authClient(),result=await c.auth.mfa.challengeAndVerify({factorId,code:String(code)});if(result.error)throw result.error;token=(await c.auth.getSession()).data.session?.access_token||null;$('#auth-dialog').close();note('员工双重验证完成。');await bootstrapConnection();await load();}catch(e){$('#auth-note').textContent=e.message;}};
window.addEventListener('hashchange',load);const startupPageSerial=pageSerial,startupPageHash=location.hash;await publicConnectionMode();try{const c=await authClient(),initialSession=await c.auth.getSession();if(pageSerial===startupPageSerial&&!handoffReceived)token=initialSession.data.session?.access_token||null;$('#signout').hidden=!token;}catch{}await bootstrapConnection();if(pageSerial===startupPageSerial&&location.hash===startupPageHash){if(token){if(new URLSearchParams(location.search).get('directory')==='1')await directory();else await load();}else $('#content').innerHTML='<section class="card"><h1>赛事管理</h1><p>请点击「GG 员工登录」。Owner / Admin 负责创建比赛及赛前场地安排，Judge 从赛表直接点击对局 Play。</p></section>';}
// Legacy views may refresh the saved GG state, never poll Challonge.
setInterval(()=>void refreshLocalRoom(true),60000);

$('#setup').onclick=async()=>{const out=await bootstrapConnection();note(out?.configured?'Challonge 服务器连接已配置。':'Challonge 服务器连接尚未配置，请联系 Owner 完成服务器设置。');};
function judgeDirectoryRow(j,canManage){
 const {profile}=j,account=esc(j.account_id),pending=profile.pending===true;
 let actions='';
 if(canManage){
  actions='<button data-directory="'+(profile.active?'deactivate':'activate')+'" data-account="'+account+'">'+(profile.active?'停用':'启用')+'</button>';
  if(!pending)actions+=' <button data-directory="'+(profile.headJudge?'judge':'head')+'" data-account="'+account+'">'+(profile.headJudge?'改为 Judge':'设为 Head Judge')+'</button>';
 }
 const role=!pending&&profile.headJudge?'Head Judge':'Judge';
 return '<section class="card"><h2>'+esc(profile.displayName)+'</h2><p>'+(profile.active?'Active':'Inactive')+' · '+role+(pending&&canManage?' · 待验证':'')+'</p>'+actions+'</section>';
}
async function directory(){
 const valid=pageRequest('directory');
 try{
  const out=await api('directory');if(!valid())return;
  const waiting=new Set(out.judges.filter(j=>j.profile.pending===true).map(j=>j.account_id));
  const candidates=(out.candidates||[]).filter(c=>/^[0-9a-f-]{36}$/i.test(c.account_id)&&!waiting.has(c.account_id)&&c.profile.pending!==true);
  const options=candidates.map(c=>'<option value="'+esc(c.account_id)+'">'+esc(c.profile.displayName)+(candidates.filter(other=>other.profile.displayName===c.profile.displayName).length>1?' · '+esc(c.account_id.slice(-6)):'')+'</option>').join('');
  const form=out.canManage?'<form id="directory-add" class="card"><label>现有 GG 账号<select name="accountId" required>'+options+'</select></label><label>裁判显示名称<input name="displayName" required maxlength="80" placeholder="JL"></label><label class="check"><input type="checkbox" name="headJudge">Head Judge · 所有场地比分权限</label><button>加入／更新固定裁判</button></form>':'';
  $('#content').innerHTML='<h1>Glory Go · 固定裁判名册</h1><p class="muted">管理员赛前安排 Stadium。Judge 在赛表点 Play，只能操作自己的场地。Head Judge 可处理所有场地。'+(out.canManage?'待验证的裁判可以先安排场地，验证后才能计分。':'')+'</p>'+form+out.judges.map(j=>judgeDirectoryRow(j,out.canManage)).join('');
 }catch(e){if(valid())note(e.message);}
}
$('#judges').onclick=directory;
$('#content').addEventListener('submit',async e=>{if(e.target.id!=='directory-add')return;e.preventDefault();const d=Object.fromEntries(new FormData(e.target));try{await api('directory_update',{operation:'add',accountId:d.accountId,displayName:d.displayName,headJudge:d.headJudge==='on'});await directory();note('固定裁判名册已保存。');}catch(error){note(error.message);}});
$('#content').addEventListener('click',async e=>{const b=e.target.closest('[data-directory]');if(!b)return;try{await api('directory_update',{operation:b.dataset.directory,accountId:b.dataset.account});await directory();}catch(error){note(error.message);}});


document.querySelector('#content').addEventListener('glory-group-command',e=>mutate(e.detail));

$('#content').addEventListener('change',event=>{if(event.target.name==='format'&&event.target.closest('#config'))updateConfigMode();});
let latestLocalRoomRevision=null,localRoomRefreshBusy=false;
function localScoreView(){return pageMode==='tournament'&&['groups','finals','standings'].includes(document.querySelector('.tournament-tabs [aria-selected="true"]')?.dataset.tab);}
async function refreshLocalRoom(legacyTick=false){
 if(!token||!current||current.state.id!==location.hash.slice(1)||!localScoreView())return;
 if(legacyTick){
  if(!current.state.sourceSlug||current.state.apiGroups||document.visibilityState!=='visible'||document.activeElement?.matches('input,textarea,select'))return;
 }else{
  if(latestLocalRoomRevision?.roomId!==current.state.id||!/^\d{1,30}$/.test(String(current.revision))||BigInt(latestLocalRoomRevision.revision)<=BigInt(current.revision))return;
  // The embedded Battle Room can keep reporting revisions while this tab is
  // hidden. Remember the latest one instead of reloading the whole tournament.
  if(document.visibilityState!=='visible'){latestLocalRoomRevision.deferred=true;return;}
 }
 if(busy||localRoomRefreshBusy||unsavedSwiss(true))return;
 localRoomRefreshBusy=true;
 try{await load({background:true});}finally{localRoomRefreshBusy=false;resumeDeferredRoomRead();}
}
function resumeDeferredRoomRead(){
 if(localRoomRefreshBusy||!latestLocalRoomRevision?.deferred||document.visibilityState!=='visible')return;
 latestLocalRoomRevision.deferred=false;
 if(document.activeElement?.matches('input,textarea,select'))return;
 void refreshLocalRoom();
}
window.addEventListener('message',event=>{
 const data=event.data;
 if(event.origin!==location.origin||data?.type!=='gg-battle-room-state'||!current||data.roomId!==current.state.id||!/^\d{1,30}$/.test(String(data.revision)))return;
 const frame=[...document.querySelectorAll('iframe[data-tournament]')].find(frame=>frame.dataset.tournament===current.state.id);
 if(!frame||event.source!==frame.contentWindow)return;
 if(latestLocalRoomRevision?.roomId!==data.roomId||BigInt(data.revision)>BigInt(latestLocalRoomRevision.revision))latestLocalRoomRevision={roomId:data.roomId,revision:String(data.revision)};
 void refreshLocalRoom();
});
document.addEventListener('visibilitychange',resumeDeferredRoomRead);
$('#content').addEventListener('glory-view-change',()=>void refreshLocalRoom());
$('#content').addEventListener('click',event=>{
 const workspace=event.target.closest('[data-open-workspace]');
 if(workspace&&current){document.querySelector('#tab-chat')?.click();const roomId=current.state.id,frame=[...document.querySelectorAll('iframe[data-tournament]')].find(frame=>frame.dataset.tournament===roomId);if(frame){const deliver=()=>{if(current?.state.id===roomId&&frame.dataset.tournament===roomId)frame.contentWindow.postMessage({type:workspace.hasAttribute('data-settings')?'gg-battle-open-controls':'gg-battle-view',roomId,view:'competition'},location.origin);};frame.addEventListener('load',deliver,{once:true});deliver();}return;}
 const button=event.target.closest('[data-open-battle]');if(!button||!current)return;
 const roomId=current.state.id,matchId=button.dataset.openBattle;document.querySelector('#tab-chat')?.click();
 const frame=[...document.querySelectorAll('iframe[data-tournament]')].find(frame=>frame.dataset.tournament===roomId);if(!frame)return;
 const deliver=()=>{if(current?.state.id===roomId&&frame.dataset.tournament===roomId)frame.contentWindow.postMessage({type:'gg-battle-open-match',roomId,matchId},location.origin);};
 frame.addEventListener('load',deliver,{once:true});deliver();
});

} // Existing Tournament Studio (#event) branch.
