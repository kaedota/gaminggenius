import {gloryState,snapshot,gloryTournamentCommand} from '../glory/store.mjs';
import {applyPlayerBindings,loadPlayerBindings} from './player-bindings.mjs';
export async function readRawSource(tx,id){const t=await gloryState(tx,id);if(!t)throw Error('EVENT_NOT_FOUND');return snapshot(t);}
export async function readSource(tx,id){return applyPlayerBindings(await readRawSource(tx,id),await loadPlayerBindings(tx,id));}
export async function tournamentCommand(tx,id,actor,command,config){if(!await gloryState(tx,id))throw Error('EVENT_NOT_FOUND');return gloryTournamentCommand(tx,id,actor,command,config);}
