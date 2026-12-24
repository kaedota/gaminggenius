// Read-only QX activity inside the chat panel. No chat writes, account
// identity, persistent storage or notifications inferred from a score/start.
const clock = new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Kuala_Lumpur',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
});
const safe = s => typeof s === 'string' && s.trim() && s.length <= 160 &&
  !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(s);
const validId = id => typeof id === 'string' && /^[\w-]{1,200}$/.test(id) && !/qx_(test|live|app)_/i.test(id);
const list = value => Array.isArray(value) ? value : [];
const activeMs = 30000, historyMs = 120000;

function called(c,place) {
  if (c?.state !== 'called' || !safe(place) || !Array.isArray(c.sides) || c.sides.length !== 2 ||
      !c.sides.every(p=>safe(p?.name)) || (c.matchId != null && !validId(c.matchId))) return null;
  const names = c.sides.map(p=>p.name.trim());
  // Snapshot-only feeds can omit IDs. This fallback only groups identical
  // display rows and is never used for a player binding or personal alert.
  const key = JSON.stringify([place,c.matchId || names]);
  return {key,place,names};
}

export function attachCallNotices(chat,{now=Date.now,later=setTimeout,cancel=clearTimeout}={}) {
  const strip = document.createElement('div');
  strip.className='qxc-feed';
  strip.hidden=true;
  strip.dataset.noTranslate='';
  strip.setAttribute('role','region');
  const log = chat.querySelector('#messages, .log');
  if (log) log.before(strip);
  else chat.prepend(strip);
  const seen = new Map();
  let eventKey, timer, previous='';
  function paint() {
    if (timer !== undefined) cancel(timer);
    timer=undefined;
    const time=now();
    const rows=[];
    let next=Infinity;
    for (const [key,record] of seen) {
      const age=time-record.at;
      if (age>=historyMs) {
        // Remember a still-present but expired call so polling an unchanged
        // queue cannot announce it again. Drop the tombstone upon release.
        if (!record.active) seen.delete(key);
        continue;
      }
      const active=record.active && age<activeMs;
      rows.push({...record,active});
      next=Math.min(next,(active ? activeMs : historyMs)-age);
    }
    if (Number.isFinite(next)) timer=later(paint,Math.max(1,next));
    rows.sort((a,b)=>Number(b.active)-Number(a.active) || b.at-a.at);
    const visible=rows.filter((r,i)=>r.active || i<3);
    const zh=document.documentElement.lang.startsWith('zh');
    const version=JSON.stringify([zh,visible]);
    if (version===previous) return;
    previous=version;
    strip.hidden=!visible.length;
    strip.setAttribute('aria-label',zh?'QueueX 叫号记录':'QueueX call notices');
    const fragment=visible.map(r=>{
      const line=document.createElement('div');
      line.className='qxc-call';
      line.dataset.state=r.active?'called':'past';
      const title=document.createElement('b');
      const place=/^\d+$/.test(r.place)?(zh?r.place+' 号台':'Stadium '+r.place):r.place;
      const label=zh?(r.active?'QX 叫号':'叫号记录'):(r.active?'QX call':'Past call');
      title.textContent=label+' · '+place;
      const at=document.createElement('time');
      at.dateTime=new Date(r.at).toISOString();
      // The queue does not say when a call happened. Label the observation.
      const source=r.signed?'':zh?'看到于 ':'Seen ';
      at.textContent=source+clock.format(r.at)+' MYT';
      const players=document.createElement('span');
      players.textContent=r.names.join('  vs  ');
      line.append(title,at,players);
      return line;
    });
    strip.replaceChildren(...fragment);
  }
  return model=>{
    const event=model?.event;
    const visible=event && validId(event.id) && typeof model.test==='boolean' &&
      (!event.visibility || event.visibility==='public') &&
      (event.status==='live' || (event.status==='upcoming' && list(model.notices).length));
    const key=visible ? event.id+'/'+model.test : null;
    if (key!==eventKey) {seen.clear();eventKey=key;}
    if (!visible) return paint();
    const time=now();
    for (const record of seen.values()) record.active=false;
    // Signed calls may have already transitioned to playing or finished by
    // this frame. Show them in history without requesting a player to report.
    if (event.status==='live') for (const c of list(model.history)) {
      const item=called(c,c?.stadium);
      if (!item || !Number.isSafeInteger(c.at) || c.at<=time-historyMs || c.at>time+5000) continue;
      const prior=seen.get(item.key);
      if (!prior?.signed || prior.at<c.at) seen.set(item.key,{...item,at:c.at,signed:true,active:false});
    }
    const seats=event.status==='live'?list(model.floor?.stadiums):list(model.notices);
    for (const seat of seats) {
      const item=called(seat,seat?.name);
      if (!item) continue;
      const prior=seen.get(item.key);
      if (prior) prior.active=true;
      else seen.set(item.key,{...item,at:time,signed:false,active:true});
    }
    paint();
  };
}
