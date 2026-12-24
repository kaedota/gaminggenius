// QueueX is the only scorekeeper. This adapter never writes to QueueX.
// https://developers.queuex.co/docs/webhooks
const maxBody = 512 * 1024;
const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8',{fatal:true});
const types = new Set(['match.called','match.started','match.completed','event.started',
  'event.completed','event.cancelled','standings.final']);
const token = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,180}$/.test(value);
const name = value => typeof value === 'string' ?
  value.replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu, ' ').trim().slice(0,160) : '';

// Do not trust the Content-Length header to be present or accurate.
async function readBytes(req) {
  if (Number(req.headers.get('content-length')) > maxBody) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const parts = [];
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const raw = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    raw.set(part,offset);
    offset += part.byteLength;
  }
  return raw;
}

function player(p) {
  const display = name(p?.blader_name);
  if (!display) return null;
  return {
    id: token(p.id) ? p.id : null,
    name: display,
    score: Number.isSafeInteger(p.score) && p.score >= 0 ? p.score : null
  };
}

const time = value => typeof value === 'string' && value.includes('T') ? Date.parse(value) : NaN;
const own = (map, k) => map && Object.hasOwn(map,k) ? map[k] : undefined;
const matchOrder = new Map([['match.called',1],['match.started',2],['match.completed',3]]);

// Call after locking this room's snapshot and checking delivery IDs in the same
// transaction as the notification. No in-memory locks or worker-local replay state.
export function mergeQueueEvent(snapshot = {}, e) {
  const skip = {snapshot,notify:false};
  if (!types.has(e.type) || !Number.isFinite(time(e.createdAt)) ||
      snapshot.status === 'cancelled') return skip;
  if (snapshot.status === 'completed') {
    // A final score may arrive just after event.completed or standings.final.
    // Accept one result only for a known, unfinished match at the time of close.
    const prior = own(snapshot.matches,e.matchId);
    const end = time(snapshot.updatedAt), stamp = time(e.createdAt);
    if (e.type !== 'match.completed' || !['match.called','match.started'].includes(prior?.type) ||
        !(stamp >= time(prior.createdAt) && stamp <= end && end-stamp <= 60000) ||
        ![e.player1?.score,e.player2?.score].every(s=>Number.isSafeInteger(s) && s>=0)) return skip;
    return {snapshot:{...snapshot,matches:{...snapshot.matches,[e.matchId]:e}},notify:true};
  }
  const at = e.createdAt;
  const updatedAt = time(snapshot.updatedAt) > time(at) ? snapshot.updatedAt : at;
  let stadiums = snapshot.stadiums ?? {};
  const matches = snapshot.matches ?? {};

  if (!matchOrder.has(e.type)) {
    if (e.type === 'event.started') {
      if (snapshot.status) return skip;
      return {snapshot:{matches,stadiums,status:'live',updatedAt},notify:false};
    }
    // Once closed, delayed deliveries must never re-open the room.
    const status = e.type === 'event.cancelled' ? 'cancelled' : 'completed';
    return {snapshot:{matches,stadiums:{},status,updatedAt},notify:false};
  }

  const {matchId,stadium} = e;
  const last = own(matches,matchId);
  const seat = own(stadiums,stadium);
  const done = e.type === 'match.completed';
  const phase = matchOrder.get(e.type);
  if (!matchId || (!done && !stadium)) return skip;
  if (last) {
    if (last.id === e.id || time(at) < time(last.createdAt) ||
        phase < matchOrder.get(last.type) ||
        (time(at) === time(last.createdAt) && phase === matchOrder.get(last.type))) return skip;
    // A late message for a displaced match cannot reclaim the same stadium.
    if (!done && stadium === last.stadium && seat && seat.matchId !== matchId) return skip;
  }
  if (!done && seat && seat.matchId !== matchId &&
      (time(at) < time(seat.createdAt) || (time(at) === time(seat.createdAt) && seat.active))) return skip;

  // Leave a watermark on the old stadium after a transfer. Never release another match.
  if (last?.stadium && last.stadium !== stadium && own(stadiums,last.stadium)?.matchId === matchId) {
    stadiums = {...stadiums, [last.stadium]:{matchId,createdAt:at,active:false}};
  }
  if (stadium && (!done || !seat || seat.matchId === matchId)) {
    stadiums = {...stadiums, [stadium]:{matchId,createdAt:at,active:!done}};
  }
  // Advance watermarks even for a new delivery ID carrying the same call.
  const notify = !last || last.type !== e.type || last.stadium !== stadium ||
    (done && (last.winnerId !== e.winnerId || last.player1?.score !== e.player1?.score ||
      last.player2?.score !== e.player2?.score));
  return {snapshot:{matches:{...matches,[matchId]:e},stadiums,status:'live',updatedAt},notify};
}

function normalize(body, mode, eventId, roomId, now) {
  if (!body || body.mode !== mode || !token(body.id) || !types.has(body.type)) return null;
  const {data,type,id} = body;
  const event = data?.event ?? (type.startsWith('event.') ? data : null);
  if ((data?.event_id ?? event?.id) !== eventId || (event && event.id !== eventId)) return null;
  if (event?.visibility && event.visibility !== 'public') return null;
  const created = time(body.created_at);
  if (!Number.isFinite(created) || created > now + 300000) return null;
  // A redelivery can carry a fresh signature even when its original call is old.
  if ((type === 'match.called' || type === 'match.started') && now - created >= 60000) return null;
  const out = {id,type,createdAt:new Date(created).toISOString(),mode,eventId,roomId,
    matchId:null,stadium:null,player1:null,player2:null,winnerId:null};
  if (!matchOrder.has(type)) return out;
  const m = data.match;
  if (!token(m?.id) || m.bye === true) return null;
  const stadium = name(m.stadium);
  const player1 = player(m.player1), player2 = player(m.player2);
  if (!player1 || !player2 || (!stadium && type !== 'match.completed')) return null;
  const winnerId = token(m.winner_id) && [player1.id,player2.id].includes(m.winner_id) ? m.winner_id : null;
  return {...out,matchId:m.id,stadium:stadium || null,player1,player2,winnerId};
}

async function verified(raw, header, key, now) {
  const parts = /^t=(\d{1,12}),\s*v1=([a-f0-9]{64})$/.exec(header ?? '');
  if (!parts || Math.abs(now / 1000 - Number(parts[1])) >= 300) return false;
  const prefix = utf8.encode(parts[1] + '.');
  const payload = new Uint8Array(prefix.length + raw.length);
  payload.set(prefix);
  payload.set(raw,prefix.length);
  const signature = Uint8Array.from(parts[2].match(/../g), pair => parseInt(pair,16));
  return crypto.subtle.verify('HMAC',await key,signature,payload);
}

export function createWebhook({secret,mode,eventId,roomId,save,now=Date.now}) {
  // QueueX can verify ownership before the operator selects a tournament.
  // Authenticating the challenge never requires a board read or a database write.
  const deliveryReady = ['test','live'].includes(mode) && token(eventId) && typeof roomId === 'string' &&
    !!roomId.trim() && typeof save === 'function';
  const key = typeof secret === 'string' && !!secret.trim() && crypto.subtle.importKey('raw',utf8.encode(secret),
    {name:'HMAC',hash:'SHA-256'},false,['verify']);
  const reply = (status,body) => new Response(body ? JSON.stringify(body) : null,
    {status,headers:{'Cache-Control':'no-store','Content-Type':'application/json'}});
  return async req => {
    if (req.method !== 'POST') return reply(405);
    if (!key) return reply(503);
    const header = req.headers.get('QueueX-Signature');
    if (!header) return reply(401);
    let body;
    const clock = now();
    try {
      const bytes = await readBytes(req);
      if (!bytes) return reply(413);
      if (!await verified(bytes,header,key,clock)) return reply(401);
      body = JSON.parse(decode.decode(bytes));
    } catch {
      return reply(400);
    }
    if (body?.type === 'webhook.verify') {
      return typeof body.challenge === 'string' && body.challenge && body.challenge.length <= 1024
        ? reply(200,{challenge:body.challenge}) : reply(400);
    }
    // Let QueueX retry real deliveries until their destination is configured.
    if (!deliveryReady) return reply(503);
    const event = normalize(body,mode,eventId,roomId,clock);
    if (!event) return reply(204);
    try {
      await save(event);
      return reply(204);
    } catch {
      // No partial acknowledgement or leaked database details. Allow provider retry.
      return reply(503);
    }
  };
}
