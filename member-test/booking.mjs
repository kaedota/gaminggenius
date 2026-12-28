import{campaignFor,promoOffer,bookedMinutes,sessionStarts,timeLabel,orderMinutes}from'./anniversary-booking.mjs?v=20261130-anniversary-v1';
import{safeBookingOrder,safeBookingOrders,needsPaymentCard,paymentStatus,paymentHint,mayContinuePayment,bookingCheckoutCopy,reviewAllowed}from'./booking-payment-model.mjs?v=20261130-anniversary-v1';
import{mountMemberBooking,bookingMemberContext,hasFinancialRecovery,storedMemberContext}from'./gg-member.mjs?v=20261205-anniversary-member-v1';
import {mountPublicFloor} from './booking-live.mjs?v=20261130-anniversary-v1';
import{connect,rpc,safeError}from'./api.js?v=20261112-google';
import{createBookingApi,bookingMessages}from'./booking-api.mjs?v=fpx-hold5m-v1';
import{businessToday,addDays,bounds,validStarts,overlaps,money,selectionKey}from'./booking-model.mjs?v=20261121-pool-v1';
// Keep collection optional and independent from the financial flow.
const observer = import('../purchase-events.mjs?v=20261228-sales').then(m => m.checkoutObserver()).catch(() => null);
const noteCheckout = fn => { void observer.then(o => o && fn(o)).catch(() => {}); };
let lang='zh';try{lang=localStorage.getItem('gg-language')==='en'?'en':'zh';}catch{}
const t=(z,e)=>lang==='zh'?z:e,esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const app=document.getElementById('app'),dialog=document.getElementById('confirm');
const walletBanner=document.getElementById('booking-member-banner');
let floorDispose,walletPanel;
let liveFloorOpen = false;
const resumeUrl = new URL(location.href);
const resumeBooking = resumeUrl.searchParams.get('resume') === '1';
if (resumeBooking) {
  resumeUrl.searchParams.delete('resume');
  history.replaceState(history.state, '', resumeUrl.href);
}
let restoredSelection,paymentClock=setInterval(updatePaymentClocks,1000);
function updatePaymentClocks(){if(!Array.isArray(paymentOrders))return;const byId=new Map(paymentOrders.map(o=>[o.id,o]));for(const n of document.querySelectorAll('[data-payment-status]')){const o=byId.get(n.dataset.paymentStatus);if(o)n.textContent=paymentStatus(o,lang);}for(const n of document.querySelectorAll('[data-payment-hint]')){const o=byId.get(n.dataset.paymentHint);if(o)n.textContent=paymentHint(o,lang);}for(const n of document.querySelectorAll('[data-payment-link]')){const o=byId.get(n.dataset.paymentLink);if(o)n.hidden=!mayContinuePayment(o);}}

let client,api,catalog=null,user=null,mine=[],paymentOrders=[],availability=null,availabilityError='',serviceError='',loading=true,mutating=false,epoch=0,availabilityVersion=0,pending=null,focusBack;
const state={type:'PS5',date:businessToday(),start:0,minutes:60,station:'PS5-1',people:2,payment:'fpx'};
const consoleTypes=['PS5','Switch','Simulator28','Simulator38','SimulatorDuo'];
const promo=()=>promoOffer(catalog,state),campaign=()=>campaignFor(catalog,state.date),playMinutes=()=>bookedMinutes(catalog,state),startsFor=()=>sessionStarts(catalog,state);
const promoNote=()=>t('12月1–7日三周年：首小时＋赠10分钟，共70分钟；每组每天一次，单机或双机任选。可用FPX或会员余额，不叠加会员折扣或其他优惠。周二优惠须在6:00 PM前结束。迟到不自动顺延；改时须由员工确认有空位。','1–7 Dec anniversary: first hour + 10 free minutes, 70 minutes total. One single-station or duo offer per group/day. FPX or member balance; no member discounts or other offers can be combined. Tuesday offers end by 6 PM. Late arrival does not extend the booked end; ask staff to check availability before changing time.');
const isSimulator=type=>String(type||'').startsWith('Simulator');
const name=station=>station?.startsWith('SimulatorDuo')?t('Simulator 01＋02 双机','Simulator 01 + 02 Duo'):station?.startsWith('PS5')?'PlayStation 5':station?.startsWith('Simulator28')?'Simulator 01':station?.startsWith('Simulator38')?'Simulator 02':'Nintendo Switch';
// Split examples are for display only. Checkout always uses the server's station total.
function sharedCost(type,cents,players){
 if(isSimulator(type)||players<2||!Number.isSafeInteger(cents)||cents<=0)return '';
 const each='RM'+(Math.round(cents/players)/100).toFixed(2);
 const approx=cents%players ? t('约','≈ ') : '';
 return t(players+' 人平分，每人'+approx+each,approx+each+' each for '+players);
}
function consoleCards(){
 return consoleTypes.filter(c=>c==='SimulatorDuo'?!!campaign():['PS5','Switch'].includes(c)||catalog?.stations?.some(s=>s.console===c&&s.enabled)).map(c=>{
  const offer=promoOffer(catalog,{...state,type:c},60);
  const cents=offer?.cents??catalog?.rates?.find(r=>r.console===c&&r.minutes===60)?.cents;
  const duration=offer?offer.minutes+t(' 分钟',' min'):t('小时','hour');
  const detail=isSimulator(c)
    ? c==='SimulatorDuo'?t('两台合计，每台一人驾驶','Both units · One driver each'):t('单人驾驶，可轮流玩','One driver at a time')
    : sharedCost(c,cents,4)||t('每台最多 4 人','Up to 4 players');
  const image=c==='PS5'?'booking-ps5.png':c==='Switch'?'booking-switch.png':'booking-simulator.svg';
  return `<button class="console ${state.type===c?'active':''}" data-console="${c}" aria-pressed="${state.type===c}">
   <img class="console-photo" src="${image}" alt="">
   <span class="console-copy"><b>${name(c)}</b>
    <span class="console-cost">${cents==null?'—':money(cents)} <span>/ ${duration}</span></span>
    <small>${detail}</small>
   </span>
  </button>`;
 }).join('');
}
const time=m=>(m>=1440?t('次日 ','Next day '):'')+timeLabel(m);
const dateLabel=d=>new Intl.DateTimeFormat(lang==='zh'?'zh-CN':'en-GB',{timeZone:'Asia/Kuala_Lumpur',month:'short',day:'numeric',weekday:'short'}).format(new Date(d+'T12:00:00+08:00'));
const canOpen=()=>!!catalog?.enabled;
function rate(minutes=state.minutes){return promoOffer(catalog,state,minutes)?.cents??(state.type==='SimulatorDuo'?null:catalog?.rates?.find(r=>r.console===state.type&&r.minutes===minutes)?.cents??null);}
function message(err){const m=err?.message||'';if(m.includes('PROMOTION_ALREADY_USED'))return t('这个账号或联系电话当天已有周年优惠订单，请查看原订单或联系店员。','This account or phone already has an anniversary order for this day. Review it or contact staff.');if(m.includes('PROMOTION_BALANCE_ONLY'))return t('周年预约可使用FPX或会员余额，不支持积分或叠加其他折扣。','Anniversary bookings accept FPX or member balance, without points or extra discounts.');if(m.includes('PROMOTION_UNAVAILABLE'))return t('这个时段不适用双机周年优惠，请选其他时间。','The duo promotion is unavailable for this time. Choose another time.');if(m.includes('FPX_BOOK_EARLIER'))return t('FPX 预约需至少提前15分钟；临近开场请直接联系店员。','Book FPX at least 15 minutes ahead; contact staff for an immediate session.');if(/ORDER_RECONCILING|PROVIDER_UNAVAILABLE/.test(m))return t('付款正在核对，请查看我的预约，勿重复下单。','Payment is being checked. Review My bookings before retrying.');if(/PGRST202|Could not find the function|CONFIG_MISSING/.test(m))return t('预约服务尚未接入，暂时不能读取或预留机位。','Booking service is not connected. Stations cannot be read or held yet.');const key=Object.keys(bookingMessages).find(k=>m.includes(k));if(lang==='zh')return key?bookingMessages[key]:safeError(err);return({INVALID_CONTACT_PHONE:'Enter a valid phone number, such as 012-345 6789 or +60 12 345 6789.',STATION_SESSION_OVERRUN:'This station is still in use. Ask staff to confirm its end before booking.',AUTH_REQUIRED:'Sign in to GG first.',BOOKING_NOT_OPEN:'Booking is not open yet.',SLOT_TAKEN:'This slot was just taken. Choose another slot.',STATION_UNAVAILABLE:'This station is unavailable.',INVALID_DATE:'This time has passed or is outside the booking window.',OUTSIDE_OPENING_HOURS:'This session is outside opening hours.',TOO_MANY_ACTIVE_BOOKINGS:'You can have up to three active bookings.',BOOKING_NOT_CANCELLABLE:'Contact staff for bookings that have started or have been paid.'})[key]||'Request not completed. Refresh your records before retrying.';}
function flash(text){const el=document.getElementById('booking-status');el.textContent=text;el.classList.add('show');clearTimeout(flash.timer);flash.timer=setTimeout(()=>el.classList.remove('show'),6000);}
function handleAuthFailure(err){if(/AUTH_REQUIRED|PILOT_CLOSED|EMAIL_VERIFICATION_REQUIRED|JWT|expired/i.test(err?.message||'')){walletPanel?.dispose();walletPanel=null;++epoch;user=null;mine=[];paymentOrders=[];clearRequest();if(dialog.open)dialog.close();dialog.replaceChildren();render();return true;}return false;}
function clearRequest(){pending=null;try{sessionStorage.removeItem('gg-booking-request');}catch{}}
function requestId(){const fingerprint=selectionKey(state)+'|'+state.payment;if(!pending){try{pending=JSON.parse(sessionStorage.getItem('gg-booking-request'));}catch{}}if(!pending||pending.user!==user?.id||pending.key!==fingerprint||Date.now()-pending.created>1800000){pending={user:user.id,key:fingerprint,id:crypto.randomUUID(),created:Date.now()};sessionStorage.setItem('gg-booking-request',JSON.stringify(pending));}return pending.id;}
function availableStations(){const pools=state.type==='SimulatorDuo'?['Simulator28','Simulator38']:[state.type];const free=(catalog?.stations||[]).filter(s=>pools.includes(s.console)&&s.enabled&&availability&&!overlaps(availability.busy||[],s.id,state.date,state.start,playMinutes()));return state.type==='SimulatorDuo'?(free.length===2&&promo()?[{id:'SimulatorDuo-1'}]:[]):free;}
function selectedBusy(){return !availableStations().length;}
function reconcile(){if(state.type==='SimulatorDuo'&&!campaign()){state.type='Simulator28';state.station='Simulator28-1';}if(state.type==='SimulatorDuo')state.minutes=60;const starts=startsFor();if(!starts.includes(state.start))state.start=starts[0]??null;if(!catalog)return;const stations=catalog.stations.filter(s=>s.console===state.type);if(!stations.some(s=>s.id===state.station))state.station=stations.find(s=>s.enabled)?.id||state.type+'-1';}
function render(){floorDispose?.();reconcile();document.documentElement.lang=lang==='zh'?'zh-Hans':'en';document.title=t('GG · 游戏预约','GG · Game booking');const price=rate();const split=sharedCost(state.type,price,state.people);const starts=startsFor();const today=businessToday();app.innerHTML=`<header><a class="brand" href="../"><img src="../assets/gg-logo.png" alt="Gaming Genius"><span>GAMING GENIUS<small>PLAY · COMPETE · BELONG</small></span></a><div class="header-tools"><a class="account-link" href="${user?'index.html':'index.html?mode=login&from=booking'}" ${user?'':'data-booking-login'}>${user?t('已登录 · 会员中心','Signed in · Account'):t('会员登录','Member sign in')}</a><div class="language-switch"><button data-lang="zh" aria-pressed="${lang==='zh'}">中文</button><button data-lang="en" aria-pressed="${lang==='en'}">English</button></div></div></header><main>
<section class="book-intro">
 <div>
  <p class="eyebrow">GAMING GENIUS / BUKIT RAJA, KLANG</p>
  <h1>${t('预约<span>游戏机位</span>','Book a <span>station.</span>')}</h1>
  <p>${t('PS5 和 Switch 按台收费，1 至 4 人同价。','One price for 1–4 players on PS5 or Switch.')}${canOpen()?t('可直接用 FPX 付费，无需先充值。',' Pay by FPX without topping up.'):''}</p>
 </div>
 <nav aria-label="${t('预约与会员服务','Booking and membership')}">
  <a href="#my-bookings">${t('我的预约','My bookings')} ↓</a>
  <a href="#booking-member-banner">${t('会员钱包与充值','Wallet &amp; top-up')} ↓</a>
 </nav>
</section>

${loading||!canOpen()||serviceError?`<div class="notice" role="status"><span>${loading?t('连接中','CONNECTING'):t('暂未开放','NOT OPEN')}</span>${loading?t('正在读取机位及价格。','Checking stations and rates…'):serviceError?esc(serviceError):t('可以查看方案与会员记录；线上预约及付款仍关闭，不会为你扣款。','Browse plans and member records. Online booking and payment remain closed. No charge will be made.')}</div>`:''}
<div class="booking-layout">
<section class="picker" aria-label="${t('选择预约','Choose a session')}"><div class="section-head"><span class="step">01</span><div><h2>${t('选好你的装备','Choose your console')}</h2></div></div>${campaign()?'<div class="notice"><strong>'+t('GG三周年 · 官网也能预约优惠','GG Turns 3 · Book anniversary offers online')+'</strong><p>'+promoNote()+'</p></div>':''}<div class="console-tabs">${consoleCards()}</div>
<p class="assignment-note">${t('到店后安排 PS5 或 Switch 机位。模拟器按所选机型预约。','PS5 and Switch seats are assigned on arrival. Simulators are reserved by model.')}</p>
<div class="section-head station-heading"><span class="step">02</span><div><h2>${t('选择游玩方案','Choose your session')}</h2><p>${availabilityError?esc(availabilityError):t('选择设备、日期与时段；Simulator 每种价位各一台。','Choose equipment, date and time. One simulator is available at each rate.')}</p></div><button id="refresh-availability">${t('刷新','Refresh')}</button></div><p class="dialog-note" role="status">${!availability?t('正在读取可预约名额。','Reading availability.'):availableStations().length?(availableStations().length+' '+t('台机位可预约。',availableStations().length===1?'station available at this time.':'stations available at this time.')):t('所选时段已满，请选其他时间。','Fully booked at this time. Choose another time.')}</p>
<div class="rate-panel"><div class="rate-heading"><h3>${isSimulator(state.type)?t('模拟器时段','Simulator session'):t('每台总价','Total per station')}</h3><span>${isSimulator(state.type)?t('每台一人驾驶','One driver per simulator'):t('1–4人同价','Same price for 1–4')}</span></div>
<div class="packages">${(state.type==='SimulatorDuo'?[60]:[60,120,180]).map(m=>`<button data-duration="${m}" class="${state.minutes===m?'active':''}" aria-pressed="${state.minutes===m}"><strong>${promoOffer(catalog,state,m)?t('1小时＋赠10分钟','1 hour + 10 free min'):m/60+' '+t('小时','hour'+(m>60?'s':''))}</strong><b>${rate(m)===null?'—':money(rate(m))}</b><small>${promoOffer(catalog,state,m)?t('三周年特价 · 70分钟','Anniversary offer · 70 minutes'):m===60?t('标准价','Standard rate'):t('连续时段','Continuous play')}</small></button>`).join('')}</div><p>${campaign()?t('周年期间可用FPX或会员余额，不叠加其他折扣。首小时显示优惠价；2／3小时按原价。','FPX or member balance during anniversary week, with no extra discounts. The first-hour offer is shown above; 2/3-hour sessions use regular rates.'):t('显示所选时段的机位总价。','Prices cover the entire session.')}</p>
<label class="people-label">${t('游玩人数','Players')} <select id="people">${[1,2,3,4].map(n=>`<option value="${n}" ${n===state.people?'selected':''}>${n} ${t('人','player'+(n>1?'s':''))}</option>`).join('')}</select><span>${isSimulator(state.type)?t('每台限一人驾驶，同行者可轮流玩。','One driver per simulator. Take turns with your group.'):split||t('每台最多 4 人，按台收费。','One station fits up to 4 players.')}</span></label></div>
<div class="section-head date-heading"><span class="step">03</span><div><h2>${t('哪一天来玩？','When are you coming?')}</h2><p>${t('马来西亚时间 GMT+8','Malaysia time GMT+8')}</p></div><label class="calendar-pick">${t('其他日期','Another date')}<input id="date" type="date" min="${today}" max="${addDays(today,60)}" value="${state.date}" aria-label="${t('预约日期','Booking date')}"></label></div>
<div class="dates">${Array.from({length:7},(_,i)=>addDays(today,i)).map((d,i)=>`<button data-date="${d}" class="${state.date===d?'active':''}" aria-pressed="${state.date===d}"><small>${i===0?t('今天','Today'):new Intl.DateTimeFormat(lang==='zh'?'zh-CN':'en-GB',{timeZone:'Asia/Kuala_Lumpur',weekday:'short'}).format(new Date(d+'T12:00:00+08:00'))}</small><strong>${d.slice(-2)}</strong></button>`).join('')}</div><p class="hours">${t('营业时间','Opening hours')} · ${bounds(state.date).open===660?t('周末 11:00 AM–次日1:00 AM','Weekends 11:00 AM–next day 1:00 AM'):t('平日 1:00 PM–次日12:00 AM','Weekdays 1:00 PM–next day 12:00 AM')}</p>
<div class="time-heading"><h3>${t('开始时间','Start time')}</h3><span>${playMinutes()} ${t('分钟','minutes')}</span></div><div class="times">${starts.map(m=>`<button data-time="${m}" class="${state.start===m?'active':''}" aria-pressed="${state.start===m}">${time(m)}</button>`).join('')||`<p>${t('当天已没有可选开始时间，请选其他日期。','No start times remain today. Choose another date.')}</p>`}</div></section>
<aside class="summary" aria-label="${t('预约清单','Session summary')}"><div class="summary-top"><span class="eyebrow">${t('预约清单','YOUR NEXT SESSION')}</span></div><h2 class="selected-station">${name(state.station)}</h2><dl><div><dt>${t('日期','Date')}</dt><dd>${dateLabel(state.date)}</dd></div><div><dt>${t('时间','Time')}</dt><dd>${state.start===null?'—':time(state.start)+' — '+time(state.start+playMinutes())}</dd></div><div><dt>${t('人数','Players')}</dt><dd>${state.people} / 4</dd></div></dl>
<div class="price"><span>${t('预计费用','Estimated total')}</span><strong>${price===null?'—':money(price)}</strong></div>${split?`<p class="split-hint">${split}</p>`:''}<p class="price-note">${t('结账时核对总价，整笔支付。','Pay the full total in one transaction.')}</p>${canOpen()?`<p class="summary-note">${campaign()?t('周年预约可用FPX／会员余额 · 不叠加其他折扣。','Anniversary bookings: FPX or member balance. No extra discounts.'):bookingCheckoutCopy(catalog,lang,'notice')}</p>`:''}
<button class="primary" id="review" ${reviewAllowed({loading,mutating,user,open:canOpen(),availabilityKnown:!!availability,availableCount:availableStations().length,start:state.start})?'':'disabled'}>${!user?t('登录并继续 →','Sign in & continue →'):!canOpen()?t('查看预约开放状态 →','View booking status →'):t('核对并预约 →','Review & book →')}</button>
<div class="booking-location"><strong>Gaming Genius · Bukit Raja, Klang</strong><a href="https://www.google.com/maps/search/?api=1&amp;query=Gaming%20Genius%20Bukit%20Raja%20Klang" target="_blank" rel="noopener noreferrer">${t('在 Google Maps 查看 ↗','Open in Google Maps ↗')}</a></div> </aside></div>
<details id="live-floor-panel" class="live-floor-panel" ${liveFloorOpen?'open':''}><summary>${t('查看店内实时机位状态','View live station status')}</summary><div id="live-floor"></div></details>
<section class="my-bookings" id="my-bookings"><div class="section-head"><span class="step">04</span><div><h2>${t('我的预约','My bookings')}</h2><p>${t('只读取当前会员自己的记录。','Only the signed-in member’s own records are read.')}</p></div><button id="refresh-mine">${t('刷新记录','Refresh records')}</button></div><div id="mine-list">${mineContent()}</div></section></main>
<footer><strong>GAMING GENIUS</strong><span>${campaign()?t('周年优惠 · FPX／会员余额付款预约','Anniversary offers · FPX / member balance'):t('大厅游戏 · FPX／会员余额','Lobby gaming · FPX / member balance')}</span><a href="../">${t('返回官网 ↗','Public website ↗')}</a></footer>`;
 // Preserve the independently mounted wallet and its listeners across booking refreshes.
 if(walletBanner)document.getElementById('my-bookings').after(walletBanner);
 bind();bindLiveFloor();
}

function bindLiveFloor(){
  floorDispose=undefined;
  const panel=document.getElementById('live-floor-panel');
  const content=document.getElementById('live-floor');
  function sync(){
    if(!panel.isConnected)return;
    liveFloorOpen=panel.open;
    if(liveFloorOpen&&client&&!floorDispose)floorDispose=mountPublicFloor(content,{rpc,t});
    if(!liveFloorOpen&&floorDispose){floorDispose();floorDispose=undefined;content.replaceChildren();}
  }
  panel.addEventListener('toggle',sync);
  sync();
}

function rememberBooking(){
  sessionStorage.setItem('gg-booking-return','booking.html');
  sessionStorage.setItem('gg-booking-selection',JSON.stringify({...state,quotedCents:rate()}));
}
function mineContent(){
 if(!user)return '<p class="dialog-note">'+t('登录后查看自己的记录。','Sign in to see your records.')+'</p>';
 if(serviceError)return '<p class="dialog-note">'+esc(serviceError)+'</p>';
 if(!Array.isArray(mine)||!Array.isArray(paymentOrders))return '<p class="dialog-note">'+t('记录读取失败，请刷新；不要重复付款。','Records unavailable. Refresh before paying again.')+'</p>';
 const nativeIds=new Set(mine.map(h=>h.id)),labels={payment_pending:t('待付款／核对·未确认预约','Payment pending / review · booking not confirmed'),confirmed:t('已确认','Confirmed'),checked_in:t('已签到','Checked in'),completed:t('已完成','Completed'),no_show:t('未到场','No show'),cancelled:t('已取消','Cancelled'),held:t('旧预约待核对','Legacy booking under review'),expired:t('已过期','Expired')};
 const orders=paymentOrders.filter(o=>needsPaymentCard(o,nativeIds)).map(o=>{const date=o.business_date,minute=o.start_minute,duration=orderMinutes(catalog,o),selection=typeof date==='string'&&Number.isInteger(minute)&&Number.isInteger(o.minutes)?esc(date)+' · '+time(minute)+'–'+time(minute+duration):t('请查看原付款记录','Check the original payment record');return '<article class="hold-card"><div><strong>'+esc(o.pool)+'</strong><p>'+selection+' · '+money(o.total)+'</p><small>'+t('订单编号','Order ID')+': '+esc(o.id)+'</small>'+(o.booking_confirmed?'<small>'+t('预约编号','Booking ID')+': '+esc(o.booking_id)+'</small>':'')+'</div><div><b data-payment-status="'+esc(o.id)+'">'+esc(paymentStatus(o,lang))+'</b><p data-payment-hint="'+esc(o.id)+'">'+esc(paymentHint(o,lang))+'</p>'+(o.bill_url?'<a class="primary" data-payment-link="'+esc(o.id)+'" '+(mayContinuePayment(o)?'':'hidden')+' href="'+esc(o.bill_url)+'">'+t('继续FPX付款','Continue FPX payment')+'</a>':'')+(o.state!=='cancelled'?'<button data-fpx-refresh="'+esc(o.id)+'">'+t('核对原付款','Refresh original payment')+'</button>':'')+(!o.paid&&['creating','due','uncertain'].includes(o.state)?'<button data-fpx-cancel="'+esc(o.id)+'">'+t('安全关闭未付款订单','Safely close unpaid order')+'</button>':'')+'</div></article>';}).join('');
 const native=mine.filter(h=>!h.anniversary_parent&&!paymentOrders.some(o=>(o.booking_id===h.id||o.checkout_booking_id===h.id)&&!o.booking_confirmed)).map(h=>{const status=h.payment_status!=='paid'&&h.status==='confirmed'?'payment_pending':h.effective_status||h.status,source=h.payment_method==='gg_member'?'GG Member':h.payment_method==='gg_pass'?t('GTA游玩券','GTA voucher'):h.payment_method==='fpx'?'FPX':t('店内付款','Venue payment');return '<article class="hold-card"><div><strong>'+(h.rate_version==='GG3-20261201-07-duo'?name('SimulatorDuo'):name(h.station_id))+'</strong><p>'+esc(h.business_date)+' · '+time(h.start_minute)+'–'+time(h.start_minute+h.minutes)+' · '+h.people+'/4 · '+(h.payment_method==='gg_pass'?t('1张游玩券','1 play voucher'):money(h.cents))+'</p><small>'+t('预约编号','Booking ID')+': '+esc(h.id)+'</small></div><div><b>'+esc(labels[status]||status)+'</b><p>'+esc(source)+' · '+(h.payment_status==='paid'?t('已付款','Paid'):t('付款尚未确认','Payment not confirmed'))+'</p>'+(h.payment_method==='fpx'?fpxActions(h):h.payment_status==='paid'?'<p>'+t('更改或退款请联系GG。','Contact GG for changes or refund review.')+'</p>':'')+'</div></article>';}).join('');
 let recovery='';try{if(hasFinancialRecovery(sessionStorage,user.id))recovery='<p class="dialog-note">'+t('你有一笔会员付款需要核对，请先读取原记录，不要重复付款。','A member payment needs review. Read the original record before paying again.')+' <button data-member-recover>'+t('查看原会员付款','Review original member payment')+'</button></p>';}catch{}
 return recovery+orders+native||'<p class="dialog-note">'+t('当前账号没有预约或付款记录。','No bookings or payment records for this account.')+'</p>';
}
function resumeMemberPayment(){try{const saved=storedMemberContext(sessionStorage,user?.id,'booking_balance');if(saved?.booking){const b=saved.booking,type={PS5:'PS5',Switch:'Switch',SIM01:'Simulator28',SIM02:'Simulator38',SimulatorDuo:'SimulatorDuo'}[b.station];if(type)Object.assign(state,{type,station:type+'-1',date:b.date,start:b.startMinute,minutes:b.minutes,people:b.people});}}catch{}review();}

function fpxActions(h){
 if(h.payment_status==='paid')return '<p>'+t('更改或退款请联系 GG。','Contact GG for changes or refund review.')+'</p>';
 if(h.status!=='confirmed')return '';
 const pay=h.fpx?.state==='due'&&/^https:\/\/www\.billplz\.com\/bills\/[A-Za-z0-9_-]+$/.test(h.fpx.bill_url||'')?'<a class="primary" href="'+esc(h.fpx.bill_url)+'">'+t('继续 FPX 付款','Continue FPX payment')+'</a>':'';
 return pay+'<button data-fpx-refresh="'+esc(h.id)+'">'+t('核对付款','Refresh payment')+'</button>'+(h.fpx?.state==='due'?'<button data-fpx-cancel="'+esc(h.id)+'">'+t('取消未付款预约','Cancel unpaid booking')+'</button>':'');
}
async function fpxUpdate(action,id){if(mutating)return;mutating=true;try{const result=safeBookingOrder(await api.payment(action,{id}));if(action==='refresh' && result.id===id)noteCheckout(events => events.gaming(result));if(result.booking_confirmed)flash(t('FPX付款成功，预约已确认。','FPX payment succeeded. Booking confirmed.'));else if(result.state==='paid_unallocated')flash(t('款项已收到，但未能分配机位。GG已记录并将核对退款，请勿重复付款。','Payment received, but no station was allocated. GG has recorded it for refund review. Do not pay again.'));else if(result.paid)flash(t('原订单已收款，请查看预约或联系GG核对。','The original order was paid. Check its booking or contact GG for review.'));else if(result.state==='cancelled')flash(t('未付款订单已关闭，没有保留机位。','Unpaid order closed. No station is reserved.'));await Promise.all([refreshMine(),refreshAvailability()]);}catch(e){flash(message(e));}finally{mutating=false;render();}}

function bind(){updatePaymentClocks();document.querySelector('[data-member-recover]')?.addEventListener('click',resumeMemberPayment);document.querySelectorAll('[data-fpx-refresh]').forEach(b=>b.onclick=()=>fpxUpdate('refresh',b.dataset.fpxRefresh));document.querySelectorAll('[data-fpx-cancel]').forEach(b=>b.onclick=()=>fpxUpdate('cancel',b.dataset.fpxCancel));document.querySelector('[data-booking-login]')?.addEventListener('click',rememberBooking);document.querySelectorAll('[data-lang]').forEach(b=>b.onclick=()=>{lang=b.dataset.lang;try{localStorage.setItem('gg-language',lang);}catch{}render();});document.querySelectorAll('[data-console]').forEach(b=>b.onclick=()=>{state.type=b.dataset.console;state.station=state.type+'-1';changed();});document.querySelectorAll('[data-duration]').forEach(b=>b.onclick=()=>{state.minutes=Number(b.dataset.duration);changed();});document.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{state.date=b.dataset.date;changed(true);});document.querySelectorAll('[data-time]').forEach(b=>b.onclick=()=>{state.start=Number(b.dataset.time);changed();});document.querySelectorAll('[data-station]').forEach(b=>b.onclick=()=>{state.station=b.dataset.station;changed();});document.getElementById('date').onchange=ev=>{const value=ev.target.value;if(!value||value<businessToday()||value>addDays(businessToday(),60)){render();return;}state.date=value;changed(true);};document.getElementById('people').onchange=ev=>{state.people=Number(ev.target.value);changed();};document.getElementById('review').onclick=review;document.getElementById('refresh-availability').onclick=refreshAvailability;document.getElementById('refresh-mine').onclick=refreshMine;document.querySelectorAll('[data-cancel]').forEach(b=>b.onclick=()=>cancel(b.dataset.cancel));}
function changed(dateChanged=false){walletPanel?.dispose();walletPanel=null;clearRequest();if(dateChanged){availability=null;availabilityError='';refreshAvailability();}render();}
async function refreshAvailability(){if(!api||!catalog)return;const version=++availabilityVersion,date=state.date;availability=null;availabilityError='';render();try{const result=await api.availability(date);if(version!==availabilityVersion||state.date!==date)return;if(result.business_date!==date||!Array.isArray(result.busy))throw Error('INVALID_RESPONSE');availability=result;}catch(err){if(version!==availabilityVersion)return;availabilityError=message(err);}render();}
async function refreshMine(){if(!api||!user)return;const version=epoch;try{const [native,orders]=await Promise.all([api.mine(),api.payment('mine')]);if(version!==epoch)return;if(!Array.isArray(native))throw Error('INVALID_RESPONSE');paymentOrders=safeBookingOrders(orders);const checkedOrders=paymentOrders;noteCheckout(events => checkedOrders.forEach(events.gaming));mine=native.map(h=>({...h,fpx:paymentOrders.find(p=>p.booking_id===h.id)}));}catch(err){if(version!==epoch)return;mine=null;paymentOrders=null;handleAuthFailure(err);flash(message(err));}render();}

function review(){noteCheckout(events => events.start('gaming','booking_start'));walletPanel?.dispose();walletPanel=null;focusBack=document.activeElement;const price=rate();dialog.innerHTML=`<button class="close" id="close" aria-label="${t('关闭','Close')}">×</button><p class="eyebrow">REVIEW YOUR SESSION</p><h2 id="confirm-title">${t('核对你的游戏时间','Review your session')}</h2><div id="confirm-detail"><strong>${name(state.station)}</strong><p>${dateLabel(state.date)} · ${state.start===null?'—':time(state.start)+'–'+time(state.start+playMinutes())} · ${state.people}/4</p><p>${price===null?'—':money(price)}</p></div><div id="review-content">${!user?`<h3>${t('登录以继续预约','Sign in to continue booking')}</h3><p class="dialog-note">${t('登录后会自动回到这笔预约。首次来店的顾客可以使用 Google 或注册会员。','Sign in to return to this booking automatically. New here? Continue with Google or register.')}</p><a class="login-link" href="index.html?mode=login&amp;from=booking" id="login-link">${t('前往 GG 登录 →','Sign in to GG →')}</a>`:!canOpen()?`<div class="payment-placeholder"><span>${t('线上预约与付款','Online booking & payment')}</span><b>${t('尚未开放','Not open')}</b></div><p class="dialog-note">${t('会员身份已核对。服务仍关闭，不会创建暂留或扣款。','Your member identity is verified. Booking remains closed; no hold or charge is created.')}</p>`:state.start===null||selectedBusy()||price===null?`<p class="dialog-note">${t('机位状态未确认或已占用，请关闭后刷新选择。','This slot is unavailable or its status is unknown. Close and refresh your selection.')}</p>`:`<p class="dialog-note">${campaign()?promoNote():bookingCheckoutCopy(catalog,lang,'review')}</p><form id="booking-contact-form">
          <label for="gg-payment-method">${t('付款方式','Payment method')}</label><select id="gg-payment-method" name="method"><option value="fpx">FPX</option><option value="member">GG Member</option></select><section class="gg-member-panel" id="gg-member-checkout" hidden></section><label id="gg-member-funds-label" hidden>${t('使用会员余额','Pay with member balance')}<select id="gg-member-funds"><option value="balance">${t('储值余额','Stored balance')}</option></select></label>
          <label for="booking-phone">${t('联系电话','Contact phone number')}</label>
          <input id="booking-phone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="32" required placeholder="012-345 6789" aria-describedby="booking-phone-note">
          <p class="dialog-note" id="booking-phone-note">${t('供 GG 员工在需要时就这笔预约联系你。','GG staff may use this number to contact you about this booking.')} <a href="privacy.html#booking-contact" target="_blank" rel="noopener">${t('隐私说明','Privacy notice')}</a></p>
          <button class="primary" id="create-hold" type="submit">${t('前往 FPX 付款 →','Continue to FPX payment →')}</button>
        </form>`}</div><p id="dialog-status" role="status"></p>`;document.getElementById('close').onclick=()=>{if(mutating)return;walletPanel?.dispose();walletPanel=null;dialog.close();focusBack?.focus();};document.getElementById('login-link')?.addEventListener('click',rememberBooking);document.getElementById('booking-contact-form')?.addEventListener('submit',event=>{event.preventDefault();if(document.getElementById('gg-payment-method')?.value==='member'){void payMember(event.currentTarget.elements.phone.value);return;}state.payment='fpx';void createHold(event.currentTarget.elements.phone.value);});dialog.showModal();initMemberCheckout();}
async function createHold(phone){if(mutating||selectedBusy())return;mutating=true;const version=epoch;document.getElementById('create-hold').disabled=true;try{
 noteCheckout(events => events.start('gaming','checkout_start'));
 const p=safeBookingOrder(await api.payment('create',{station:state.type,date:state.date,startMinute:state.start,minutes:state.minutes,people:state.people,phone,request_id:requestId()}));
 if(version!==epoch)return;if(!['payment_success_only','payment_checkout_hold_5m_v1'].includes(p.allocation_policy))throw Error('BOOKING_NOT_OPEN');if(mayContinuePayment(p)){noteCheckout(events => events.redirect('gaming',p.id));location.assign(p.bill_url);return;}
 if(p.booking_confirmed){noteCheckout(events => events.gaming(p));clearRequest();dialog.close();flash(t('FPX付款成功，预约已确认。','FPX payment succeeded. Booking confirmed.'));}
 else if(p.paid)document.getElementById('dialog-status').textContent=t('款项已收到，但未能分配机位。请勿重复付款，GG会核对退款。','Payment received, but no station was allocated. Do not pay again. GG will review the refund.');
 else if(p.state==='cancelled'){clearRequest();document.getElementById('dialog-status').textContent=t('原未付款订单已关闭，可以重新选择。','The previous unpaid order is closed. You can choose again.');}
 else document.getElementById('dialog-status').textContent=paymentStatus(p,lang)+' · '+paymentHint(p,lang);
 await refreshMine();
}catch(err){if(version!==epoch)return;if(!handleAuthFailure(err))document.getElementById('dialog-status').textContent=message(err);await refreshAvailability();}finally{mutating=false;const b=document.getElementById('create-hold');if(b)b.disabled=selectedBusy();render();}}

function cancel(id){
 if(mutating)return;focusBack=document.activeElement;
 dialog.innerHTML='<button class="close" id="close" aria-label="'+t('关闭','Close')+'">×</button><h2 id="confirm-title">'+t('取消这个预约？','Cancel this booking?')+'</h2><p class="dialog-note">'+t('取消后会释放机位，不会收取费用。','Cancelling releases the station. No fee will be charged.')+'</p><p class="booking-reference">'+esc(id)+'</p><button class="primary" id="confirm-cancel">'+t('确认取消预约','Confirm cancellation')+'</button><p id="dialog-status" role="status"></p>';
 document.getElementById('close').onclick=()=>{if(!mutating)dialog.close();};document.getElementById('confirm-cancel').onclick=()=>performCancel(id);dialog.showModal();
}
async function performCancel(id){if(mutating)return;mutating=true;const version=epoch;const b=document.getElementById('confirm-cancel');b.disabled=true;
 try{await api.cancelUnpaidHold(id);if(version!==epoch)return;clearRequest();document.getElementById('dialog-status').textContent=t('预约已取消，机位已释放。','Booking cancelled. Station released.');b.remove();await Promise.all([refreshMine(),refreshAvailability()]);}
 catch(err){if(version!==epoch)return;if(!handleAuthFailure(err))document.getElementById('dialog-status').textContent=message(err);await refreshMine();}
 finally{mutating=false;if(b.isConnected)b.disabled=false;render();}}
dialog.addEventListener('cancel',ev=>{if(mutating)ev.preventDefault();});
dialog.addEventListener('close',()=>{walletPanel?.dispose();walletPanel=null;dialog.replaceChildren();});
async function boot(){const version=++epoch;loading=true;render();try{client??=await connect({manualCallback:true});api=createBookingApi(client);const {data,error}=await client.auth.getUser();if(version!==epoch)return;if(!error&&data.user){await rpc('gg_session');user=data.user;}else user=null;catalog=await api.catalog();if(version!==epoch)return;if(!Array.isArray(catalog?.stations)||!Array.isArray(catalog?.rates)||catalog.timezone!=='Asia/Kuala_Lumpur')throw Error('INVALID_RESPONSE');serviceError='';loading=false;render();await Promise.all([refreshAvailability(),user?refreshMine():Promise.resolve()]);}catch(err){if(version!==epoch)return;serviceError=message(err);loading=false;catalog=null;availability=null;mine=null;render();}}
try {
  const saved=JSON.parse(sessionStorage.getItem('gg-booking-selection'));
  if(saved&&saved.date>=businessToday()&&saved.date<=addDays(businessToday(),60)&&consoleTypes.includes(saved.type)&&[60,120,180].includes(saved.minutes)&&Number.isInteger(saved.people)&&saved.people>=1&&saved.people<=4&&[1,2,3].some(n=>saved.station===saved.type+'-'+n)){
    const {type,date,start,minutes,station,people}=saved;
    restoredSelection={type,date,start,minutes,station,people};
    Object.assign(state,restoredSelection);
    sessionStorage.removeItem('gg-booking-selection');
  }
  sessionStorage.removeItem('gg-booking-return');
} catch {}
await boot();
const paymentReturn=new URLSearchParams(location.search).get('payment');
if(user&&/^[0-9a-f-]{36}$/i.test(paymentReturn||'')){await fpxUpdate('refresh',paymentReturn);document.getElementById('my-bookings')?.scrollIntoView();}
if(resumeBooking&&user&&restoredSelection&&Object.keys(restoredSelection).every(key=>restoredSelection[key]===state[key]))review();
client?.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'&&session?.user?.id&&user?.id&&session.user.id!==user.id){++epoch;walletPanel?.dispose();walletPanel=null;user=null;mine=[];paymentOrders=[];clearRequest();if(dialog.open)dialog.close();dialog.replaceChildren();render();setTimeout(()=>void boot(),0);return;}if(event==='SIGNED_OUT'){walletPanel?.dispose();walletPanel=null;++epoch;user=null;mine=[];paymentOrders=[];clearRequest();if(dialog.open)dialog.close();dialog.replaceChildren();render();}});
window.addEventListener('pagehide',()=>{clearInterval(paymentClock);walletPanel?.dispose();walletPanel=null;++epoch;user=null;mine=[];paymentOrders=[];if(dialog.open)dialog.close();app.replaceChildren();});window.addEventListener('pageshow',ev=>{if(ev.persisted){paymentClock=setInterval(updatePaymentClocks,1000);boot();}});





function initMemberCheckout(){
 const method=document.getElementById('gg-payment-method');if(!method)return;const panel=document.getElementById('gg-member-checkout'),funds=document.getElementById('gg-member-funds-label'),button=document.getElementById('create-hold'),phone=document.getElementById('booking-phone'),fundsSelect=document.getElementById('gg-member-funds');let financialLocked=false;
 function mount(){walletPanel?.dispose();walletPanel=null;if(method.value!=='member')return;walletPanel=mountMemberBooking(panel,{client,t,context:bookingMemberContext(state,fundsSelect.value),
  onBusyChange:busy=>{mutating=busy;method.disabled=busy||financialLocked;fundsSelect.disabled=busy||financialLocked;},onFinancialLock:locked=>{financialLocked=locked;method.disabled=mutating||locked;fundsSelect.disabled=mutating||locked;},
  onUseFpx:()=>{if(financialLocked||mutating)return;method.value='fpx';method.onchange();},onSettled:()=>{dialog.close();walletPanel?.dispose();walletPanel=null;void Promise.all([refreshMine(),refreshAvailability()]);flash(t('会员付款成功，预约已确认。','Member payment succeeded. Booking confirmed.'));}});}
 method.onchange=()=>{const selected=method.value==='member';panel.hidden=!selected;funds.hidden=true;button.hidden=selected;button.disabled=selected;phone.required=!selected;phone.hidden=selected;document.querySelector('label[for="booking-phone"]').hidden=selected;document.getElementById('booking-phone-note').hidden=selected;if(selected)mount();else{walletPanel?.dispose();walletPanel=null;mutating=false;}};fundsSelect.onchange=mount;try{if(hasFinancialRecovery(sessionStorage,user?.id))method.value='member';}catch{}method.onchange();
}
async function payMember(){document.getElementById('dialog-status').textContent=t('请完成本笔预约的手机TAC验证，再核对会员与金额并确认付款。','Complete this booking’s phone TAC, review the paying member and amount, then confirm payment.');}


const availabilityPoll=setInterval(()=>{if(!document.hidden&&!mutating&&!dialog.open)void refreshAvailability();},15000);window.addEventListener('pagehide',()=>clearInterval(availabilityPoll));
