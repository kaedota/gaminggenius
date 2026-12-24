import {mergeQueueEvent} from './webhook.mjs';

// A scored release carries only the two public labels and the confirmed score.
// A transfer or an unscored close carries no result.
function finalSides(a,b) {
  if (![a,b].every(p => Number.isSafeInteger(p?.score) && p.score >= 0 && typeof p.name === 'string')) return [];
  return [a,b].map(({name,score}) => ({
    name:/@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/i.test(name) ? 'GG Player' : name,
    score
  }));
}

// Produce an announcement and temporary visual updates for the GG room. Never score a match.
export function projectDelivery(previous, event) {
  const {snapshot,notify} = mergeQueueEvent(previous,event);
  const result = {snapshot,changes:[],message:null};
  if (snapshot === previous) return result;
  const {matchId,stadium,player1:a,player2:b,type,createdAt} = event;
  const at = Date.parse(createdAt);
  const change = (place,state,sides=[]) => result.changes.push({matchId,stadium:place,state,sides,at});
  if (!matchId) {
    if (['completed','cancelled'].includes(snapshot.status)) change(null,snapshot.status);
    return result;
  }
  const old = previous?.matches?.[matchId]?.stadium;
  // The queue can still show this match after the journal has moved on.
  // Releases are scoped to a match ID and never evict a newer occupant.
  const done = type === 'match.completed';
  if (snapshot.status === 'live') {
    if (old && old !== stadium && (done || previous.stadiums?.[old]?.matchId === matchId))
      change(old,'open',done && !stadium ? finalSides(a,b) : []);
    if (stadium && done) change(stadium,'open',finalSides(a,b));
    else if (stadium && snapshot.stadiums?.[stadium]?.matchId === matchId) {
      change(stadium,type === 'match.started' ? 'playing' : 'called',[a,b]);
    }
  }
  if (!notify) return result;
  const place = stadium && (/^\d+$/.test(stadium) ? 'Stadium ' + stadium : stadium);
  const players = a.name + ' vs ' + b.name;
  if (type === 'match.called') result.message = '请到 ' + place + ' · ' + players;
  if (type === 'match.started') result.message = '开战 · ' + place + ' · ' + players;
  if (type === 'match.completed') {
    const scores = Number.isInteger(a.score) && Number.isInteger(b.score);
    const line = scores ? a.name + '  ' + a.score + ' – ' + b.score + '  ' + b.name : players;
    result.message = '完赛 · ' + (place ? place + ' · ' : '') + line;
  }
  return result;
}

// Lock first, then read the predecessor and write the new state, GG change feed,
// chat record and receipt together. The webhook is acknowledged only after commit.
export async function saveEvent(repo, event) {
  const {roomId,mode,eventId,id} = event;
  return repo.transaction(async tx => {
    const one = async (sql,params) => (await tx.query(sql,params)).rows[0];
    const room = await one('SELECT config FROM br_rooms WHERE id=$1 FOR UPDATE',[roomId]);
    const cfg = room?.config;
    if (cfg?.chatOnly !== true || cfg.previewOnly !== (mode==='test')) throw Error('ROOM_MISMATCH');
    if (!cfg.enabled || cfg.archived) return;
    const rec = await one('SELECT state FROM glory_events WHERE id=$1 FOR UPDATE',[roomId]);
    const state = rec?.state;
    if (state?.engine !== 'queuex-chat' || state.queuex?.eventId !== eventId ||
        state.queuex?.mode !== mode || state.id !== roomId) throw Error('EVENT_MISMATCH');
    const receipt = 'queuex:' + mode + ':' + eventId + ':' + id;
    if (await one('SELECT message_id FROM br_system_events WHERE room_id=$1 AND event_id=$2',[roomId,receipt])) return;
    const prev = state.queuexJournal || {};
    const {snapshot,changes,message} = projectDelivery(prev,event);
    if (snapshot === prev) return;
    // Persist just enough ordering information to reject late or replayed calls.
    if (event.matchId && snapshot.matches[event.matchId]) {
      const m = snapshot.matches[event.matchId];
      snapshot.matches[event.matchId] = {id:m.id,type:m.type,createdAt:m.createdAt,stadium:m.stadium,
        winnerId:m.winnerId,player1:{score:m.player1?.score},player2:{score:m.player2?.score}};
    }
    state.queuexJournal = snapshot;
    if (['completed','cancelled'].includes(snapshot.status)) state.status='ended';
    state.revision = (state.revision||0)+1;
    const recent = (cfg.queuexChanges || []).filter(c =>
      c.at > Date.now()-120000 || c.state==='completed' || c.state==='cancelled');
    cfg.queuexChanges = [...recent,...changes].slice(-80);
    await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(state),roomId]);
    await tx.query('UPDATE br_rooms SET config=$1, revision=revision+1 WHERE id=$2',[JSON.stringify(cfg),roomId]);
    if (!message) return;
    const record = {kind:'system',text:message,displayName:'GG SYSTEM',badges:[mode==='test'?'QX TEST':'QX'],
      createdAt:event.createdAt,systemKey:receipt,obsApproved:false};
    const row = await one('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[roomId,JSON.stringify(record)]);
    await tx.query('INSERT INTO br_system_events(room_id,event_id,message_id) VALUES($1,$2,$3)',[roomId,receipt,row.id]);
  });
}
