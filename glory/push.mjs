import {registerGloryWorker} from './pwa.mjs';

const deviceKey='gg-glory-push-device';
function deviceId(){let value=localStorage.getItem(deviceKey);if(!/^[0-9a-f-]{36}$/i.test(value||'')){value=crypto.randomUUID();localStorage.setItem(deviceKey,value);}return value;}
function applicationKey(value){const padded=value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4);return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));}
async function activeWorker(){const registration=await registerGloryWorker();if(!registration)throw Error('此浏览器不支持通知。');if(!registration.active)await new Promise((resolve,reject)=>{const worker=registration.installing||registration.waiting;if(!worker){reject(Error('通知服务尚未就绪，请稍后重试。'));return;}const timer=setTimeout(()=>reject(Error('通知服务准备超时，请稍后重试。')),15000);const changed=()=>{if(worker.state==='activated'){clearTimeout(timer);resolve();}else if(worker.state==='redundant'){clearTimeout(timer);reject(Error('通知服务更新未完成，请刷新后重试。'));}};worker.addEventListener('statechange',changed);changed();});return registration;}

// Permission is requested only by the explicit button click below. Neither page
// loads nor account restoration may open the system permission prompt.
export function matchPush({api,getToken,button,status}){
 let identity=null,config=null,pending=false,serial=0,updatedAt=0;
 const supported=isSecureContext&&'serviceWorker'in navigator&&'PushManager'in window&&'Notification'in window;
 function draw(){
  button.hidden=!getToken();button.disabled=pending||!supported||!config?.enabled;
  button.textContent=pending?'正在设置通知…':config?.subscribed?'关闭比赛叫号通知':'开启比赛叫号通知';
  if(!getToken()){status.textContent='';return;}
  status.textContent=!supported?'此设备暂不支持网页通知；iPhone 请从主屏幕打开 Glory Go。':!config?'正在读取通知状态…':config.reason==='SERVER_PUSH_NOT_CONFIGURED'?'手机通知尚未启用，页面内金色叫号提示仍可使用。':config.reason==='PLAYER_BINDING_REQUIRED'?'工作人员绑定你的参赛 Slot 后，可开启手机叫号通知。':config.subscribed?'已开启本场手机叫号通知。':'';
 }
 async function update(data){
  const next=getToken()+'|'+JSON.stringify([data?.viewer?.accountId,data?.viewer?.playerId,data?.viewer?.entryIds,data?.myEntryIds,data?.viewer?.role]);
  if(identity===next&&Date.now()-updatedAt<30000)return;identity=next;updatedAt=Date.now();config=null;draw();const stamp=++serial;
  if(!getToken())return;
  try{const result=await api('push_config',{deviceId:deviceId()});if(stamp!==serial)return;config=result;draw();}catch{if(stamp===serial){status.textContent='暂时无法读取通知设置，请刷新后重试。';button.disabled=true;}}
 }
 async function stopAll(){
  serial++;identity=null;config=null;
  if(supported){try{const registration=await navigator.serviceWorker.getRegistration('/glory/');const subscription=await registration?.pushManager.getSubscription();await subscription?.unsubscribe();}catch{}}
  if(getToken())try{await api('push_unsubscribe',{deviceId:deviceId(),allRooms:true});}catch{}
  draw();
 }
 button.addEventListener('click',async()=>{
  if(pending||!getToken()||!config?.enabled||!supported)return;
  pending=true;draw();
  try{
   // A PushSubscription belongs to the origin, not one tournament. Removing
   // this room must leave notifications for any other subscribed room intact.
   if(config.subscribed){await api('push_unsubscribe',{deviceId:deviceId()});config={...config,subscribed:false};}
   else{
    // Call synchronously from the user gesture, before registration/network waits.
    const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('通知尚未获准；可在浏览器设置中允许，或继续查看页面内叫号。');
    const registration=await activeWorker();let subscription=await registration.pushManager.getSubscription();if(!subscription)subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationKey(config.publicKey)});
    const result=await api('push_subscribe',{deviceId:deviceId(),subscription:subscription.toJSON()});if(!result.subscribed)throw Error('通知未确认保存，请重试。');config={...config,subscribed:true};
   }
   pending=false;draw();
  }catch(error){pending=false;draw();status.textContent=error.message==='GG_BATTLE_REQUEST_UNCERTAIN'?'通知保存结果待确认，请刷新核对后再操作。':error.message;}
 });
 draw();return{update,stopAll};
}
