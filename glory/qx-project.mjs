// Signed webhook changes cover the short gap before the QueueX queue read catches up.
// A webhook never creates a standings row, a GG result or a QX profile record.
export function withCalls(model, room, now = Date.now()) {
  if (!model?.event || model.event.id !== room.eventId ||
      model.test !== (room.mode === 'test')) return null;
  const changes = room.changes || [];
  if (changes.some(c => c.state === 'cancelled')) return {event:null};
  if (changes.some(c => c.state === 'completed')) {
    return {...model,event:{...model.event,status:'completed'},floor:null,
      awaitingFinal:model.table?.final === false,table:model.table?.final ? model.table : null};
  }
  const starting = model.event.status === 'upcoming';
  if ((!starting && model.event.status !== 'live') || !model.floor) return model;
  const changesNow = changes.filter(c => c.at > now-30000 && c.at <= now+5000)
    .sort((a,b) => a.at-b.at);
  if (!changesNow.length) return model;
  // Only the signed room notices can precede the live feed. Never use a
  // pre-start pairing from the public queue or imply that standings are live.
  const floor = starting
    ? {stadiums:model.floor.stadiums.filter(s=>s.state==='open')
        .map(s=>({name:s.name,state:'open',sides:[]})),waiting:[],count:null}
    : structuredClone(model.floor);
  const released = new Set();
  // A completion can be timestamped after the next call. Clear stale occupants
  // and their old announcements before placing the remaining calls.
  const pending = new Map();
  for (const c of changesNow) {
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
