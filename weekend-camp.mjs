import { campCapacity, campInquiry, campMap, discoverAlbums, activityMedia, signedMediaURL as safeMediaURL } from './camp-visit.mjs?v=20261228-camp-v2';
import { publicCamp } from './camp-schedule.mjs?v=20261222-next-v1';
import{connect}from'./member-test/api.js?v=20261116-notes';
import{element as el,createCampApi,timeLabel,dayLabel,statusLabel,attendanceState,errorMessage}from'./camp-ui.mjs?v=20261205-v1';
const root=document.getElementById('camp-main'),call=createCampApi();let authClient=null,accountEmail='',authReady=false;const accountCall=createCampApi(async()=>{const r=await authClient.auth.getSession();if(r.error||!r.data?.session?.access_token)throw Error('AUTH_REQUIRED');return r.data.session.access_token;});
let lang='zh';try{lang=localStorage.getItem('gg-language')==='en'?'en':'zh';}catch{}
const t=(zh,en)=>lang==='zh'?zh:en;
let albumEvents=[], places=1, calendarEpoch=0;
let events=[],eventsLoaded=false,eventsError='',parentOpen=['#parent','#parent-status'].includes(location.hash),parentSession=null,parentView=null,parentRefreshing=false,busy=false,message='',emailDraft='',consentDraft=false,album=null,albumBusy=false,albumError='',cooldown=0,parentEpoch=0;
try{const m=location.hash.match(/^#camp-mail=([a-f0-9-]{36})\.([a-f0-9]{64})$/i);if(m){parentSession={id:m[1],token:m[2]};sessionStorage.setItem('gg-camp-email-link',JSON.stringify(parentSession));history.replaceState(null,'',location.pathname+location.search+'#parent');parentOpen=true;}else{const s=JSON.parse(sessionStorage.getItem('gg-camp-email-link')||'null');if(s&&/^[a-f0-9-]{36}$/i.test(s.id)&&/^[a-f0-9]{64}$/.test(s.token)){parentSession=s;parentOpen=true;}}sessionStorage.removeItem('gg-weekend-camp-parent-v1');}catch{}

const publicError=error=>errorMessage(error,lang);
const button=(text,fn,primary=false)=>{const b=el('button',text,primary?'primary':'');b.type='button';b.onclick=fn;return b;};
function textLink(text,href,className){const a=el('a',text,className);a.href=href;return a;}
function field(label,{type='text',value='',placeholder='',required=true,autocomplete='',maxLength}={}){const wrap=el('label',null,'field'),input=el('input');input.type=type;input.value=value;input.placeholder=placeholder;input.required=required;if(autocomplete)input.autocomplete=autocomplete;if(maxLength)input.maxLength=maxLength;wrap.append(el('span',label),input);return{wrap,input};}
function mediaView(media,alt){const url=safeMediaURL(media?.url);if(!url)return el('div',t('照片暂时无法读取，请刷新。','Photo unavailable. Please refresh.'),'photo-placeholder');const n=el(media.mime?.startsWith('video/')?'video':'img',null,'photo');n.src=url;n.dataset.campAsset=media.id||'';if(n.tagName==='VIDEO'){n.controls=true;n.preload='metadata';n.playsInline=true;}else{n.alt=alt;n.loading='lazy';}return n;}
function render() {
  document.documentElement.lang=lang==='zh'?'zh-Hans':'en';
  document.title='Weekend Camp · Gaming Genius';
  document.querySelectorAll('[data-lang]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.lang===lang)));
  root.replaceChildren();
  if(accountEmail||parentSession)renderParent();

  const hero=el('section',null,'camp-hero'), intro=el('div',null,'camp-intro');
  const title=el('h1',t('周末游戏','Weekend '));
  title.append(el('span',t('体验营','Camp')));
  intro.append(
    el('p','Gaming Genius Station · Bukit Raja, Klang','eyebrow'),
    title,
    el('p',t('7–12 岁 · 3 小时 · 最多 12 人','Ages 7–12 · 3 hours · Up to 12 kids'),'camp-facts'),
    el('p',t('4 名工作人员带孩子分两组轮流玩陀螺、Switch 和 PS5，穿插赛车模拟器和桌游。','Four staff lead two groups through Beyblade battles, PS5 and Switch games, simulator racing and board games.'),'lead')
  );
  const fee=el('p',null,'camp-fee');
  fee.append(el('strong','RM58'),el('span',t('每位孩子，包含点心和饮用水','per child, including snacks and water')));
  const schedule=el('p',null,'camp-next');
  schedule.setAttribute('aria-live','polite');
  const inquiry=textLink(t('WhatsApp 查询日期与名额 ↗','Check dates via WhatsApp ↗'),'','button primary');
  inquiry.dataset.campInquiry='';
  const party=el('label',null,'camp-party');
  const count=el('select');
  count.id='camp-count';
  count.addEventListener('change',()=>{places=Number(count.value);updateSchedule();});
  party.append(el('span',t('孩子人数','Children')),count);
  const request=el('div',null,'camp-request');
  request.append(party,inquiry);
  intro.append(fee,schedule,request,
    el('p',t('查询不会保留名额。请等 GG 确认报名后再到场。','An enquiry does not reserve a place. Wait for GG to confirm registration before coming.'),'camp-note'),
    textLink(t('Google 地图导航 ↗','Directions on Google Maps ↗'),campMap,'camp-map'));

  // Keep the existing public photo frames. The old launch notice is outside this viewport.
  const art=el('div',null,'camp-photos');
  art.setAttribute('role','img');
  art.setAttribute('aria-label',t('孩子们在 GG 一起玩主机游戏、认识新朋友','Children playing console games and making friends at GG'));
  hero.append(intro,art);
  root.append(hero);
  updateSchedule();

  const actions=el('div',null,'actions camp-shortcuts');
  const open=button(t('查看孩子状态','View my child’s status'),()=>{
    parentOpen=true;
    render();
    document.getElementById('parent').scrollIntoView({block:'start'});
    refreshParent();
  });
  actions.append(textLink(t('查看活动流程 ↓','See the programme ↓'),'#programme','button'),open);
  if(albumEvents.length)actions.append(textLink(t('活动照片与视频 ↓','Camp photos & videos ↓'),'#albums','button'));
  root.append(actions);
  if(parentOpen&&!accountEmail&&!parentSession)renderParent();

  const details=el('div',null,'camp-info');
  renderProgramme(details);
  renderSnacks(details);
  root.append(details);
  renderArrival();
  renderEvents();
}

let nextTimer;
function updateSchedule() {
  clearTimeout(nextTimer);
  const label=root.querySelector('.camp-next'), link=root.querySelector('[data-camp-inquiry]');
  if(!label || !link)return;
  const next=eventsLoaded&&!eventsError?publicCamp(events):null;
  let when='';
  const count=root.querySelector('#camp-count');
  const limit=campCapacity(next?.event);
  if(places>limit)places=limit;
  if(count.options.length!==limit){
    count.replaceChildren();
    for(let n=1;n<=limit;n++)count.append(new Option(String(n),String(n)));
  }
  count.value=String(places);
  if(next) {
    const { event, start }=next;
    const date=dayLabel({...event,start_time:null},lang);
    const time=event.start_time
      ? timeLabel(start,lang)+' – '+timeLabel(start+3*60*60*1000,lang)+t('（马来西亚时间）',' MYT')
      : t('时间待定','Time to be confirmed');
    when=date+' · '+time;
    label.replaceChildren(t('下一场 · ','Next camp · ')+date,el('br'),time);
    link.textContent=t('WhatsApp 查询名额 ↗','Ask about places on WhatsApp ↗');

    // Replace elapsed dates on tabs kept open overnight, without reloading private data.
    nextTimer=setTimeout(updateSchedule,Math.max(1,Math.min(start-Date.now(),86400000)));
  }else{
    link.textContent=t('WhatsApp 查询日期与名额 ↗','Check dates via WhatsApp ↗');
    label.textContent=!eventsLoaded?t('正在读取活动日期…','Checking dates…')
      :eventsError?t('暂时无法读取日期，请通过 WhatsApp 查询。','Please check the next date with GG on WhatsApp.')
      :t('下一场日期待公布','Next date to be announced');
  }
  link.href=campInquiry(lang,when,places);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)updateSchedule();});

function renderArrival(){
  const section=el('section',null,'camp-section panel camp-arrival');
  section.setAttribute('aria-labelledby','camp-arrival-title');
  const title=el('h2',t('到场与接送','Drop-off and pickup'));
  title.id='camp-arrival-title';
  section.append(el('p','Gaming Genius Station · Bukit Raja, Klang','eyebrow'),title);
  const steps=el('ol');
  for(const [heading,note] of [
    [t('报名前','Before booking'),t('用 WhatsApp 查询场次与人数，向 GG 确认报名方式。请使用家长常用的邮箱登记。','Ask GG about availability and registration on WhatsApp. Register with the parent’s usual email.')],
    [t('签到后','After check-in'),t('用报名邮箱登录 GG，查看本周签到和签退状态。照片由工作人员分批上传。','Sign in to GG with the registration email to check attendance this week. Staff upload photos in batches.')],
    [t('接回孩子','At pickup'),t('请事先确认指定接送人。按场次结束时间到店，向工作人员核对接送人姓名并完成签退。','Confirm the designated pickup person in advance. At the end of camp, check the name with staff and complete sign-out.')]
  ]){
    const item=el('li');
    item.append(el('strong',heading),el('span',note));
    steps.append(item);
  }
  section.append(steps,el('p',t('仅在家长同意后公开活动影像。签到与签退照片不会放入公开相册。','Only activity photos and videos with parental consent may be shared publicly. Check-in and check-out photos stay private.'),'camp-note'));
  root.append(section);
}

function renderSnacks(container){const section=el('section',null,'camp-section panel camp-snacks');section.setAttribute('aria-labelledby','camp-snacks-title');const title=el('h2',t('茶点与休息时间','Snack break'));title.id='camp-snacks-title';section.append(el('p',t('家长须知','For parents'),'eyebrow'),title);section.append(el('p',t('每场点心不同，可能有小汉堡、鸡块、薯条或 Milo。现场提供饮用水。','Snacks vary by session and may include mini burgers, nuggets, fries or Milo. Drinking water is provided.'),'small'));const notes=el('ul');notes.append(el('li',t('如有食物过敏或特殊饮食需求，请在报名之前与 GG 确认可否安排。','Tell GG about allergies or dietary restrictions before registering so we can confirm what we can provide.')),el('li',t('点心不代替正餐。请让孩子吃饱后再来参加活动。','Please have a meal before camp. We provide a snack only.')));section.append(notes);container.append(section);}

function renderProgramme(container){const details=el('section',null,'camp-section panel camp-programme');details.id='programme';details.append(el('p',t('两组轮流 · 每组最多 6 人','Two groups of up to six'),'eyebrow'),el('h2',t('3 小时活动流程','3-hour programme')));const list=el('ol');for(const [minutes,zh,en] of [[15,'欢迎、认识朋友、分组','Welcome and introductions'],[60,'第一轮：陀螺／主机游戏','Round 1: Beyblade / console games'],[15,'茶点与休息时间','Snack break'],[60,'第二轮：两组交换体验','Round 2: groups swap activities'],[20,'团队小游戏、桌游与分享','Team games, board games and sharing'],[10,'整理与家长接回','Tidy up and parent pickup']]){const item=el('li');item.append(el('strong',minutes+t(' 分钟',' min')),el('span',t(zh,en)));list.append(item);}details.append(list);container.append(details);}
function renderParent(){const section=el('section',null,'camp-section panel parent-panel');section.id='parent';section.append(el('p',t('家长专属 · 仅显示你自己的孩子','PARENT ACCESS · YOUR CHILD ONLY'),'eyebrow'),el('h2',t('孩子状态','My child’s status')));const live=el('p',message,'live-message');live.setAttribute('role','status');live.setAttribute('aria-live','polite');if(parentView){section.append(el('p',t('签到及签退由现场工作人员确认。照片分批上传，并非实时监控。','Staff confirm attendance on site. Photos are uploaded in batches; this is not live monitoring.'),'small'));const cards=el('div',null,'parent-children');if(!parentView.children?.length){const empty=el('div',null,'empty');empty.append(el('p',t('这个邮箱目前没有本周营员记录。','No current-week camp registration is linked to this email.')),el('p',t('如已报名，请联系GG核对报名时填写的家长邮箱。','If you registered, ask GG to check the parent email entered at registration.')),textLink(t('WhatsApp 联系GG','Contact GG on WhatsApp'),'https://wa.me/60123515699','button'));cards.append(empty);}for(const child of parentView.children||[]){const card=el('article',null,'child-card');card.append(el('h3',child.name),el('p',(child.event?.title||'Weekend Camp')+' · '+dayLabel(child.event,lang),'small'),el('span',statusLabel(child,lang),'badge '+attendanceState(child)));const timeline=el('div',null,'timeline');for(const kind of ['checkin','checkout']){const at=child[kind+'_at'],photo=child[kind+'_photo'],entry=el('div',null,'timeline-entry'+(at?' done':''));const title=el('h3',kind==='checkin'?t('签到','Check-in'):t('签退','Check-out'));const time=el('time',at?timeLabel(at,lang):kind==='checkin'?t('尚未签到','Not yet checked in'):t('尚未签退','Not yet checked out'));if(at)time.dateTime=at;title.append(time);entry.append(title);if(at)entry.append(photo?mediaView(photo,kind==='checkin'?t('孩子签到照片','Your child’s check-in photo'):t('孩子签退照片','Your child’s check-out photo')):el('div',t('记录已保存，照片待补。','Attendance saved. Photo to follow.'),'photo-placeholder'));timeline.append(entry);}card.append(timeline);cards.append(card);}section.append(cards);const actions=el('div',null,'actions');const refresh=button(t('刷新状态与照片','Refresh status & photos'),refreshParent);refresh.disabled=busy;actions.append(refresh);section.append(actions,live);}

else{if(!authReady||busy)section.append(el('p',t('正在读取孩子状态…','Loading your child’s status…')));else if(accountEmail)section.append(el('p',t('本周没有登记在此邮箱下的营员。请向工作人员核对报名邮箱。','No child is registered under your account email for camp this week. Ask staff to check the registration email.')));else section.append(el('p',message||t('登录GG后，即可看到自己孩子本周的签到、签退与照片。','Sign in to GG to see your child’s attendance and photos this week.')),textLink(t('登录GG查看孩子','Sign in to view my child'),'member-test/index.html?mode=login&returnTo='+encodeURIComponent('/weekend-camp.html#parent'),'button primary'));section.append(live);}root.append(section);}
async function refreshParent({passive=false}={}){if(busy||parentRefreshing||!authReady)return;const epoch=parentEpoch;parentRefreshing=true;if(!passive){busy=true;message='';render();}try{let r;if(accountEmail){r=await accountCall('camp_account_children');}else if(parentSession){const v=await call('camp_email_view',parentSession);r={children:v.child?[v.child]:[]};}else{parentView=null;return;}if(epoch!==parentEpoch)return;parentView=r;message='';}catch(error){if(epoch!==parentEpoch)return;parentView=null;if(error.message==='AUTH_REQUIRED'){accountEmail='';message=t('登录已结束，请重新登录GG。','Your session ended. Sign in to GG again.');}else if(error.message==='EMAIL_LINK_EXPIRED'){parentSession=null;sessionStorage.removeItem('gg-camp-email-link');message=t('邮件链接已失效，请登录GG查看本周孩子。','This email link expired. Sign in to GG to view your child this week.');}else message=publicError(error);}finally{parentRefreshing=false;if(epoch===parentEpoch){busy=false;render();}}}
function logoutParent(){parentOpen=false;parentView=null;render();}
async function initializeParent(){try{authClient=await connect({manualCallback:true});const r=await authClient.auth.getSession();accountEmail=r.data?.session?.user?.email||'';authClient.auth.onAuthStateChange((event,session)=>{if(event==='INITIAL_SESSION')return;parentEpoch++;parentView=null;accountEmail=session?.user?.email||'';busy=false;parentRefreshing=false;render();if(event==='SIGNED_OUT'){parentSession=null;sessionStorage.removeItem('gg-camp-email-link');}setTimeout(()=>refreshParent(),0);});}catch{accountEmail='';}finally{authReady=true;if(accountEmail||parentSession)parentOpen=true;render();await refreshParent();}}
function renderEvents(){
  if(!albumEvents.length&&!albumError&&!eventsError)return;
  const section=el('section',null,'camp-section');
  section.id='albums';
  if(eventsError){
    section.append(el('p',eventsError,'notice'),button(t('重新读取活动日期','Retry camp dates'),loadEvents));
  }
  if(albumEvents.length){
    section.append(el('h2',t('近期活动回顾','Recent camp memories')));
    const grid=el('div',null,'event-grid');
    for(const event of albumEvents){
      const card=el('article',null,'event-card');
      const view=button(t('查看活动照片与视频','View photos & videos'),()=>loadAlbum(event.id));
      view.disabled=albumBusy;
      card.append(el('p',dayLabel(event,lang),'eyebrow'),el('h3',event.title),view);
      grid.append(card);
    }
    section.append(grid);
  }
  if(albumBusy)section.append(el('p',t('正在打开相册…','Opening album…'),'notice'));
  if(albumError)section.append(el('p',albumError,'notice'));
  if(album){
    const gallery=el('section',null,'camp-section');
    gallery.id='camp-album';
    gallery.append(el('h3',album.event?.title||t('活动回顾','Camp memories')),el('p',dayLabel(album.event,lang),'small'));
    const grid=el('div',null,'album-grid');
    for(const m of album.media){
      const card=el('article',null,'album-card');
      card.append(mediaView(m,t('Weekend Camp 活动回顾','Weekend Camp activity memory')));
      grid.append(card);
    }
    gallery.append(grid);
    section.append(gallery);
  }
  root.append(section);
}
async function loadEvents(){
  const epoch=++calendarEpoch;
  eventsLoaded=false;
  eventsError='';
  albumEvents=[];
  album=null;
  albumError='';
  albumBusy=false;
  render();
  try{
    const r=await call('list_events');
    if(epoch!==calendarEpoch)return;
    if(!Array.isArray(r.events))throw Error('SERVICE_UNAVAILABLE');
    events=r.events.filter(Boolean);
  }catch(e){
    if(epoch!==calendarEpoch)return;
    events=[];
    eventsError=publicError(e);
  }
  eventsLoaded=true;
  render();
  const available=await discoverAlbums(events,call);
  if(epoch===calendarEpoch&&available.length){
    albumEvents=available;
    render();
  }
}
async function loadAlbum(id){
  if(albumBusy||!albumEvents.some(e=>e.id===id))return;
  const epoch=calendarEpoch;
  albumBusy=true;
  albumError='';
  album=null;
  render();
  try{
    const result=await call('event_album',{event_id:id});
    if(epoch!==calendarEpoch)return;
    if(!Array.isArray(result.media))throw Error('SERVICE_UNAVAILABLE');
    const media=activityMedia(result);
    if(media.length)album={event:result.event,media};
    else{
      albumEvents=albumEvents.filter(e=>e.id!==id);
      albumError=t('相册已不再公开。','This album is no longer public.');
    }
  }catch(e){
    if(epoch===calendarEpoch)albumError=publicError(e);
  }finally{
    if(epoch===calendarEpoch){
      albumBusy=false;
      render();
      document.getElementById('camp-album')?.scrollIntoView({block:'start'});
    }
  }
}
document.querySelectorAll('[data-lang]').forEach(b=>b.addEventListener('click',()=>{lang=b.dataset.lang;try{localStorage.setItem('gg-language',lang);}catch{}window.dispatchEvent(new CustomEvent('gg-language-change',{detail:{language:lang}}));render();}));
window.addEventListener('gg-language-change',event=>{const language=event.detail?.language;if(['zh','en'].includes(language)&&language!==lang){lang=language;render();}});
window.addEventListener('pagehide',()=>{calendarEpoch++;clearTimeout(nextTimer);parentView=null;album=null;root.replaceChildren();});
window.addEventListener('pageshow',event=>{if(event.persisted){loadEvents();if(parentSession||accountEmail)refreshParent();}});
window.addEventListener('hashchange',()=>{if(['#parent','#parent-status'].includes(location.hash)){parentOpen=true;render();document.getElementById('parent')?.scrollIntoView({block:'start'});}});
setInterval(()=>{if(document.visibilityState==='visible'&&parentView&&parentSession&&!busy)refreshParent({passive:true});},60000);
loadEvents();initializeParent();
