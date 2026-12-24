// Offline provisioner. Never expose this as a room command or accept a caller's
// state/config. No GG identity is inferred from a QueueX name or player ID.
import {newTournamentRoom} from './server/room-config.mjs';

const fail = code => { throw Error(code); };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id) && !/qx_(test|live|app)_/i.test(id);
const entryId = id => validId(id) && /^ply_.+/.test(id);
const publicName = name => /@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/i.test(name) ? 'GG Player' : name.trim();
const validText = s => typeof s === 'string' && s.trim() && !/[\x00-\x1f\x7f]/.test(s);
const states = new Set(['called','playing','open','completed','cancelled']);
const allowed = new Set(['send','report','moderate','member','player_binding','settings']);

function eventRef({eventId,mode}={}) {
  if (!validId(eventId) || !eventId.startsWith('evt_') || eventId.length <= 4 ||
      !['test','live'].includes(mode)) fail('INVALID_QUEUEX_EVENT');
  return {eventId,mode};
}

export function buildRoom({roomId,eventId,title,mode,players}) {
  if (typeof roomId !== 'string' || !uuid.test(roomId)) fail('INVALID_ROOM');
  if (!validText(title) || title.length > 200) fail('INVALID_QUEUEX_TITLE');
  if (!Array.isArray(players) || players.length > 4096) fail('INVALID_ROSTER');
  const queuex = eventRef({eventId,mode}), entries = [], seen = new Set();
  for (const player of players) {
    if (!['registered','checked_in'].includes(player?.status)) continue;
    const {id,blader_name:name,slot} = player;
    if (!entryId(id) || seen.has(id) || !validText(name) || name.length > 200) fail('INVALID_ENTRY');
    if (slot != null && (!entryId(slot.of) || slot.of === id ||
        !Number.isSafeInteger(slot.number) || slot.number < 2)) fail('INVALID_QUEUEX_SLOT');
    seen.add(id);
    entries.push({id,name:publicName(name),slot:slot ? String(slot.number) : ''});
  }
  const state = {id:roomId,title:title.trim(),engine:'queuex-chat',stage:'queuex',
    status:'live',queuex,entries,revision:1};
  const config = {...newTournamentRoom(0),chatOnly:true,previewOnly:mode==='test',queuexChanges:[]};
  return {state,config};
}

export function isQueueX(state) {
  return state?.engine === 'queuex-chat' || state?.stage === 'queuex' || state?.queuex != null;
}

// A chat room never carries bracket data, score capabilities or GG player IDs.
// GG account associations come from br_entry_bindings after staff verification.
export function queuexSnapshot(t) {
  return {id:t.id,title:t.title,status:t.status,phase:'queuex',controlReady:false,
    queuex:eventRef(t.queuex),round:0,rounds:0,revision:t.revision || 1,matches:[],
    entries:t.entries.map(e=>({id:e.id,playerId:null,displayName:e.name+(e.slot?' · '+e.slot:'')}))};
}

export function checkAccess(config,actor,source,command) {
  if (config.queuexAuto===true && config.queuexListed!==true) fail('PUBLIC_EVENT_REQUIRED');
  if (!config.chatOnly && !source?.queuex) return;
  if (config.chatOnly !== true || typeof config.previewOnly !== 'boolean' ||
      (source && (!source.queuex || (source.queuex.mode === 'test') !== config.previewOnly))) {
    fail('QUEUEX_ROOM_MISMATCH');
  }
  if (config.previewOnly && (!actor?.id || actor.preview || !actor.emailVerified ||
      actor.aal !== 'aal2' || !['owner','admin'].includes(actor.role))) fail('STAFF_MFA_REQUIRED');
  if (command && !allowed.has(command.type)) fail('QUEUEX_COMMAND_NOT_ALLOWED');
}

export function publicQueueX(queuex,config) {
  const changes = [];
  for (const c of Array.isArray(config.queuexChanges) ? config.queuexChanges : []) {
    if (!states.has(c?.state) || !Number.isSafeInteger(c.at) || c.at <= 0) continue;
    if (c.state === 'completed' || c.state === 'cancelled') {
      changes.push({matchId:null,stadium:null,state:c.state,sides:[],at:c.at});
      continue;
    }
    if ((c.matchId != null && !validId(c.matchId)) || !validText(c.stadium)) continue;
    // Only a scored release can carry the two labels and final points.
    // Transfers and unscored releases keep their empty sides.
    const final = c.state === 'open' && c.matchId && Array.isArray(c.sides) && c.sides.length === 2 &&
      c.sides.every(p=>validText(p?.name) && Number.isSafeInteger(p.score) && p.score>=0);
    const sides = final ? c.sides.map(p=>({name:publicName(p.name),score:p.score})) :
      Array.isArray(c.sides) && c.state !== 'open' ? c.sides.slice(0,2).map(p=>({
      id:validId(p?.id)?p.id:null, name:validText(p?.name)?publicName(p.name):'',
      score:Number.isSafeInteger(p?.score)?p.score:null
    })) : [];
    changes.push({matchId:c.matchId ?? null,stadium:c.stadium,state:c.state,sides,at:c.at});
  }
  return {...eventRef(queuex),changes,...(config.queuexAuto===true ? {auto:true} : {})};
}
