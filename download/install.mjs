import {installed} from '../mobile/pwa.mjs';
import {platform,isEmbedded,installMode} from './install-model.mjs';
const copy={
 zh:{title:'把 GG 放进口袋',intro:'预约游戏、查看排名、会员充值。一个入口，随时打开。',free:'免费安装','same-account':'沿用 GG 账号',small:'无需下载大型安装包','install-label':'INSTALL GAMING GENIUS',scan:'用手机相机扫描，打开安装页面。',continue:'继续浏览官网 →',booking:'预约游戏','booking-description':'安排你的 PS5、Switch 或赛车体验。',ranking:'查看比赛与排名','ranking-description':'活动资讯与 GG 排行榜，随手查看。',membership:'会员服务','membership-description':'使用现有会员服务，余额和记录来自同一系统。',privacy:'隐私说明',network:'会员、预约和付款服务需要网络连接。',iosTitle:'安装到 iPhone / iPad',androidTitle:'安装到 Android',desktopTitle:'手机扫码安装',iosDescription:'添加后，从手机桌面的 GG 图标直接打开。',androidDescription:'安装后，从手机桌面的 GG 图标直接打开。',desktopDescription:'用 iPhone 或 Android 手机打开安装页面。',install:'安装 Gaming Genius',instructions:'查看安装步骤',installed:'GG 已安装，可从主屏幕图标打开，无需重复安装。',embedded:'请在 Safari（iPhone）或 Chrome（Android）打开本页，再进行安装。',iosSteps:['使用 Safari 打开这个安装页面。','点击分享按钮，再选「添加到主屏幕」。','若有「作为网页 App 打开」选项，请保持开启，再点击「添加」。'],androidSteps:['使用 Chrome 打开这个安装页面。','打开右上角 ⋮ 菜单，选择「安装应用」或「添加到主屏幕」。','按系统提示确认，然后从手机桌面的 GG 图标打开。'],accepted:'请按照系统安装提示继续，完成后从桌面打开 GG。',dismissed:'已关闭安装提示，也可以使用下方步骤安装。',failed:'安装提示暂时无法打开，请使用下方浏览器步骤。',test:'此测试域名尚未正式上线，请在手机打开当前测试链接。'},
 en:{title:'GG, one tap away',intro:'Bookings, rankings and membership. Your Gaming Genius services in one place.',free:'Free to install','same-account':'Your existing GG account',small:'No large download','install-label':'INSTALL GAMING GENIUS',scan:'Scan with your phone camera to open the installation page.',continue:'Continue to the website →',booking:'Book your game','booking-description':'Plan your PS5, Switch or racing session.',ranking:'Events & rankings','ranking-description':'Keep up with GG events and the leaderboard.',membership:'Member services','membership-description':'Use the same membership services, balances and records.',privacy:'Privacy',network:'Membership, booking and payment services require an internet connection.',iosTitle:'Install on iPhone / iPad',androidTitle:'Install on Android',desktopTitle:'Scan to install',iosDescription:'Add GG to your Home Screen, then open it from its icon.',androidDescription:'Install GG, then open it from its icon on your phone.',desktopDescription:'Open the installation page on your iPhone or Android phone.',install:'Install Gaming Genius',instructions:'Show installation steps',installed:'GG is installed. Open it from your Home Screen; no need to install again.',embedded:'Open this page in Safari (iPhone) or Chrome (Android) before installing.',iosSteps:['Open this installation page in Safari.','Tap Share, then choose Add to Home Screen.','Keep Open as Web App enabled if shown, then tap Add.'],androidSteps:['Open this installation page in Chrome.','Open the ⋮ menu and select Install app or Add to Home screen.','Confirm the system prompt, then open GG from your phone’s Home Screen.'],accepted:'Follow the system installation prompt, then open GG from your Home Screen.',dismissed:'Installation prompt closed. You can also follow the steps below.',failed:'The install prompt could not open. Follow the browser steps below.',test:'This is a preview domain. Open the current test link on your phone.'}
};
let language='zh';try{language=localStorage.getItem('gg-language')==='en'?'en':'zh';}catch{}
const device=platform(navigator),embedded=isEmbedded(navigator.userAgent);
let promptEvent=null,stepsOpen=false,notice='',justInstalled=false;
const byId=id=>document.getElementById(id);
function render(){
 const c=copy[language];document.documentElement.lang=language==='zh'?'zh-Hans':'en';
 document.title=language==='zh'?'安装 Gaming Genius · Install GG':'Install Gaming Genius · GG';
 for(const e of document.querySelectorAll('[data-copy]'))e.textContent=c[e.dataset.copy]||'';
 byId('lang-zh').setAttribute('aria-pressed',String(language==='zh'));byId('lang-en').setAttribute('aria-pressed',String(language==='en'));
 const mode=installMode({device,standalone:installed()||justInstalled,promptAvailable:!!promptEvent,embedded});
 byId('device-title').textContent=c[device==='ios'?'iosTitle':device==='android'?'androidTitle':'desktopTitle'];
 byId('device-description').textContent=c[device==='ios'?'iosDescription':device==='android'?'androidDescription':'desktopDescription'];
 byId('install').textContent=c.install;byId('instructions').textContent=c.instructions;
 byId('install').hidden=mode!=='prompt';byId('instructions').hidden=!['instructions','embedded'].includes(mode);
 byId('installed').hidden=mode!=='installed';byId('installed').textContent=c.installed;
 byId('embedded-note').hidden=mode!=='embedded';byId('embedded-note').textContent=c.embedded;
 byId('desktop').hidden=mode!=='qr';
 byId('steps').hidden=!stepsOpen||mode==='installed'||mode==='qr';
 byId('step-list').replaceChildren(...c[device==='ios'?'iosSteps':'androidSteps'].map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));
 byId('install-status').textContent=notice?c[notice]:'';
 const production=location.hostname==='gaminggenius.my'||location.hostname==='www.gaminggenius.my';
 if(mode==='qr')byId('install-qr').src=production?'./install-qr.svg':'./preview-qr.svg';
 if(mode==='qr'&&!production){byId('install-qr').src='./preview-qr.svg';byId('install-qr').onerror=()=>{byId('install-qr').hidden=true;};byId('desktop').querySelector('[data-copy=scan]').textContent=c.test;byId('desktop').querySelector('.address').textContent=location.origin+'/download/';}
}
function changeLanguage(value){language=value;try{localStorage.setItem('gg-language',value);}catch{}render();}
byId('lang-zh').onclick=()=>changeLanguage('zh');byId('lang-en').onclick=()=>changeLanguage('en');
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;render();});
window.addEventListener('appinstalled',()=>{promptEvent=null;justInstalled=true;render();});
byId('instructions').onclick=()=>{stepsOpen=!stepsOpen;render();if(stepsOpen)byId('steps').scrollIntoView({block:'nearest',behavior:'smooth'});};
byId('install').onclick=async()=>{
 if(!promptEvent)return;const event=promptEvent;promptEvent=null;byId('install').disabled=true;
 try{await event.prompt();const result=await event.userChoice;notice=result.outcome==='accepted'?'accepted':'dismissed';stepsOpen=result.outcome!=='accepted';}
 catch{notice='failed';stepsOpen=true;}
 finally{byId('install').disabled=false;render();}
};
render();
