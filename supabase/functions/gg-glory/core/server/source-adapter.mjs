import {gloryState,snapshot,gloryTournamentCommand} from '../glory/store.mjs';
import {applyPlayerBindings,loadPlayerBindings} from './player-bindings.mjs';
export async function readRawSource(tx,id){const t=await gloryState(tx,id);if(!t)throw Error('EVENT_NOT_FOUND');return snapshot(t);}
export async function readSource(tx,id){return applyPlayerBindings(await readRawSource(tx,id),await loadPlayerBindings(tx,id));}
// Only after acquiring the room write lock. Binding and synchronization writers
// also take that lock. Keep this read separate from SELECT ... FOR UPDATE so a
// waiter sees the preceding writer's committed receipt, bindings and journal.
export async function readCommandChecks(tx,id,actorId,requestId){
 const {rows:[checks]}=await tx.query(`SELECT
   (SELECT jsonb_build_object('fingerprint',fingerprint,'result',result)
    FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3) AS receipt,
   EXISTS(SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')) AS sync_busy,
   COALESCE(jsonb_agg(jsonb_build_object('entry_id',entry_id,'account_id',account_id,'player_id',player_id)
     ORDER BY entry_id),'[]'::jsonb) AS bindings
  FROM br_entry_bindings WHERE room_id=$1`,[id,actorId,requestId]);
 if(!Array.isArray(checks?.bindings)||typeof checks.sync_busy!=='boolean')throw Error('COMMAND_CHECKS_REQUIRED');
 return checks;
}
// Only use inside the owning room's write transaction, never from request data.
export async function readCommandSource(tx,id,checks){
 const before=await gloryState(tx,id);if(!before)throw Error('EVENT_NOT_FOUND');
 const bindings=checks?.bindings??await loadPlayerBindings(tx,id),raw=snapshot(before);
 return {before,bindings,syncBusy:checks?.sync_busy,source:bindings.length?applyPlayerBindings(raw,bindings):raw};
}
export async function tournamentCommand(tx,id,actor,command,config,context){
 return gloryTournamentCommand(tx,id,actor,command,config,context);
}
