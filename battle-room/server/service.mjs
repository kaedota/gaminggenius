import {createHash} from 'node:crypto';
import {configureStadiums,projectStadiums,personalCall} from '../stadiums.mjs';
import {OFFICIAL_EMOTES,requireChat,validateMessage,publicMessage} from '../chat.mjs';
import {readSource,tournamentCommand} from './source-adapter.mjs';
const fail=code=>{throw Error(code);};
function staff(actor,roles=['owner','admin','mc']){if(!actor?.id)fail('AUTH_REQUIRED');if(actor.aal!=='aal2'||!roles.includes(actor.role))fail('STAFF_MFA_REQUIRED');}
const cleanId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
export function roomService(repo){
 async function room(tx,id){const {rows}=await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id]);if(!rows[0]?.config.enabled)fail('ROOM_DISABLED');return rows[0];}
 async function member(tx,id,actor){if(!actor?.id)return null;return(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2',[id,actor.id])).rows[0]?.profile||null;}
 async function system(tx,id,key,text){const old=await tx.query('SELECT message_id FROM br_system_events WHERE room_id=$1 AND event_id=$2',[id,key]);if(old.rows.length)return;
  const record={kind:'system',text,displayName:'GG SYSTEM',badges:['SYSTEM'],createdAt:new Date().toISOString(),systemKey:key,obsApproved:true};
  const r=await tx.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[id,JSON.stringify(record)]);await tx.query('INSERT INTO br_system_events VALUES($1,$2,$3)',[id,key,r.rows[0].id]);}
 async function read(id,actor,input={}){if(!cleanId(id))fail('INVALID_ROOM');return repo.transaction(async tx=>{
  const r=await room(tx,id),source=await readSource(tx,id);let m=await member(tx,id,actor);
  if(actor?.id&&!m){m={displayName:actor.displayName,entryIds:source.entries.filter(e=>actor.playerIds?.includes(e.playerId)).map(e=>e.id),canChat:false,ageApproval:'unknown'};await tx.query('INSERT INTO br_members VALUES($1,$2,$3)',[id,actor.id,JSON.stringify(m)]);}
  const entryIds=m?.entryIds||[];
  const limit=60,before=String(input.before||'0'),after=String(input.after||'0');if(!/^\d{1,18}$/.test(before)||!/^\d{1,18}$/.test(after))fail('INVALID_CURSOR');
  const query=before!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id<$2 ORDER BY id DESC LIMIT $3':after!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id>$2 ORDER BY id ASC LIMIT $3':'SELECT id,record FROM br_messages WHERE room_id=$1 ORDER BY id DESC LIMIT $2';
  const args=before!=='0'||after!=='0'?[id,before!=='0'?before:after,limit]:[id,limit];
  let messages=(await tx.query(query,args)).rows;
  // Default query has two parameters rather than cursor query's three.
  if(before!=='0'||after==='0')messages.reverse();
  const online=Number((await tx.query("SELECT count(*)::int AS n FROM br_presence WHERE room_id=$1 AND seen_at>now()-interval '75 seconds'",[id])).rows[0].n);
  const out={id,title:source.title,live:source.status==='live',round:source.round,rounds:source.rounds,online,onlineMetric:'active room identities in last 75 seconds',revision:String(r.revision),sourceRevision:source.revision,
   stadiums:projectStadiums(r.config,source,entryIds),myCalls:personalCall(r.config,source,entryIds),messages:messages.map(x=>publicMessage({id:x.id,...x.record})),emotes:OFFICIAL_EMOTES,
   viewer:actor?{displayName:actor.displayName,role:actor.role,canChat:!!m?.canChat&&['adult_verified','guardian_approved'].includes(m.ageApproval)&&!(Date.parse(m.mutedUntil||0)>Date.now())&&m.bannedUntil!=='permanent'&&!(Date.parse(m.bannedUntil||0)>Date.now()),staff:actor.aal==='aal2'&&['owner','admin','mc','judge'].includes(actor.role)}:null};
  if(actor?.aal==='aal2'&&['owner','admin','mc','judge'].includes(actor.role))out.control={config:r.config,matches:source.matches.filter(m=>m.status!=='complete').slice(0,100).map(m=>({id:m.id,a:source.entries.find(e=>e.id===m.a)?.displayName,b:source.entries.find(e=>e.id===m.b)?.displayName,status:m.status,stadiumId:m.stadiumId})),members:actor.role==='admin'||actor.role==='owner'?(await tx.query('SELECT account_id,profile FROM br_members WHERE room_id=$1 LIMIT 100',[id])).rows:[]};
  return out;
 });}
 async function mutate(id,actor,input){if(!cleanId(id)||!actor?.id)fail('AUTH_REQUIRED');return repo.transaction(async tx=>{
  const r=await room(tx,id),config=r.config,command=input.command||{},source=await readSource(tx,id),m=await member(tx,id,actor),now=Date.now();
  if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
  const hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
  // Recheck current permissions before replaying a receipt.
  if(command.type==='send')requireChat(actor,m,now);else if(command.type==='report'){if(!actor.emailVerified)fail('VERIFIED_ACCOUNT_REQUIRED');}else staff(actor,command.type==='source'?['owner','admin','mc','judge']:['owner','admin','mc']);
  const previous=(await tx.query('SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.requestId])).rows[0];
  if(previous){if(previous.fingerprint!==hash)fail('REQUEST_ID_REUSED');return previous.result;}
  if(command.type==='send'){
   if(config.archived)fail('ROOM_ARCHIVED');const data=validateMessage(command),last=(await tx.query('SELECT record,created_at FROM br_messages WHERE room_id=$1 AND author_id=$2 ORDER BY id DESC LIMIT 1',[id,actor.id])).rows[0];
   if(last){if(now-Date.parse(last.created_at)<Math.max(1,config.slowModeSeconds)*1000)fail('SLOW_MODE');if(now-Date.parse(last.created_at)<60000&&last.record.text===data.text&&last.record.emoteId===data.emoteId)fail('DUPLICATE_MESSAGE');}
   let replyTo=null;if(command.replyTo){if(!/^\d{1,18}$/.test(command.replyTo))fail('INVALID_REPLY');if(!(await tx.query('SELECT id FROM br_messages WHERE room_id=$1 AND id=$2',[id,command.replyTo])).rows.length)fail('REPLY_NOT_FOUND');replyTo=command.replyTo;}
   const record={...data,displayName:m.displayName,badges:m.staffBadge?[m.staffBadge]:[],createdAt:new Date().toISOString(),replyTo,obsApproved:data.kind==='emote'&&OFFICIAL_EMOTES.find(e=>e.id===data.emoteId)?.obsSafe===true};
   await tx.query('INSERT INTO br_messages(room_id,author_id,client_id,record) VALUES($1,$2,$3,$4)',[id,actor.id,input.requestId,JSON.stringify(record)]);
  }else if(command.type==='report'){
   if(!/^\d{1,18}$/.test(String(command.messageId)))fail('INVALID_MESSAGE');
   if(!(await tx.query('SELECT id FROM br_messages WHERE room_id=$1 AND id=$2',[id,command.messageId])).rows.length)fail('MESSAGE_NOT_FOUND');
   await tx.query('INSERT INTO br_reports VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING',[id,actor.id,command.messageId]);
  }else{
   if(input.expected!==String(r.revision))fail('REVISION_CONFLICT');
   if(['quantity','stadium_update','stadium_remove'].includes(command.type)){staff(actor,['owner','admin']);r.config=configureStadiums(config,command,source,config.judges);}
   else if(command.type==='source'){
    if(actor.preview!==true)fail('SOURCE_MUTATION_NOT_CONFIGURED');
    const result=await tournamentCommand(tx,id,actor,command.operation,config),match=result.match,s=config.stadiums.find(s=>s.id===match.stadiumId),names=new Map(result.source.entries.map(e=>[e.id,e.displayName]));
    if(command.operation.type==='call')await system(tx,id,`call:${match.id}:${match.callSequence}`,`${names.get(match.a)} & ${names.get(match.b)}, please proceed to Stadium ${s.number}.`);
    if(command.operation.type==='confirm_result')await system(tx,id,`result:${match.id}:${match.resultRevision}`,`STADIUM ${s.number} — ${names.get(match.scoreA>match.scoreB?match.a:match.b)} WINS ${Math.max(match.scoreA,match.scoreB)}–${Math.min(match.scoreA,match.scoreB)} (PREVIEW).`);
   }else if(command.type==='moderate'){
    if(!['delete','approve_obs','feature','reject_obs'].includes(command.action))fail('INVALID_MODERATION');const target=(await tx.query('SELECT record FROM br_messages WHERE room_id=$1 AND id=$2',[id,String(command.messageId)])).rows[0];if(!target)fail('MESSAGE_NOT_FOUND');
    if(command.action==='delete'){target.record.deleted=true;target.record.obsApproved=false;target.record.featured=false;}else if(command.action==='reject_obs'){target.record.obsApproved=false;target.record.featured=false;}else{target.record.obsApproved=true;target.record.featured=command.action==='feature';}
    await tx.query('UPDATE br_messages SET record=$1 WHERE room_id=$2 AND id=$3',[JSON.stringify(target.record),id,String(command.messageId)]);
   }else if(command.type==='member'){
    staff(actor,['owner','admin']);const target=(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2',[id,command.accountId])).rows[0];if(!target)fail('MEMBER_NOT_FOUND');
    if(command.action==='approve_chat'){if(!['adult_verified','guardian_approved'].includes(command.ageApproval)||command.confirmed!==true)fail('AGE_APPROVAL_CONFIRMATION_REQUIRED');target.profile.canChat=true;target.profile.ageApproval=command.ageApproval;target.profile.approvedBy=actor.id;target.profile.approvedAt=new Date().toISOString();}
    else if(command.action==='mute')target.profile.mutedUntil=new Date(now+10*60000).toISOString();else if(command.action==='ban')target.profile.bannedUntil=command.permanent?'permanent':new Date(now+60*60000).toISOString();else if(command.action==='unmute'){target.profile.mutedUntil=null;target.profile.bannedUntil=null;}else fail('INVALID_MEMBER_ACTION');
    await tx.query('UPDATE br_members SET profile=$1 WHERE room_id=$2 AND account_id=$3',[JSON.stringify(target.profile),id,command.accountId]);
   }else if(command.type==='settings'){
    staff(actor,['owner','admin']);if(command.slowModeSeconds!==undefined){if(!Number.isInteger(command.slowModeSeconds)||command.slowModeSeconds<1||command.slowModeSeconds>300)fail('INVALID_SLOW_MODE');config.slowModeSeconds=command.slowModeSeconds;}
    for(const key of ['archived','overlayEnabled','overlayPaused'])if(command[key]!==undefined){if(typeof command[key]!=='boolean')fail('INVALID_BOOLEAN');config[key]=command[key];}
   }else fail('INVALID_COMMAND');
   await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(r.config),id]);
   await tx.query('INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)',[id,actor.id,command.type,command.messageId?String(command.messageId):command.stadiumId||null]);
  }
  const result={ok:true};await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(result)]);return result;
 });}
 async function heartbeat(id,actor,sessionId){if(!cleanId(id)||!/^[0-9a-f-]{36}$/i.test(sessionId||''))fail('INVALID_SESSION');return repo.transaction(async tx=>{await room(tx,id);const identity=actor?.id?'account:'+actor.id:'guest:'+sessionId;await tx.query('INSERT INTO br_presence VALUES($1,$2,now()) ON CONFLICT(room_id,identity) DO UPDATE SET seen_at=now()',[id,identity]);await tx.query("DELETE FROM br_presence WHERE room_id=$1 AND seen_at<now()-interval '75 seconds'",[id]);return{ok:true};});}
 return{read,mutate,heartbeat};
}
