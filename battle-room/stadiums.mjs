import {defaultStadiumLabel} from './stadium-names.mjs';
// Stadiums hold configuration only. Match status always comes from the tournament adapter.
const fail=code=>{throw Error(code);};
export function positive(value){if(!Number.isSafeInteger(value)||value<1)fail('POSITIVE_INTEGER_REQUIRED');return value;}
export function stadiumConfig(id,number){positive(number);return{id,number,active:true,available:true,assignedJudge:null,backupJudge:null};}
export function matchAt(snapshot,stadiumId){return snapshot.matches.find(m=>m.stadiumId===stadiumId&&!['complete','cancelled'].includes(m.status));}
export function configureStadiums(input,command,snapshot,judges){
 const config=structuredClone(input),stadiums=config.stadiums,byId=id=>stadiums.find(s=>s.id===id);
 if(command.type==='quantity'){
  positive(command.quantity);
  if(Math.abs(command.quantity-stadiums.length)>256)fail('CONFIG_BATCH_TOO_LARGE'); // Per-request work bound, not a tournament stadium limit.
  // No 12/16/20 limit here. UI's 1–12 selector is a separate product policy.
  if(command.quantity<stadiums.length){const removed=stadiums.slice(command.quantity);if(removed.some(s=>matchAt(snapshot,s.id)))fail('STADIUM_BUSY');config.stadiums=stadiums.slice(0,command.quantity);}
  else for(let n=stadiums.length;n<command.quantity;n++){
   const number=Math.max(0,...config.stadiums.map(s=>s.number))+1;
   const stadium=stadiumConfig(crypto.randomUUID(),number);
   if(config.stadiumNaming==='stage-alpha'){
    const used=new Set(config.stadiums.map(s=>s.label?.trim().toUpperCase()).filter(Boolean));
    let position=n+1;
    do{stadium.label=defaultStadiumLabel(position++);}while(used.has(stadium.label));
   }
   config.stadiums.push(stadium);
  }
 }else{
  const s=byId(command.stadiumId);if(!s)fail('STADIUM_NOT_FOUND');
  if(command.type==='stadium_update'){
   if(Object.keys(command.patch||{}).some(k=>!['number','label','active','available','assignedJudge','backupJudge'].includes(k)))fail('INVALID_CONFIG_FIELD');
   const p=command.patch||{};
   if(p.number!==undefined){positive(p.number);if(stadiums.some(other=>other.id!==s.id&&other.number===p.number))fail('DUPLICATE_STADIUM_NUMBER');}
   for(const field of ['active','available'])if(p[field]!==undefined&&typeof p[field]!=='boolean')fail('INVALID_BOOLEAN');
   if(p.label!==undefined&&(typeof p.label!=='string'||p.label.length>12||p.label&&!/^[A-Za-z0-9 -]+$/.test(p.label)))fail('INVALID_STADIUM_LABEL');if(p.label&&stadiums.some(other=>other.id!==s.id&&other.label?.trim().toUpperCase()===p.label.trim().toUpperCase()))fail('DUPLICATE_STADIUM_LABEL');const match=matchAt(snapshot,s.id);
   if(match&&(p.active===false||p.available===false))fail('STADIUM_BUSY');
   if(match?.status==='in_progress'&&p.number!==undefined&&p.number!==s.number)fail('LIVE_STADIUM_RENUMBER_REQUIRED_TRANSFER');
   for(const field of ['assignedJudge','backupJudge'])if(p[field]!==undefined&&p[field]!==null&&!judges.some(j=>j.id===p[field]&&j.active))fail('JUDGE_NOT_IN_ROSTER');
   const next={...s,...p};if(next.assignedJudge&&next.assignedJudge===next.backupJudge)fail('SAME_PRIMARY_AND_BACKUP');
   // Changing primary mid-match requires an explicit handover; editing backup remains possible.
   if(match?.status==='in_progress'&&p.assignedJudge!==undefined&&p.assignedJudge!==s.assignedJudge&&!command.handoverConfirmed)fail('JUDGE_HANDOVER_REQUIRED');
   Object.assign(s,next);
  }else if(command.type==='stadium_remove'){
   if(matchAt(snapshot,s.id))fail('STADIUM_BUSY');config.stadiums=stadiums.filter(x=>x.id!==s.id);if(!config.stadiums.length)fail('AT_LEAST_ONE_STADIUM');
  }else fail('INVALID_STADIUM_COMMAND');
 }
 return config;
}
export function projectStadiums(config,snapshot,myEntryIds=[]){
 const mine=new Set(myEntryIds),names=new Map(snapshot.entries.map(e=>[e.id,e.displayName]));
 return config.stadiums.map(s=>{
  const m=matchAt(snapshot,s.id);let colour='grey';
  if(['called','in_progress'].includes(m?.status))colour=mine.has(m.a)||mine.has(m.b)?'gold':m.status==='called'?'red':'blue';
  const judge=config.judges?.find(j=>j.id===s.assignedJudge&&j.active);
  return{id:s.id,number:s.number,label:s.label||null,judgeName:judge?.displayName||null,active:s.active,available:s.available,colour,
   matchId:m?.id||null,playerA:m?names.get(m.a)||'TBC':'—',playerB:m?names.get(m.b)||'TBC':'—'};
 });
}
export function personalCall(config,snapshot,myEntryIds){
 const mine=new Set(myEntryIds),stadiums=new Map(config.stadiums.map(s=>[s.id,s]));return snapshot.matches.filter(m=>['called','in_progress'].includes(m.status)&&stadiums.has(m.stadiumId)&&(mine.has(m.a)||mine.has(m.b))).map(m=>({matchId:m.id,status:m.status,stadiumId:m.stadiumId,stadiumNumber:stadiums.get(m.stadiumId).number,stadiumLabel:stadiums.get(m.stadiumId).label||null,callSequence:m.callSequence||1}));
}
export function gridColumns(count,width){if(count<=1)return 1;if(width<360)return 2;if(count<=4)return 2;if(count<=6)return 3;return Math.min(count,width>=1100?Math.max(4,Math.floor(width/190)):width>=700?4:3);}
