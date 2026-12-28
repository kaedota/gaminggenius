// Public marketing attribution. Never collect free text, account identifiers or full URLs.
export const stream='G-CYS5Q3VHJT';
const labels=['whatsapp','facebook','instagram','meta','google','tiktok','xiaohongshu',
  'bukit_raja_group','setia_alam_group','klang_parent_group','qr','queuex'];
const sources=new Set([...labels,'direct','referral']);
const services=new Set(['gaming','pass','shop','tournament','camp']);
const sales=new Set(['gaming','pass','shop']);
const funnel=new Set(['checkout_start','booking_start','payment_pending','registration_click','registration_inquiry','service_click','camp_whatsapp_click']);
const srcKey='gg-source-v1', queueKey='gg-conversions-v1', day=86400000;
export function permitted(w) {
  return !!w && w.location.hostname==='gaminggenius.my' && w.navigator.doNotTrack!=='1' &&
    w.navigator.globalPrivacyControl!==true && w['ga-disable-'+stream]!==true;
}
export function resolveSource(search,referrer,previous) {
  const tagged=(new URLSearchParams(search).get('utm_source')||'').toLowerCase();
  if(labels.includes(tagged)) return tagged;
  const prior=sources.has(previous)?previous:'direct';
  let host;
  try {host=new URL(referrer).hostname.toLowerCase();}catch{return prior;}
  const matches=s=>host===s||host.endsWith('.'+s);
  if(['gaminggenius.my','billplz.com','billplz-sandbox.com','supabase.co','accounts.google.com'].some(matches))return prior;
  for(const [domain,name] of [['google.com','google'],['google.com.my','google'],['instagram.com','instagram'],
      ['fb.com','facebook'],['facebook.com','facebook'],['whatsapp.com','whatsapp'],['wa.me','whatsapp'],
      ['tiktok.com','tiktok'],['queuex.co','queuex'],['xiaohongshu.com','xiaohongshu']]){
    if(matches(domain))return name;
  }
  return prior==='direct'?'referral':prior;
}
export function createAttribution(w,now=Date.now) {
  let source='direct', sender, active=false;
  const safe=fn=>{try{return fn()}catch{return undefined}};
  if(permitted(w)) safe(()=>{
    const prior=safe(()=>w.sessionStorage.getItem(srcKey));
    source=resolveSource(w.location.search,w.document.referrer,prior);
    w.sessionStorage.setItem(srcKey,source);
  });
  const read=()=>safe(()=>{
    const saved=JSON.parse(w.localStorage.getItem(queueKey)||'[]');
    if(!Array.isArray(saved))return [];
    return saved.filter(r=>r && Number.isSafeInteger(r.at) && r.at<=now() &&
      now()-r.at<(r.sent?7*day:day)).slice(-120);
  })||[];
  const save=rows=>safe(()=>w.localStorage.setItem(queueKey,JSON.stringify(rows.slice(-120))));
  function send(row) {
    if(!sender || !permitted(w) || !services.has(row.service) || !sources.has(row.source))return false;
    const params={gg_source:row.source,gg_service:row.service};
    if(row.name==='purchase'){
      if(!sales.has(row.service)||!/^gg-[a-f0-9]{32}$/.test(row.key)||
         !Number.isSafeInteger(row.cents)||row.cents<=0)return false;
      const value=row.cents/100;
      Object.assign(params,{currency:'MYR',value,transaction_id:row.key,
        items:[{item_id:row.service,item_name:'GG '+row.service,price:value,quantity:1}]});
    }else if(!funnel.has(row.name))return false;
    return safe(()=>{sender(row.name,params);return true;})===true;
  }
  function flush(){
    if(!sender||!permitted(w))return;
    const rows=read();let dirty=false;
    for(const r of rows)if(!r.sent && send(r)){r.sent=true;dirty=true;}
    if(dirty || safe(()=>w.localStorage.getItem(queueKey)) && !rows.length)save(rows.filter(r=>!r.sent || r.name==='purchase'));
  }
  function connect(callback){
    if(!permitted(w))return;
    sender=callback;
    if(!active){
      active=true;
      w.addEventListener('pageshow',flush);
      w.addEventListener('storage',e=>{if(e.key===queueKey)flush()});
    }
    flush();
  }
  function trackFunnel(service,name){
    if(!permitted(w)||!services.has(service)||!funnel.has(name))return;
    const row={at:now(),name,source,service};
    if(!send(row))save([...read(),row]);
  }
  async function trackPurchase({service,orderId,amount}={}){
    if(!permitted(w)||!sales.has(service)||typeof orderId!=='string'||!orderId.trim()||
        !Number.isFinite(amount)||amount<=0||!Number.isSafeInteger(Math.round(amount*100)))return;
    // The commerce pages do not load third-party tags. Queue only a non-reversible receipt key.
    try {
      const bytes=await w.crypto.subtle.digest('SHA-256',new TextEncoder().encode('gg-v1:'+service+':'+orderId));
      const key='gg-'+Array.from(new Uint8Array(bytes).slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
      const rows=read();
      if(!permitted(w)||rows.some(r=>r.key===key))return;
      const row={at:now(),name:'purchase',key,cents:Math.round(amount*100),service,source};
      row.sent=send(row);
      save([...rows,row]);
    }catch{ /* Payment confirmation must work with restricted storage/analytics. */ }
  }
  return {source,trackFunnel,trackPurchase,connect};
}
const client=createAttribution(globalThis.window);
export const {trackFunnel,trackPurchase,source,connect}=client;

// Attach to an existing public GA4 stream only after the tag is ready.
export function attachConversions(gtag,canonicalPage) {
  connect((name,params)=>gtag('event',name,{...canonicalPage,...params,
    send_to:stream,transport_type:'beacon'}));
}
export function publicMeasurement(path,title) {
  if(!permitted(globalThis.window))return;
  const page={page_location:'https://gaminggenius.my'+path,page_title:title,
    page_referrer:'',gg_source:source};
  const gtag=function(){(window.dataLayer=window.dataLayer||[]).push(arguments)};
  gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});
  gtag('js',new Date());
  gtag('config',stream,{...page,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
  gtag('event','page_view',{...page,send_to:stream});
  const tag=document.createElement('script');tag.async=true;tag.referrerPolicy='no-referrer';
  tag.onload=()=>attachConversions(gtag,page);
  tag.src='https://www.googletagmanager.com/gtag/js?id='+stream;
  document.head.append(tag);
}
