import nodemailer from 'npm:nodemailer@6.10.1';
function createCampEmail({rpc,authorize,hash,send,signRead,validateChild,authenticateParent}){
 const call=async(action,p={})=>{const v=await rpc('gg_camp_email',{p_action:action,p});if(v.error)throw Error(v.error);return v;};
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
 const checkId=id=>{if(!uuid.test(id||''))throw Error('INVALID_INPUT');return id;};
 const proof=(id,token)=>{checkId(id);if(!/^[a-f0-9]{64}$/.test(token||'')||hash('camp-email-link|'+id)!==token)throw Error('EMAIL_LINK_EXPIRED');};
 async function drain(){let sent=0;for(let i=0;i<4;i++){const {mail:m}=await call('claim');if(!m)break;let ok=false;
  try{const link='https://gaminggenius.my/weekend-camp.html#camp-mail='+m.id+'.'+hash('camp-email-link|'+m.id);
   const time=new Intl.DateTimeFormat('en-MY',{timeZone:'Asia/Kuala_Lumpur',hour:'numeric',minute:'2-digit',hour12:true}).format(new Date(m.occurred_at));
   const title=m.kind==='verify'?'确认周末营家长邮箱 / Confirm your Weekend Camp email':m.kind==='checkin'?'孩子已签到 / Your child has checked in':'孩子已签退 / Your child has checked out';
   const text=(m.kind==='verify'?'请确认这是你登记的家长邮箱，以接收签到和签退通知。\nConfirm your registered parent email to receive attendance notifications.':(m.kind==='checkin'?'孩子已于 ':'孩子已于 ')+time+(m.kind==='checkin'?' 签到。\nYour child checked in at ':' 签退。\nYour child checked out at ')+time+'.')+'\n\n'+link+'\n\n点击链接直接查看孩子本周的状态与照片，请勿转发。\nOpen the link to view your child’s status and photos this week. Do not forward.\n\n若不是你的报名，请忽略并联系GG。\nIf you did not register, ignore this email and contact GG.';
   await send({to:m.email,subject:'Gaming Genius · '+title,text,messageId:'<camp-'+m.id+'@gaminggenius.my>'});ok=true;sent++;
  }catch{}await call('finish',{id:m.id,lease:m.lease,sent:ok});
 }return{sent};}
 async function handle(action,input,req){
  const only=keys=>{if(Object.keys(input).some(k=>!['action',...keys].includes(k)))throw Error('INVALID_INPUT');};
  const email=value=>{if(typeof value!=='string'||value.length>254||! /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(value.trim()))throw Error('INVALID_EMAIL');return value.trim().toLowerCase();};
  const portal=async(action,p)=>{const r=await rpc('gg_camp_email_portal',{p_action:action,p});if(r.error)throw Error(r.error);return r;};
  if(action==='camp_account_children'){
   only([]);const user=await authenticateParent(req.authorization);if(!user?.email||!user.verified)throw Error('AUTH_REQUIRED');
   const r=await rpc('gg_camp_account_children',{p_email:user.email.trim().toLowerCase()});if(r.error)throw Error(r.error);
   for(const c of r.children)for(const key of ['checkin_photo','checkout_photo'])if(c[key]){const a=c[key];c[key]={id:a.id,mime:a.mime,url:await signRead(a.path,300)};}
   return r;
  }
  if(action==='camp_email_save_child'){
   only(['child','email','consent']);const actor=await authorize(req.authorization);if(!actor?.staff||!actor?.mfa)throw Error('STAFF_MFA_REQUIRED');
   if(input.consent!==true)throw Error('CONSENT_REQUIRED');const child=validateChild(input.child);
   return portal('save',{child,email:email(input.email),actor:actor.id});
  }
  if(action==='camp_email_confirm'||action==='camp_email_view'){
   only(['id','token']);proof(input.id,input.token);const r=await call(action==='camp_email_confirm'?'confirm':'view',{id:input.id});
   for(const key of ['checkin_photo','checkout_photo'])if(r.child?.[key]){const a=r.child[key];r.child[key]={id:a.id,mime:a.mime,url:await signRead(a.path,300)};}return r;
  }
  if(action==='camp_email_worker'){only([]);const auth=await call('worker_auth',{token:req.mailToken||''});if(!auth.ok)throw Error('AUTH_REQUIRED');return drain();}
  if(action==='camp_email_setup'||action==='camp_email_staff'||action==='camp_email_retry'){
   only(action==='camp_email_setup'?['child_id','email','consent']:action==='camp_email_staff'?['event_id']:[]);
   const actor=await authorize(req.authorization);if(!actor?.staff||!actor?.mfa)throw Error('STAFF_MFA_REQUIRED');
   if(action==='camp_email_setup'){
    if(input.consent!==true)throw Error('CONSENT_REQUIRED');checkId(input.child_id);
    if(typeof input.email!=='string'||input.email.length>254||! /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/i.test(input.email.trim()))throw Error('INVALID_EMAIL');
    return call('setup',{child_id:input.child_id,email:input.email,actor:actor.id});
   }
   if(action==='camp_email_staff')return call('staff_status',{event_id:checkId(input.event_id)});
   return drain();
  }
  throw Error('INVALID_ACTION');
 }
 return{handle,drain};
}

// @ts-nocheck
import {createHmac,randomUUID,randomInt}from'node:crypto';
const CAMP_PUBLIC_ACTIONS=new Set(['list_events','event_album','start_parent','verify_parent','parent_status']);
const CAMP_STAFF_ACTIONS=new Set(['staff_events','staff_children','save_event','save_child','attendance','correct_attendance','upload_url','register_asset','set_public','cleanup']);
const CAMP_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CAMP_TOKEN=/^[a-f0-9]{64}$/;
const campFail=code=>{throw Error(code);};
const campOnly=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>keys.includes(key));
function campPhone(value){if(typeof value!=='string'||value.length>32||!/^\+?[\d ().-]+$/.test(value))campFail('INVALID_PHONE');let p=value.replace(/[ ().-]/g,'');if(p.startsWith('0'))p='+60'+p.slice(1);else if(p.startsWith('60'))p='+'+p;if(!/^\+601\d{8,9}$/.test(p))campFail('INVALID_PHONE');return p;}
function campText(value,min=1,max=80){if(typeof value!=='string')campFail('INVALID_INPUT');const v=value.normalize('NFC').trim().replace(/\s+/g,' ');if(Array.from(v).length<min||Array.from(v).length>max||/[\u0000-\u001f\u007f-\u009f<>]/.test(v))campFail('INVALID_INPUT');return v;}
function campEvent(value){
 if(!campOnly(value,['id','title','date','start_time','duration_minutes','capacity','status','published','description'])||!CAMP_UUID.test(value.id||'')||!['upcoming','active','completed'].includes(value.status)||typeof value.published!=='boolean'||!Number.isInteger(value.capacity)||value.capacity<1||value.capacity>12||value.duration_minutes!==180)campFail('INVALID_INPUT');
 const date=value.date||null,start=value.start_time||null;
 if(date){const d=new Date(date+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date)campFail('INVALID_INPUT');if(d.getUTCDay()!==0)campFail('EVENT_MUST_BE_SUNDAY');}
 if(start&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start))campFail('INVALID_INPUT');
 return{...(value.id?{id:value.id}:{}),title:campText(value.title,1,100),date,start_time:start,duration_minutes:180,capacity:value.capacity,status:value.status,published:value.published,description:campText(value.description||'',0,2000)};
}
function campChild(value){if(!campOnly(value,['id','event_id','name','age','parent_phone','pickup_name'])||!CAMP_UUID.test(value.id||'')||!CAMP_UUID.test(value.event_id||'')||!Number.isInteger(value.age)||value.age<7||value.age>12)campFail('INVALID_INPUT');return{id:value.id,event_id:value.event_id,name:campText(value.name),age:value.age,parent_phone:campPhone(value.parent_phone),pickup_name:campText(value.pickup_name)};}
function campUpload(value){const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'};if(!CAMP_UUID.test(value.event_id||'')||!['checkin','checkout','activity'].includes(value.kind)||!Object.hasOwn(extensions,value.mime)||!Number.isInteger(value.bytes)||value.bytes<1||value.bytes>(value.mime.startsWith('image/')?10485760:52428800)||value.kind!=='activity'&&(!CAMP_UUID.test(value.child_id||'')||!value.mime.startsWith('image/'))||value.kind==='activity'&&value.child_id)campFail('INVALID_UPLOAD');return extensions[value.mime];}
function campMagic(bytes,mime){const b=new Uint8Array(bytes);if(mime==='image/jpeg')return b[0]===255&&b[1]===216&&b[2]===255;if(mime==='image/png')return[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x);if(mime==='image/webp')return String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';if(mime==='video/mp4')return String.fromCharCode(...b.slice(4,8))==='ftyp';if(mime==='video/webm')return[26,69,223,163].every((x,i)=>b[i]===x);return false;}

function createCampService({rpc,authorizeStaff,sms,hash,signRead,signUpload,inspectUpload,deleteObjects,newId,newCode}){
 const call=async(action,p={})=>{const value=await rpc('gg_camp_service',{p_action:action,p});if(value?.error)campFail(value.error);return value;};
 const id=value=>{if(!CAMP_UUID.test(value||''))campFail('INVALID_INPUT');return value;};
 const grant=input=>{id(input.session_id);if(!CAMP_TOKEN.test(input.token||''))campFail('AUTH_REQUIRED');return{session_id:input.session_id,token_hash:hash('token|'+input.token)};};
 async function asset(x,publicView=false){if(!x)return null;return{id:x.id,mime:x.mime,kind:x.kind,...(!publicView?{public:x.public}:{}),...(x.created_at?{created_at:x.created_at}:{}),url:await signRead(x.path,300)};}
 async function childPhotos(value){return{...value,checkin_photo:await asset(value.checkin_photo),checkout_photo:await asset(value.checkout_photo)};}
 async function handle(action,input={},request={}){
  if(!CAMP_PUBLIC_ACTIONS.has(action)&&!CAMP_STAFF_ACTIONS.has(action))campFail('INVALID_ACTION');
  const only=keys=>{if(!campOnly(input,['action',...keys]))campFail('INVALID_INPUT');};
  if(action==='list_events'){only([]);return call(action);}
  if(action==='event_album'){only(['event_id']);const value=await call(action,{event_id:id(input.event_id)});return{event:value.event,media:await Promise.all(value.media.map(x=>asset(x,true)))};}
  if(action==='start_parent'){
   only(['phone','session_id','token','consent']);if(input.consent!==true)campFail('CONSENT_REQUIRED');const proof=grant(input),phone=campPhone(input.phone),code=newCode();if(!/^\d{6}$/.test(code))campFail('SERVICE_UNAVAILABLE');
   const value=await call(action,{...proof,phone,code_hash:hash('code|'+input.session_id+'|'+code),ip_hash:hash('ip|'+String(request.ip||'unknown').slice(0,100))});
   if(value.send){let accepted=false;try{accepted=(await sms.send({phone,purpose:'link',referenceId:input.session_id,message:'RM0.00 Gaming Genius : Your Weekend Camp parent access TAC is '+code+'. Valid 5 minutes. Do not share this code.'})).accepted===true;}catch{}await call('parent_delivery',{session_id:input.session_id,accepted});}
   // Always identical success shape, whether phone exists or SMS submission failed.
   return{session_id:value.session_id,expires_at:value.expires_at,retry_after:60};
  }
  if(action==='verify_parent'||action==='parent_status'){
   only(['session_id','token',...(action==='verify_parent'?['code']:[])]);const proof=grant(input);
   if(action==='verify_parent'&&!/^\d{6}$/.test(input.code||''))campFail('TAC_INVALID');
   const value=await call(action,{...proof,...(action==='verify_parent'?{code_hash:hash('code|'+input.session_id+'|'+input.code)}:{})});
   return{verified:true,expires_at:value.expires_at,children:await Promise.all(value.children.map(childPhotos))};
  }
  const actor=await authorizeStaff(request.authorization);if(!actor||!CAMP_UUID.test(actor.id||'')||actor.staff!==true||actor.mfa!==true)campFail('STAFF_MFA_REQUIRED');
  const p={actor:actor.id};
  if(action==='staff_events'){only([]);return call(action,p);}
  if(action==='staff_children'){only(['event_id']);const value=await call(action,{...p,event_id:id(input.event_id)});return{children:await Promise.all(value.children.map(childPhotos)),media:await Promise.all(value.media.map(x=>asset(x)))};}
  if(action==='save_event'){only(['event']);return call(action,{...p,event:campEvent(input.event)});}
  if(action==='save_child'){only(['child']);return call(action,{...p,child:campChild(input.child)});}
  if(action==='attendance'){
   only(['event_id','child_id','kind','request_id','pickup_confirmed','pickup_name']);if(!['checkin','checkout'].includes(input.kind))campFail('INVALID_INPUT');
   if(input.kind==='checkout'&&(input.pickup_confirmed!==true||!input.pickup_name))campFail('PICKUP_CONFIRMATION_REQUIRED');
   return call(action,{...p,event_id:id(input.event_id),child_id:id(input.child_id),kind:input.kind,request_id:id(input.request_id),...(input.kind==='checkout'?{pickup_confirmed:true,pickup_name:campText(input.pickup_name)}:{})});
  }
  if(action==='correct_attendance'){
   only(['event_id','child_id','kind','reason','expected_checkin_at','expected_checkout_at','request_id']);if(!['undo_checkin','undo_checkout'].includes(input.kind))campFail('INVALID_INPUT');
   for(const key of['expected_checkin_at','expected_checkout_at'])if(input[key]!==null&&(typeof input[key]!=='string'||!Number.isFinite(Date.parse(input[key]))))campFail('INVALID_INPUT');
   const reason=campText(input.reason,1,500);
   return call(action,{...p,event_id:id(input.event_id),child_id:id(input.child_id),kind:input.kind,reason,expected_checkin_at:input.expected_checkin_at,expected_checkout_at:input.expected_checkout_at,request_id:id(input.request_id)});
  }
  if(action==='upload_url'){
   only(['event_id','child_id','kind','mime','bytes']);const extension=campUpload(input),uploadId=newId(),path=input.event_id+'/'+uploadId+'.'+extension;
   await call('reserve_upload',{...p,id:uploadId,path,event_id:input.event_id,child_id:input.child_id||null,kind:input.kind,mime:input.mime,bytes:input.bytes});
   const signed=await signUpload(path);return{upload_id:uploadId,path,...signed};
  }
  if(action==='register_asset'){
   only(['upload_id']);const u=await call('get_upload',{...p,upload_id:id(input.upload_id)});
   const actual=await inspectUpload(u.path);
   if(actual.bytes!==u.bytes||actual.mime!==u.mime||!campMagic(actual.head,u.mime)){try{await deleteObjects([u.path]);}catch{}campFail('UPLOAD_CONTENT_MISMATCH');}
   const value=await call(action,{...p,upload_id:u.id});return{asset:await asset(value.asset)};
  }
  if(action==='set_public'){
   only(['asset_id','public','consent_confirmed']);if(typeof input.public!=='boolean'||input.public&&input.consent_confirmed!==true)campFail('PUBLIC_CONSENT_REQUIRED');const value=await call(action,{...p,asset_id:id(input.asset_id),public:input.public,consent_confirmed:input.consent_confirmed===true});return{asset:await asset(value.asset)};
  }
  if(action==='cleanup'){
   only([]);const expired=await call('cleanup_candidates',p);for(const item of expired.assets){await deleteObjects([item.path]);await call('cleanup_done',{...p,asset_id:item.id});}return{deleted:expired.assets.length};
  }
 }
 return{handle};
}

function createOneWaySender({endpoint='https://gateway.onewaysms.com.my/api.aspx',allowedHost='gateway.onewaysms.com.my',apiUsername,apiPassword,senderId='INFO',paymentTACPermitted=false,fetchImpl=fetch,report=()=>{}}) {
  const url=new URL(endpoint);
  if(url.protocol!=='https:'||!allowedHost||url.hostname!==allowedHost||url.port&&url.port!=='443'||url.username||url.password||url.search||url.hash)throw Error('SMS_HTTPS_ENDPOINT_REQUIRED');
  if(!apiUsername||!apiPassword||!senderId)throw Error('SMS_NOT_CONFIGURED');
  const assertPurpose=purpose=>{if(!['link','booking_balance','booking_points'].includes(purpose))throw Error('SMS_PURPOSE_REQUIRED');if(purpose!=='link'&&paymentTACPermitted!==true)throw Error('SMS_PAYMENT_PURPOSE_NOT_APPROVED');};
  return {assertPurpose,async send({phone,message,purpose,referenceId}) {
    assertPurpose(purpose);
    if(!/^\+601\d{8,9}$/.test(phone)||! /^[\x20-\x7e]{1,160}$/.test(message)||!message.startsWith('RM0.00 Gaming Genius : '))throw Error('SMS_INVALID_INPUT');
    const emit=event=>{try{report({...(typeof referenceId==='string'&&/^[a-f0-9-]{36}$/i.test(referenceId)?{challenge_id:referenceId}:{}),...event});}catch{}};
    const requestUrl=new URL(url);requestUrl.search=new URLSearchParams({apiusername:apiUsername,apipassword:apiPassword,senderid:senderId,mobileno:phone.slice(1),message,languagetype:'1'}).toString();
    let r;try{r=await fetchImpl(requestUrl.toString(),{method:'GET',redirect:'error',signal:AbortSignal.timeout(12_000)});}catch(e){
      const name=String(e?.name||''),detail=String(e?.message||'')+' '+String(e?.cause?.code||'');
      const reason=/Timeout|Abort/i.test(name)?'timeout':/certificate|tls|ssl|issuer/i.test(detail)?'tls':/dns|ENOTFOUND|EAI_AGAIN/i.test(detail)?'dns':/ECONN|connect/i.test(detail)?'connect':'network';
      emit({stage:'submit',outcome:'uncertain',reason});throw Error('SMS_RESULT_UNCERTAIN');
    }
    if(!r.ok){emit({stage:'submit',outcome:'uncertain',reason:'http',http_status:r.status});throw Error('SMS_RESULT_UNCERTAIN');}
    let answer;try{answer=(await r.text()).trim();}catch{emit({stage:'submit',outcome:'uncertain',reason:'body_read',http_status:r.status});throw Error('SMS_RESULT_UNCERTAIN');}
    if(/^[1-9]\d{0,30}$/.test(answer)){emit({stage:'submit',outcome:'accepted',http_status:r.status,provider_id_available:true});return {accepted:true,id:answer};}
    if(/^-\d{1,6}$/.test(answer)){emit({stage:'submit',outcome:'rejected',http_status:r.status,provider_error_code:Number(answer)});return {accepted:false};}
    const response_kind=!answer?'empty':answer==='0'?'zero':/^</.test(answer)?'html':/^-?\d+$/.test(answer)?'unrecognized_integer':'non_numeric';
    emit({stage:'submit',outcome:'uncertain',reason:'unexpected_response',http_status:r.status,response_kind});throw Error('SMS_RESULT_UNCERTAIN');
  }};
}


const BASE=Deno.env.get('SUPABASE_URL'),SERVICE=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),ANON=Deno.env.get('SUPABASE_ANON_KEY'),ORIGIN='https://gaminggenius.my',BUCKET='gg-camp-media';
const headers={apikey:SERVICE,Authorization:'Bearer '+SERVICE,'Content-Type':'application/json'};
const hash=value=>{const key=Deno.env.get('GG_TAC_PEPPER');if(!key||key.length<32)throw Error('SERVICE_UNAVAILABLE');return createHmac('sha256',key).update('gg-camp-v1|'+value).digest('hex');};
async function jsonFetch(path,options={}){const r=await fetch(BASE+path,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('SERVICE_UNAVAILABLE');return r.status===204?null:await r.json();}
const rpc=(name,args)=>jsonFetch('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});
const storagePath=path=>path.split('/').map(encodeURIComponent).join('/');
const absolute=url=>{const u=new URL(url,BASE+'/storage/v1/');if(u.origin!==BASE||!u.pathname.startsWith('/storage/v1/'))throw Error('SERVICE_UNAVAILABLE');return u.href;};
const authorizeCampStaff=async authorization=>{
  if(!/^Bearer \S+$/i.test(authorization||''))throw Error('AUTH_REQUIRED');
  const r=await fetch(BASE+'/auth/v1/user',{headers:{apikey:ANON,Authorization:authorization},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('AUTH_REQUIRED');const user=await r.json();if(!user.id)throw Error('AUTH_REQUIRED');
  const staffResponse=await fetch(BASE+'/rest/v1/rpc/gg_pospal_staff_access',{method:'POST',headers:{apikey:ANON,Authorization:authorization,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(10000)});if(!staffResponse.ok)throw Error('STAFF_MFA_REQUIRED');const staff=await staffResponse.json();
  if(staff!==true)throw Error('STAFF_MFA_REQUIRED');return{id:user.id,staff:true,mfa:true};
 };
let sender;
const service=createCampService({rpc,hash,newId:randomUUID,newCode:()=>String(randomInt(0,1000000)).padStart(6,'0'),
 authorizeStaff:authorizeCampStaff,
 sms:{send:payload=>{if(!sender)sender=createOneWaySender({apiUsername:Deno.env.get('GG_SMS_API_USERNAME'),apiPassword:Deno.env.get('GG_SMS_API_PASSWORD'),senderId:Deno.env.get('GG_SMS_SENDER_ID')||'INFO'});return sender.send(payload);}},
 signRead:async(path,expiresIn)=>{const r=await jsonFetch('/storage/v1/object/sign/'+BUCKET+'/'+storagePath(path),{method:'POST',body:JSON.stringify({expiresIn})});return absolute('/storage/v1'+r.signedURL);},
 signUpload:async path=>{const r=await jsonFetch('/storage/v1/object/upload/sign/'+BUCKET+'/'+storagePath(path),{method:'POST',body:'{}'});return{token:r.token,upload_url:absolute('/storage/v1'+r.url)};},
 inspectUpload:async path=>{
  const i=path.lastIndexOf('/'),prefix=path.slice(0,i),name=path.slice(i+1),rows=await jsonFetch('/storage/v1/object/list/'+BUCKET,{method:'POST',body:JSON.stringify({prefix,search:name,limit:2,offset:0})}),object=rows.find(x=>x.name===name);if(!object?.metadata)throw Error('UPLOAD_NOT_FOUND');
  const r=await fetch(BASE+'/storage/v1/object/authenticated/'+BUCKET+'/'+storagePath(path),{headers:{...headers,Range:'bytes=0-63'},signal:AbortSignal.timeout(10000)});if(!r.ok||!r.body)throw Error('UPLOAD_NOT_FOUND');
  const reader=r.body.getReader(),chunks=[];let length=0;try{while(length<64){const v=await reader.read();if(v.done)break;chunks.push(v.value.slice(0,64-length));length+=chunks.at(-1).length;}}finally{await reader.cancel();}
  const head=new Uint8Array(length);let at=0;for(const b of chunks){head.set(b,at);at+=b.length;}
  return{bytes:Number(object.metadata.size),mime:String(object.metadata.mimetype),head};
 },
 deleteObjects:paths=>jsonFetch('/storage/v1/object/'+BUCKET,{method:'DELETE',body:JSON.stringify({prefixes:paths})})
});

const campEmail=createCampEmail({rpc,hash,authorize:authorizeCampStaff,validateChild:campChild,
 authenticateParent:async authorization=>{if(!/^Bearer \S+$/i.test(authorization||''))throw Error('AUTH_REQUIRED');const r=await fetch(BASE+'/auth/v1/user',{headers:{apikey:ANON,Authorization:authorization},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('AUTH_REQUIRED');const u=await r.json();if(!u.id||!u.email||!u.email_confirmed_at||u.is_anonymous)throw Error('AUTH_REQUIRED');return{email:u.email,verified:true};},
 signRead:async(path,expiresIn)=>{const r=await jsonFetch('/storage/v1/object/sign/'+BUCKET+'/'+storagePath(path),{method:'POST',body:JSON.stringify({expiresIn})});return absolute('/storage/v1'+r.signedURL);},
 send:async message=>{const pass=(Deno.env.get('GG_BOOKING_SMTP_PASSWORD')||'').replace(/\s/g,'');if(!pass)throw Error('MAIL_NOT_CONFIGURED');const transport=nodemailer.createTransport({host:'smtp.gmail.com',port:465,secure:true,auth:{user:'gaminggeniusmy@gmail.com',pass},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false});try{const r=await transport.sendMail({...message,from:{name:'Gaming Genius',address:'gaminggeniusmy@gmail.com'},replyTo:'gaminggeniusmy@gmail.com'});if(!r.accepted?.some(x=>String(x).toLowerCase()===message.to.toLowerCase()))throw Error('MAIL_REJECTED');}finally{transport.close();}}
});

const known=new Set(['INVALID_EMAIL','EMAIL_LINK_EXPIRED','EMAIL_CONFIRM_REQUIRED','INVALID_ACTION','INVALID_INPUT','INVALID_PHONE','CONSENT_REQUIRED','AUTH_REQUIRED','STAFF_MFA_REQUIRED','TAC_INVALID','TAC_LOCKED','TAC_EXPIRED','RATE_LIMITED','EVENT_NOT_FOUND','EVENT_MUST_BE_SUNDAY','CHILD_NOT_FOUND','CHILD_EVENT_MISMATCH','CAMP_FULL','CAPACITY_BELOW_ROSTER','REQUEST_REUSED','EVENT_NOT_ACTIVE','CHECKIN_REQUIRED','PICKUP_CONFIRMATION_REQUIRED','INVALID_UPLOAD','UPLOAD_EXPIRED','UPLOAD_NOT_FOUND','UPLOAD_CONTENT_MISMATCH','ATTENDANCE_REQUIRED','ASSET_NOT_FOUND','PUBLIC_CONSENT_REQUIRED','CORRECTION_REASON_REQUIRED','CHILD_STATE_CHANGED','UNDO_CHECKOUT_FIRST']);
Deno.serve(async req=>{
 const cors={'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin','Cache-Control':'no-store','Content-Type':'application/json'};
 const reply=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:cors});
 if(req.headers.get('origin')&&req.headers.get('origin')!==ORIGIN)return reply({error:'ORIGIN_DENIED'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});if(req.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);
 try{const body=await req.text();if(body.length>16000)return reply({error:'INVALID_INPUT'},400);const input=JSON.parse(body||'{}');
  if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.action!=='string')return reply({error:'INVALID_INPUT'},400);
  if(['start_parent','verify_parent','parent_status','camp_email_login'].includes(input.action))return reply({error:'INVALID_ACTION'},400);const context={authorization:req.headers.get('authorization')||'',mailToken:req.headers.get('x-gg-camp-mail-token')||'',ip:(req.headers.get('cf-connecting-ip')||req.headers.get('x-forwarded-for')||'unknown').split(',')[0].trim()};const result=await((input.action.startsWith('camp_email_')||input.action==='camp_account_children')?campEmail.handle(input.action,input,context):service.handle(input.action,input,context));return reply(result);
 }catch(e){const code=known.has(e?.message)?e.message:'SERVICE_UNAVAILABLE';return reply({error:code},code==='AUTH_REQUIRED'?401:code==='STAFF_MFA_REQUIRED'?403:code==='SERVICE_UNAVAILABLE'?503:400);}
});
