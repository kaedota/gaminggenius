export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export function showNotice(text, action, label) {
  let notice = document.getElementById('gg-app-notice');
  if (!notice) {notice=document.createElement('aside');notice.id='gg-app-notice';notice.className='gg-app-notice';notice.setAttribute('role','status');document.body.append(notice);}
  notice.replaceChildren(document.createTextNode(text));notice.hidden=false;
  if(action){const button=document.createElement('button');button.textContent=label;button.onclick=action;notice.append(button);}
  return notice;
}
if(typeof window!=='undefined'){
  let updateWaiting=null;
  let userRequestedUpdate=false;
  const offline=()=>{if(!navigator.onLine)showNotice('Offline · 网络已断开。交易状态未确认，请勿重复付款。');else if(updateWaiting)offerUpdate();else document.getElementById('gg-app-notice')?.setAttribute('hidden','');};
  function offerUpdate(){if(!navigator.onLine)return;showNotice('A new GG version is ready. Finish any payment or upload before updating. / 新版已就绪，请完成付款或上传后再更新。',()=>{if(confirm('Have you finished all payments and uploads? / 已完成所有付款及上传？')){userRequestedUpdate=true;updateWaiting.postMessage({type:'GG_ACTIVATE_UPDATE'});}},'Update / 更新');}
  window.addEventListener('offline',offline);window.addEventListener('online',offline);offline();
  if('serviceWorker'in navigator&&window.isSecureContext){
    let reloading=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{if(userRequestedUpdate&&!reloading){reloading=true;location.reload();}});
    navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).then(reg=>{
      function waiting(){if(reg.waiting){updateWaiting=reg.waiting;offerUpdate();}}
      waiting();reg.addEventListener('updatefound',()=>reg.installing?.addEventListener('statechange',waiting));
      document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&navigator.onLine)reg.update().catch(()=>{});});
      setInterval(()=>{if(navigator.onLine)reg.update().catch(()=>{});},60*60*1000);
    }).catch(()=>{ /* Website remains fully usable if PWA installation fails. */ });
  }
}
