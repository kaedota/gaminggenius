// Same-origin embedded GG session only. No new identity or role is created;
// each API request still passes normal server GG verification and permissions.
const REQUEST='gg-battle-session:request',RESULT='gg-battle-session:result',CHANGED='gg-battle-session:changed';
const roomOK=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
const nonceOK=value=>typeof value==='string'&&/^[a-f0-9]{48}$/.test(value);
function freshToken(token,now,decode){
 if(typeof token!=='string'||token.length>12000||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return null;
 try{const encoded=token.split('.')[1].replaceAll('-','+').replaceAll('_','/'),payload=JSON.parse(decode(encoded));return Number.isFinite(payload.exp)&&payload.exp*1000>now()+5000?token:null;}catch{return null;}
}
function eligibleFrame(frame,roomId,origin){
 try{const url=new URL(frame.src,origin);return frame.dataset?.tournament===roomId&&url.origin===origin&&url.pathname==='/battle-room/'&&url.searchParams.get('embed')==='1'&&url.searchParams.get('tournament')===roomId;}catch{return false;}
}
export function hostBattleSession({getToken,getRoomId,windowRef=globalThis.window,documentRef=windowRef.document,now=()=>Date.now(),decode=value=>atob(value)}={}){
 const origin=windowRef.location.origin;let closed=false;const consumed=new WeakMap();
 const frames=()=>[...documentRef.querySelectorAll('iframe[data-tournament]')].filter(frame=>eligibleFrame(frame,getRoomId(),origin));
 const listener=async event=>{
  const data=event.data,roomId=getRoomId();
  if(closed||event.origin!==origin||!roomOK(roomId)||data?.type!==REQUEST||data.roomId!==roomId||!nonceOK(data.nonce))return;
  const frame=frames().find(frame=>frame.contentWindow===event.source);if(!frame)return;
  const previous=consumed.get(event.source);if(previous?.nonce===data.nonce)return;
  consumed.set(event.source,{nonce:data.nonce,at:now()});
  const token=freshToken(await getToken(),now,decode);
  if(closed||getRoomId()!==roomId||!eligibleFrame(frame,roomId,origin))return;
  event.source.postMessage({type:RESULT,roomId,nonce:data.nonce,token},origin);
 };
 windowRef.addEventListener('message',listener);
 return {publish(){if(!closed)for(const frame of frames())frame.contentWindow.postMessage({type:CHANGED,roomId:getRoomId()},origin);},close(){closed=true;windowRef.removeEventListener('message',listener);}};
}
export function receiveBattleSession({roomId,onSession,windowRef=globalThis.window,cryptoRef=windowRef.crypto,now=()=>Date.now(),decode=value=>atob(value),ttlMs=10000}={}){
 const origin=windowRef.location.origin,url=new URL(windowRef.location.href);let closed=false,pending=null,interval=null;
 const enabled=roomOK(roomId)&&url.searchParams.get('embed')==='1'&&url.searchParams.get('tournament')===roomId&&windowRef.parent!==windowRef;
 function request(){
  if(!enabled||closed)return;
  const nonce=Array.from(cryptoRef.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,'0')).join('');pending={nonce,deadline:now()+Math.min(10000,Math.max(1,ttlMs))};
  windowRef.parent.postMessage({type:REQUEST,roomId,nonce},origin);
 }
 function listener(event){
  if(closed||!enabled||event.origin!==origin||event.source!==windowRef.parent||event.data?.roomId!==roomId)return;
  if(event.data.type===CHANGED){pending=null;onSession(null);request();return;}
  if(event.data.type!==RESULT||!pending||now()>pending.deadline||event.data.nonce!==pending.nonce)return;
  pending=null;onSession(freshToken(event.data.token,now,decode));
 }
 windowRef.addEventListener('message',listener);
 if(enabled){request();interval=windowRef.setInterval(request,30000);}
 return {request,close(){closed=true;pending=null;if(interval!==null)windowRef.clearInterval(interval);windowRef.removeEventListener('message',listener);}};
}
