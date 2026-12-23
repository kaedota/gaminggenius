import {Buffer} from 'node:buffer';
import {timingSafeEqual} from 'node:crypto';
import {buildRoom} from '../gg-glory/core/queuex-room.mjs';
import {fetchRoster} from './players.mjs';

const playerStates = new Set(['registered','checked_in','withdrawn','waitlisted']);
const signature = entries => JSON.stringify(entries.map(e=>[e.id,e.name,e.slot])
  .sort(([a],[b])=>a < b ? -1 : a > b ? 1 : 0));

// Same lock order as the webhook and the GG room service. Never hold a
// database transaction open while waiting for QueueX to send a page.
async function readRoom(tx, {roomId,eventId,mode}, lock = false) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const read = async sql => (await tx.query(sql + suffix,[roomId])).rows[0];
  const cfg = (await read('SELECT config FROM br_rooms WHERE id=$1'))?.config;
  if (cfg?.enabled !== true || cfg.archived || cfg.chatOnly !== true || cfg.previewOnly !== (mode === 'test'))
    throw Error('ROOM_MISMATCH');
  const state = (await read('SELECT state FROM glory_events WHERE id=$1'))?.state;
  if (state?.engine !== 'queuex-chat' || state.stage !== 'queuex' || state.status !== 'live' ||
      state.id !== roomId || state.queuex?.eventId !== eventId || state.queuex.mode !== mode ||
      !Array.isArray(state.entries)) throw Error('EVENT_MISMATCH');
  return state;
}

// Only remove GG notification links for entries that left this room.
// Never delete GG profiles, change results or bind someone by display name.
async function unbind(tx, roomId, ids) {
  if (!ids.length) return;
  await tx.query(`WITH removed AS (
    DELETE FROM br_entry_bindings WHERE room_id=$1
      AND entry_id IN (SELECT jsonb_array_elements_text($2::jsonb))
    RETURNING entry_id,account_id,player_id,assigned_by,assigned_at
  )
  INSERT INTO br_player_binding_audit(room_id,actor_id,action,entry_ids,before_bindings,after_binding)
    SELECT $1,'queuex-sync','unbind',jsonb_agg(entry_id),jsonb_agg(to_jsonb(removed)),NULL
    FROM removed HAVING count(*) > 0`,[roomId,JSON.stringify(ids)]);
}

export async function syncRoster({repo,key,eventId,roomId,request=fetch}) {
  const mode = key.startsWith('qx_test_') ? 'test' : 'live';
  const target = {roomId,eventId,mode};
  const version = await repo.transaction(async tx=>(await readRoom(tx,target)).queuexRosterVersion ?? 0);
  const {event,players} = await fetchRoster({key,eventId,request,forRoom:true});
  const seen = new Set();
  for (const player of players) {
    if (!playerStates.has(player?.status) || typeof player.id !== 'string' ||
        !/^ply_[\w-]+$/.test(player.id) || seen.has(player.id)) throw Error('INVALID_ROSTER');
    seen.add(player.id);
  }
  const {entries} = buildRoom({...target,title:event.name,players}).state;
  const active = new Set(entries.map(e=>e.id));
  if (JSON.stringify(entries).includes(key)) throw Error('UNSAFE_ENTRY');
  return repo.transaction(async tx=>{
    const state = await readRoom(tx,target,true);
    if ((state.queuexRosterVersion ?? 0) !== version) throw Error('STALE_SYNC');
    // If QX omits a former entry entirely, require a corroborating active
    // entry count before dropping it. Explicit withdrawals need no inference.
    if (state.entries.some(e=>!seen.has(e.id)) && event.players_count !== entries.length)
      throw Error('INCOMPLETE_ROSTER');
    const changed = signature(state.entries) !== signature(entries);
    if (changed) {
      await unbind(tx,roomId,state.entries.filter(e=>!active.has(e.id)).map(e=>e.id));
      state.entries = entries;
      state.queuexRosterVersion = version + 1;
      state.revision = (state.revision || 0) + 1;
      await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(state),roomId]);
      await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[roomId]);
    }
    return {changed,entries:entries.length};
  });
}

// Dedicated scheduler route. No parameters, names or provider errors cross it.
export function createRosterJob({repo,key,eventId,roomId,secret,request=fetch}) {
  const expected = Buffer.from(secret || '');
  return async req => {
    const reply = (status,data) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
    if (req.method !== 'POST') return reply(405,{error:'method'});
    if (!repo || !roomId || !eventId || !key || expected.length < 32 || secret === key)
      return reply(503,{error:'not_configured'});
    const provided = Buffer.from(req.headers.get('x-gg-roster-secret') || '');
    if (expected.length !== provided.length || !timingSafeEqual(expected,provided))
      return reply(403,{error:'forbidden'});
    try {
      return reply(200,await syncRoster({repo,key,eventId,roomId,request}));
    } catch {
      return reply(503,{error:'roster_not_updated'});
    }
  };
}
