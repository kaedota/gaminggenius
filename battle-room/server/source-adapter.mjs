import {gloryState,snapshot,gloryTournamentCommand} from '../glory/store.mjs';
// Isolated authoritative tournament fixture adapter. Never exports commands to Challonge/production.
import {matchAt} from '../stadiums.mjs';
export async function readSource(tx,id){const t=await gloryState(tx,id);if(t)return snapshot(t);const {rows}=await tx.query('SELECT snapshot FROM br_preview_source WHERE id=$1',[id]);if(!rows[0])throw Error('SOURCE_NOT_CONFIGURED');return rows[0].snapshot;}
export async function tournamentCommand(tx,id,actor,command,config){
 if(await gloryState(tx,id))return gloryTournamentCommand(tx,id,actor,command,config);
 const source=await readSource(tx,id),m=source.matches.find(m=>m.id===command.matchId),stadium=config.stadiums.find(s=>s.id===command.stadiumId);
 if(!m||['complete','cancelled'].includes(m.status))throw Error('MATCH_UNAVAILABLE');
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(command.type==='assign'){
  if(!admin&&actor.role!=='mc')throw Error('MC_REQUIRED');if(!stadium?.active||!stadium.available)throw Error('STADIUM_UNAVAILABLE');
  if(m.stadiumId||matchAt(source,stadium.id))throw Error('STADIUM_BUSY');
  const identities=[m.a,m.b].map(id=>source.entries.find(e=>e.id===id)?.playerId);
  if(identities[0]&&identities[0]===identities[1])throw Error('SELF_SLOT_RULING_REQUIRED');
  if(source.matches.some(other=>other.id!==m.id&&other.stadiumId&&!['complete','cancelled'].includes(other.status)&&[other.a,other.b].some(id=>identities.includes(source.entries.find(e=>e.id===id)?.playerId))))throw Error('PLAYER_BUSY');
  m.stadiumId=stadium.id;m.status='assigned';
 }else if(command.type==='transfer'){
  if(!admin||!command.reason?.trim()||command.confirmed!==true)throw Error('AUTHORIZED_TRANSFER_REQUIRED');
  if(!m.stadiumId||!stadium?.active||!stadium.available||matchAt(source,stadium.id))throw Error('TRANSFER_TARGET_UNAVAILABLE');
  m.stadiumId=stadium.id;
 }else if(command.type==='call'){
  if(!admin&&!['mc','judge'].includes(actor.role))throw Error('STAFF_REQUIRED');
  const s=config.stadiums.find(s=>s.id===m.stadiumId);if(!s)throw Error('ASSIGN_REQUIRED');
  if(actor.role==='judge'&&![s.assignedJudge,s.backupJudge].includes(actor.id))throw Error('JUDGE_NOT_ASSIGNED');
  if(!['assigned','called'].includes(m.status))throw Error('MATCH_NOT_WAITING');
  if(m.lastCalledAt&&Date.now()-Date.parse(m.lastCalledAt)<15000)throw Error('RECALL_COOLDOWN');
  m.status='called';m.callSequence++;m.lastCalledAt=new Date().toISOString();
 }else if(command.type==='start'){
  const s=config.stadiums.find(s=>s.id===m.stadiumId);if(!admin&&!(actor.role==='judge'&&[s?.assignedJudge,s?.backupJudge].includes(actor.id)))throw Error('JUDGE_NOT_ASSIGNED');
  if(m.status!=='called'||command.arrivalConfirmed!==true)throw Error('ARRIVAL_CONFIRMATION_REQUIRED');m.status='in_progress';
 }else if(command.type==='confirm_result'){
  const s=config.stadiums.find(s=>s.id===m.stadiumId);if(!admin&&!(actor.role==='judge'&&[s?.assignedJudge,s?.backupJudge].includes(actor.id)))throw Error('JUDGE_NOT_ASSIGNED');
  if(m.status!=='in_progress')throw Error('MATCH_NOT_STARTED');
  const [a,b]=[command.a,command.b];if(![a,b].every(n=>Number.isInteger(n)&&n>=0&&n<=7)||Math.max(a,b)<4||a===b)throw Error('INVALID_SCORE');
  // Preview score only. Real integration must use existing Judge confirmed result event.
  m.status='complete';m.scoreA=a;m.scoreB=b;m.resultRevision=(m.resultRevision||0)+1;
 }else throw Error('INVALID_SOURCE_COMMAND');
 source.revision++;await tx.query('UPDATE br_preview_source SET snapshot=$1 WHERE id=$2',[JSON.stringify(source),id]);return{source,match:m};
}
