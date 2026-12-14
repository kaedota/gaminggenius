// Room-local links to existing, server-verified GG player profiles.
// This does not create an account or change provider participant identifiers.
const fail=code=>{throw Error(code);};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const playerId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&!/[\u0000-\u001f\u007f]/.test(value);
const cleanName=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,100):'';
const liveStatuses=new Set(['assigned','called','in_progress']);
export const playerBindingDDL=`
CREATE TABLE IF NOT EXISTS br_player_presence(room_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,display_name text NOT NULL,account_name text NOT NULL,verified_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,account_id,player_id));
CREATE TABLE IF NOT EXISTS br_entry_bindings(room_id text NOT NULL,entry_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,assigned_by text NOT NULL,assigned_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,entry_id));
CREATE TABLE IF NOT EXISTS br_player_binding_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,entry_ids jsonb NOT NULL,before_bindings jsonb NOT NULL,after_binding jsonb,created_at timestamptz NOT NULL DEFAULT now());`;

export function canManagePlayerBindings(actor){return !!actor&&actor.preview!==true&&actor.emailVerified===true&&actor.aal==='aal2'&&['owner','admin','head_judge'].includes(actor.role);}
function requireManager(actor){if(!canManagePlayerBindings(actor))fail('PLAYER_BINDING_STAFF_REQUIRED');}
export async function observeVerifiedPlayers(tx,id,actor){
 if(!actor||actor.preview===true||actor.emailVerified!==true||actor.playersVerified!==true||!uuid(actor.id))return;
 const values=new Map();
 for(const profile of (Array.isArray(actor.playerProfiles)?actor.playerProfiles:[]).slice(0,128))if(playerId(profile?.playerId)&&actor.playerIds?.includes(profile.playerId))values.set(profile.playerId,cleanName(profile.displayName)||'GG Player');
 // Only this authenticated account's freshly verified dashboard may replace
 // its observations. A failed dashboard read is never treated as ownership.
 // One statement, including withdrawals. Update existing observations in place.
 await tx.query(`WITH fresh AS (
   SELECT key AS player_id,value AS display_name FROM jsonb_each_text($3::jsonb)
 ), removed AS (
   DELETE FROM br_player_presence p WHERE p.room_id=$1 AND p.account_id=$2
    AND NOT EXISTS (SELECT 1 FROM fresh f WHERE f.player_id=p.player_id)
 )
 INSERT INTO br_player_presence(room_id,account_id,player_id,display_name,account_name)
 SELECT $1,$2,player_id,display_name,$4 FROM fresh ORDER BY player_id
 ON CONFLICT(room_id,account_id,player_id) DO UPDATE SET
 display_name=excluded.display_name,account_name=excluded.account_name,verified_at=excluded.verified_at`,
 [id,actor.id,JSON.stringify(Object.fromEntries(values)),cleanName(actor.displayName)||'GG Member']);
}
export async function loadPlayerBindings(tx,id){return(await tx.query('SELECT entry_id,account_id,player_id,assigned_by,assigned_at FROM br_entry_bindings WHERE room_id=$1 ORDER BY entry_id',[id])).rows;}
export function applyPlayerBindings(source,bindings=[]){
 const copy=structuredClone(source),map=new Map(bindings.map(binding=>[binding.entry_id,binding]));
 for(const entry of copy.entries||[]){const binding=map.get(entry.id);if(binding)entry.playerId=binding.player_id;}
 return copy;
}
export function personalEntryIds(source,actor,bindings=[]){
 if(!actor?.id)return[];const map=new Map(bindings.map(binding=>[binding.entry_id,binding])),owned=new Set(actor.playerIds||[]);
 return(source.entries||[]).filter(entry=>{const binding=map.get(entry.id);return binding?binding.account_id===actor.id&&owned.has(binding.player_id):!!entry.playerId&&owned.has(entry.playerId);}).map(entry=>entry.id);
}
function entryBusy(source,id){return(source.matches||[]).some(match=>[match.a,match.b].includes(id)&&!!match.stadiumId&&liveStatuses.has(match.status));}
export async function listPlayerBindings(tx,id,source,actor,config,knownBindings){
 if(!canManagePlayerBindings(actor))return null;
 const candidates=(await tx.query("SELECT account_id,player_id,display_name,account_name FROM br_player_presence WHERE room_id=$1 AND verified_at>=now()-interval '30 minutes' ORDER BY display_name,account_id,player_id LIMIT 1000",[id])).rows;
 const bindings=knownBindings??await loadPlayerBindings(tx,id),byEntry=new Map(bindings.map(binding=>[binding.entry_id,binding]));
 const known=new Map(candidates.map(candidate=>[candidate.account_id+'\0'+candidate.player_id,candidate]));
 return{candidates:candidates.map(candidate=>({accountId:candidate.account_id,playerId:candidate.player_id,displayName:candidate.display_name,accountName:candidate.account_name})),entries:(source.entries||[]).map(entry=>{const binding=byEntry.get(entry.id),candidate=binding&&known.get(binding.account_id+'\0'+binding.player_id);return{id:entry.id,displayName:entry.displayName||entry.name||'GG Player',personKey:entry.playerId||entry.id,bound:!!binding,boundName:binding?(candidate?.display_name||'已绑定 GG 玩家'):null,locked:entryBusy(source,entry.id)};})};
}
export async function bindPlayerEntries(tx,id,source,actor,config,command){
 requireManager(actor);
 if(command?.type!=='player_binding'||!['bind','unbind'].includes(command.action)||command.confirmed!==true)fail('PLAYER_BINDING_CONFIRM_REQUIRED');
 if(!Array.isArray(command.entryIds)||!command.entryIds.length||command.entryIds.length>128||new Set(command.entryIds).size!==command.entryIds.length||command.entryIds.some(value=>typeof value!=='string'||value.length>200))fail('INVALID_PLAYER_BINDING_ENTRIES');
 const entries=command.entryIds.map(key=>(source.entries||[]).find(entry=>entry.id===key));if(entries.some(entry=>!entry))fail('PLAYER_BINDING_ENTRY_NOT_FOUND');
 const previous=await loadPlayerBindings(tx,id),selected=new Set(command.entryIds),oldById=new Map(previous.map(binding=>[binding.entry_id,binding]));
 let target=null;
 if(command.action==='bind'){
  if(!uuid(command.accountId)||!playerId(command.playerId))fail('INVALID_PLAYER_BINDING_TARGET');
  target=(await tx.query("SELECT account_id,player_id FROM br_player_presence WHERE room_id=$1 AND account_id=$2 AND player_id=$3 AND verified_at>=now()-interval '30 minutes'",[id,command.accountId,command.playerId])).rows[0];
  if(!target)fail('PLAYER_MUST_LOGIN_THIS_ROOM');
  // A roster person's A/B slots cannot be split between two real people.
  const people=new Set(entries.map(entry=>entry.playerId).filter(Boolean));
  for(const entry of source.entries||[])if(!selected.has(entry.id)&&entry.playerId&&people.has(entry.playerId)){const bound=oldById.get(entry.id);if(bound&&(bound.account_id!==target.account_id||bound.player_id!==target.player_id))fail('PLAYER_SLOTS_BINDING_CONFLICT');}
 }
 const same=(old)=>target?old?.account_id===target.account_id&&old?.player_id===target.player_id:!old;
 const changed=entries.filter(entry=>!same(oldById.get(entry.id)));
 if(changed.some(entry=>entryBusy(source,entry.id)))fail('PLAYER_BINDING_MATCH_ACTIVE');
 if(!changed.length)return{changed:0};
 // The service transaction owns revision and idempotency. This audit remains
 // private and records the prior identity before an approved replacement.
 for(const entry of changed){
  if(target)await tx.query('INSERT INTO br_entry_bindings(room_id,entry_id,account_id,player_id,assigned_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(room_id,entry_id) DO UPDATE SET account_id=excluded.account_id,player_id=excluded.player_id,assigned_by=excluded.assigned_by,assigned_at=now()',[id,entry.id,target.account_id,target.player_id,actor.id]);
  else await tx.query('DELETE FROM br_entry_bindings WHERE room_id=$1 AND entry_id=$2',[id,entry.id]);
 }
 await tx.query('INSERT INTO br_player_binding_audit(room_id,actor_id,action,entry_ids,before_bindings,after_binding) VALUES($1,$2,$3,$4,$5,$6)',[id,actor.id,command.action,JSON.stringify(changed.map(entry=>entry.id)),JSON.stringify(previous.filter(binding=>selected.has(binding.entry_id))),target?JSON.stringify(target):null]);
 return{changed:changed.length};
}
