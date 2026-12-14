import {gloryState,snapshot,gloryTournamentCommand} from '../glory/store.mjs';
import {applyPlayerBindings,loadPlayerBindings} from './player-bindings.mjs';
export async function readRawSource(tx,id){const t=await gloryState(tx,id);if(!t)throw Error('EVENT_NOT_FOUND');return snapshot(t);}
export async function readSource(tx,id){return applyPlayerBindings(await readRawSource(tx,id),await loadPlayerBindings(tx,id));}
// Only use inside the owning room's write transaction, never from request data.
export async function readCommandSource(tx,id){
 const before=await gloryState(tx,id);if(!before)throw Error('EVENT_NOT_FOUND');
 const bindings=await loadPlayerBindings(tx,id),raw=snapshot(before);
 return {before,bindings,source:bindings.length?applyPlayerBindings(raw,bindings):raw};
}
export async function tournamentCommand(tx,id,actor,command,config,context){
 return gloryTournamentCommand(tx,id,actor,command,config,context);
}
