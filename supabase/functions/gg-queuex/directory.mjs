// No exposure of the provider key or acceptance of client-selected host/event URLs.
import {sharedCache} from './shared-cache.mjs';
import {autoRooms} from './auto-rooms.mjs';
import {createRoomBoard} from './room-board.mjs';
import {publicEvent} from './board.mjs';

const slug='gaminggenius', ttl=60000;
const invalid=()=>{throw Error('QUEUEX_UNAVAILABLE');};
const hidden=()=>{throw Error('PUBLIC_EVENT_REQUIRED');};
const secret=/qx_(live|test|app)_/i;
const sortTime=e=>Date.parse(e.start)||0;

// Ignore everything except the display fields of an explicitly public event.
// Allowlisting here also protects the Postgres cache and room creation.
function card(raw) {
  if (raw.visibility!=='public'||raw.test||raw.is_test||raw.isTest||
      (raw.mode!=null && raw.mode!=='live')||
      !['live','upcoming','completed'].includes(raw.status)) return null;
  const event=publicEvent(raw,raw.id);
  if (!event || !event.name.trim() || event.name.length>200 ||
      secret.test(event.name) || /[\x00-\x1f\x7f]/.test(event.name)) return null;
  const {url,...item}=event;
  item.name=item.name.trim();
  item.start=item.start ? new Date(item.start).toISOString() : null;
  return item;
}

export function createAutoQueueX({repo,key,hostSlug,now=Date.now,request=fetch,
  rooms=autoRooms(repo,slug),cache=sharedCache,makeBoard=createRoomBoard}) {
  if (hostSlug!==slug || !/^qx_live_[\w-]+$/.test(key)) invalid();
  const shared=cache(repo,'directory:live:'+slug);
  const readers=new Map();
  let current, pending;

  async function load() {
    const signal=AbortSignal.timeout(5500);
    let delay=ttl;
    async function get(path) {
      const res=await request('https://api.queuex.co/v1/'+path,{
        method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},
        signal,redirect:'error'
      });
      if (!res.ok) {
        const wait=Number(res.headers.get('Retry-After'));
        if (res.status===429 && Number.isSafeInteger(wait) && wait>0)
          delay=Math.max(delay,Math.min(86400,wait)*1000);
        invalid();
      }
      return res.json();
    }
    try {
      const {data:host}=await get('host');
      if (host?.slug!==slug || host.mode!=='live') invalid();
      const found=[],seen=new Set(),cursors=new Set();
      let cursor=null;
      do {
        // A failed or partial page must never withdraw existing chat rooms.
        if (cursors.size>=8) invalid();
        const page=await get('events?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
        if (!Array.isArray(page?.data) || page.data.length>100) invalid();
        for (const e of page.data) {
          if (typeof e?.id!=='string'||!/^evt_[\w-]{1,196}$/.test(e.id)||
              secret.test(e.id)||seen.has(e.id)) invalid();
          seen.add(e.id);
          const item=card(e);
          if (item) found.push(item);
        }
        cursor=page.next_cursor;
        if (cursor!==null) {
          if (typeof cursor!=='string'||!cursor||cursor.length>1024||cursors.has(cursor)) invalid();
          cursors.add(cursor);
        }
      } while (cursor);
      const live=found.filter(e=>e.status==='live');
      const upcoming=found.filter(e=>e.status==='upcoming').sort((a,b)=>sortTime(a)-sortTime(b));
      const recent=found.filter(e=>e.status==='completed').sort((a,b)=>sortTime(b)-sortTime(a)).slice(0,4);
      const events=await rooms.sync([...live,...upcoming,...recent]);
      return {status:200,until:now()+ttl,body:{events},checkpoint:null};
    } catch {
      // Share the retry window across workers. Do not cache upstream error text.
      return {status:503,until:now()+delay,body:{error:'QUEUEX_UNAVAILABLE'},checkpoint:null};
    }
  }

  async function snapshot() {
    if (!current || current.until<=now()) {
      pending ??= shared(load).then(result=>{
        current=result;
        const active=new Set(result.body?.events?.map(e=>e.roomId));
        for (const id of readers.keys()) if (!active.has(id)) readers.delete(id);
        return result;
      }).catch(invalid).finally(()=>{pending=null;});
      await pending;
    }
    if (current.status!==200 || current.until<=now() || !Array.isArray(current.body?.events)) invalid();
    return current;
  }
  async function list() {
    const result=await snapshot();
    return {events:result.body.events,hostUrl:'https://queuex.co/host/'+slug,
      refreshAfterMs:Math.max(1000,Math.min(ttl,result.until-now()))};
  }
  async function resolve(room) {
    if (!room?.queuex?.auto || room.queuex.mode!=='live' || room.archived!==false) hidden();
    const result=await snapshot();
    const event=result.body.events.find(e=>e.roomId===room.id && e.id===room.queuex.eventId);
    if (!event) hidden();
    return {event,until:result.until};
  }
  async function read(room) {
    const {event}=await resolve(room);
    const {roomId,id:eventId}=event;
    if (!readers.has(roomId)) {
      readers.set(roomId,makeBoard({key,roomId,eventId,now,request,
        shared:cache(repo,'auto:live:'+roomId+':'+eventId)}));
    }
    return readers.get(roomId)(room);
  }
  return {list,resolve,read};
}
