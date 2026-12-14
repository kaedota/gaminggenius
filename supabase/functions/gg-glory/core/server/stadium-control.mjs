import {judgeStaff} from './judge-login.mjs';
const fail=code=>{throw Error(code);};
const judgesStadium=(stadium,actor)=>[stadium.assignedJudge,stadium.backupJudge].includes(actor.id);
// Optional, request-local index for projecting many read-only Play cards. Never
// cached across requests; authoritative writes omit it and inspect fresh state.
export function openStadiumIndex(source){
 const entries=new Map(source.entries.map(e=>[e.id,e.playerId])),stadiums=new Map(),players=new Map();
 for(const m of source.matches)if(m.stadiumId&&!['complete','cancelled','bye'].includes(m.status)){
  if(!stadiums.has(m.stadiumId))stadiums.set(m.stadiumId,new Set());stadiums.get(m.stadiumId).add(m.id);
  for(const entryId of [m.a,m.b]){const person=entries.get(entryId);if(person){if(!players.has(person))players.set(person,new Set());players.get(person).add(m.id);}}
 }
 return {entries,stadiums,players};
}

// Opening a match is one atomic local operation; it never changes provider pairings.
export function resolveOpenStadium(source,config,actor,match,requestedId,index=null){
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(!judgeStaff(actor)||!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');
 if(actor.role==='judge'&&!config.judges.some(j=>j.id===actor.id&&j.active&&!j.pending))fail('JUDGE_NOT_ASSIGNED');
 const existing=match.stadiumId;
 let stadium;
 if(!admin){
  // An ordinary Judge cannot choose a target or acquire a new assignment by
  // clicking Play. Only the one preassigned active/available Stadium is valid.
  const assigned=config.stadiums.filter(s=>judgesStadium(s,actor)),own=assigned.filter(s=>s.active&&s.available);
  if(!own.length)fail(assigned.length?'STADIUM_UNAVAILABLE':'JUDGE_NOT_ASSIGNED');
  if(own.length!==1)fail('STADIUM_SELECTION_REQUIRED');
  stadium=own[0];
  if(requestedId&&requestedId!==stadium.id||existing&&existing!==stadium.id)fail('JUDGE_NOT_ASSIGNED');
 }else{
  if(existing&&requestedId&&requestedId!==existing)fail('STADIUM_BUSY');
  stadium=config.stadiums.find(s=>s.id===(requestedId||existing));
 }
 if(!stadium?.active||!stadium.available)fail(admin&&!requestedId&&!existing?'STADIUM_SELECTION_REQUIRED':'STADIUM_UNAVAILABLE');
 if(!admin&&!judgesStadium(stadium,actor))fail('JUDGE_NOT_ASSIGNED');
 if(index?[...index.stadiums.get(stadium.id)||[]].some(id=>id!==match.id):source.matches.some(other=>other.id!==match.id&&other.stadiumId===stadium.id&&!['complete','cancelled','bye'].includes(other.status)))fail('STADIUM_BUSY');
 const identities=[match.a,match.b].map(id=>index?index.entries.get(id):source.entries.find(e=>e.id===id)?.playerId).filter(Boolean);
 if(match.a===match.b||identities.length===2&&identities[0]===identities[1])fail('SELF_SLOT_RULING_REQUIRED');
 if(index?identities.some(person=>[...index.players.get(person)||[]].some(id=>id!==match.id)):source.matches.some(other=>other.id!==match.id&&other.stadiumId&&!['complete','cancelled','bye'].includes(other.status)&&[other.a,other.b].some(id=>identities.includes(source.entries.find(e=>e.id===id)?.playerId))))fail('PLAYER_BUSY');
 return stadium;
}

export function requireBattleJudge(config,actor,stadiumId){
 const stadium=config.stadiums.find(s=>s.id===stadiumId);
 if(!stadium?.active||!stadium.available)fail('STADIUM_UNAVAILABLE');
 if(!judgeStaff(actor)||!['owner','admin','head_judge'].includes(actor.role)&&!(actor.role==='judge'&&config.judges.some(j=>j.id===actor.id&&j.active&&!j.pending)&&judgesStadium(stadium,actor)))fail('JUDGE_NOT_ASSIGNED');
 return stadium;
}
