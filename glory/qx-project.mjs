// Do not infer an official call from a start, or a result from the last live score.
// Retain history separately so these records can never trigger a player alert.
function withHistory(model, changes, now) {
  if (!['live','completed'].includes(model.event.status) ||
      (model.event.visibility && model.event.visibility !== 'public')) return model;
  const recent = new Map();
  const safe = s => typeof s === 'string' && s.trim() && s.length <= 160 &&
    !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(s);
  const started = new Set(changes.filter(c=>c.state==='playing'||c.state==='open').map(c=>c.matchId));
  for (const c of [...(model.history || []),...changes]) {
    const {at,state,matchId,stadium,sides} = c;
    const final = state === 'open';
    if (!final && state !== 'called') continue;
    // A lone old call is unsafe to present without a subsequent start or release.
    const ttl = final || started.has(matchId) ? 120000 : 30000;
    if (!Number.isSafeInteger(at) || at <= now-ttl || at > now+5000 ||
        typeof matchId !== 'string' || !/^[\w-]{1,200}$/.test(matchId) || /qx_(test|live|app)_/i.test(matchId) ||
        !safe(stadium) || !Array.isArray(sides) || sides.length !== 2 ||
        !sides.every(p=>safe(p?.name) && (!final || (Number.isSafeInteger(p.score) && p.score >= 0)))) continue;
    const key = state + '/' + matchId;
    if (recent.get(key)?.at >= at) continue;
    recent.set(key,{at,state,matchId,stadium,
      sides:sides.map(({name,score})=>final ? {name,score} : {name})});
  }
  const history = [...recent.values()].sort((a,b)=>b.at-a.at).slice(0,12);
  return history.length || model.history ? {...model,history} : model;
}

// Signed webhook changes cover the short gap before the QueueX queue read catches up.
// A webhook never creates a standings row, a GG result or a QX profile record.
export function withCalls(model, room, now = Date.now()) {
  if (!model?.event || model.event.id !== room.eventId ||
      model.test !== (room.mode === 'test')) return null;
  const changes = Array.isArray(room.changes) ? room.changes.filter(Boolean) : [];
  if (changes.some(c => c.state === 'cancelled')) return {event:null};
  if (changes.some(c => c.state === 'completed')) {
    return withHistory({...model,event:{...model.event,status:'completed'},floor:null,
      awaitingFinal:model.table?.final === false,table:model.table?.final ? model.table : null},changes,now);
  }
  model = withHistory(model,changes,now);
  const starting = model.event.status === 'upcoming';
  if ((!starting && model.event.status !== 'live') || !model.floor) return model;
  const changesNow = changes.filter(c => c.at > now-30000 && c.at <= now+5000)
    .sort((a,b) => a.at-b.at);
  // A missed release can leave an old signed call on screen. Only suppress
  // that exact match if the host's completed-match list confirms its result.
  const recovered = new Set(starting ? [] : (model.results || []).map(c=>c.matchId).filter(Boolean));
  if (!changesNow.length && !recovered.size) return model;
  // Only the signed room notices can precede the live feed. Never use a
  // pre-start pairing from the public queue or imply that standings are live.
  const floor = starting
    ? {stadiums:model.floor.stadiums.filter(s=>s.state==='open')
        .map(s=>({name:s.name,state:'open',sides:[]})),waiting:[],count:null}
    : structuredClone(model.floor);
  const released = new Set(recovered);
  for (const slot of floor.stadiums) {
    if (recovered.has(slot.matchId)) Object.assign(slot,{state:'open',matchId:null,sides:[]});
  }
  // A completion can be timestamped after the next call. Clear stale occupants
  // and their old announcements before placing the remaining calls.
  const pending = new Map();
  for (const c of changesNow) {
    if (recovered.has(c.matchId)) continue;
    const dest = floor.stadiums.find(s => s.name === c.stadium);
    if (!dest || !c.matchId) continue;
    if (c.state === 'open') {
      if (dest.matchId === c.matchId) Object.assign(dest,{state:'open',matchId:null,sides:[]});
      if (pending.get(dest)?.matchId === c.matchId) pending.delete(dest);
      released.add(c.matchId);
      continue;
    }
    if (!['called','playing'].includes(c.state) || c.sides?.length !== 2) continue;
    // At most one active call per stadium, even if a release is late.
    pending.set(dest,c);
  }
  for (const [dest,c] of pending) {
    if (dest.state !== 'open' && dest.matchId !== c.matchId) continue;
    if (dest.state === 'playing') continue;
    if (floor.stadiums.some(s => s !== dest && s.matchId === c.matchId)) continue;
    Object.assign(dest,{state:c.state,matchId:c.matchId,sides:c.sides});
    released.add(c.matchId);
  }
  if (starting) {
    const notices = floor.stadiums.filter(s=>s.state!=='open');
    return notices.length ? {...model,notices} : model;
  }
  const waiting = floor.waiting.filter(item => !released.has(item.matchId));
  if (Number.isInteger(floor.count)) floor.count = Math.max(0,floor.count - (floor.waiting.length-waiting.length));
  floor.waiting = waiting;
  return {...model,floor};
}
