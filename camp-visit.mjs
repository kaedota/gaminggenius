// This module handles public camp information only. Never pass account or child data here.
export const campMap = 'https://maps.google.com/maps/place//data=!4m2!3m1!1s0x31cc532c5c163dcb:0x504e5cd18788eb0c';

export function campCapacity(event) {
  const limit=event?.capacity;
  return Number.isInteger(limit) && limit>0 && limit<=12 ? limit : 12;
}

export function campInquiry(lang,when,places) {
  const quantity=Number.isInteger(places) && places>=1 && places<=12 ? places : 1;
  const question=lang==='zh'
    ? '你好，我在 GG 官网看到周末体验营（每位 RM58）。'+(when?'请问 '+when+' 还有 '+quantity+' 个名额吗？':'请问下一场的日期和时间？我想查询 '+quantity+' 个名额。')+'请问如何报名？'
    : 'Hi GG! I found Weekend Camp on the GG website (RM58 per child). '+
      (when?'For '+when+', do you':'When is the next session, and do you')+
      ' have room for '+quantity+(quantity===1?' child':' children')+'? How can I register?';
  return 'https://wa.me/60123515699?text='+encodeURIComponent(question);
}

export function signedMediaURL(value){
  try{
    const url=new URL(value);
    return url.origin==='https://fpogdariltzvqzbhrhnl.supabase.co' &&
      url.pathname.startsWith('/storage/v1/object/sign/') ? url.href : null;
  }catch{return null;}
}

// event_album is the public, consent-filtered endpoint. A signed URL alone is
// not adequate: check-in and check-out images also have signed URLs.
export function activityMedia(album){
  if(!Array.isArray(album?.media))return [];
  return album.media.filter(m=>m?.kind==='activity' && m.public!==false &&
    m.consent_confirmed!==false && signedMediaURL(m.url) &&
    ['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(m.mime));
}

export function publicAlbumEvents(events) {
  return events.filter(e=>e?.id && e.published!==false && ['active','completed'].includes(e.status))
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}

// Older list_events responses omit counts. Check recent public albums only,
// never all past sessions on every visit. Discard temporary URLs after checking.
export async function discoverAlbums(events,call) {
  const visible=[];
  let remaining=3;
  for(const event of publicAlbumEvents(events)){
    if(Number.isInteger(event.public_media_count)){
      if(event.public_media_count>0)visible.push(event);
      continue;
    }
    if(remaining--<=0)continue;
    try{
      const result=await call('event_album',{event_id:event.id});
      if(activityMedia(result).length)visible.push(event);
    }catch{
      // A public album outage must not interrupt the schedule or parent access.
      break;
    }
  }
  return visible;
}
