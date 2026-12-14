// Glory Go scope only. No fetch handler, caches, skipWaiting or clients.claim.
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_:-]{1,200}$/.test(value);
function notificationPayload(data){
 if(data?.version!==1||data.type!=='match_call'||!validId(data.eventId)||!validId(data.roomId)||!validId(data.matchId)||!validId(data.stadiumId))return null;
 if(!/^[A-Za-z0-9_-]{1,100}$/.test(data.roomId)||typeof data.stadiumLabel!=='string'||!/^[A-Za-z0-9 -]{1,12}$/.test(data.stadiumLabel))return null;
 if(!Number.isFinite(Date.parse(data.expiresAt))||Date.parse(data.expiresAt)<=Date.now())return null;
 return{title:'Glory Go · 轮到你了',options:{body:'请前往 '+(data.stadiumLabel==='STAGE'?'👑 STAGE STADIUM（舞台）':'Stadium '+data.stadiumLabel)+'。',icon:'/glory/icons/icon-192.png',badge:'/glory/icons/icon-192.png',tag:'glory-call-'+data.roomId+'-'+data.matchId,renotify:true,data:{roomId:data.roomId,matchId:data.matchId,eventId:data.eventId,expiresAt:data.expiresAt}}};
}
async function firstDelivery(id,expiresAt){
 const db=await new Promise((resolve,reject)=>{const request=indexedDB.open('gg-glory-push',1);request.onupgradeneeded=()=>{const store=request.result.createObjectStore('seen',{keyPath:'id'});store.createIndex('expiry','expiry');};request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
 try{return await new Promise((resolve,reject)=>{const tx=db.transaction('seen','readwrite'),store=tx.objectStore('seen');let fresh=false;
  const stale=store.index('expiry').openCursor(IDBKeyRange.upperBound(Date.now()));stale.onsuccess=()=>{const cursor=stale.result;if(cursor){cursor.delete();cursor.continue();}};
  const check=store.get(id);check.onsuccess=()=>{if(!check.result){store.add({id,expiry:Date.parse(expiresAt)});fresh=true;}};
  tx.oncomplete=()=>resolve(fresh);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });}finally{db.close();}
}
self.addEventListener('push',event=>{
 let raw;try{raw=event.data?.json();}catch{return;}
 const payload=notificationPayload(raw);if(!payload)return;
 event.waitUntil((async()=>{if(await firstDelivery(raw.eventId,raw.expiresAt))await self.registration.showNotification(payload.title,payload.options);})());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const data=event.notification.data;
 if(!data||!/^[A-Za-z0-9_-]{1,100}$/.test(data.roomId)||!validId(data.matchId))return;
 // Rebuild a same-origin URL; never open a URL supplied by a push message.
 const target=new URL('/glory/',self.location.origin);target.searchParams.set('room',data.roomId);target.searchParams.set('match',data.matchId);
 event.waitUntil((async()=>{
  const open=await self.clients.matchAll({type:'window',includeUncontrolled:true});
  for(const client of open){const url=new URL(client.url);if(url.origin===self.location.origin&&url.pathname.startsWith('/glory/')){const moved=await client.navigate(target.href);return(moved||client).focus();}}
  return self.clients.openWindow(target.href);
 })());
});
