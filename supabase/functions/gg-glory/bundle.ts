import postgres from 'npm:postgres@3.4.7';
import webpush from 'npm:web-push@3.6.7';
import {createHash,randomUUID} from 'node:crypto';
import {Buffer} from 'node:buffer';
let __ggResolve21;
const __ggModule1=(()=>{

function postgresRepository(sql){
 return {transaction:fn=>sql.begin(async connection=>{
  
  
  await connection.unsafe("SET LOCAL search_path TO gg_glory_private, pg_temp; SET LOCAL statement_timeout='15000'");
  const tx={query:async(text,values=[])=>({rows:[...await connection.unsafe(text,values)]})};
  return fn(tx);
 }),close:()=>sql.end({timeout:5})};
}
return {postgresRepository};
})();
const __ggModule2=(()=>{

const gloryJsonType={
 to:3802,
 from:[114,3802],
 serialize(value){
  if(typeof value==='string'){JSON.parse(value);return value;}
  return JSON.stringify(value);
 },
 parse:JSON.parse,
};
return {gloryJsonType};
})();
const __ggModule4=(()=>{

const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const table = 'gg_glory_private.queuex_board_cache';
const valid = row => Number.isSafeInteger(row?.until) && row.until>Date.now() &&
  Number.isInteger(row.status) && row.status>=200 && row.status<=599 &&
  row.body!==undefined && (row.checkpoint===null ||
    (typeof row.checkpoint==='object' && !Array.isArray(row.checkpoint)));
function sharedCache(repo,scope) {
  async function readOrClaim() {
    return repo.transaction(async tx=>{
      
      const [row]=(await tx.query(`SELECT CASE WHEN expires_at>clock_timestamp() THEN envelope END AS ready,
        lease_until>clock_timestamp() AS busy FROM ${table} WHERE scope=$1`,[scope])).rows;
      if (row?.ready || row?.busy) return row;
      const [lease]=(await tx.query(`INSERT INTO ${table} AS c (scope,lease_id,lease_until)
        VALUES ($1,gen_random_uuid(),clock_timestamp()+interval '15 seconds')
        ON CONFLICT (scope) DO UPDATE SET lease_id=excluded.lease_id,lease_until=excluded.lease_until
        WHERE c.expires_at<=clock_timestamp() AND c.lease_until<=clock_timestamp()
        RETURNING lease_id,envelope->'checkpoint' AS previous`,[scope])).rows;
      return lease;
    });
  }
  async function run(load) {
    if (typeof scope!=='string' || !scope.trim() || scope.length>512) throw Error();
    const deadline=Date.now()+7000;
    for (let attempt=0;attempt<12 && Date.now()<deadline;attempt++) {
      const row=await readOrClaim();
      if (row?.ready) return row.ready;
      if (!row?.lease_id) {
        await sleep(Math.min(100*2**attempt,800,deadline-Date.now()));
        continue;
      }
      
      
      const result=await load(row.previous ?? null);
      if (!valid(result)) throw Error();
      const {checkpoint,until,body,status}=result;
      const json=JSON.stringify({checkpoint,until,body,status});
      const [saved]=await repo.transaction(async tx=>(await tx.query(`UPDATE ${table}
        SET envelope=$3::jsonb,expires_at=to_timestamp($4::double precision/1000),
            lease_id=NULL,lease_until='-infinity'
        WHERE scope=$1 AND lease_id=$2 AND lease_until>clock_timestamp()
          AND to_timestamp($4::double precision/1000)>clock_timestamp()
        RETURNING envelope`,[scope,row.lease_id,json,until])).rows);
      return saved?.envelope;
    }
    throw Error();
  }
  
  let pending;
  return async function shared(load) {
    try {
      pending ??= run(load).finally(()=>{pending=null;});
      const result=await pending;
      if (!valid(result)) throw Error();
      return structuredClone(result);
    } catch { throw Error('QX_CACHE_UNAVAILABLE'); }
  };
}
return {sharedCache};
})();
const __ggModule8=(()=>{

const STAGE_TITLE='👑 STAGE STADIUM（舞台）';
function defaultStadiumLabel(position){
 if(!Number.isSafeInteger(position)||position<1)throw Error('INVALID_STADIUM_POSITION');
 if(position===1)return 'STAGE';
 let n=position-1,letters='';
 while(n>0){n--;letters=String.fromCharCode(65+n%26)+letters;n=Math.floor(n/26);}
 return letters;
}
function stadiumTitle(stadium,pad=false){
 if(stadium?.label==='STAGE')return STAGE_TITLE;
 const fallback=String(stadium?.number??'—');
 return 'STADIUM '+(stadium?.label||(pad?fallback.padStart(2,'0'):fallback));
}
function stadiumDestination(stadium){
 return stadium.label==='STAGE'?STAGE_TITLE:'Stadium '+(stadium.label||stadium.number);
}
return {STAGE_TITLE,defaultStadiumLabel,stadiumTitle,stadiumDestination};
})();
const __ggModule9=(()=>{
const {defaultStadiumLabel}=__ggModule8;
const fail=code=>{throw Error(code);};
function positive(value){if(!Number.isSafeInteger(value)||value<1)fail('POSITIVE_INTEGER_REQUIRED');return value;}
function stadiumConfig(id,number){positive(number);return{id,number,active:true,available:true,assignedJudge:null,backupJudge:null};}
function matchAt(snapshot,stadiumId){return snapshot.matches.find(m=>m.stadiumId===stadiumId&&!['complete','cancelled'].includes(m.status));}
function configureStadiums(input,command,snapshot,judges){
 const config=structuredClone(input),stadiums=config.stadiums,byId=id=>stadiums.find(s=>s.id===id);
 if(command.type==='quantity'){
  positive(command.quantity);
  if(Math.abs(command.quantity-stadiums.length)>256)fail('CONFIG_BATCH_TOO_LARGE'); 
  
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
   
   if(match?.status==='in_progress'&&p.assignedJudge!==undefined&&p.assignedJudge!==s.assignedJudge&&!command.handoverConfirmed)fail('JUDGE_HANDOVER_REQUIRED');
   Object.assign(s,next);
  }else if(command.type==='stadium_remove'){
   if(matchAt(snapshot,s.id))fail('STADIUM_BUSY');config.stadiums=stadiums.filter(x=>x.id!==s.id);if(!config.stadiums.length)fail('AT_LEAST_ONE_STADIUM');
  }else fail('INVALID_STADIUM_COMMAND');
 }
 return config;
}
function projectStadiums(config,snapshot,myEntryIds=[]){
 const mine=new Set(myEntryIds),names=new Map(snapshot.entries.map(e=>[e.id,e.displayName]));
 return config.stadiums.map(s=>{
  const m=matchAt(snapshot,s.id);let colour='grey';
  if(['called','in_progress'].includes(m?.status))colour=mine.has(m.a)||mine.has(m.b)?'gold':m.status==='called'?'red':'blue';
  const judge=config.judges?.find(j=>j.id===s.assignedJudge&&j.active);
  return{id:s.id,number:s.number,label:s.label||null,judgeName:judge?.displayName||null,active:s.active,available:s.available,colour,
   matchId:m?.id||null,playerA:m?names.get(m.a)||'TBC':'—',playerB:m?names.get(m.b)||'TBC':'—'};
 });
}
function personalCall(config,snapshot,myEntryIds){
 const mine=new Set(myEntryIds),stadiums=new Map(config.stadiums.map(s=>[s.id,s]));return snapshot.matches.filter(m=>['called','in_progress'].includes(m.status)&&stadiums.has(m.stadiumId)&&(mine.has(m.a)||mine.has(m.b))).map(m=>({matchId:m.id,status:m.status,stadiumId:m.stadiumId,stadiumNumber:stadiums.get(m.stadiumId).number,stadiumLabel:stadiums.get(m.stadiumId).label||null,callSequence:m.callSequence||1}));
}
function gridColumns(count,width){if(count<=1)return 1;if(width<360)return 2;if(count<=4)return 2;if(count<=6)return 3;return Math.min(count,width>=1100?Math.max(4,Math.floor(width/190)):width>=700?4:3);}
return {positive,stadiumConfig,matchAt,configureStadiums,projectStadiums,personalCall,gridColumns};
})();
const __ggModule7=(()=>{
const {defaultStadiumLabel}=__ggModule8;const {stadiumConfig}=__ggModule9;
function newTournamentRoom(count){
 const config=configFixture(count);
 config.stadiumNaming='stage-alpha';
 config.stadiums.forEach((stadium,index)=>{stadium.label=defaultStadiumLabel(index+1);});
 return config;
}
function configFixture(count){return {previewOnly:false,enabled:true,archived:false,slowModeSeconds:3,overlayEnabled:false,overlayPaused:false,strictMode:true,stadiums:Array.from({length:count},(_,i)=>stadiumConfig('stadium-'+(i+1),i+1)),judges:[]};}
return {newTournamentRoom,configFixture};
})();
const __ggModule6=(()=>{
const {newTournamentRoom}=__ggModule7;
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
function buildRoom({roomId,eventId,title,mode,players}) {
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
function isQueueX(state) {
  return state?.engine === 'queuex-chat' || state?.stage === 'queuex' || state?.queuex != null;
}
function queuexSnapshot(t) {
  return {id:t.id,title:t.title,status:t.status,phase:'queuex',controlReady:false,
    queuex:eventRef(t.queuex),round:0,rounds:0,revision:t.revision || 1,matches:[],
    entries:t.entries.map(e=>({id:e.id,playerId:null,displayName:e.name+(e.slot?' · '+e.slot:'')}))};
}
function checkAccess(config,actor,source,command) {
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
function publicQueueX(queuex,config) {
  const changes = [];
  for (const c of Array.isArray(config.queuexChanges) ? config.queuexChanges : []) {
    if (!states.has(c?.state) || !Number.isSafeInteger(c.at) || c.at <= 0) continue;
    if (c.state === 'completed' || c.state === 'cancelled') {
      changes.push({matchId:null,stadium:null,state:c.state,sides:[],at:c.at});
      continue;
    }
    if ((c.matchId != null && !validId(c.matchId)) || !validText(c.stadium)) continue;
    
    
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
return {buildRoom,isQueueX,queuexSnapshot,checkAccess,publicQueueX};
})();
const __ggModule5=(()=>{
const {buildRoom}=__ggModule6;
const secret=/qx_(?:test|live|app)_/i;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const select=`SELECT m.event_id,m.room_id,m.listed,
  (e.state @> jsonb_build_object('id',m.room_id,'queuexAuto',true,'engine','queuex-chat',
    'stage','queuex','queuex',jsonb_build_object('eventId',m.event_id,'mode','live'))
    AND r.config @> '{"queuexAuto":true,"previewOnly":false,"chatOnly":true}'
    AND r.config->'queuexListed'=to_jsonb(m.listed)) AS owned,
  (r.config @> '{"enabled":true,"archived":false}'
    AND e.state->>'status' IN ('live','ended')) AS active
  FROM queuex_auto_rooms m LEFT JOIN glory_events e ON e.id=m.room_id
  LEFT JOIN br_rooms r ON r.id=m.room_id WHERE m.scope=$1`;
function autoRooms(repo,scope) {
  if (typeof scope!=='string'||!/^[a-z0-9_-]{1,200}$/i.test(scope)||secret.test(scope))
    throw Error('INVALID_QUEUEX_HOST');
  async function lookup(roomId) {
    if (typeof roomId!=='string'||!uuid.test(roomId)) return null;
    return repo.transaction(async tx=>{
      const {rows:[r]}=await tx.query(select+' AND m.listed AND m.room_id=$2',[scope,roomId]);
      return r?.owned && r.active ? {eventId:r.event_id,roomId:r.room_id} : null;
    });
  }
  async function sync(events) {
    if (!Array.isArray(events)) throw Error('INVALID_QUEUEX_DIRECTORY');
    const wanted=new Map();
    for (const e of events) {
      if (!['live','upcoming','completed'].includes(e?.status) ||
          typeof e.id!=='string'||!/^evt_[\w-]{1,196}$/.test(e.id)||secret.test(e.id)||
          typeof e.name!=='string'||!e.name.trim()||e.name.length>200||secret.test(e.name)||
          /[\x00-\x1f\x7f]/.test(e.name)||e.is_test||e.test||e.isTest||
          (e.mode!=null&&e.mode!=='live')||(e.visibility!=null&&e.visibility!=='public'))
        throw Error('INVALID_QUEUEX_DIRECTORY');
      wanted.set(e.id,e);
    }
    return repo.transaction(async tx=>{
      
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('gg-qx-auto:'||$1::text,0))",[scope]);
      const {rows}=await tx.query(select+` AND (m.listed OR m.event_id IN
        (SELECT jsonb_array_elements_text($2::jsonb)))`,[scope,JSON.stringify([...wanted.keys()])]);
      const known=new Map(rows.map(r=>[r.event_id,r])),fresh=[],flips=[],result=[];
      for (const r of rows) {
        const listed=wanted.has(r.event_id);
        if (r.owned && listed!==r.listed) flips.push({id:r.room_id,listed});
      }
      for (const [eventId,e] of wanted) {
        const r=known.get(eventId);
        if (r && (!r.owned||!r.active)) continue;
        const roomId=r?.room_id ?? crypto.randomUUID();
        if (!r) {
          const {state,config}=buildRoom({roomId,eventId,title:e.name,mode:'live',players:[]});
          state.queuexAuto=true;
          config.queuexAuto=config.queuexListed=true;
          fresh.push({roomId,eventId,state,config});
        }
        result.push({...e,roomId});
      }
      
      if (fresh.length) {
        const data=JSON.stringify(fresh);
        await tx.query(`INSERT INTO glory_events(id,state)
          SELECT x->>'roomId',x->'state' FROM jsonb_array_elements($1::jsonb) x`,[data]);
        await tx.query(`INSERT INTO br_rooms(id,config)
          SELECT x->>'roomId',x->'config' FROM jsonb_array_elements($1::jsonb) x`,[data]);
        await tx.query(`INSERT INTO queuex_auto_rooms(scope,event_id,room_id)
          SELECT $1,x->>'eventId',x->>'roomId' FROM jsonb_array_elements($2::jsonb) x`,[scope,data]);
      }
      if (flips.length) {
        const changes=JSON.stringify(flips);
        const changed=await tx.query(`UPDATE br_rooms r SET
          config=jsonb_set(r.config,'{queuexListed}',to_jsonb(f.listed)),revision=r.revision+1
          FROM jsonb_to_recordset($1::jsonb) AS f(id text,listed boolean)
          WHERE r.id=f.id AND r.config @> '{"queuexAuto":true,"previewOnly":false,"chatOnly":true}'
          RETURNING r.id`,[changes]);
        if (changed.rows.length!==flips.length) throw Error('QUEUEX_ROOM_MISMATCH');
        await tx.query(`UPDATE queuex_auto_rooms m SET listed=f.listed
          FROM jsonb_to_recordset($2::jsonb) AS f(id text,listed boolean)
          WHERE m.scope=$1 AND m.room_id=f.id`,[scope,changes]);
      }
      return result;
    });
  }
  return {sync,lookup};
}
return {autoRooms};
})();
const __ggModule37=(()=>{
// Explicit public projection only. Stage names and round labels are hints,
// never copied from the host payload to a spectator's browser.
const words = s => typeof s === 'string' ? s.slice(0,160).toLowerCase().replace(/[_-]+/g,' ').trim() : '';
const num = (n,max=64) => Number.isInteger(n) && n > 0 && n <= max ? n : null;
const clean = s => typeof s === 'string' && s.length <= 160 &&
  !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(s) ? s.trim() : '';
const valid = (id,prefix) => typeof id === 'string' && id.startsWith(prefix) &&
  /^[\w-]{5,184}$/.test(id) && !/qx_(test|live|app)_/i.test(id);
const stageWords = s => [s,s?.type,s?.format,s?.name,s?.label,s?.key,s?.slug].map(words).filter(Boolean).join(' ');
const swiss = /\b(swiss|qualifiers?|qualifying|prelims?|group stage)\b/;
const cut = /\b(top\s*cut|cut|top\s*\d+|bracket|playoffs?|knockout|elimination|finals?|quarterfinals?|semifinals?)\b/;
const other = /\b(double elimination|round robin|losers?|consolation|placements?)\b/;

function progressFormat(e) {
  const f=e?.format, format=stageWords(f);
  const swissRounds=num(e?.swiss_rounds ?? f?.swiss_rounds ?? f?.swiss?.rounds);
  const cutSize=num(e?.top_cut_size ?? f?.top_cut_size ?? e?.top_cut?.size ?? f?.top_cut?.size,1024);
  const onlyCut=!swissRounds && !swiss.test(format) && !other.test(format) &&
    (cut.test(format) || (!format && /\btop\s*(cut|\d+)\b/.test(words(e?.name)) && !/swiss/.test(words(e?.name))));
  return {swissRounds,cutSize,onlyCut,bracket:!!(f?.type || f?.label),other:other.test(format) && !swiss.test(format),
    afterSwiss:!!(swissRounds && (cutSize || cut.test(format)) && !other.test(format))};
}

function player(p) {
  return {id:valid(p?.id,'ply_') ? p.id : null,name:p ? clean(p.blader_name) || 'GG Player' : '',
    score:Number.isSafeInteger(p?.score) && p.score>=0 ? p.score : null};
}

function progressMatch(m,eventId) {
  if (!valid(m?.id,'mat_') || (m.event_id!=null && m.event_id!==eventId)) return null;
  const sides=[player(m.player1),player(m.player2)];
  const winnerId=sides.filter(s=>s.id && s.id===m.winner_id).length===1 ? m.winner_id : null;
  const state=m.status==='completed' ? m.bye ? 'bye' : 'completed' :
    m.status==='called' ? 'called' : m.status==='in_progress' ? 'playing' :
    ['pending','waiting','scheduled','open','ready'].includes(m.status) ? 'pending' : null;
  if (!state) return null;
  const label=words(m.round?.label), stage=stageWords(m.stage);
  const info=stage+' '+label;
  const third=/\b(3rd|third|bronze)\b(?!\s+round)/.test(info);
  const field=info.match(/\b(?:round of|top)\s*(\d+)\b/);
  const size=third ? null : /\b(quarter ?finals?|qf)\b/.test(info) ? 8 :
    /\b(semi ?finals?|sf)\b/.test(info) ? 4 :
    /(?:^|\s)(?:grand )?finals?$/.test(label) || /^grand finals?$/.test(stage) ? 2 : num(Number(field?.[1]),1024);
  const stageType=third ? 'third' : other.test(info) ? 'unknown' :
    swiss.test(label) ? 'swiss' : size || cut.test(label) ? 'cut' :
    swiss.test(stage) ? 'swiss' : cut.test(stage) ? 'cut' : 'regular';
  const round=num(m.round?.number ?? m.round) ?? num(Number(label.match(/\b(?:round|r)\s*(\d+)\b/)?.[1]));
  return {matchId:m.id,stage:stageType,round,size,state,stadium:clean(m.stadium)||null,sides,
    winnerId:state==='completed'||state==='bye' ? winnerId : null};
}

function progressBoard(format,rows,queueRows,floor,partial) {
  const fixtures=new Map(rows.map(m=>[m.matchId,m]));
  const seats=new Map((floor?.stadiums || []).filter(s=>s.matchId && ['called','playing'].includes(s.state))
    .map(s=>[s.matchId,s]));
  for (const q of queueRows) {
    if (!fixtures.has(q.matchId) && (partial || seats.has(q.matchId))) fixtures.set(q.matchId,q);
  }
  const all=[...fixtures.values()];
  const cutSize=format.cutSize || Math.max(0,...all.filter(m=>m.stage==='cut').map(m=>m.size||0)) || null;
  const limit=format.swissRounds || 4;
  const matches=all.map(m=>{
    let {stage,round,state,stadium,sides}=m;
    if (stage==='regular') {
      stage=format.onlyCut || (format.afterSwiss && round>limit) ? 'cut' :
        format.other || !round || round>limit ? 'unknown' : 'swiss';
    }
    if (!round && stage==='cut' && cutSize && m.size) round=num(Math.log2(cutSize/m.size)+1);
    if (!round && stage!=='third') stage='unknown';
    const seat=seats.get(m.matchId);
    if (seat && state!=='completed' && state!=='bye' && sides.every((p,i)=>p.id && p.id===seat.sides?.[i]?.id)) {
      if (seat.state==='playing' || state!=='playing') {
        state=seat.state;
        stadium=clean(seat.name)||stadium;
        sides=sides.map((p,i)=>({...p,score:player(seat.sides[i]).score ?? p.score}));
      }
    }
    return {matchId:m.matchId,stage,round,state,stadium,sides,winnerId:m.winnerId,...(m.size ? {size:m.size} : {})};
  });
  return {swissRounds:format.swissRounds || (format.onlyCut ? 0 : 4),cutSize,currentRound:num(format.currentRound),matches,partial:!!partial};
}
return {progressFormat,progressMatch,progressBoard};
})();
const __ggModule11=(()=>{
const {progressFormat, progressMatch, progressBoard}=__ggModule37;

// One operator-selected event per broadcast. Never take a URL or event ID from the viewer.
const label = value => typeof value === 'string' ? value : '';
const number = value => Number.isSafeInteger(value) ? value : null;
function publicEvent(data, eventId, ggSpectators = false) {
  // An entry code gates registration. Only the verified GG host may relay
  // a started code-required event. Never return codes, sign-up data or links.
  const coded = ggSpectators && data?.visibility === 'code_required' &&
    ['live','completed'].includes(data.status) && !data.test && !data.is_test && !data.isTest &&
    (data.mode == null || data.mode === 'live');
  if (!data || data.id !== eventId || (!coded && data.visibility !== 'public') ||
      !['live', 'upcoming', 'completed'].includes(data.status) || !label(data.name)) return null;
  let url;
  try { url = new URL(data.url); } catch { return null; }
  if (!['https://queuex.co', 'https://qxc.app', 'https://www.queuex.co'].includes(url.origin)
      || url.username || url.password) return null;
  url.search = url.hash = '';
  const signup = data.status === 'upcoming' && number(data.players_count) !== null && data.players_count >= 0
    ? {entries:data.players_count, capacity:number(data.capacity) > 0 ? data.capacity : null} : {};
  if (data.status === 'upcoming' && ['open','not_open','closed'].includes(data.registration))
    signup.registration = data.registration;
  return {id: eventId, name: data.name, status: data.status, ...(coded ? {} : {url:url.href}), ...signup,
    start: Number.isFinite(Date.parse(data.starts_at)) ? data.starts_at : null};
}

function pairing(match) {
  const side = p => ({id: typeof p?.id==='string' && /^ply_[0-9a-zA-Z_-]{1,180}$/.test(p.id) && !/qx_(test|live|app)_/i.test(p.id) ? p.id : null,
    name: !p ? '' : safe(p.blader_name) ? p.blader_name : 'GG Player', score: number(p?.score)});
  return [side(match?.player1), side(match?.player2)];
}

// Before the event starts, show unoccupied stadiums only. Never announce early
// pairings, even if the provider switches to live between these two requests.
function preStart(data) {
  if (data?.event_status !== 'upcoming' || !Array.isArray(data.stadiums)) return null;
  const stadiums = data.stadiums.filter(s => s?.state === 'open' && s.match === null && label(s.name).trim())
    .map(s => ({name:s.name, state:'open', sides:[]}));
  return stadiums.length ? {stadiums, count:null, waiting:[]} : null;
}

const publicFixture = (value,eventId,showCoded) =>
  (value?.event_id==null || value.event_id===eventId) &&
  (value?.event_status==null || ['live','completed'].includes(value.event_status)) &&
  (value?.visibility==null || value.visibility==='public' || (showCoded && value.visibility==='code_required'));

function queue(data,eventId,withProgress,showCoded) {
  if (data?.event_status !== 'live' || !Array.isArray(data.stadiums) ||
      !Array.isArray(data.waiting) || !publicFixture(data,eventId,showCoded)) return null;
  const eligible=m=>validMatch(m,eventId) && publicFixture(m,eventId,showCoded);
  const stadiums=data.stadiums.filter(s=>['playing','called','open'].includes(s?.state) &&
    (!withProgress || (safe(s.name) && (s.state==='open' ? s.match==null : eligible(s.match)))));
  const waiting=withProgress ? data.waiting.filter(w=>eligible(w?.match)) : data.waiting;
  // Internal identity checks for the secondary feed. Do not publish the lookup.
  const rounds = new Map();
  for (const {match:m} of [...stadiums,...waiting.slice(0,25)].filter(Boolean)) {
    if (!m?.id || typeof m.id !== 'string') continue;
    rounds.set(m.id,rounds.has(m.id) || m.bye === true ||
      (m.event_id != null && m.event_id !== eventId) ? null : number(m.round?.number));
  }
  const queueRows = withProgress ? [
    ...stadiums.filter(s=>s.state!=='open'),
    ...waiting.slice(0,800)
  ].slice(0,800).map(item=>progressMatch(item?.match,eventId)).filter(Boolean) : undefined;
  return {rounds,queueRows,floor:{
    stadiums: stadiums.map(s => ({matchId:label(s.match?.id), name: label(s.name), state: s.state, sides: pairing(s.state === 'open' ? null : s.match)})),
    count: number(data.waiting_count),
    waiting: waiting.slice(0, 25).map(w => ({matchId:label(w.match?.id), position: number(w.position), sides: pairing(w.match)}))
  }};
}

function standings(result) {
  if (!Array.isArray(result?.data)) return null;
  return {final: result.final === true, rows: result.data.map(s => ({
    rank: number(s.rank), shared: s.rank_shared === true, player: safe(s.blader_name) ? s.blader_name : 'GG Player',
    wins: number(s.wins), losses: number(s.losses), ties: number(s.ties), diff: number(s.points_diff)
  }))};
}

const safe = value => typeof value === 'string' && value.trim() && value.length <= 160 &&
  !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(value);
const validMatch = (m,eventId) => m && m.bye !== true && (m.event_id == null || m.event_id === eventId) &&
  typeof m.id === 'string' && /^mat_[\w-]{1,180}$/.test(m.id) && !/qx_(test|live|app)_/i.test(m.id);
const validPage = (result,eventId) => Array.isArray(result?.data) && result.data.length <= 100 &&
  (result.event_id == null || result.event_id === eventId);
// The cut can restart at round 1. The existing four-result strip must remain
// score-only even when the private checkpoint also carries bracket positions.
const isCut = m => m.stage==='cut' || m.stage==='third';
const latest = rows => [...rows.values()].sort((a,b)=>isCut(b)-isCut(a) || (b.round ?? 0)-(a.round ?? 0))
  .slice(0,4).map(({matchId,round,stadium,sides})=>({matchId,round,stadium,
    sides:sides.map(({name,score})=>({name,score}))}));

// /matches has round numbers, not completion times. Keep the confirmed score
// separate from live calls. Never derive a winner or an arrival time.
function collectFinals(rows,data,eventId) {
  const side = p => ({name:safe(p.blader_name) ? p.blader_name.trim() : 'GG Player',score:p.score});
  for (const m of data) {
    if (m?.status !== 'completed' || !validMatch(m,eventId) ||
        ![m.player1,m.player2].every(p => Number.isSafeInteger(p?.score) && p.score >= 0)) continue;
    rows.set(m.id,{matchId:m.id,round:number(m.round?.number),stadium:safe(m.stadium) ? m.stadium.trim() : null,
      sides:[side(m.player1),side(m.player2)]});
  }
}

async function completedResults(read,eventId) {
  const rows = new Map(), seen = new Set();
  const signal = AbortSignal.timeout(1800);
  // Bound the optional lookup and its total deadline even on a very large event.
  let cursor = null;
  for (let page=0; page<4; page++) {
    const path = '/matches?status=completed&limit=100' + (cursor ? '&cursor='+encodeURIComponent(cursor) : '');
    const result = await read(path,signal);
    if (!validPage(result,eventId)) return [];
    collectFinals(rows,result.data,eventId);
    cursor = result.next_cursor;
    if (cursor == null) break;
    if (typeof cursor !== 'string' || !cursor || cursor.length>1024 || seen.has(cursor)) return [];
    seen.add(cursor);
  }
  return latest(rows);
}

// Never promote an unassigned fixture, infer a call from a start, or replay a
// snapshot over a newer queue. Only the queue supplies names and seat identity.
function activeRows(data,eventId) {
  const rows = [], ids = new Set(), duplicates = new Set();
  for (const m of data) {
    if (!validMatch(m,eventId)) continue;
    if (ids.has(m.id)) duplicates.add(m.id);
    ids.add(m.id);
    if (!['called','in_progress'].includes(m.status) || !safe(m.stadium) ||
        !(number(m.round?.number)>0)) continue;
    const players=[m.player1,m.player2];
    const playing=m.status==='in_progress';
    if (!players.every(p=>typeof p?.id==='string' && /^ply_[\w-]{1,180}$/.test(p.id) &&
      !/qx_(test|live|app)_/i.test(p.id) && (!playing || (Number.isSafeInteger(p.score) && p.score>=0))) ||
        players[0].id===players[1].id) continue;
    rows.push({id:m.id,stadium:m.stadium,round:m.round.number,playing,
      players:players.map(p=>({id:p.id,score:playing?p.score:null}))});
  }
  return rows.filter(r=>!duplicates.has(r.id) && rows.filter(o=>o.stadium===r.stadium).length===1);
}

function mergeLive(snapshot,active,finals) {
  if (!snapshot) return null;
  const {rounds}=snapshot;
  const floor=structuredClone(snapshot.floor);
  const busy=new Set();
  for (const seat of floor.stadiums) {
    if (finals.has(seat.matchId)) Object.assign(seat,{state:'open',matchId:'',sides:[]});
    if (seat.state!=='open') for (const p of seat.sides) busy.add(p.id);
  }
  const moved=new Set();
  for (const m of active) {
    if (finals.has(m.id) || rounds.get(m.id)!==m.round) continue;
    const seats=floor.stadiums.filter(s=>s.name===m.stadium);
    if (seats.length!==1) continue;
    const seat=seats[0];
    const vacant=seat.state==='open' && !seat.matchId;
    const source=vacant ? floor.waiting.find(w=>w.matchId===m.id) : seat;
    if (source?.matchId!==m.id || (seat.state==='playing' && !m.playing) ||
        !source.sides.every((p,i)=>safe(p.name) && p.id===m.players[i].id &&
          (!vacant || !busy.has(p.id)) &&
          (seat.state!=='playing' || p.score==null || m.players[i].score>=p.score))) continue;
    Object.assign(seat,{matchId:m.id,state:m.playing?'playing':'called',
      sides:source.sides.map((p,i)=>({...p,score:m.players[i].score}))});
    moved.add(m.id);
    for (const p of seat.sides) busy.add(p.id);
  }
  const waiting=floor.waiting.filter(w=>!moved.has(w.matchId) && !finals.has(w.matchId));
  if (floor.count!=null) floor.count=Math.max(0,floor.count-floor.waiting.length+waiting.length);
  return {...floor,waiting};
}

// The official unpaged bracket carries each round once. Keep the same bounds
// as the cursor feed and retain any more specific per-match round information.
function bracketSnapshot(result,eventId,showCoded) {
  if (!publicFixture(result,eventId,showCoded)) return {blocked:true};
  if (!result?.event_status || !Array.isArray(result.data)) return null;
  const data=[];
  let partial=result.data.length>800;
  outer: for (const round of result.data.slice(0,800)) {
    if (!publicFixture(round,eventId,showCoded)) return {blocked:true};
    if (!Array.isArray(round?.matches)) return null;
    for (const match of round.matches) {
      if (data.length===800) { partial=true; break outer; }
      if (!publicFixture(match,eventId,showCoded)) return {blocked:true};
      data.push({...match,round:{
        number:number(match?.round?.number) ?? number(match?.round) ?? number(round.number),
        label:label(match?.round?.label) || label(round.label)
      }});
    }
  }
  if (data.length && !data.some(m=>progressMatch(m,eventId))) return null;
  const n=number(result.current_round);
  return {data,next_cursor:null,partial,currentRound:n>0 && n<=64 ? n : null};
}

// One snapshot feeds the bracket, confirmed results and faster score checks.
// A cursor is used only to construct the next GET. Never checkpoint it or any
// unprojected matches. A truncated snapshot cannot promote calls on the floor.
async function progressFeed(read,eventId,confirmed,preferBracket,showCoded) {
  const signal=AbortSignal.timeout(3000);
  const unique=new Map(), seen=new Set();
  let bracket=null;
  if (preferBracket) {
    try { bracket=bracketSnapshot(await read('/bracket',signal),eventId,showCoded); }
    catch { /* Unsupported endpoints use /matches within the same timeout and rate limit. */ }
    if (bracket?.blocked) return {blocked:true};
  }
  let cursor=null, partial=!!bracket?.partial || signal.aborted;
  for (let page=0;page<8 && !signal.aborted;page++) {
    let result;
    try {
      const path='/matches?limit=100'+(cursor ? '&cursor='+encodeURIComponent(cursor) : '');
      result=bracket ?? await read(path,signal);
    } catch { partial=true; break; }
    if (!bracket && (!validPage(result,eventId) || !publicFixture(result,eventId,showCoded))) {
      partial=true;
      break;
    }
    for (const m of result.data) {
      const row=publicFixture(m,eventId,showCoded) && progressMatch(m,eventId);
      if (!row) { partial=true; continue; }
      const previous=unique.get(row.matchId);
      if (previous) {
        // Pages may overlap as the event changes. Do not decide which of
        // two conflicting updates was newer without provider timestamps.
        if (JSON.stringify(previous.row)!==JSON.stringify(row)) previous.conflict=true;
        partial=true;
      } else unique.set(row.matchId,{row,raw:m});
    }
    cursor=result.next_cursor;
    if (cursor==null) {
      if (cursor===undefined && result.data.length===100) partial=true;
      break;
    }
    if (typeof cursor!=='string' || !cursor.trim() || cursor.length>1024 ||
        seen.has(cursor) || page===7 || signal.aborted) { partial=true; break; }
    seen.add(cursor);
  }
  // Explicit resets and removals on a complete read release old finals.
  // A lagging call alone must never put a finished game back on the floor.
  if (!partial) {
    for (const id of confirmed.keys()) {
      const state=unique.get(id)?.row.state;
      if (!state || state==='pending' || state==='bye') confirmed.delete(id);
    }
  }
  const rows=[], raw=[];
  for (const {row,raw:m,conflict} of unique.values()) {
    if (conflict) continue;
    if (row.state==='completed' && row.sides.every(p=>p.score!=null))
      confirmed.set(row.matchId,row);
    const final=confirmed.get(row.matchId);
    rows.push(final?.state==='completed' ? final : row);
    raw.push(m);
  }
  if (partial) {
    for (const final of confirmed.values()) {
      if (rows.length>=800) break;
      if (final.state==='completed' && !unique.has(final.matchId)) rows.push(final);
    }
  }
  return {rows,partial,currentRound:bracket?.currentRound ?? null,
    paginated:seen.size>0,active:partial ? [] : activeRows(raw,eventId)};
}

function createBoard({key, eventId, request = fetch, now = Date.now, fastMatches = true, checkpoint = null, withProgress = false, ggSpectators = false}) {
  const configured = /^qx_(test|live)_[A-Za-z0-9_-]+$/.test(key) && /^evt_[A-Za-z0-9_-]+$/.test(eventId);
  const cache = new Map();
  let retryAt = 0, firstLive, paginated=false, format;
  const small = new WeakSet(), confirmed = new Map();
  const test = configured && key.startsWith('qx_test_');
  // Only the private server cache can supply a checkpoint. Restore each
  // resource's original deadline so cold workers keep the staggered reads.
  if (configured && checkpoint?.version===1 && checkpoint.eventId===eventId && checkpoint.test===test) {
    retryAt=checkpoint.retryAt;
    firstLive=checkpoint.firstLive;
    paginated=checkpoint.paginated;
    if (withProgress) format=checkpoint.format;
    for (const [id,row] of checkpoint.confirmed) confirmed.set(id,row);
    for (const {path,started,until,value,failed,fast} of checkpoint.entries) {
      if (until<=now()) continue;
      if (path==='' && fast && fastMatches && value) small.add(value);
      const restored=path==='/queue' && value ? {...value,rounds:new Map(value.rounds)} : value;
      cache.set(path,{started,until,task:Promise.resolve(restored),failed});
    }
  }
  async function capture() {
    const entries=[];
    for (const [path,entry] of cache) {
      if (entry.until<=now()) continue;
      let value=null, failed=!!entry.failed;
      try { value=await entry.task; } catch { failed=true; }
      if (path==='/queue' && value) value={...value,rounds:[...value.rounds]};
      entries.push({path,value,started:entry.started,until:entry.until,failed,fast:small.has(value)});
    }
    const visible=entries.some(e=>e.path==='' && e.value && !e.failed);
    return {version:1,eventId,test,retryAt,firstLive:visible ? firstLive : undefined,
      ...(withProgress && visible ? {format} : {}),
      paginated:visible && paginated,confirmed:visible ? [...confirmed].slice(withProgress ? -800 : -100) : [],
      entries:visible ? entries : entries.filter(e=>e.path==='')};
  }

  async function read(path,signal=AbortSignal.timeout(4000)) {
    if (retryAt > now()) throw Error('paused');
    const response = await request('https://api.queuex.co/v1/events/' + eventId + path, {
      method: 'GET', headers: {Authorization: 'Bearer ' + key, Accept: 'application/json'},
      signal, redirect: 'error'
    });
    if (!response.ok) {
      if ([401,403,429].includes(response.status)) {
        const retry = Number(response.headers.get('Retry-After')) || 60;
        retryAt = Math.max(retryAt, now() + Math.max(15, retry) * 1000);
      }
      throw Error('upstream');
    }
    return response.json();
  }
  // A single in-flight request per resource per warm worker. Do not cache raw upstream data.
  async function cached(cacheKey, ttl, load) {
    const hit = cache.get(cacheKey);
    if (hit && hit.until > now()) {
      if (hit.failed) throw Error('unavailable');
      return hit.task;
    }
    if (retryAt > now()) throw Error('paused');
    const started = now();
    const entry = {started, until: Infinity, task: null};
    entry.task = (async () => {
      const value = await load();
      entry.until = started + (typeof ttl === 'function' ? ttl(value) : ttl);
      return value;
    })().catch(() => {
      entry.until = now() + 15000;
      throw Error('unavailable');
    });
    cache.set(cacheKey, entry);
    return entry.task;
  }
  const get = (path,ttl,project,cacheKey=path) => cached(cacheKey,ttl,async()=>project(await read(path)));

  // Refresh signup counts and detect kickoff without increasing idle stadium or live event requests.
  const eventTtl = event => event?.status === 'upcoming' ? 15000 : 60000;
  // Viewers joining mid-cycle should wait only for the remainder of the shared cache.
  const refreshAfter = path => Math.max(0, Math.min(15000, (cache.get(path)?.until ?? Infinity) - now()));
  const currentEvent = () => configured ? get('', eventTtl, r => {
    const event=publicEvent(r.data,eventId,ggSpectators && !test);
    if (withProgress) format=event && event.status!=='upcoming' ? progressFormat(r.data) : undefined;
    const n=number(r.data?.players_count);
    if (fastMatches && event?.status==='live' && n>=2 && n<=32) small.add(event);
    return event;
  }) : Promise.resolve(null);

  function liveMatches() {
    // No background work. The first viewer after the five-second offset starts
    // this worker's shared read. A multi-page event falls back to bounded finals.
    if (now()<firstLive+5000) return null;
    return cached('live-matches',10000,async()=>{
      const result=await read('/matches?limit=100',AbortSignal.timeout(1800));
      if (!validPage(result,eventId)) return [];
      if (result.next_cursor!=null || (result.data.length===100 && result.next_cursor===undefined)) {
        paginated=true;
        return [];
      }
      collectFinals(confirmed,result.data,eventId);
      return activeRows(result.data,eventId);
    }).catch(()=>[]);
  }
  function fixtures(path,live,fast,showCoded) {
    if (fast && now()<firstLive+5000) return null;
    return cached(path, feed=>!live ? 60000 : fast && !feed.paginated ? 10000 : 15000, async()=>{
      const feed=await progressFeed(read,eventId,confirmed,format?.bracket,showCoded);
      if (feed.paginated) paginated=true;
      return feed;
    }).catch(()=>null);
  }
  const handler = async req => {
    const origin = req.headers.get('Origin');
    const headers = {
      'Access-Control-Allow-Origin': ['https://gaminggenius.my', 'https://www.gaminggenius.my',
        'https://kaedota.github.io'].includes(origin) ? origin : 'https://gaminggenius.my',
      'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'apikey',
      'Vary': 'Origin', 'Cache-Control': 'no-store'
    };
    const reply = (data, status = 200) => Response.json(data, {status, headers});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
    if (req.method !== 'GET') return reply({error:'read_only'}, 405);
    if (!configured) return reply({error:'not_configured'}, 503);
    try {
      const event = await currentEvent();
      if (!event) return reply({event:null});
      if (event.status === 'upcoming') {
        const floor = await get('/queue', 60000, r => preStart(r.data), 'pre-start').catch(() => null);
        return reply({test, event, floor, table:null, refreshAfterMs:refreshAfter('')});
      }
      const live = event.status === 'live';
      const showCoded = ggSpectators && !test && !event.url;
      const fast=small.has(event) && !paginated;
      if (fast) firstLive ??= now();
      const finals=()=>cached('results',live ? 15000 : 60000,()=>completedResults(read,eventId)).catch(()=>[]);
      const feedPath=live ? 'fixtures-live' : 'fixtures-final';
      const [snapshot, table, matches] = await Promise.all([
        live ? get('/queue',15000,r=>queue(r.data,eventId,withProgress,showCoded)).catch(()=>null) : null,
        get('/standings',live ? 15000 : 60000,standings).catch(()=>null),
        withProgress ? fixtures(feedPath,live,fast,showCoded) : fast ? liveMatches() : finals()
      ]);
      if (withProgress && matches?.blocked) return reply({event:null});
      let floor=snapshot?.floor ?? null, results, refreshAfterMs;
      if (withProgress || (fast && !paginated)) {
        // Compare request generations, not provider timestamps (there are none).
        const path=withProgress ? feedPath : 'live-matches';
        const matchRead=cache.get(path);
        const newer=matchRead?.started > cache.get('/queue')?.started;
        const active=withProgress ? matches?.active : matches;
        floor=mergeLive(snapshot,newer ? active || [] : [],confirmed);
        results=latest(confirmed);
        refreshAfterMs=Math.min(refreshAfter('/queue'),refreshAfter('/standings'),
          matchRead ? refreshAfter(path) : Math.max(0,firstLive+5000-now()));
      } else {
        results=fast ? await finals() : matches;
        // Keep already-confirmed results through the handoff if the paginated
        // or final endpoint is lagging or temporarily unavailable.
        if (confirmed.size) {
          for (const row of results) confirmed.set(row.matchId,row);
          results=latest(confirmed);
        }
        refreshAfterMs=Math.min(refreshAfter('/queue'),refreshAfter('/standings'),refreshAfter('results'));
      }
      if (live) {
        refreshAfterMs=Math.min(refreshAfterMs,refreshAfter(''));
        if (retryAt>now()) refreshAfterMs=Math.min(15000,retryAt-now());
      }
      const progress=withProgress
        ? progressBoard({...format,currentRound:matches?.currentRound ?? null},
          matches?.rows ?? [...confirmed.values()].filter(m=>m.state==='completed'),
          snapshot?.queueRows ?? [],floor,matches?.partial ?? true)
        : undefined;
      return reply({test,event,floor,table,results,progress,...(live ? {refreshAfterMs} : {})});
    } catch {
      return reply({error:'unavailable'}, 503);
    }
  };
  return Object.assign(handler, { currentEvent, capture });
}
return {publicEvent,createBoard};
})();
const __ggModule10=(()=>{
const {createBoard}=__ggModule11;

// Invoked only after the native room's access checks. No viewer controls
// which upstream event, host key, or cache namespace is used.
function createRoomBoard({key,eventId,roomId,shared,now=Date.now,request=fetch,ggSpectators=false}) {
  const mode=key?.startsWith('qx_test_') ? 'test' : 'live';
  const enabled=/^qx_(live|test)_[\w-]+$/.test(key) && /^evt_[\w-]{1,196}$/.test(eventId) &&
    /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(roomId);
  let last, inflight;
  async function load(checkpoint) {
    const worker=createBoard({key,eventId,checkpoint,now,request,withProgress:true,ggSpectators});
    const response=await worker(new Request('https://gg.invalid/board'));
    const body=await response.json();
    const until=now()+Math.max(500,Math.min(15000,body.refreshAfterMs ?? 15000));
    return {until,body,status:response.status,checkpoint:await worker.capture()};
  }
  return async room=>{
    if (!enabled || room?.id!==roomId || room.archived!==false ||
        room.queuex?.mode!==mode || room.queuex.eventId!==eventId) return null;
    if (!last || last.until<=now()) {
      inflight ??= shared(load).finally(()=>{inflight=null;});
      last=await inflight;
    }
    if (last.until<=now() || last.status!==200 || last.body?.event?.id!==eventId ||
        last.body.test!==(mode==='test')) return null;
    // Keep refresh metadata absolute so unchanged snapshots retain a stable digest.
    const {refreshAfterMs,...board}=last.body;
    return {...board,nextRefreshAt:last.until};
  };
}
return {createRoomBoard};
})();
const __ggModule3=(()=>{
const {sharedCache}=__ggModule4;const {autoRooms}=__ggModule5;const {createRoomBoard}=__ggModule10;const {publicEvent}=__ggModule11;
const slug='gaminggenius', ttl=60000;
const invalid=()=>{throw Error('QUEUEX_UNAVAILABLE');};
const hidden=()=>{throw Error('PUBLIC_EVENT_REQUIRED');};
const secret=/qx_(live|test|app)_/i;
const sortTime=e=>Date.parse(e.start)||0;
function card(raw) {
  if (raw.test||raw.is_test||raw.isTest||
      (raw.mode!=null && raw.mode!=='live')||
      !['live','upcoming','completed'].includes(raw.status)) return null;
  const event=publicEvent(raw,raw.id,true);
  if (!event || !event.name.trim() || event.name.length>200 ||
      secret.test(event.name) || /[\x00-\x1f\x7f]/.test(event.name)) return null;
  const {url,...item}=event;
  item.name=item.name.trim();
  item.start=item.start ? new Date(item.start).toISOString() : null;
  return item;
}
function createAutoQueueX({repo,key,hostSlug,now=Date.now,request=fetch,
  rooms=autoRooms(repo,slug),cache=sharedCache,makeBoard=createRoomBoard}) {
  if (hostSlug!==slug || !/^qx_live_[\w-]+$/.test(key)) invalid();
  const shared=cache(repo,'directory:live:'+slug);
  const readers=new Map();
  let current, pending;

  async function load() {
    const signal=AbortSignal.timeout(5500);
    let delay=ttl;
    async function get(path) {
      const res=await request('https://api.queuex.co/v1/'+path,{
        method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},
        signal,redirect:'error'
      });
      if (!res.ok) {
        const wait=Number(res.headers.get('Retry-After'));
        if (res.status===429 && Number.isSafeInteger(wait) && wait>0)
          delay=Math.max(delay,Math.min(86400,wait)*1000);
        invalid();
      }
      return res.json();
    }
    try {
      const {data:host}=await get('host');
      if (host?.slug!==slug || host.mode!=='live') invalid();
      const found=[],seen=new Set(),cursors=new Set();
      let cursor=null;
      do {
        
        if (cursors.size>=8) invalid();
        const page=await get('events?limit=100'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
        if (!Array.isArray(page?.data) || page.data.length>100) invalid();
        for (const e of page.data) {
          if (typeof e?.id!=='string'||!/^evt_[\w-]{1,196}$/.test(e.id)||
              secret.test(e.id)||seen.has(e.id)) invalid();
          seen.add(e.id);
          const item=card(e);
          if (item) found.push(item);
        }
        cursor=page.next_cursor;
        if (cursor!==null) {
          if (typeof cursor!=='string'||!cursor||cursor.length>1024||cursors.has(cursor)) invalid();
          cursors.add(cursor);
        }
      } while (cursor);
      const live=found.filter(e=>e.status==='live');
      const upcoming=found.filter(e=>e.status==='upcoming').sort((a,b)=>sortTime(a)-sortTime(b));
      const recent=found.filter(e=>e.status==='completed').sort((a,b)=>sortTime(b)-sortTime(a)).slice(0,4);
      const events=await rooms.sync([...live,...upcoming,...recent]);
      return {status:200,until:now()+ttl,body:{events},checkpoint:null};
    } catch {
      
      return {status:503,until:now()+delay,body:{error:'QUEUEX_UNAVAILABLE'},checkpoint:null};
    }
  }

  async function snapshot() {
    if (!current || current.until<=now()) {
      pending ??= shared(load).then(result=>{
        current=result;
        const active=new Set(result.body?.events?.map(e=>e.roomId));
        for (const id of readers.keys()) if (!active.has(id)) readers.delete(id);
        return result;
      }).catch(invalid).finally(()=>{pending=null;});
      await pending;
    }
    if (current.status!==200 || current.until<=now() || !Array.isArray(current.body?.events)) invalid();
    return current;
  }
  async function list() {
    const result=await snapshot();
    return {events:result.body.events,hostUrl:'https://queuex.co/host/'+slug,
      refreshAfterMs:Math.max(1000,Math.min(ttl,result.until-now()))};
  }
  async function resolve(room) {
    if (!room?.queuex?.auto || room.queuex.mode!=='live' || room.archived!==false) hidden();
    const result=await snapshot();
    const event=result.body.events.find(e=>e.roomId===room.id && e.id===room.queuex.eventId);
    if (!event) hidden();
    return {event,until:result.until};
  }
  async function read(room) {
    const {event}=await resolve(room);
    const {roomId,id:eventId}=event;
    if (!readers.has(roomId)) {
      readers.set(roomId,makeBoard({key,roomId,eventId,now,request,ggSpectators:true,
        shared:cache(repo,'auto:live:'+roomId+':'+eventId)}));
    }
    return readers.get(roomId)(room);
  }
  return {list,resolve,read};
}
return {createAutoQueueX};
})();
const __ggModule13=(()=>{

function judgeStaff(actor){
 return actor?.aal==='aal2'||(actor?.role==='judge'&&ordinaryLogin(actor));
}
function ordinaryLogin(actor){
 return actor?.preview===false&&actor.aal==='aal1'&&actor.emailVerified===true&&actor.judgeLoginVerified===true;
}
function judgeCompletion(actor,input){
 return ordinaryLogin(actor)&&['player','judge'].includes(actor.role)&&input?.operation==='api_score'&&input.completeBattle===true;
}
async function resolveJudgeLogin(repo,actor){
 if(!actor?.id||actor.preview!==false||actor.role!=='player'||actor.emailVerified!==true||!actor.verifiedEmailHash)return actor;
 const verified=await repo.transaction(async tx=>{
  const {rows}=await tx.query(`SELECT d.account_id,d.profile,
    EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=u.id AND f.status='verified') AS enrolled
   FROM br_judge_directory d JOIN auth.users u ON u.id=$1::uuid
   WHERE u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND encode(sha256(convert_to(lower(btrim(u.email)),'UTF8')),'hex')=$2
    AND (d.account_id=u.id::text OR (d.profile->>'pending'='true' AND d.profile->>'pendingEmailHash'=$2))
    AND d.profile @> '{"active":true,"synthetic":false,"headJudge":false,"ggEmailLogin":true}'::jsonb`,
    [actor.id,actor.verifiedEmailHash]);
  
  
  if(rows.length!==1)return false;
  const entry=rows[0];
  if(entry.profile.pending===true){
   
   
   const locked=await tx.query('SELECT account_id,profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE',[entry.account_id]);
   const p=locked.rows[0]?.profile;
   if(!p?.pending||p.pendingEmailHash!==actor.verifiedEmailHash||p.active!==true||p.synthetic!==false||p.headJudge!==false||p.ggEmailLogin!==true)return false;
   if((await tx.query('SELECT 1 FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows.length)return false;
   const rooms=await tx.query('SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE');
   await tx.query("UPDATE br_judge_directory SET account_id=$1,profile=profile-'pending'-'pendingEmailHash' WHERE account_id=$2",[actor.id,entry.account_id]);
   for(const {id,config} of rooms.rows){
    let changed=false;
    for(const s of config.stadiums||[])for(const field of ['assignedJudge','backupJudge']){
     if(s[field]===entry.account_id){s[field]=actor.id;changed=true;}
    }
    if(!changed)continue;
    config.judges=(config.judges||[]).map(j=>j.id===entry.account_id?{id:actor.id,active:true,headJudge:false,displayName:p.displayName}:j);
    await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(config),id]);
   }
  }
  return entry.enrolled===false;
 });
 return {...actor,judgeLoginVerified:verified};
}
return {judgeStaff,judgeCompletion,resolveJudgeLogin};
})();
const __ggModule14=(()=>{

const base='https://fpogdariltzvqzbhrhnl.supabase.co',publicKey='sb_publishable_GVtoTEZ2FvqIm2wHBhUObQ_X6VGkBJe';
async function authenticateGG(header,{fetchImpl=fetch,skipDashboard=false}={}){
 if(!header)return null;if(!/^Bearer [A-Za-z0-9_.-]+$/.test(header)||header.length>12000)throw Error('AUTH_REQUIRED');
 const headers={Authorization:header,apikey:publicKey};
 const checkRole=async()=>{
  try{
   const r=await fetchImpl(base+'/rest/v1/rpc/gg_session',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(r.ok)return await r.json();
  }catch{}
  return null;
 };
 
 
 
 const userRead=fetchImpl(base+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
 const roleRead=skipDashboard?checkRole():null;
 const response=await userRead;if(!response.ok)throw Error('AUTH_REQUIRED');
 const user=await response.json();if(!user.id||!user.email_confirmed_at)throw Error('VERIFIED_ACCOUNT_REQUIRED');
 
 let aal='aal1';try{aal=JSON.parse(Buffer.from(header.slice(7).split('.')[1],'base64url').toString()).aal||'aal1';}catch{}
 const account=await (roleRead??checkRole());
 const role=account?.user_id===user.id&&['owner','admin'].includes(account.role)?account.role:'player';
 
 let players=[],playersVerified=false;if(!skipDashboard)try{const r=await fetchImpl(base+'/rest/v1/rpc/gg_dashboard',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});if(r.ok){const data=await r.json();if(Array.isArray(data.players)){players=data.players.slice(0,128).filter(p=>typeof p?.player_id==='string'&&p.player_id.length>0&&p.player_id.length<=100&&!/[\u0000-\u001f\u007f]/.test(p.player_id));playersVerified=true;}}}catch{}
 const playerProfiles=players.map(p=>({playerId:p.player_id,displayName:typeof p.display_name==='string'?p.display_name.slice(0,100):'GG Player'}));
 return{id:user.id,role,aal,emailVerified:true,verifiedEmailHash:typeof user.email==='string'?createHash('sha256').update(user.email.trim().toLowerCase()).digest('hex'):null,displayName:playerProfiles[0]?.displayName||'GG Member',playerIds:playerProfiles.map(p=>p.playerId),playerProfiles,playersVerified,preview:false};
}
return {authenticateGG};
})();
const __ggModule17=(()=>{
const {stadiumDestination}=__ggModule8;
const DEFAULT_CALL_PUSH_TTL_MS=90_000;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url');
const fail=code=>{throw Error(code);};
const opaque=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(value);
const sideEntry=(match,side)=>match[side];
const arrived=(match,side)=>match.battle?.arrivals?.[side]===true||match.arrivals?.[side]===true;
const time=value=>{const n=typeof value==='number'?value:Date.parse(value);if(!Number.isFinite(n))fail('INVALID_PUSH_TIME');return n;};
const iso=value=>new Date(value).toISOString();
function context(roomId,match,stadium){
 if(typeof roomId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(roomId))fail('INVALID_PUSH_ROOM');
 if(!opaque(match?.id)||!opaque(match.a)||!opaque(match.b)||!opaque(stadium?.id)||match.stadiumId!==stadium.id)fail('INVALID_PUSH_MATCH');
 if(!Number.isSafeInteger(match.callSequence)||match.callSequence<1)fail('INVALID_PUSH_CALL_SEQUENCE');
}
function bindingFor(bindings,entryId,accountId){
 return bindings.some(binding=>binding.entryId===entryId&&binding.accountId===accountId&&binding.revoked!==true);
}
function planCallPush({roomId,match,stadium,bindings=[],operation,now=Date.now(),ttlMs=DEFAULT_CALL_PUSH_TTL_MS}){
 context(roomId,match,stadium);now=time(now);
 if(!Number.isInteger(ttlMs)||ttlMs<5_000||ttlMs>300_000)fail('INVALID_PUSH_TTL');
 if(!Array.isArray(bindings))fail('INVALID_PUSH_BINDINGS');
 if(!['open_match','call','call_player','transfer'].includes(operation?.type))fail('INVALID_PUSH_OPERATION');
 if(operation.type==='call_player'&&!['a','b'].includes(operation.side))fail('INVALID_PUSH_SIDE');
 if(match.status!=='called'||stadium.active===false||stadium.available===false)return [];
 const sides=operation.type==='call_player'?[operation.side]:['a','b'];
 const recipients=new Map();
 for(const side of sides){
  if(arrived(match,side))continue;
  const entryId=sideEntry(match,side);
  for(const binding of bindings){
   if(binding.entryId!==entryId||binding.revoked===true||!opaque(binding.accountId))continue;
   if(!recipients.has(binding.accountId))recipients.set(binding.accountId,new Set());
   recipients.get(binding.accountId).add(entryId);
  }
 }
 return [...recipients].map(([accountId,entries])=>({
  id:hash(['glory-call-v1',roomId,match.id,stadium.id,match.callSequence,accountId]),
  kind:'match_call',roomId,matchId:match.id,stadiumId:stadium.id,callSequence:match.callSequence,
  accountId,entryIds:[...entries].sort(),createdAt:iso(now),expiresAt:iso(now+ttlMs),
 }));
}
function prepareCallPush(intent,{roomId,match,stadium,bindings=[],now=Date.now()}){
 if(!match||!stadium)return null;
 context(roomId,match,stadium);now=time(now);
 if(intent?.kind!=='match_call'||!opaque(intent.accountId)||!Array.isArray(intent.entryIds)||!opaque(intent.id))return null;
 if(intent.roomId!==roomId||intent.matchId!==match.id||intent.stadiumId!==stadium.id||intent.callSequence!==match.callSequence)return null;
 if(now<time(intent.createdAt)||now>=time(intent.expiresAt)||match.status!=='called'||stadium.active===false||stadium.available===false)return null;
 const waiting=intent.entryIds.some(entryId=>['a','b'].some(side=>sideEntry(match,side)===entryId&&!arrived(match,side))&&bindingFor(bindings,entryId,intent.accountId));
 if(!waiting)return null;
 const label=String(stadium.label||stadium.number||'').trim();
 if(!label||label.length>12||!(/^[A-Za-z0-9 -]+$/).test(label))fail('INVALID_PUSH_STADIUM_LABEL');
 const url='/glory/?room='+encodeURIComponent(roomId)+'&match='+encodeURIComponent(match.id);
 const tag='glory-call-'+hash([roomId,match.id,intent.accountId]).slice(0,28);
 
 
 return {ttlSeconds:Math.max(1,Math.ceil((time(intent.expiresAt)-now)/1000)),topic:hash([roomId,match.id,intent.accountId]).slice(0,32),
  payload:{version:1,eventId:intent.id,type:'match_call',title:'Glory Go · Your match is called',body:'Please proceed to '+stadiumDestination({label})+'.',
   roomId,matchId:match.id,stadiumId:stadium.id,stadiumLabel:label,url,tag,expiresAt:intent.expiresAt},
 };
}
function pushDeliveryKey(intent,deviceId){
 if(!opaque(intent?.id)||!opaque(deviceId))fail('INVALID_PUSH_DELIVERY');
 return hash(['glory-push-delivery-v1',intent.id,deviceId]);
}
return {DEFAULT_CALL_PUSH_TTL_MS,planCallPush,prepareCallPush,pushDeliveryKey};
})();
const __ggModule19=(()=>{

function completeSeedOrder(entries, preferred = []) {
  const remaining = new Set(entries.map(entry => entry.id));
  const ordered = [];
  for (const id of preferred) if (remaining.delete(id)) ordered.push(id);
  for (const entry of entries) if (remaining.delete(entry.id)) ordered.push(entry.id);
  return ordered;
}
function groupLabels(count) {
  return Array.from({length: count}, (_, i) => i < 26 ? String.fromCharCode(65 + i) : 'G' + (i + 1));
}
function planGroup(t, command) {
  return planGroups(t, {ids:[command.id],group:command.group});
}
function planGroups(t, command) {
  if (t.status !== 'draft' || t.sourceSlug) throw Error('GROUP_PLAN_DRAFT_ONLY');
  if (!Array.isArray(command.ids) || !command.ids.length || command.ids.length>4096 || new Set(command.ids).size!==command.ids.length) throw Error('INVALID_GROUP_SELECTION');
  const ids=new Set(command.ids);
  if(t.entries.filter(e=>ids.has(e.id)).length!==ids.size) throw Error('ENTRY_NOT_FOUND');
  if (command.group !== '' && !groupLabels(t.groupCount).includes(command.group)) throw Error('INVALID_GROUP');
  for(const entry of t.entries)if(ids.has(entry.id))entry.group=command.group;
  t.manualGroupPlan = t.entries.some(e => !!e.group);
}
function moveGroupPosition(t, command) {
  if (t.status !== 'draft' || t.sourceSlug) throw Error('GROUP_PLAN_DRAFT_ONLY');
  if (![-1, 1].includes(command.direction)) throw Error('INVALID_GROUP_POSITION');
  const ordered = completeSeedOrder(t.entries, t.seedOrder);
  const entry = t.entries.find(e => e.id === command.id);
  if (!entry) throw Error('ENTRY_NOT_FOUND');
  const peers = ordered.filter(id => t.entries.find(e => e.id === id)?.group === entry.group);
  const index = peers.indexOf(entry.id), target = peers[index + command.direction];
  if (!target) return;
  const a = ordered.indexOf(entry.id), b = ordered.indexOf(target);
  [ordered[a], ordered[b]] = [ordered[b], ordered[a]];
  t.seedOrder = ordered;
  t.manualGroupPlan = t.entries.some(e => !!e.group);
}
return {completeSeedOrder,groupLabels,planGroup,planGroups,moveGroupPosition};
})();
const __ggModule20=(()=>{
const {groupLabels,planGroup,planGroups,moveGroupPosition,completeSeedOrder}=__ggModule19;
function organizerDraft(t){
  const reference=new Map((t.groupPlanReference||[]).map(e=>[e.id,e]));
  const stored=new Map((t.organizerPlan||[]).map(e=>[e.id,e]));
  const entries=t.entries.map(e=>({...e,group:stored.get(e.id)?.group??reference.get(t.remote?.entries.find(p=>p.id===e.id)?.externalId)?.group??'',slot:e.slot||''}));
  return {...t,sourceSlug:undefined,status:'draft',entries,seedOrder:completeSeedOrder(entries,t.organizerOrder)};
}
function editOrganizerPlan(t,command){
  if(!t.sourceSlug||t.remote?.state!=='pending'||t.remote.matches.some(m=>m.status==='complete'))throw Error('NATIVE_DRAFT_ONLY');
  const draft=organizerDraft(t);
  if(command.type==='group')planGroup(draft,command);
  else if(command.type==='group_batch')planGroups(draft,command);
  else if(command.type==='group_position')moveGroupPosition(draft,command);
  else throw Error('INVALID_NATIVE_PLAN_COMMAND');
  t.organizerPlan=draft.entries.map(e=>({id:e.id,group:e.group}));t.organizerOrder=draft.seedOrder;
  delete t.nativePrepared;
}
function nativePlanPayload(t){
  const draft=organizerDraft(t),labels=groupLabels(t.groupCount);
  const byID=new Map(draft.entries.map(e=>[e.id,e]));
  return {groupCount:t.groupCount,entries:t.remote.entries,plan:draft.seedOrder.map(id=>({id,groupIndex:labels.indexOf(byID.get(id)?.group)}))};
}
return {organizerDraft,editOrganizerPlan,nativePlanPayload};
})();
const __ggModule21=(()=>{
let gloryState,snapshot;__ggResolve21=()=>{({gloryState,snapshot}=__ggModule18)};
const fail=c=>{throw Error(c);};
async function hydrateJudges(tx,config){
 const rows=(await tx.query("SELECT account_id,profile FROM br_judge_directory WHERE profile->>'active'='true'")).rows;
 const judges=[...(config.judges||[]).filter(j=>j.id.startsWith('demo-')), ...rows.filter(r=>config.previewOnly===true||!r.profile.synthetic).map(r=>({id:r.account_id,displayName:r.profile.displayName,active:true,headJudge:r.profile.headJudge===true,...(r.profile.pending===true?{pending:true}:{}),...(r.profile.ggEmailLogin===true?{ggEmailLogin:true}:{})}))];
 return {...config,judges};
}
async function source(tx,id){const t=await gloryState(tx,id);if(t)return snapshot(t);return null;}
function judgeDirectory(repo){return async(action,id,actor,input={})=>{
 if(!actor?.id||!actor.emailVerified)fail('AUTH_REQUIRED');
 return repo.transaction(async tx=>{
  const admin=['owner','admin'].includes(actor.role)&&actor.aal==='aal2',entry=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows[0]?.profile;
  if(action==='directory'){
   if(admin){return{canManage:true,judges:(await tx.query("SELECT account_id,profile-'pendingEmailHash'-'ggEmailLogin' AS profile FROM br_judge_directory ORDER BY account_id")).rows,candidates:(await tx.query('SELECT DISTINCT ON(account_id) account_id,profile FROM br_members ORDER BY account_id')).rows};}
   if(!entry?.active||entry.pending)fail('JUDGE_NOT_IN_DIRECTORY');return{canManage:false,judges:[{account_id:actor.id,profile:entry}]};
  }
  if(action==='directory_update'){
   if(!admin)fail('OWNER_REQUIRED');const accountId=input.accountId;if(!/^[0-9a-f-]{36}$/i.test(accountId||''))fail('INVALID_ACCOUNT_ID');
   const existing=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE',[accountId])).rows[0]?.profile;
   if(actor.preview===true&&existing&&!existing.synthetic)fail('DEMO_CANNOT_CHANGE_REAL_DIRECTORY');let profile=existing;
   if(existing?.pending&& !['activate','deactivate'].includes(input.operation))fail('JUDGE_VERIFICATION_REQUIRED');
   if(input.operation==='add'){
    const member=(await tx.query('SELECT profile FROM br_members WHERE account_id=$1 LIMIT 1',[accountId])).rows[0]?.profile;if(!member)fail('ACCOUNT_MUST_LOGIN_FIRST');
    if(typeof input.displayName!=='string'||!input.displayName.trim()||input.displayName.length>80)fail('INVALID_DISPLAY_NAME');profile={...(existing?.ggEmailLogin===true?{ggEmailLogin:true}:{}),displayName:input.displayName.trim(),active:true,headJudge:input.headJudge===true,synthetic:actor.preview===true};
   }else if(['activate','deactivate','head','judge'].includes(input.operation)){
    if(!profile)fail('JUDGE_NOT_IN_DIRECTORY');profile={...profile};if(input.operation==='deactivate'){
     for(const r of (await tx.query('SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE')).rows){const snap=await source(tx,r.id);if(r.config.stadiums.some(s=>[s.assignedJudge,s.backupJudge].includes(accountId)&&snap?.matches.some(m=>m.stadiumId===s.id&&!['complete','cancelled'].includes(m.status))))fail('JUDGE_HANDOVER_REQUIRED');}
     profile.active=false;
    }else if(input.operation==='activate')profile.active=true;else profile.headJudge=input.operation==='head';
   }else fail('INVALID_DIRECTORY_COMMAND');
   await tx.query('INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile',[accountId,JSON.stringify(profile)]);return{ok:true};
  }
  if(action==='claim'){
   if(entry?.pending||actor.aal!=='aal2'||entry?.active!==true||actor.preview!==true&&entry.synthetic===true)fail('JUDGE_DIRECTORY_AND_MFA_REQUIRED');if(entry.headJudge===true)fail('HEAD_JUDGE_CAN_CONTROL_ALL');
   const row=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row?.config.enabled)fail('ROOM_DISABLED');if(String(row.revision)!==String(input.expected))fail('REVISION_CONFLICT');
   if(actor.preview===true&&row.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');const config=row.config,snap=await source(tx,id),busy=s=>snap?.matches.some(m=>m.stadiumId===s.id&&!['complete','cancelled'].includes(m.status));
   const target=input.stadiumId==null?null:config.stadiums.find(s=>s.id===input.stadiumId);if(input.stadiumId!=null&&(!target?.active||!target.available))fail('STADIUM_UNAVAILABLE');
   if(target?.assignedJudge&&target.assignedJudge!==actor.id){
    const current=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[target.assignedJudge])).rows[0]?.profile;
    const active=current?.active===true&&(row.config.previewOnly===true||current.synthetic!==true)||(config.judges||[]).some(j=>j.id===target.assignedJudge&&j.id.startsWith('demo-')&&j.active&&row.config.previewOnly===true);
    if(active)fail('STADIUM_JUDGE_ALREADY_CLAIMED');
   }
   const old=config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor.id));if(old.length===1&&old[0]===target&&target.assignedJudge===actor.id)return{ok:true};
   if(old.some(busy)||target&&busy(target))fail('JUDGE_HANDOVER_REQUIRED');
   for(const s of old){if(s.assignedJudge===actor.id)s.assignedJudge=null;if(s.backupJudge===actor.id)s.backupJudge=null;}
   if(target)target.assignedJudge=actor.id;
   await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(config),id]);await tx.query('INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)',[id,actor.id,'judge_self_claim',target?.id||null]);return{ok:true};
  }
  fail('INVALID_JUDGE_ACTION');
 });
};}
return {hydrateJudges,judgeDirectory};
})();
const __ggModule22=(()=>{

const fail=c=>{throw Error(c);};
const DEFAULT_TIE_BREAKS=Object.freeze(['wins_vs_tied','median_buchholz','points_difference','manual']);
const fields={
 wins_vs_tied:['match wins vs tied','match_wins_vs_tied'],
 median_buchholz:['median buchholz','median_buchholz'],
 points_scored:['points scored','points_scored'],
 points_difference:['points difference','points_difference']
};
function validTieBreaks(order){
 return Array.isArray(order)&&order.length===4&&new Set(order).size===4&&
    [0,1,2,3].every(i=>typeof order[i]==='string'&&
      (Object.hasOwn(fields,order[i])||(i===3&&order[i]==='manual')));
}
function validateTieBreaks(order){
 if(!validTieBreaks(order))fail('INVALID_TIE_BREAKS');
 return [...order];
}
const criteria=(order,field)=>validateTieBreaks(order).filter(k=>k!=='manual').map(k=>fields[k][field]);
const swissRankingKeys=order=>['custom',...criteria(order,1)];
function checkTieBreaks(remote,order){
 const expected=criteria(order,0),ranking=swissRankingKeys(order);
 const raw=remote.settings?.tieBreaks;
 if(raw!=null&&!Array.isArray(raw))return 'mismatch';
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(raw?.length&&!same(raw,expected)&&!same(raw,ranking.slice(1)))return 'mismatch';
 const table=remote.standings;
 const cols=table?.available&&!table.stale?table.stages?.find(s=>s.stage==='final')?.columns?.map(c=>c.key):null;
 if(cols?.length){
  
  
  const keys=cols[0]==='match_wins'?cols.slice(1):[...cols];
  if(keys.at(-1)==='tie_break_points')keys.pop();
  if(!same(keys,ranking))return 'mismatch';
  return 'verified';
 }
 return raw?.length?'verified':'unknown';
}
function draftSettings(input){
 const c=validateSettings(input);
 
 
 const allowed=['title','slug','description','game','format','groupCount','groupCapacity','cut','swissRounds','targetScore','finalTargetScore','placementThrough','points','allowDraws','tieBreaks'];
 return {...Object.fromEntries(allowed.filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]])),engineMode:'api-groups'};
}
function validateSettings(c){
 if(!c||typeof c.title!=='string'||!c.title.trim()||c.title.length>120)fail('赛事名称须为1–120字');
 if(!['swiss_cut','swiss','elimination'].includes(c.format))fail('无效赛制');
 for(const [key,min,max]of [['groupCount',1,128],['groupCapacity',2,4096],['cut',1,4095],['swissRounds',1,20],['targetScore',1,100],['finalTargetScore',1,100],['placementThrough',0,16]])if(!Number.isInteger(c[key])||c[key]<min||c[key]>max)fail(key+' 设置不合法');
 if(c.format==='swiss_cut'&&c.cut>=c.groupCapacity)fail('晋级人数须小于每组人数');
 if(c.format==='elimination'&&c.groupCount!==1)fail('单阶段淘汰赛不设Swiss分组');
 if(Object.keys(c.groupCuts||{}).length||Object.keys(c.groupCapacities||{}).length)fail('Challonge统一设定每组人数和晋级数，不支持每组不同设置');
 for(const k of ['win','tie','gameWin','gameTie','bye'])if(!Number.isFinite(c.points?.[k])||c.points[k]<0||c.points[k]>10000)fail('积分设置不合法');
 if(c.slug&&!/^[A-Za-z0-9_-]{1,80}$/.test(c.slug))fail('URL标识只允许英文、数字、下划线及短横线');
 const clean=structuredClone(c);
 if(c.format==='elimination')delete clean.tieBreaks;
 else clean.tieBreaks=validateTieBreaks(c.tieBreaks===undefined?DEFAULT_TIE_BREAKS:c.tieBreaks);
 return clean;
}
function providerSettings(c,count){
 c=validateSettings(c);const two=c.format==='swiss_cut',size=count?Math.ceil(count/c.groupCount):c.groupCapacity;
 if(count&&two&&(size>c.groupCapacity||Math.floor(count/c.groupCount)<=c.cut||Math.floor(count/c.groupCount)<c.swissRounds+1))fail('实际签到人数与分组、晋级数或轮数不符');
 const p=c.points,points={pts_for_match_win:p.win,pts_for_match_tie:p.tie,pts_for_game_win:p.gameWin,pts_for_game_tie:p.gameTie,pts_for_bye:p.bye};
 const tieBreaks=c.tieBreaks?criteria(c.tieBreaks,0):null;
 return{name:c.title,url:c.slug,description:c.description||'',game_name:c.game||'Beyblade X',tournament_type:c.format==='swiss'?'swiss':'single elimination',private:true,notifications:{upon_matches_open:false,upon_tournament_ends:false},registration_options:{open_signup:false},...(c.placementThrough?{match_options:{consolation_matches_target_rank:c.placementThrough}}:{}),group_stage_enabled:two,...(two?{group_stage_options:{stage_type:'swiss',group_size:size,participant_count_to_advance_per_group:c.cut,swiss_rounds:c.swissRounds,...points,tie_breaks:tieBreaks}}:c.format==='swiss'?{swiss_options:{rounds:c.swissRounds,...points},tie_breaks:tieBreaks}:{})};
}
return {DEFAULT_TIE_BREAKS,validTieBreaks,validateTieBreaks,swissRankingKeys,checkTieBreaks,draftSettings,validateSettings,providerSettings};
})();
const __ggModule23=(()=>{
const {validTieBreaks,swissRankingKeys}=__ggModule22;
const fail=code=>{throw Error(code);};
const id=value=>typeof value==='string'&&value.length>0&&value.length<=200;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const number=value=>typeof value==='number'&&Number.isFinite(value);
const finished=new Set(['awaiting_review','complete']);
const stable=value=>Array.isArray(value)?value.map(stable):object(value)?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,stable(value[k])])):value;
const encode=value=>JSON.stringify(stable(value));
const hash=value=>createHash('sha256').update(encode(value)).digest('hex');
function enabled(t){return ['swiss','swiss_cut'].includes(t?.format)&&validTieBreaks(t.tieBreaks);}
function sources(t,strict=false){const g=t?.apiGroups;if(g?.mode!=='challonge-api-groups'||!Array.isArray(g.sources)){if(strict)fail('API_GROUPS_NOT_PREPARED');return [];}return g.sources;}
function currentSource(t,input,strict){
 const list=sources(t,strict),found=list.filter(s=>s?.slug===input?.slug&&s?.kind==='swiss');
 if(found.length!==1||input.kind!=='swiss'||input.label!==found[0].label||encode(input.entryIds)!==encode(found[0].entryIds))fail('API_SOURCE_ROSTER_MISMATCH');return found[0];
}
function available(source,strict){
 const r=source?.remote;if(!r||!finished.has(r.state)){if(strict)fail('CHALLONGE_ROUND_INCOMPLETE');return false;}
 if(!Array.isArray(r.matches))fail('CHALLONGE_INVALID_STANDINGS');
 if(r.matches.some(m=>m?.b!=null&&m.status!=='complete')){if(strict)fail('CHALLONGE_ROUND_INCOMPLETE');return false;}
 const standings=r.standings;if(standings?.available!==true||standings.stale!==false||r.standingsPending){if(strict)fail('CHALLONGE_STANDINGS_REQUIRED');return false;}
 return true;
}
function inspect(t,input,providedRows,{strict=false}={}){
 const source=currentSource(t,input,strict);if(!available(source,strict))return null;
 const r=source.remote,s=r.standings,local=t.entries;
 if(r.format!=='swiss'||r.slug!==source.slug||!id(source.label)||!Array.isArray(source.entryIds)||source.entryIds.length<2||source.entryIds.some(x=>!id(x))||new Set(source.entryIds).size!==source.entryIds.length||!Array.isArray(local)||new Set(local.map(e=>e.id)).size!==local.length)fail('API_SOURCE_ROSTER_MISMATCH');
 const localIDs=new Set(local.map(e=>e.id));if(source.entryIds.some(x=>!localIDs.has(x)))fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
 if(!Array.isArray(r.entries)||r.entries.length!==source.entryIds.length)fail('API_SOURCE_ROSTER_MISMATCH');
 const mapping=new Map(),seenLocal=new Set(),seeds=new Set();
 for(const e of r.entries){if(!id(e?.id)||!source.entryIds.includes(e.externalId)||mapping.has(e.id)||seenLocal.has(e.externalId)||!Number.isInteger(e.seed)||e.seed<1||seeds.has(e.seed))fail('API_SOURCE_ROSTER_MISMATCH');mapping.set(e.id,e.externalId);seenLocal.add(e.externalId);seeds.add(e.seed);}
 if(encode([...r.entries].sort((a,b)=>a.seed-b.seed).map(e=>e.externalId))!==encode(source.entryIds))fail('API_SOURCE_SEED_CHANGED');
 if(!r.matches.length)fail('CHALLONGE_INVALID_STANDINGS');const matchIDs=new Set();
 for(const m of r.matches){
  if(!id(m?.id)||matchIDs.has(m.id)||!mapping.has(m.a)||m.b!=null&&(!mapping.has(m.b)||m.a===m.b)||m.winner!=null&&!mapping.has(m.winner)||!Number.isInteger(m.round)||m.round<1)fail('CHALLONGE_INVALID_STANDINGS');matchIDs.add(m.id);
  if(m.b!=null){if(m.status!=='complete'||![m.scoreA,m.scoreB].every(x=>number(x)&&x>=0)||m.winner!==null&&m.winner!==m.a&&m.winner!==m.b||m.scoreA===m.scoreB&&m.winner!==null||m.scoreA>m.scoreB&&m.winner!==m.a||m.scoreB>m.scoreA&&m.winner!==m.b)fail('CHALLONGE_INVALID_STANDINGS');}
  else if(!['bye','complete'].includes(m.status)||m.winner!=null&&m.winner!==m.a)fail('CHALLONGE_INVALID_STANDINGS');
 }
 if(!Array.isArray(s.rows)||!Array.isArray(s.stages)||!s.stages.some(stage=>stage?.stage==='final'))fail('CHALLONGE_INVALID_STANDINGS');
 const rows=s.rows.filter(row=>row?.stage==='final');
 if(rows.length!==source.entryIds.length||providedRows&&encode(providedRows)!==encode(rows))fail('CHALLONGE_INVALID_STANDINGS');
 const metrics=swissRankingKeys(t.tieBreaks);
 const rowIDs=new Set(),optional=rows.some(row=>object(row.stats)&&Object.hasOwn(row.stats,'tie_break_points'));
 for(let index=0;index<rows.length;index++){
  const row=rows[index];if(!mapping.has(row.participantId)||rowIDs.has(row.participantId)||row.groupId!=null||!Number.isInteger(row.rank)||row.rank<1||index>0&&row.rank<rows[index-1].rank||!object(row.stats)||Object.values(row.stats).some(x=>!number(x))||metrics.some(key=>!Object.hasOwn(row.stats,key)||!number(row.stats[key]))||optional&&(!Object.hasOwn(row.stats,'tie_break_points')||!number(row.stats.tie_break_points)))fail('CHALLONGE_INVALID_STANDINGS');rowIDs.add(row.participantId);
 }
 if(t.format==='swiss_cut'&&(!Number.isInteger(t.cut)||t.cut<1||t.cut>=rows.length))fail('CHALLONGE_INVALID_STANDINGS');
 const context={version:1,eventId:t.id,group:source.label,slug:source.slug,entryIds:source.entryIds,mapping:[...r.entries].sort((a,b)=>a.seed-b.seed).map(e=>({id:e.id,externalId:e.externalId,seed:e.seed})),config:{format:t.format,cut:t.format==='swiss_cut'?t.cut:null,tieBreaks:t.tieBreaks,groupCount:t.groupCount,swissRounds:t.swissRounds,points:t.points,targetScore:t.targetScore,swiss:r.settings?.swiss,tieBreaksReadback:r.settings?.tieBreaks},results:[...r.matches].sort((a,b)=>a.round-b.round||(a.id<b.id?-1:a.id>b.id?1:0)).map(m=>({id:m.id,a:m.a,b:m.b??null,round:m.round,status:m.status,scoreA:m.scoreA??null,scoreB:m.scoreB??null,winner:m.winner??null})),rows:rows.map(row=>({participantId:row.participantId,rank:row.rank,stats:row.stats}))};
 const manual=t.tieBreaks[3]==='manual';
 const vector=row=>manual
   ?[...metrics.map(key=>row.stats[key]),...(optional?[row.stats.tie_break_points]:[])]
   :[row.rank,...metrics.map(key=>row.stats[key])];
 const cases=[];
 for(let start=0;start<rows.length;){let end=start+1;while(end<rows.length&&encode(vector(rows[start]))===encode(vector(rows[end])))end++;
  if(end-start>1){const ids=rows.slice(start,end).map(row=>mapping.get(row.participantId)),key=hash({context,start:start+1,ids}),required=t.format==='swiss'||start<t.cut&&end>t.cut,record=t.manualTieOrders?.[key],order=validRecord(record,ids)?[...record.order]:null;cases.push({group:source.label,key,start:start+1,ids,order,required});}start=end;
 }
 return {rows,mapping,cases};
}
function validOrder(order,ids){return Array.isArray(order)&&order.length===ids.length&&new Set(order).size===ids.length&&order.every(x=>typeof x==='string'&&ids.includes(x));}
function validRecord(record,ids){return object(record)&&validOrder(record.order,ids)&&id(record.actorId)&&typeof record.at==='string'&&Number.isFinite(Date.parse(record.at));}
function tieCases(t){
 if(!enabled(t))return [];const out=[];for(const source of sources(t))if(source?.kind==='swiss'){const data=inspect(t,source,null);if(data)out.push(...data.cases);}return out;
}
function recordTieOrder(t,input={},actorId){
 const {key,order}=object(input)?input:{};
 if(!enabled(t))fail('API_MANUAL_TIE_NOT_ENABLED');if(!id(actorId))fail('AUTH_REQUIRED');
 if(t.status!=='live'||t.stage!=='swiss'||t.apiGroups?.status!=='live'||t.apiGroups.finalSource)fail('API_SWISS_STAGE_REQUIRED');
 if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))fail('API_MANUAL_TIE_CASE_CHANGED');
 const current=tieCases(t).find(c=>c.key===key);if(!current)fail('API_MANUAL_TIE_CASE_CHANGED');if(!validOrder(order,current.ids))fail('API_INVALID_TIE_ORDER');
 if(t.manualTieOrders!=null&&!object(t.manualTieOrders))fail('API_INVALID_TIE_ORDER');
 const record={order:[...order],actorId,at:new Date().toISOString()};t.manualTieOrders||={};t.manualTieOrders[key]=record;return structuredClone(record);
}
function orderedRows(t,source,rows,{requireDecision=false}={}){
 if(!Array.isArray(rows))fail('CHALLONGE_INVALID_STANDINGS');const out=rows.slice();if(!enabled(t)||source?.kind==='elimination')return out;
 if(source?.kind!=='swiss'){if(requireDecision)fail('CHALLONGE_INVALID_STANDINGS');return out;}
 const data=inspect(t,source,rows,{strict:requireDecision});if(!data)return out;
 const byLocal=new Map(rows.map(row=>[data.mapping.get(row.participantId),row]));
 for(const c of data.cases){if(requireDecision&&c.required&&!c.order)fail('API_QUALIFIER_TIE_REQUIRES_RULING');if(c.order)out.splice(c.start-1,c.ids.length,...c.order.map(localID=>byLocal.get(localID)));}
 return out;
}
return {tieCases,recordTieOrder,orderedRows};
})();
const __ggModule26=(()=>{

const fail=()=>{throw Error('CHALLONGE_INVALID_STANDINGS');};
const stageKey=(stage,groupId)=>stage+':'+(groupId??'');
function normalizeStandings(response,entries,{now=()=>new Date().toISOString()}={}){
  if(!Array.isArray(response?.data)||response.data.length>50000||!Array.isArray(response.meta?.stages)||response.meta.stages.length>129||typeof response.meta.final_stage_ready!=='boolean')fail();
  const known=new Set(entries.map(e=>String(e.id))),keys=new Set();
  const stages=response.meta.stages.map(s=>{
    if(!['group','final'].includes(s.stage)||s.stage==='group'&&!/^\d+$/.test(String(s.group_id))||s.stage==='final'&&s.group_id!=null||typeof s.name!=='string'||s.name.length>160||!Array.isArray(s.columns)||s.columns.length>64)fail();
    const groupId=s.group_id==null?null:String(s.group_id),key=stageKey(s.stage,groupId),columns=new Set();
    if(keys.has(key))fail();keys.add(key);
    return{stage:s.stage,groupId,name:s.name,columns:s.columns.map(c=>{
      if(typeof c.key!=='string'||!c.key.length||c.key.length>100||typeof c.label!=='string'||c.label.length>160||columns.has(c.key))fail();columns.add(c.key);
      return{key:c.key,label:c.label};
    })};
  });
  const seen=new Set();
  const rows=response.data.map(item=>{
    const a=item?.attributes,id=String(item?.relationships?.participant?.data?.id??'');
    if(item?.type!=='standing'||!a||!known.has(id)||!['group','final'].includes(a.stage)||a.stage==='final'&&a.group_id!=null||a.stage==='group'&&!/^\d+$/.test(String(a.group_id))||a.rank!=null&&(!Number.isInteger(a.rank)||a.rank<1)||!a.stats||typeof a.stats!=='object'||Array.isArray(a.stats))fail();
    const groupId=a.group_id==null?null:String(a.group_id),key=stageKey(a.stage,groupId),unique=key+':'+id,stage=stages.find(s=>stageKey(s.stage,s.groupId)===key);
    if(!stage||seen.has(unique)||a.stage==='final'&&!response.meta.final_stage_ready)fail();seen.add(unique);
    const stats=Object.fromEntries(Object.entries(a.stats).map(([key,value])=>{if(typeof value!=='number'||!Number.isFinite(value))fail();return[key,value];}));
    if(stage.columns.some(c=>!Object.hasOwn(stats,c.key)))fail();
    return{participantId:id,stage:a.stage,groupId,rank:a.rank??null,stats};
  });
  return{available:true,source:'challonge-v2.1',fetchedAt:now(),finalStageReady:response.meta.final_stage_ready,stages,rows,stale:false};
}
function standingsTables(standings,entries){
  if(!standings?.available)return [];
  const names=new Map(entries.map(e=>[String(e.id),e.displayName??e.name]));
  return standings.stages.map(stage=>({...stage,rows:standings.rows.filter(r=>r.stage===stage.stage&&r.groupId===stage.groupId).map(r=>({...r,name:names.get(r.participantId)??r.participantId}))}));
}
function renderStandings(panel,t){
  if(!panel)return;
  const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!=null)el.textContent=String(text);if(className)el.className=className;return el;};
  const standings=t.remote?.standings;
  panel.replaceChildren(node('h2','Glory Go · 排名'));
  panel.append(node('p','名次、积分及同分排序均直接读取 Challonge；页面不自行计算排名。','muted'));
  if(!standings?.available){panel.append(node('p','排名暂未同步。比分仍可正常查看；稍后刷新会重新读取原引擎排名。','empty-stage'));return;}
  if(standings.stale){const warning=node('p','本次排名读取未完成，以下保留上次成功同步的排名，可能已过时。','warning');warning.setAttribute('role','status');panel.append(warning);}
  panel.append(node('p','排名同步时间：'+standings.fetchedAt,'muted'));
  for(const stage of standingsTables(standings,t.remote.entries)){
    const section=node('section',null,'card');section.append(node('h3',stage.name));
    const scroll=node('div',null,'scroll'),table=node('table'),head=node('thead'),heading=node('tr');
    for(const label of ['Rank','Player',...stage.columns.map(c=>c.label)])heading.append(node('th',label));
    head.append(heading);table.append(head);const body=node('tbody');
    for(const row of stage.rows){const tr=node('tr');tr.append(node('td',row.rank??'—'),node('td',row.name));for(const c of stage.columns)tr.append(node('td',row.stats[c.key]??'—'));body.append(tr);}
    table.append(body);scroll.append(table);section.append(scroll);if(!stage.rows.length)section.append(node('p','原引擎尚未返回此阶段排名。','muted'));panel.append(section);
  }
  if(!standings.stages.length)panel.append(node('p','原引擎尚未返回排名。','empty-stage'));
}
return {normalizeStandings,standingsTables,renderStandings};
})();
const __ggModule25=(()=>{
const {normalizeStandings}=__ggModule26;
const fail=c=>{throw Error(c);};
const BASE='https://api.challonge.com/v2.1/';
function sourceSlug(value){if(typeof value!=='string')fail('INVALID_CHALLONGE_SLUG');let slug=value.trim();if(slug.startsWith('https://')){const u=new URL(slug);if(u.hostname!=='challonge.com'||u.search||u.hash)fail('INVALID_CHALLONGE_SLUG');slug=u.pathname.replace(/^\/+|\/+$/g,'');}if(!/^[A-Za-z0-9_-]{1,100}$/.test(slug))fail('INVALID_CHALLONGE_SLUG');return slug;}
function makeChallonge({key,allowed=[],fetchImpl=fetch}){
 const allow=new Set(allowed);let last=0,startQueue=Promise.resolve();const check=slug=>{if(!key)fail('CHALLONGE_SERVER_KEY_REQUIRED');if(!allow.has(slug)&&!/^gg_glory_[a-z0-9_]+$/.test(slug))fail('CHALLONGE_EVENT_NOT_ALLOWED');};
 async function call(slug,suffix='',method='GET',attributes,type){if(slug)check(slug);else if(!key)fail('CHALLONGE_SERVER_KEY_REQUIRED');const turn=startQueue.then(async()=>{const wait=Math.max(0,last+250-Date.now());if(wait)await new Promise(r=>setTimeout(r,wait));last=Date.now();});startQueue=turn.catch(()=>{});await turn;let r;try{r=await fetchImpl(BASE+'tournaments'+(slug?'/'+encodeURIComponent(slug):'')+suffix,{method,headers:{Accept:'application/json','Content-Type':'application/vnd.api+json','Authorization-Type':'v1',Authorization:key},...(attributes?{body:JSON.stringify({data:{type,attributes}})}:{}),redirect:'error',signal:AbortSignal.timeout(12000)});}catch{fail('CHALLONGE_NETWORK_UNCERTAIN');}if(!r.ok){const error=Error(r.status===429?'CHALLONGE_RATE_LIMITED':r.status===401||r.status===403?'CHALLONGE_ACCESS_DENIED':'CHALLONGE_REQUEST_FAILED');error.providerStatus=r.status;error.retryAfter=r.headers.get('retry-after')?.slice(0,80)||null;error.rateLimitRemaining=r.headers.get('x-ratelimit-remaining')?.slice(0,40)||null;error.rateLimitReset=r.headers.get('x-ratelimit-reset')?.slice(0,80)||null;try{const body=await r.json();const parts=Array.isArray(body.errors)?body.errors.map(e=>typeof e==='string'?e:e.detail||e.title||e.message||JSON.stringify(e)): [typeof body.errors==='object'?JSON.stringify(body.errors):typeof (body.error_description||body.message||body.error)==='object'?JSON.stringify(body.error_description||body.message||body.error):body.error_description||body.message||body.error||JSON.stringify(body)];error.providerDetail=JSON.stringify(body).split(key).join('[redacted]').replace(/https?:\/\/\S+/g,'[provider URL]').slice(0,500);}catch{}throw error;}const text=await r.text();if(text.length>5000000)fail('CHALLONGE_RESPONSE_TOO_LARGE');if(type==='Match'&&method==='PUT'&&!text.trim())return null;return JSON.parse(text);}
 async function list(slug,path){let rows=[];for(let page=1;page<=50;page++){const out=await call(slug,path+'?page='+page+'&per_page=100');if(!Array.isArray(out.data))fail('CHALLONGE_INVALID_RESPONSE');rows.push(...out.data);if(rows.length>4096)fail('CHALLONGE_RESPONSE_TOO_LARGE');if(out.data.length<100&&!out.links?.next)return rows;}fail('CHALLONGE_PAGINATION_INCOMPLETE');}
 async function read(slug,prefetched=null,strictRecovery=false){const [t,p,m,s]=await Promise.all([prefetched?Promise.resolve(prefetched):call(slug,'.json'),list(slug,'/participants.json'),list(slug,'/matches.json'),call(slug,'/participants/standings.json').then(data=>({data}),error=>{if(strictRecovery)throw error;return{error:'CHALLONGE_STANDINGS_UNAVAILABLE'};})]);const remote=normalize(slug,t.data,p,m);try{remote.standings=s.error?{available:false,error:s.error}:normalizeStandings(s.data,remote.entries);}catch{remote.standings={available:false,error:'CHALLONGE_INVALID_STANDINGS'};}return remote;}
 return{configured:!!key,allowed:[...allow],read,readForReview:slug=>read(slug,null,true),
  async readMatch(slug,id){
   if(!/^\d+$/.test(String(id)))fail('CHALLONGE_INVALID_MATCH');
   return call(slug,'/matches/'+id+'.json');
  },
  async inspectSource(slug){let tournament;try{tournament=await call(slug,'.json');}catch(error){if(error.providerStatus===404)return{status:'absent',providerStatus:404,endpoint:'tournament'};throw error;}return{status:'exists',remote:await read(slug,tournament,true)};},
  async create(attributes){if(!/^gg_glory_[a-z0-9_]+$/.test(attributes.url||''))fail('CHALLONGE_SOURCE_PREFIX_REQUIRED');const result=await call(null,'.json','POST',attributes,'tournament');const slug=result.data?.attributes?.url;if(slug!==attributes.url)fail('CHALLONGE_CREATE_NOT_VERIFIED');allow.add(slug);return slug;},
  async participants(slug,entries){return call(slug,'/participants/bulk_add.json','POST',{participants:entries.map((e,i)=>({seed:i+1,name:e.name+(e.slot?' · '+e.slot:''),misc:e.id}))},'Participants');},
  async updateSettings(slug,attributes){return call(slug,'.json','PUT',attributes,'tournament');},
  async score(slug,m,a,b){return call(slug,'/matches/'+m.id+'.json','PUT',{match:[{participant_id:m.a,score_set:String(a),rank:a>b?1:a===b?1:2,advancing:a>b},{participant_id:m.b,score_set:String(b),rank:b>a?1:a===b?1:2,advancing:b>a}],tie:a===b},'Match');},
  async control(slug,state){if(!['start_group_stage','finalize_group_stage','start','finalize'].includes(state))fail('INVALID_CHALLONGE_CONTROL');return call(slug,'/change_state.json','PUT',{state},'TournamentState');}
 };
}
function normalize(slug,t,p,ms){
 const a=t?.attributes;if(!a||!['swiss','single elimination'].includes(a.tournament_type)||a.group_stage_enabled&&a.group_stage_options?.stage_type!=='swiss')fail('CHALLONGE_UNSUPPORTED_FORMAT');
 const entries=p.map(e=>{if(!/^\d+$/.test(String(e.id))||typeof e.attributes?.name!=='string')fail('CHALLONGE_INVALID_PARTICIPANT');return{id:String(e.id),displayName:e.attributes.name,seed:e.attributes.seed,externalId:typeof e.attributes.misc==='string'?e.attributes.misc:null,groupId:e.attributes.group_id??null,rank:e.attributes.final_rank||null,statistics:{points:e.attributes.points??null,wins:e.attributes.wins??null,losses:e.attributes.losses??null,ties:e.attributes.ties??null}};});
 const matches=normalizeMatches(a,entries,ms);
 return{id:String(t.id),slug,title:a.name,state:a.state,format:a.group_stage_enabled?'swiss_cut':a.tournament_type==='swiss'?'swiss':'elimination',settings:{groupStage:a.group_stage_options||null,swiss:a.swiss_options||null,matchOptions:a.match_options||null,tieBreaks:a.tie_breaks||[]},entries,matches,syncedAt:new Date().toISOString()};
}
function singleMatch(remote,response){
 const row=response?.data,attr=row?.attributes;
 if(!attr||Array.isArray(row)||row.type!=null&&String(row.type).toLowerCase()!=='match')fail('CHALLONGE_INVALID_MATCH');
 const tournament=attr.tournament_id??attr.relationships?.tournament?.data?.id??row.relationships?.tournament?.data?.id;
 if(tournament!=null&&String(tournament)!==remote.id)fail('CHALLONGE_STALE_MATCH');
 const [match]=normalizeMatches({tournament_type:remote.format},remote.entries,[row]);
 if(!match?.b||!['open','pending','complete'].includes(match.sourceStatus))fail('CHALLONGE_STALE_MATCH');
 return match;
}
function normalizeMatches(a,entries,ms){
 const known=new Set(entries.map(e=>e.id));if(known.size!==entries.length)fail('CHALLONGE_DUPLICATE_PARTICIPANT');const seen=new Set(),matches=[];
 for(const raw of ms){const x=raw.attributes;if(!x||!/^\d+$/.test(String(raw.id))||seen.has(String(raw.id)))fail('CHALLONGE_INVALID_MATCH');seen.add(String(raw.id));const rel=x.relationships||raw.relationships||{},points=x.points_by_participant||[];let pa=rel.player1?.data?.id??points[0]?.participant_id,pb=rel.player2?.data?.id??points[1]?.participant_id;if(pa==null&&pb==null){if(x.state==='complete')fail('CHALLONGE_MISSING_MATCH_PLAYERS');continue;}if((pa==null||pb==null)&&x.state==='pending')continue;pa=String(pa);pb=pb==null?null:String(pb);if(!known.has(pa)||pb&&!known.has(pb))fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
  const scores=id=>{const set=points.find(p=>String(p.participant_id)===id)?.scores;if(!set?.length)return null;if(set.length!==1||!Number.isInteger(set[0]))fail('CHALLONGE_MULTIPLE_SETS_REVIEW_REQUIRED');return set[0];};let sa=scores(pa),sb=scores(pb);if(sa==null&&Array.isArray(x.score_in_sets)&&x.score_in_sets.length){if(x.score_in_sets.length!==1)fail('CHALLONGE_MULTIPLE_SETS_REVIEW_REQUIRED');[sa,sb]=x.score_in_sets[0];}
  const winner=x.winner_id==null?null:String(x.winner_id);if(winner&&![pa,pb].includes(winner))fail('CHALLONGE_INVALID_WINNER');if(x.state==='complete'&&pb&&(sa==null||sb==null))fail('CHALLONGE_MISSING_SCORE');
  matches.push({id:String(raw.id),a:pa,b:pb,scoreA:sa,scoreB:sb,winner,status:x.state==='complete'?'complete':pb?'pending':'bye',sourceStatus:x.state,groupId:x.group_id??null,round:x.round,stage:a.group_stage_enabled?(x.group_id!=null||a.state==='group_stages_underway'?'swiss':'elimination'):a.tournament_type==='swiss'?'swiss':'elimination'});
 }
 return matches;
}
const sourceFingerprint=m=>createHash('sha256').update(JSON.stringify([m.id,m.a,m.b,m.scoreA,m.scoreB,m.winner,m.status])).digest('hex');
return {sourceSlug,makeChallonge,normalize,singleMatch,sourceFingerprint};
})();
const __ggModule24=(()=>{
const {providerSettings,checkTieBreaks}=__ggModule22;const {singleMatch}=__ggModule25;const {orderedRows,tieCases}=__ggModule23;const {groupLabels,completeSeedOrder}=__ggModule19;
const fail=code=>{throw Error(code);};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone=value=>structuredClone(value);
const active=t=>t.entries.filter(e=>e.checkedIn&&!e.withdrawn);
const display=e=>e.name+(e.slot?' · '+e.slot:'');
function plans(t){
 if(!['swiss_cut','swiss','elimination'].includes(t.format))fail('API_GROUPS_FORMAT_REQUIRED');
 const elimination=t.format==='elimination',entries=active(t),labels=t.format==='swiss_cut'?groupLabels(t.groupCount):['A'];
 if(entries.length<2)fail('CHECKIN_AT_LEAST_TWO');
 if(!elimination&&entries.some(e=>!labels.includes(e.group||(t.format==='swiss'?'A':''))))fail('GROUP_ASSIGNMENT_REQUIRED');
 const order=completeSeedOrder(entries,t.seedOrder),byID=new Map(entries.map(e=>[e.id,e]));
 return labels.map(label=>{
  const members=order.map(id=>byID.get(id)).filter(e=>elimination||(e.group||'A')===label);
  if(members.length>t.groupCapacity)fail('GROUP_CAPACITY_EXCEEDED');
  if(!elimination&&(members.length<t.swissRounds+1||t.format==='swiss_cut'&&members.length<=t.cut))fail('GROUP_TOO_SMALL');
  const kind=elimination?'elimination':'swiss';
  return {label,kind,entries:members,fingerprint:hash({label,kind,ids:members.map(e=>[e.id,e.name,e.slot]),...(elimination?{placementThrough:t.placementThrough}:{rounds:t.swissRounds,points:t.points,...(t.tieBreaks?{tieBreaks:t.tieBreaks}:{})}),game:t.game})};
 });
}
function apiPlanFingerprint(t){return hash(plans(t).map(p=>p.fingerprint));}
function assertSource(source){
 const r=source.remote,expected=new Set(source.entryIds);
 if(!r||r.slug!==source.slug||r.entries.length!==expected.size)fail('API_SOURCE_ROSTER_MISMATCH');
 const remoteIDs=new Set(),localIDs=new Set();
 for(const e of r.entries){if(!expected.has(e.externalId)||remoteIDs.has(e.id)||localIDs.has(e.externalId))fail('API_SOURCE_ROSTER_MISMATCH');remoteIDs.add(e.id);localIDs.add(e.externalId);}
 if(r.entries.some(e=>!Number.isInteger(e.seed)||e.seed<1)||new Set(r.entries.map(e=>e.seed)).size!==r.entries.length)fail('API_SOURCE_SEED_UNVERIFIED');
 if(JSON.stringify([...r.entries].sort((a,b)=>a.seed-b.seed).map(e=>e.externalId))!==JSON.stringify(source.entryIds))fail('API_SOURCE_SEED_CHANGED');
 for(const m of r.matches){if(!remoteIDs.has(m.a)||m.b&&!remoteIDs.has(m.b)||m.winner&&!remoteIDs.has(m.winner))fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');}
 return new Map(r.entries.map(e=>[e.id,e.externalId]));
}
function scored(source){return source.remote.matches.some(m=>m.b&&m.status==='complete');}
const numberValue=value=>typeof value==='number'||typeof value==='string'&&value.trim()!==''?Number(value):NaN;
function checkRounds(source,t){
 if(source.kind!=='swiss')return;
 if(numberValue(source.remote.settings?.swiss?.rounds)!==t.swissRounds)fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
 for(const m of source.remote.matches||[]){
  const round=numberValue(m.round);
  if(!Number.isInteger(round)||round<1)fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
  if(round>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 }
}
async function readForPreparation(source,t,provider,phase,{onSource,onWriteAttempt,reuse=false}){
 const r=await provider.read(source.slug);
 source.remote=r;
 assertSource(source);
 if(source.kind!=='swiss'||r.format!=='swiss')return;
 const rounds=numberValue(r.settings?.swiss?.rounds);
 if(rounds===t.swissRounds)return;
 if(!Number.isInteger(rounds)||rounds<0||r.state!==phase||!provider.updateSettings||
    !/^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+)$/.test(source.slug)||
    source.providerContext&&source.providerContext!==provider.connectionContext||
    r.matches.some(m=>numberValue(m.round)!==1||m.b&&(m.status!=='pending'||m.scoreA!=null||m.scoreB!=null||m.winner!=null||m.sourceStatus==='underway')))
   fail('CHALLONGE_SWISS_ROUNDS_UNVERIFIED');
 
 assertSwissPoints(source,t);
 if(reuse){
  
  
  t.apiGroups.pendingSources??=[];
  const checkpoint={...source,status:'correcting_rounds'};
  t.apiGroups.pendingSources.push(checkpoint);
  await onSource?.(checkpoint,t);
 }
 onWriteAttempt?.();
 await provider.updateSettings(source.slug,{swiss_options:{rounds:t.swissRounds}});
 source.remote=await provider.read(source.slug);
 assertSource(source);
 checkRounds(source,t);
 if(source.remote.state!==phase)fail('CHALLONGE_STATE_CONFLICT');
}
function assertSwissPoints(source,t){
 const actual=source.remote.settings?.swiss,expected={pts_for_match_win:t.points.win,pts_for_match_tie:t.points.tie,pts_for_game_win:t.points.gameWin,pts_for_game_tie:t.points.gameTie};
 if(!actual||Object.entries(expected).some(([key,value])=>numberValue(actual[key])!==value))fail('CHALLONGE_SWISS_SETTINGS_UNVERIFIED');
 if(source.entryIds.length%2&&numberValue(actual.pts_for_bye)!==t.points.bye)fail('CHALLONGE_BYE_SETTING_UNVERIFIED');
}
function assertSourceSettings(source,t,{draftPreview=false}={}){
 const r=source.remote;
 if(r.format!==(source.kind==='swiss'?'swiss':'elimination'))fail('CHALLONGE_SOURCE_FORMAT_UNVERIFIED');
 const matchesNumber=(actual,expected)=>actual!=null&&['number','string'].includes(typeof actual)&&String(actual).trim()!==''&&Number(actual)===expected;
 if(source.kind==='swiss'){
  checkRounds(source,t);assertSwissPoints(source,t);
  if(t.tieBreaks&&!draftPreview&&checkTieBreaks(r,t.tieBreaks)!=='verified')fail('CHALLONGE_TIE_BREAKS_UNVERIFIED');
 }else if(t.placementThrough&&!matchesNumber(r.settings?.matchOptions?.consolation_matches_target_rank,t.placementThrough))fail('CHALLONGE_PLACEMENT_SETTING_UNVERIFIED');
}
function requireFreshPreview(source,t,options){
 assertSource(source);assertSourceSettings(source,t,options);
 if(!['underway','awaiting_review'].includes(source.remote.state)||scored(source))fail('API_PREVIEW_ALREADY_SCORED');
 const first=source.remote.matches.filter(m=>m.round===1),seen=new Set();
 for(const m of first)for(const id of [m.a,m.b].filter(Boolean)){if(seen.has(id))fail('API_PREVIEW_ROSTER_MISMATCH');seen.add(id);}
 
 
 if(!first.length||source.kind==='swiss'&&seen.size!==source.entryIds.length)fail('API_PREVIEW_NOT_AVAILABLE');
}
function previewFingerprint(sources){return hash(sources.map(s=>({slug:s.slug,plan:s.planFingerprint,settings:s.remote.settings,entries:s.remote.entries.map(e=>[e.id,e.externalId,e.seed]),matches:s.remote.matches.map(m=>[m.id,m.round,m.a,m.b,m.scoreA,m.scoreB,m.winner,m.status])})));}
function assertNoSelfMatch(t,sources){
 const local=new Map(t.entries.map(e=>[e.id,e]));
 for(const source of sources){const map=assertSource(source);for(const m of source.remote.matches.filter(m=>m.round===1&&m.b)){
  const a=local.get(map.get(m.a))?.playerId,b=local.get(map.get(m.b))?.playerId;if(a&&b&&a===b)fail('SELF_SLOT_RULING_REQUIRED');
 }}
}
function state(t){if(t.apiGroups?.mode!=='challonge-api-groups')fail('API_GROUPS_NOT_PREPARED');return t.apiGroups;}
function sourceSlug(t,token,label){return 'gg_glory_'+hash([t.id,token,label]).slice(0,32)+'_'+label.toLowerCase();}
async function newSource(t,provider,{label,kind,entries,fingerprint,token,onSource=async()=>{},onWriteAttempt=()=>{}}){
 const source={label,kind,slug:sourceSlug(t,token,label),...(provider.connectionContext?{providerContext:provider.connectionContext}:{}),entryIds:entries.map(e=>e.id),planFingerprint:fingerprint,status:'creating'};
 t.apiGroups.pendingSources||=[];t.apiGroups.pendingSources.push(source);await onSource(source,t);
 const suffix=' · '+(kind==='swiss'?'Group '+label:t.format==='elimination'?'Single Elimination':'Final');
 const config={...t,format:kind==='swiss'?'swiss':'elimination',groupCount:1,slug:source.slug,title:t.title.slice(0,120-suffix.length)+suffix,placementThrough:kind==='swiss'?0:t.placementThrough};
 const settings=providerSettings(config,entries.length);settings.private=true;
 settings.notifications={upon_matches_open:false,upon_tournament_ends:false};settings.registration_options={open_signup:false};
 onWriteAttempt();const created=await provider.create(settings);if(created!==source.slug)fail('CHALLONGE_CREATE_NOT_VERIFIED');
 source.status='created';await onSource(source,t);
 onWriteAttempt();await provider.participants(source.slug,entries);
 
 
 await readForPreparation(source,t,provider,'pending',{onSource,onWriteAttempt});
 assertSourceSettings(source,t,{draftPreview:true});
 if(source.remote.state!=='pending')fail('CHALLONGE_STATE_CONFLICT');
 onWriteAttempt();await provider.control(source.slug,'start');
 await readForPreparation(source,t,provider,'underway',{onSource,onWriteAttempt});
 requireFreshPreview(source,t,{draftPreview:true});
 source.status='prepared';await onSource(source,t);return source;
}
function updateProjection(t){
 const g=state(t),sources=g.sources||[],final=g.finalSource,all=[...sources,...(final?[final]:[])];
 const entries=active(t).map(e=>({id:e.id,externalId:e.id,displayName:display(e),groupId:e.group||'A',seed:t.seedOrder?.indexOf(e.id)+1,statistics:{},rank:null}));
 const matches=[],stages=[],rows=[];let standingsAvailable=true,pendingRoundSync=false,oldest=Infinity;
 const decisions=t.tieBreaks&&t.manualTieOrders?tieCases(t).filter(c=>c.order):[];
 for(const source of all){
  if(!g.dirty)checkRounds(source,t);
  const map=assertSource(source),swiss=source.kind==='swiss',grouped=swiss&&t.format==='swiss_cut';
  for(const m of source.remote.matches){
   const id=source.slug+':'+m.id,live=t.liveMatches?.[id],battle=t.battleHistory?.[id]||live?.battle;
   const resultReviewPending=m.status==='complete'&&live?.stadiumId&&battle&&battle.syncState!=='verified'&&!battle.completedAt;
   
   
   
   matches.push({...clone(m),id,a:map.get(m.a),b:m.b?map.get(m.b):null,winner:resultReviewPending?null:m.winner?map.get(m.winner):null,scoreA:resultReviewPending?null:m.scoreA,scoreB:resultReviewPending?null:m.scoreB,status:resultReviewPending?'pending':m.status,...(resultReviewPending?{resultReviewPending:true}:{}),groupId:swiss?source.label:null,stage:swiss?'swiss':'elimination',sourceSlug:source.slug,sourceMatchId:m.id,sourceA:m.a,sourceB:m.b});
  }
  const standings=source.remote.standings;
  const waiting=source.remote.standingsPending===true;
  if(waiting)pendingRoundSync=true;
  if(!standings?.available||standings.stale){standingsAvailable=false;continue;}
  const stamp=Date.parse(standings.fetchedAt||source.remote.syncedAt);
  if(Number.isFinite(stamp))oldest=Math.min(oldest,stamp);
  const sourceStage=standings.stages.find(s=>s.stage==='final');
  if(!sourceStage){standingsAvailable=false;continue;}
  stages.push({...clone(sourceStage),stage:grouped?'group':'final',groupId:grouped?source.label:null,name:grouped?'Group '+source.label:sourceStage.name,pendingRoundSync:waiting});
  const official=standings.rows.filter(r=>r.stage==='final');
  const applied=swiss?decisions.filter(c=>c.group===source.label):[];
  const displayed=applied.length?orderedRows(t,source,official):official;
  for(const [index,row] of displayed.entries()){
   const localID=map.get(row.participantId);if(!localID)fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
   const ruled=applied.some(c=>c.ids.includes(localID)),rank=ruled?index+1:row.rank;
   rows.push({...clone(row),...(ruled?{rank,providerRank:row.rank,manualTieBreak:true}:{}),participantId:localID,stage:grouped?'group':'final',groupId:grouped?source.label:null});
   if(!grouped){const e=entries.find(e=>e.id===localID);if(e)e.rank=rank;}
  }
 }
 const remoteState={prepared:'pending',live:t.format==='swiss_cut'?'group_stages_underway':'underway',final_prepared:'group_stages_finalized',final_live:'underway',complete:'complete'}[g.status];
 t.remote={id:t.id,slug:null,title:t.title,state:remoteState,format:t.format,settings:{engineMode:'api-groups',...(t.format==='swiss_cut'?{groupStage:{swiss_rounds:t.swissRounds,participant_count_to_advance_per_group:t.cut}}:{})},entries,matches,standings:{available:standingsAvailable,source:'challonge-v2.1',fetchedAt:new Date().toISOString(),stale:false,finalStageReady:t.format==='elimination'||!!final,stages,rows},syncedAt:new Date().toISOString()};
 
 
 if(Number.isFinite(oldest))t.remote.standings.fetchedAt=new Date(oldest).toISOString();
 if(pendingRoundSync)Object.assign(t.remote.standings,{stale:true,pendingRoundSync:true});
 if(t.tieBreaks&&t.format!=='elimination'){
  const verified=!g.dirty&&sources.length===(t.format==='swiss_cut'?t.groupCount:1)&&sources.every(s=>s.kind==='swiss'&&checkTieBreaks(s.remote,t.tieBreaks)==='verified');
  t.remote.settings.swissTieBreaks={order:[...t.tieBreaks],verified};
 }
 t.status=g.status==='prepared'?'draft':g.status==='complete'?'ended':'live';t.stage=t.format==='elimination'||t.format==='swiss_cut'&&['final_prepared','final_live','complete'].includes(g.status)?'elimination':'swiss';
 t.rounds=[...new Set(matches.map(m=>m.stage+':'+m.round))].map(key=>{const [stage,round]=key.split(':');return{stage,number:Number(round),matches:matches.filter(m=>m.stage===stage&&m.round===Number(round))};});
 
 
 for(const m of matches)if(['complete','bye'].includes(m.status)&&t.liveMatches)delete t.liveMatches[m.id];
 delete t.sourceSlug;return t;
}
async function prepareGroups(t,provider,{generationToken=randomUUID(),onSource,onWriteAttempt}={}){
 if(t.apiGroups&&t.apiGroups.status!=='prepared')fail('DRAFT_REQUIRED');
 if(t.apiGroups?.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 const plan=plans(t),old=t.apiGroups;
 if(!old)t.apiGroups={mode:'challonge-api-groups',status:'prepared',generation:0,sources:[],retiredSources:[]};
 const g=t.apiGroups,prepared=[];
 for(const p of plan){
  const existing=g.sources.find(s=>s.kind===p.kind&&s.label===p.label&&s.planFingerprint===p.fingerprint);
  if(existing){await readForPreparation(existing,t,provider,'underway',{onSource,onWriteAttempt,reuse:true});requireFreshPreview(existing,t,{draftPreview:true});prepared.push(existing);}
  else prepared.push(await newSource(t,provider,{label:p.label,kind:p.kind,entries:p.entries,fingerprint:p.fingerprint,token:generationToken,onSource,onWriteAttempt}));
 }
 g.retiredSources.push(...g.sources.filter(s=>!prepared.some(p=>p.slug===s.slug)).map(s=>({label:s.label,slug:s.slug,kind:s.kind,entryIds:s.entryIds})));
 Object.assign(g,{sources:prepared,generation:g.generation+1,status:'prepared',dirty:false,planFingerprint:apiPlanFingerprint(t),previewFingerprint:previewFingerprint(prepared),pendingSources:[]});
 return updateProjection(t);
}
async function verifyAndRelease(t,provider,fingerprint){
 const g=state(t);if(g.status!=='prepared'||g.dirty||g.planFingerprint!==apiPlanFingerprint(t))fail('API_PREVIEW_CHANGED');
 if(!fingerprint||fingerprint!==g.previewFingerprint)fail('API_PREVIEW_CHANGED');
 for(const source of g.sources){source.remote=await provider.read(source.slug);requireFreshPreview(source,t);}
 if(previewFingerprint(g.sources)!==fingerprint)fail('API_PREVIEW_CHANGED');
 assertNoSelfMatch(t,g.sources);
 g.status='live';return updateProjection(t);
}
async function refreshGroups(t,provider){
 const g=state(t);for(const source of [...g.sources,...(g.finalSource?[g.finalSource]:[])]){source.remote=await provider.read(source.slug);assertSource(source);checkRounds(source,t);}
 if(g.status==='prepared'&&previewFingerprint(g.sources)!==g.previewFingerprint)g.dirty=true;
 return updateProjection(t);
}
const FULL_SNAPSHOT_MS=5*60*1000;
const samePair=(a,b)=>a&&b&&a.id===b.id&&a.a===b.a&&a.b===b.b&&a.round===b.round&&a.stage===b.stage;
function validateScoreSnapshot(source,t){
 assertSource(source);
 assertSourceSettings(source,t);
 if(source.remote.slug!==source.slug)fail('CHALLONGE_STALE_MATCH');
}
async function verifiedMatchReceipt(provider,source,original,result){
 const {data}=result||{},x=data?.attributes;
 if(data?.id!=null&&String(data.id)!==original.id)fail('CHALLONGE_WRITE_NOT_VERIFIED');
 if(x?.state&&x.state!=='complete')fail('CHALLONGE_WRITE_NOT_VERIFIED');
 const complete=data?.id!=null&&x?.state==='complete'&&x.round!=null&&Object.hasOwn(x,'winner_id')
  &&(x.points_by_participant?.length===2||x.score_in_sets?.length);
 const receipt=complete?result:await provider.readMatch(source.slug,original.id);
 return singleMatch(source.remote,receipt);
}
async function reloadScoreSource(source,t,provider){
 const prior=source.remote;
 const snapshot=await provider.read(source.slug);
 if(prior.id!=null&&snapshot.id!==prior.id)fail('CHALLONGE_STALE_MATCH');
 validateScoreSnapshot({...source,remote:snapshot},t);
 source.remote=snapshot;
}
async function inspectScoreMatch(source,t,provider,cached){
 const r=source.remote,age=Date.now()-Date.parse(r.syncedAt);
 if(typeof provider.readMatch==='function'&&r.state==='underway'&&age>=0&&age<FULL_SNAPSHOT_MS){
  validateScoreSnapshot(source,t);
  return singleMatch(r,await provider.readMatch(source.slug,cached.id));
 }
 await reloadScoreSource(source,t,provider);
 return source.remote.matches.find(x=>x.id===cached.id);
}
function hasMoreInRound(source,match){
 return source.kind==='swiss'&&source.remote.matches.some(other=>
  other.id!==match.id&&other.b&&other.round===match.round&&other.status==='pending');
}
async function scoreGroup(t,provider,id,a,b,{onWriteAttempt=()=>{}}={}){
 const g=state(t);if(!['live','final_live'].includes(g.status)||g.dirty)fail('API_MATCHES_NOT_RELEASED');
 const m=t.remote?.matches.find(m=>m.id===id),expectedStage=g.status==='final_live'||t.format==='elimination'?'elimination':'swiss';if(!m?.b||m.status!=='pending'||m.stage!==expectedStage)fail('MATCH_UNAVAILABLE');
 if(m.stage==='swiss'&&numberValue(m.round)>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 const target=m.stage==='swiss'?t.targetScore||4:t.finalTargetScore||4;
 if(![a,b].every(n=>Number.isInteger(n)&&n>=0&&n<=target+2)||a===b&&!(m.stage==='swiss'&&t.allowDraws)||a!==b&&(Math.max(a,b)<target||Math.min(a,b)>=target))fail('INVALID_SCORE');
 const source=[...g.sources,...(g.finalSource?[g.finalSource]:[])].find(s=>s.slug===m.sourceSlug);if(!source)fail('CHALLONGE_PLAYER_MAPPING_REQUIRED');
 const cached=source.remote.matches.find(x=>x.id===m.sourceMatchId),matchHash=x=>hash([x?.id,x?.a,x?.b,x?.scoreA,x?.scoreB,x?.winner,x?.status]);
 if(!cached?.b||cached.status!=='pending'||cached.round!==m.round||cached.stage!==m.stage)fail('CHALLONGE_STALE_MATCH');
 const original=await inspectScoreMatch(source,t,provider,cached);
 if(!samePair(original,cached)||original.status!=='pending'||original.a!==m.sourceA||original.b!==m.sourceB||matchHash(original)!==matchHash(cached))fail('CHALLONGE_STALE_MATCH');
 const partial=typeof provider.readMatch==='function'&&hasMoreInRound(source,original);
 onWriteAttempt();
 const result=await provider.score(source.slug,original,a,b);
 let saved;
 if(partial){
  
  
  saved=await verifiedMatchReceipt(provider,source,original,result);
 }else{
  
  await reloadScoreSource(source,t,provider);
  saved=source.remote.matches.find(x=>x.id===original.id);
 }
 if(!samePair(saved,original)||saved.status!=='complete'||saved.scoreA!==a||saved.scoreB!==b||saved.winner!==(a===b?null:a>b?original.a:original.b))fail('CHALLONGE_WRITE_NOT_VERIFIED');
 if(partial){
  const target=source.remote.matches.find(x=>x.id===original.id);
  Object.assign(target,saved);
  source.remote.standingsPending=true;
 }
 return updateProjection(t);
}
function qualifiers(t){
 const g=state(t),groups=[];
 for(const source of g.sources){
  checkRounds(source,t);
  if(!['awaiting_review','complete'].includes(source.remote.state)||source.remote.matches.some(m=>m.b&&m.status!=='complete'))fail('CHALLONGE_ROUND_INCOMPLETE');
  const standings=source.remote.standings;if(!standings?.available||standings.stale||source.remote.standingsPending)fail('CHALLONGE_STANDINGS_REQUIRED');
  const rows=standings.rows.filter(r=>r.stage==='final'),map=assertSource(source);
  
  
  if(rows.length!==source.entryIds.length||rows.some((r,index)=>!Number.isInteger(r.rank)||!map.has(r.participantId)||index>0&&r.rank<rows[index-1].rank)||new Set(rows.map(r=>r.participantId)).size!==rows.length)fail('CHALLONGE_INVALID_STANDINGS');
  if(t.tieBreaks)assertSourceSettings(source,t);
  const selected=t.tieBreaks?orderedRows(t,source,rows,{requireDecision:true}):rows;
  if(rows[t.cut]&&rows[t.cut-1]?.rank===rows[t.cut].rank&&(!t.tieBreaks||!tieCases(t).some(c=>c.group===source.label&&c.order&&c.required)))fail('API_QUALIFIER_TIE_REQUIRES_RULING');
  groups.push(selected.slice(0,t.cut).map(r=>map.get(r.participantId)));
 }
 return Array.from({length:t.cut},(_,i)=>groups.map(group=>group[i])).flat();
}
async function prepareFinal(t,provider,{generationToken=randomUUID(),seedOrder,onSource,onWriteAttempt}={}){
 const g=state(t);if(t.format!=='swiss_cut')fail('API_TWO_STAGE_REQUIRED');if(!['live','final_prepared'].includes(g.status))fail('API_SWISS_STAGE_REQUIRED');
 if(g.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 if(g.status==='final_prepared'&&g.finalSource&&scored(g.finalSource))fail('API_PREVIEW_ALREADY_SCORED');
 for(const source of g.sources){source.remote=await provider.read(source.slug);assertSource(source);}
 const selected=qualifiers(t),order=seedOrder||selected;
 if(order.length!==selected.length||new Set(order).size!==selected.length||order.some(id=>!selected.includes(id)))fail('API_INVALID_FINAL_SEEDS');
 if(order.length<2)fail('API_FINAL_AT_LEAST_TWO');
 const byID=new Map(t.entries.map(e=>[e.id,e]));
 const final=await newSource(t,provider,{label:'FINAL',kind:'elimination',entries:order.map(id=>byID.get(id)),fingerprint:hash(order),token:generationToken,onSource,onWriteAttempt});
 if(g.finalSource)g.retiredSources.push({label:'FINAL',slug:g.finalSource.slug,kind:'elimination',entryIds:g.finalSource.entryIds});
 Object.assign(g,{finalSource:final,status:'final_prepared',finalSeedOrder:order,previewFingerprint:previewFingerprint([final]),pendingSources:[]});
 return updateProjection(t);
}
async function releaseFinal(t,provider,fingerprint){
 const g=state(t);if(g.status!=='final_prepared'||!fingerprint||fingerprint!==g.previewFingerprint)fail('API_PREVIEW_CHANGED');
 g.finalSource.remote=await provider.read(g.finalSource.slug);requireFreshPreview(g.finalSource,t);
 if(previewFingerprint([g.finalSource])!==fingerprint)fail('API_PREVIEW_CHANGED');
 assertNoSelfMatch(t,[g.finalSource]);
 g.status='final_live';return updateProjection(t);
}
async function finalizeFinal(t,provider,{onWriteAttempt=()=>{}}={}){
 const g=state(t),standalone=t.format!=='swiss_cut';
 if(standalone?(g.status!=='live'||g.sources.length!==1||g.finalSource):g.status!=='final_live')fail('API_FINAL_STAGE_REQUIRED');
 if(g.dirty||g.pendingSources?.length)fail('API_SOURCE_OPERATION_NEEDS_REVIEW');
 const source=standalone?g.sources[0]:g.finalSource;source.remote=await provider.read(source.slug);assertSource(source);assertSourceSettings(source,t);
 if(!['awaiting_review','complete'].includes(source.remote.state)||source.remote.matches.some(m=>m.b&&m.status!=='complete'))fail('CHALLONGE_ROUND_INCOMPLETE');
 if(t.format==='swiss'&&t.tieBreaks)orderedRows(t,source,source.remote.standings?.rows?.filter(r=>r.stage==='final')??[],{requireDecision:true});
 if(source.remote.state!=='complete'){onWriteAttempt();await provider.control(source.slug,'finalize');}
 source.remote=await provider.read(source.slug);assertSource(source);if(source.remote.state!=='complete')fail('CHALLONGE_WRITE_NOT_VERIFIED');
 g.status='complete';return updateProjection(t);
}
return {plans,apiPlanFingerprint,assertSource,assertSourceSettings,requireFreshPreview,previewFingerprint,sourceSlug,updateProjection,prepareGroups,verifyAndRelease,refreshGroups,scoreGroup,qualifiers,prepareFinal,releaseFinal,finalizeFinal};
})();
const __ggModule27=(()=>{

const FINISH_POINTS=Object.freeze({spin:1,over:2,burst:2,xtreme:3,draw:0});
const fail=code=>{throw Error(code);};
const side=value=>value==='a'||value==='b';
const validFinish=(finish,player)=>Object.hasOwn(FINISH_POINTS,finish)&&(finish==='draw'?player==null:side(player));
const clone=value=>structuredClone(value);
const safeID=value=>typeof value==='string'&&value.length>0&&value.length<=160;
const administrativeTypes=new Set(['no_show','withdrawal','disqualification']);
function validAdministrativeResult(value,target){return administrativeTypes.has(value?.rulingType)&&side(value.winner)&&[value.scoreA,value.scoreB].every(score=>Number.isInteger(score)&&score>=0&&score<=target+2)&&value.scoreA!==value.scoreB&&Math.max(value.scoreA,value.scoreB)>=target&&Math.min(value.scoreA,value.scoreB)<target&&(value.winner==='a'?value.scoreA>value.scoreB:value.scoreB>value.scoreA);}
function timestamp(now){const value=new Date(now);if(!Number.isFinite(value.getTime()))fail('INVALID_BATTLE_TIME');return value.toISOString();}
function targetValue(value){if(!Number.isInteger(value)||value<1||value>100)fail('INVALID_BATTLE_TARGET');return value;}
function battle(live){const b=live?.battle;if(!b||b.version!==1||!Array.isArray(b.events)||typeof b.arrivals?.a!=='boolean'||typeof b.arrivals?.b!=='boolean')fail('BATTLE_NOT_OPEN');return b;}
function sideSnapshot(value){
 if(!value||!safeID(value.leftParticipantId)||!safeID(value.rightParticipantId)||value.leftParticipantId===value.rightParticipantId||!Number.isSafeInteger(value.revision)||value.revision<0||value.viewpoint!=='judge_camera'||!['list_order','judge_swap'].includes(value.basis))fail('INVALID_BATTLE_SIDES');
 return {leftParticipantId:value.leftParticipantId,rightParticipantId:value.rightParticipantId,revision:value.revision,viewpoint:'judge_camera',basis:value.basis};
}
const sameSides=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function physicalSides(match,live){
 if(!safeID(match?.a)||!safeID(match?.b)||match.a===match.b)return null;
 const stored=live?.battle?.sides;
 const value=stored?sideSnapshot(stored):{leftParticipantId:match.a,rightParticipantId:match.b,revision:0,viewpoint:'judge_camera',basis:'list_order'};
 if(![match.a,match.b].includes(value.leftParticipantId)||![match.a,match.b].includes(value.rightParticipantId))fail('INVALID_BATTLE_SIDES');
 return value;
}
function ledger(live){
 const b=battle(live),ids=new Set(),finishes=new Map(),voided=new Set(),administrative=new Map(),voidedAdministrative=new Set(),rows=[];let finishA=0,finishB=0,a=0,c=0,currentAdministrative=null,recordedSides=null;
 for(const event of b.events){
  if(!safeID(event.id)||ids.has(event.id))fail('INVALID_BATTLE_HISTORY');ids.add(event.id);
  if(event.type==='swap_sides'){
   const before=sideSnapshot(event.beforeSides),after=sideSnapshot(event.sides);
   if(recordedSides&&!sameSides(recordedSides,before)||after.revision!==before.revision+1||after.basis!=='judge_swap'||after.leftParticipantId!==before.rightParticipantId||after.rightParticipantId!==before.leftParticipantId)fail('INVALID_BATTLE_HISTORY');recordedSides=after;
  }else if(event.sides){const snapshot=sideSnapshot(event.sides);if(recordedSides&&!sameSides(recordedSides,snapshot))fail('INVALID_BATTLE_HISTORY');recordedSides=snapshot;}
  if(event.type==='finish'){
   if(!validFinish(event.finish,event.side))fail('INVALID_BATTLE_HISTORY');
   const points=FINISH_POINTS[event.finish];if(event.side==='a')finishA+=points;if(event.side==='b')finishB+=points;finishes.set(event.id,{side:event.side,points});
  }else if(event.type==='void_finish'){
   const previous=finishes.get(event.targetEventId);if(!previous||voided.has(event.targetEventId))fail('INVALID_BATTLE_HISTORY');voided.add(event.targetEventId);
   if(previous.side==='a')finishA-=previous.points;if(previous.side==='b')finishB-=previous.points;
  }else if(event.type==='administrative_result'){
   if(!Number.isInteger(event.target)||event.target<1||event.target>100||!validAdministrativeResult(event,event.target)||currentAdministrative)fail('INVALID_BATTLE_HISTORY');administrative.set(event.id,event);currentAdministrative=event;
  }else if(event.type==='void_administrative_result'){
   if(!administrative.has(event.targetEventId)||voidedAdministrative.has(event.targetEventId)||currentAdministrative?.id!==event.targetEventId)fail('INVALID_BATTLE_HISTORY');voidedAdministrative.add(event.targetEventId);currentAdministrative=null;
  }else if(!['open_match','arrival','call_player','complete_match','swap_sides'].includes(event.type))fail('INVALID_BATTLE_HISTORY');
  a=currentAdministrative?currentAdministrative.scoreA:finishA;c=currentAdministrative?currentAdministrative.scoreB:finishB;
  rows.push({event,scoreAfterA:a,scoreAfterB:c});
 }
 if(b.sides&&recordedSides&&!sameSides(sideSnapshot(b.sides),recordedSides))fail('INVALID_BATTLE_HISTORY');
 return {a,b:c,rows,finishes,voided,administrativeResult:currentAdministrative,voidedAdministrative};
}
function battleScores(live){if(!live?.battle)return{a:0,b:0};const value=ledger(live);return{a:value.a,b:value.b};}
function hasAdministrativeResult(live){return !!live?.battle&&!!ledger(live).administrativeResult;}
function completion(live,target){const scores=battleScores(live),targetReached=scores.a>=target||scores.b>=target;return{scores,targetReached,winner:targetReached?(scores.a>scores.b?'a':scores.b>scores.a?'b':null):null};}
function publicReason(reason){
 if(typeof reason!=='string')return undefined;const clean=reason.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,160);
 return /(?:https?:|www\.|\S+@\S+|\+?\d[\d ()-]{6,}\d)/i.test(clean)?'Correction':clean;
}
function publicBattle(live,{target=4,match=null}={}){
 if(!live?.battle)return{enabled:false};target=targetValue(target);const b=battle(live),value=ledger(live),state=completion(live,target);
 const completed=live.status==='complete'||b.syncState==='verified'||!!b.completedAt;
 const events=value.rows.map(({event:e,scoreAfterA,scoreAfterB})=>{
  const out={id:e.id,type:e.type,scoreAfterA,scoreAfterB,createdAt:e.createdAt};
  for(const key of ['side','finish','present','targetEventId'])if(e[key]!==undefined)out[key]=e[key];
  if(e.sides)out.sides=sideSnapshot(e.sides);
  if(e.type==='swap_sides')out.beforeSides=sideSnapshot(e.beforeSides);
  if(e.sides&&safeID(e.stadiumId))out.stadiumId=e.stadiumId;
  if(e.type==='finish'){out.points=FINISH_POINTS[e.finish];out.voided=value.voided.has(e.id);}
  if(e.type==='void_finish'||e.type==='void_administrative_result')out.reason=publicReason(e.reason);
  if(e.type==='administrative_result'){out.rulingType=e.rulingType;out.winner=e.winner;out.scoreA=e.scoreA;out.scoreB=e.scoreB;out.reason=publicReason(e.reason);out.voided=value.voidedAdministrative.has(e.id);}
  return out;
 });
 const ruling=value.administrativeResult,administrativeResult=ruling?{id:ruling.id,rulingType:ruling.rulingType,winner:ruling.winner,scoreA:ruling.scoreA,scoreB:ruling.scoreB,reason:publicReason(ruling.reason)}:null;
 return{enabled:true,version:1,sides:match?physicalSides(match,live):b.sides?sideSnapshot(b.sides):null,canSwapSides:false,arrivals:clone(b.arrivals),scores:state.scores,scoreA:state.scores.a,scoreB:state.scores.b,target,targetReached:state.targetReached,winner:state.winner,administrativeResult,canComplete:state.targetReached&&(b.arrivals.a&&b.arrivals.b||!!ruling)&&!completed&&!b.completionRequested,completed,syncState:completed?'verified':b.syncState||'draft',events};
}
function applyBattleCommand(match,live,command,{actorId,stadiumId,target=4,now=Date.now(),eventId=randomUUID(),recallCooldownMs=15000,canAdjudicate=false}={}){
 target=targetValue(target);if(!safeID(actorId))fail('BATTLE_ACTOR_REQUIRED');if(!safeID(eventId))fail('INVALID_BATTLE_EVENT_ID');
 if(!match?.id||!match.a||!match.b||['complete','bye','cancelled'].includes(match.status)||live?.status==='complete')fail('MATCH_UNAVAILABLE');
 if(!command||typeof command.type!=='string')fail('INVALID_BATTLE_COMMAND');
 const next=clone(live||{}),createdAt=timestamp(now);let completionRequested=false;
 if(command.type==='open_match'){
  if(!safeID(stadiumId))fail('STADIUM_REQUIRED');
  if([next.stadiumId,match.stadiumId].some(id=>id!=null&&id!==stadiumId))fail('MATCH_ALREADY_ASSIGNED');
  if(next.battle){const state=completion(next,target);return{live:next,scores:state.scores,canComplete:state.targetReached&&(next.battle.arrivals.a&&next.battle.arrivals.b||hasAdministrativeResult(next))&&!next.battle.completionRequested&&!next.battle.completedAt,completionRequested:false};}
  const called=next.status==='called',lastCall=called&&Number.isFinite(Date.parse(next.lastCalledAt))?next.lastCalledAt:createdAt;
  next.stadiumId=stadiumId;next.status='called';if(!called)next.callSequence=(next.callSequence||0)+1;next.lastCalledAt=lastCall;next.lastCalledSide=null;
  
  
  const sides=physicalSides(match,next);
  next.battle={version:1,sides,arrivals:{a:false,b:false},events:[{id:eventId,type:'open_match',actorId,createdAt,stadiumId,sides:clone(sides)}],openedBy:actorId,openedAt:createdAt,lastCalls:{},syncState:'draft'};
 }else{
  const b=battle(next);if(b.completedAt||b.completionRequested||['pending','syncing','verified','needs_review'].includes(b.syncState))fail('BATTLE_COMPLETION_PENDING');
  const derived=ledger(next);if(derived.rows.some(row=>row.event.id===eventId))fail('DUPLICATE_BATTLE_EVENT');
  const add=event=>b.events.push({id:eventId,...event,actorId,createdAt});
  if(derived.administrativeResult&&!['complete_match','void_administrative_result'].includes(command.type))fail('ADMINISTRATIVE_RESULT_LOCKED');
  if(command.type==='administrative_result'){
   if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');if(command.confirmed!==true)fail('ADMINISTRATIVE_CONFIRMATION_REQUIRED');
   if(!validAdministrativeResult(command,target))fail('INVALID_ADMINISTRATIVE_RESULT');if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('ADMINISTRATIVE_REASON_REQUIRED');
   add({type:'administrative_result',rulingType:command.rulingType,winner:command.winner,scoreA:command.scoreA,scoreB:command.scoreB,target,reason:command.reason.trim()});
  }else if(command.type==='void_administrative_result'){
   if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');if(command.confirmed!==true)fail('ADMINISTRATIVE_CONFIRMATION_REQUIRED');
   if(!derived.administrativeResult||command.eventId!==derived.administrativeResult.id)fail('ADMINISTRATIVE_RESULT_NOT_FOUND');if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('ADMINISTRATIVE_REASON_REQUIRED');
   add({type:'void_administrative_result',targetEventId:command.eventId,reason:command.reason.trim()});
  }else if(command.type==='arrival'){
   if(!side(command.side)||typeof command.present!=='boolean')fail('INVALID_PLAYER_ARRIVAL');
   if(command.present===false&&b.events.some(event=>event.type==='finish'))fail('ARRIVAL_LOCKED');
   if(b.arrivals[command.side]!==command.present){b.arrivals[command.side]=command.present;add({type:'arrival',side:command.side,present:command.present});}
   next.status=b.arrivals.a&&b.arrivals.b?'in_progress':'called';
  }else if(command.type==='call_player'){
   if(!side(command.side))fail('INVALID_PLAYER_SIDE');if(b.arrivals[command.side])fail('PLAYER_ALREADY_PRESENT');
   if(!Number.isFinite(recallCooldownMs)||recallCooldownMs<0)fail('INVALID_RECALL_COOLDOWN');
   const previous=b.lastCalls?.[command.side];if(previous&&Date.parse(createdAt)-Date.parse(previous)<recallCooldownMs)fail('RECALL_COOLDOWN');
   b.lastCalls||={};b.lastCalls[command.side]=createdAt;next.status='called';next.callSequence=(next.callSequence||0)+1;next.lastCalledAt=createdAt;next.lastCalledSide=command.side;add({type:'call_player',side:command.side});
  }else if(command.type==='swap_sides'){
   if(!safeID(next.stadiumId)||!['called','in_progress'].includes(next.status))fail('BATTLE_NOT_OPEN');
   if(derived.a>=target||derived.b>=target)fail('TARGET_ALREADY_REACHED');
   const beforeSides=physicalSides(match,next);if(!beforeSides)fail('INVALID_BATTLE_SIDES');
   b.sides={...beforeSides,leftParticipantId:beforeSides.rightParticipantId,rightParticipantId:beforeSides.leftParticipantId,revision:beforeSides.revision+1,basis:'judge_swap'};
   add({type:'swap_sides',stadiumId:next.stadiumId,beforeSides:clone(beforeSides),sides:clone(b.sides)});
  }else if(command.type==='finish'){
   if(!b.arrivals.a||!b.arrivals.b||next.status!=='in_progress')fail('BOTH_PLAYERS_REQUIRED');
   if(derived.a>=target||derived.b>=target)fail('TARGET_ALREADY_REACHED');
   if(!validFinish(command.finish,command.side))fail('INVALID_FINISH');
   b.sides=physicalSides(match,next);add({type:'finish',side:command.finish==='draw'?null:command.side,finish:command.finish,points:FINISH_POINTS[command.finish],stadiumId:next.stadiumId,sides:clone(b.sides)});
  }else if(command.type==='void_finish'){
   if(!safeID(command.eventId)||!derived.finishes.has(command.eventId))fail('FINISH_NOT_FOUND');if(derived.voided.has(command.eventId))fail('FINISH_ALREADY_VOIDED');
   if(typeof command.reason!=='string'||!command.reason.trim()||command.reason.length>160)fail('CORRECTION_REASON_REQUIRED');
   add({type:'void_finish',targetEventId:command.eventId,reason:command.reason.trim()});
  }else if(command.type==='complete_match'){
   if(command.confirmed!==true)fail('RESULT_CONFIRMATION_REQUIRED');
   if(derived.administrativeResult){if(canAdjudicate!==true)fail('HEAD_JUDGE_REQUIRED');}else if(!b.arrivals.a||!b.arrivals.b||next.status!=='in_progress')fail('BOTH_PLAYERS_REQUIRED');
   if(derived.a<target&&derived.b<target)fail('TARGET_NOT_REACHED');if(derived.a===derived.b)fail('MATCH_WINNER_REQUIRED');
   b.completionRequested=true;b.completionRequestedAt=createdAt;b.syncState='pending';completionRequested=true;add({type:'complete_match'});
  }else fail('INVALID_BATTLE_COMMAND');
 }
 const result=completion(next,target);
 return{live:next,scores:result.scores,canComplete:result.targetReached&&(next.battle.arrivals.a&&next.battle.arrivals.b||hasAdministrativeResult(next))&&!next.battle.completionRequested,completionRequested};
}
return {FINISH_POINTS,physicalSides,battleScores,hasAdministrativeResult,publicBattle,applyBattleCommand};
})();
const __ggModule28=(()=>{
const {judgeStaff}=__ggModule13;
const fail=code=>{throw Error(code);};
const judgesStadium=(stadium,actor)=>[stadium.assignedJudge,stadium.backupJudge].includes(actor.id);
function openStadiumIndex(source){
 const entries=new Map(source.entries.map(e=>[e.id,e.playerId])),stadiums=new Map(),players=new Map();
 for(const m of source.matches)if(m.stadiumId&&!['complete','cancelled','bye'].includes(m.status)){
  if(!stadiums.has(m.stadiumId))stadiums.set(m.stadiumId,new Set());stadiums.get(m.stadiumId).add(m.id);
  for(const entryId of [m.a,m.b]){const person=entries.get(entryId);if(person){if(!players.has(person))players.set(person,new Set());players.get(person).add(m.id);}}
 }
 return {entries,stadiums,players};
}
function resolveOpenStadium(source,config,actor,match,requestedId,index=null){
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(!judgeStaff(actor)||!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');
 if(actor.role==='judge'&&!config.judges.some(j=>j.id===actor.id&&j.active&&!j.pending))fail('JUDGE_NOT_ASSIGNED');
 const existing=match.stadiumId;
 let stadium;
 if(!admin){
  
  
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
function requireBattleJudge(config,actor,stadiumId){
 const stadium=config.stadiums.find(s=>s.id===stadiumId);
 if(!stadium?.active||!stadium.available)fail('STADIUM_UNAVAILABLE');
 if(!judgeStaff(actor)||!['owner','admin','head_judge'].includes(actor.role)&&!(actor.role==='judge'&&config.judges.some(j=>j.id===actor.id&&j.active&&!j.pending)&&judgesStadium(stadium,actor)))fail('JUDGE_NOT_ASSIGNED');
 return stadium;
}
return {openStadiumIndex,resolveOpenStadium,requireBattleJudge};
})();
const __ggModule29=(()=>{

const fail=code=>{throw Error(code);};
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const playerId=value=>typeof value==='string'&&value.length>0&&value.length<=100&&!/[\u0000-\u001f\u007f]/.test(value);
const cleanName=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,100):'';
const liveStatuses=new Set(['assigned','called','in_progress']);
const playerBindingDDL=`
CREATE TABLE IF NOT EXISTS br_player_presence(room_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,display_name text NOT NULL,account_name text NOT NULL,verified_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,account_id,player_id));
CREATE TABLE IF NOT EXISTS br_entry_bindings(room_id text NOT NULL,entry_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,assigned_by text NOT NULL,assigned_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,entry_id));
CREATE TABLE IF NOT EXISTS br_player_binding_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,entry_ids jsonb NOT NULL,before_bindings jsonb NOT NULL,after_binding jsonb,created_at timestamptz NOT NULL DEFAULT now());`;
function canManagePlayerBindings(actor){return !!actor&&actor.preview!==true&&actor.emailVerified===true&&actor.aal==='aal2'&&['owner','admin','head_judge'].includes(actor.role);}
function requireManager(actor){if(!canManagePlayerBindings(actor))fail('PLAYER_BINDING_STAFF_REQUIRED');}
async function observeVerifiedPlayers(tx,id,actor){
 if(!actor||actor.preview===true||actor.emailVerified!==true||actor.playersVerified!==true||!uuid(actor.id))return;
 const values=new Map();
 for(const profile of (Array.isArray(actor.playerProfiles)?actor.playerProfiles:[]).slice(0,128))if(playerId(profile?.playerId)&&actor.playerIds?.includes(profile.playerId))values.set(profile.playerId,cleanName(profile.displayName)||'GG Player');
 
 
 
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
async function loadPlayerBindings(tx,id){return(await tx.query('SELECT entry_id,account_id,player_id,assigned_by,assigned_at FROM br_entry_bindings WHERE room_id=$1 ORDER BY entry_id',[id])).rows;}
function applyPlayerBindings(source,bindings=[]){
 const copy=structuredClone(source),map=new Map(bindings.map(binding=>[binding.entry_id,binding]));
 for(const entry of copy.entries||[]){const binding=map.get(entry.id);if(binding)entry.playerId=binding.player_id;}
 return copy;
}
function personalEntryIds(source,actor,bindings=[]){
 if(!actor?.id)return[];const map=new Map(bindings.map(binding=>[binding.entry_id,binding])),owned=new Set(actor.playerIds||[]);
 return(source.entries||[]).filter(entry=>{const binding=map.get(entry.id);return binding?binding.account_id===actor.id&&owned.has(binding.player_id):!!entry.playerId&&owned.has(entry.playerId);}).map(entry=>entry.id);
}
function entryBusy(source,id){return(source.matches||[]).some(match=>[match.a,match.b].includes(id)&&!!match.stadiumId&&liveStatuses.has(match.status));}
async function listPlayerBindings(tx,id,source,actor,config,knownBindings){
 if(!canManagePlayerBindings(actor))return null;
 const candidates=(await tx.query("SELECT account_id,player_id,display_name,account_name FROM br_player_presence WHERE room_id=$1 AND verified_at>=now()-interval '30 minutes' ORDER BY display_name,account_id,player_id LIMIT 1000",[id])).rows;
 const bindings=knownBindings??await loadPlayerBindings(tx,id),byEntry=new Map(bindings.map(binding=>[binding.entry_id,binding]));
 const known=new Map(candidates.map(candidate=>[candidate.account_id+'\0'+candidate.player_id,candidate]));
 return{candidates:candidates.map(candidate=>({accountId:candidate.account_id,playerId:candidate.player_id,displayName:candidate.display_name,accountName:candidate.account_name})),entries:(source.entries||[]).map(entry=>{const binding=byEntry.get(entry.id),candidate=binding&&known.get(binding.account_id+'\0'+binding.player_id);return{id:entry.id,displayName:entry.displayName||entry.name||'GG Player',personKey:entry.playerId||entry.id,bound:!!binding,boundName:binding?(candidate?.display_name||'已绑定 GG 玩家'):null,locked:entryBusy(source,entry.id)};})};
}
async function bindPlayerEntries(tx,id,source,actor,config,command){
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
  
  const people=new Set(entries.map(entry=>entry.playerId).filter(Boolean));
  for(const entry of source.entries||[])if(!selected.has(entry.id)&&entry.playerId&&people.has(entry.playerId)){const bound=oldById.get(entry.id);if(bound&&(bound.account_id!==target.account_id||bound.player_id!==target.player_id))fail('PLAYER_SLOTS_BINDING_CONFLICT');}
 }
 const same=(old)=>target?old?.account_id===target.account_id&&old?.player_id===target.player_id:!old;
 const changed=entries.filter(entry=>!same(oldById.get(entry.id)));
 if(changed.some(entry=>entryBusy(source,entry.id)))fail('PLAYER_BINDING_MATCH_ACTIVE');
 if(!changed.length)return{changed:0};
 
 
 for(const entry of changed){
  if(target)await tx.query('INSERT INTO br_entry_bindings(room_id,entry_id,account_id,player_id,assigned_by) VALUES($1,$2,$3,$4,$5) ON CONFLICT(room_id,entry_id) DO UPDATE SET account_id=excluded.account_id,player_id=excluded.player_id,assigned_by=excluded.assigned_by,assigned_at=now()',[id,entry.id,target.account_id,target.player_id,actor.id]);
  else await tx.query('DELETE FROM br_entry_bindings WHERE room_id=$1 AND entry_id=$2',[id,entry.id]);
 }
 await tx.query('INSERT INTO br_player_binding_audit(room_id,actor_id,action,entry_ids,before_bindings,after_binding) VALUES($1,$2,$3,$4,$5,$6)',[id,actor.id,command.action,JSON.stringify(changed.map(entry=>entry.id)),JSON.stringify(previous.filter(binding=>selected.has(binding.entry_id))),target?JSON.stringify(target):null]);
 return{changed:changed.length};
}
return {playerBindingDDL,canManagePlayerBindings,observeVerifiedPlayers,loadPlayerBindings,applyPlayerBindings,personalEntryIds,listPlayerBindings,bindPlayerEntries};
})();
const __ggModule18=(()=>{
const {planGroup,planGroups,moveGroupPosition,groupLabels}=__ggModule19;const {editOrganizerPlan}=__ggModule20;const {judgeDirectory}=__ggModule21;const {isQueueX,queuexSnapshot}=__ggModule6;const {newTournamentRoom}=__ggModule7;const {draftSettings}=__ggModule22;const {tieCases,recordTieOrder}=__ggModule23;const {updateProjection,assertSourceSettings}=__ggModule24;const {applyBattleCommand,publicBattle}=__ggModule27;const {resolveOpenStadium,requireBattleJudge}=__ggModule28;const {applyPlayerBindings,loadPlayerBindings}=__ggModule29;
const fail=c=>{throw Error(c);};
const gloryDDL=`CREATE TABLE IF NOT EXISTS br_judge_directory(account_id text PRIMARY KEY,profile jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_events(id text PRIMARY KEY,state jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_id text NOT NULL,actor_id text NOT NULL,command jsonb NOT NULL,before_state jsonb NOT NULL,created_at timestamptz DEFAULT now()); CREATE TABLE IF NOT EXISTS glory_sync_ops(event_id text NOT NULL,request_id text NOT NULL,actor_id text NOT NULL,fingerprint text NOT NULL,stage text NOT NULL,result jsonb,PRIMARY KEY(event_id,request_id));`;
async function gloryState(tx,id){return(await tx.query('SELECT state FROM glory_events WHERE id=$1',[id])).rows[0]?.state;}
function matches(t){return t.remote?.matches||[];}
function tournamentControlReady(t){
 if(isQueueX(t)||t.status!=='live')return false;
 if(t.apiGroups?.mode!=='challonge-api-groups')return true;
 return ['live','final_live'].includes(t.apiGroups.status)&&!t.apiGroups.dirty&&!t.apiGroups.pendingSources?.length;
}
function snapshot(t){if(isQueueX(t))return queuexSnapshot(t);const remote=t.remote;return{id:t.id,title:remote?.title||t.title,status:t.status,phase:t.apiGroups?.status||t.stage,controlReady:tournamentControlReady(t),round:Math.max(0,...matches(t).filter(m=>m.stage==='swiss').map(m=>m.round)),rounds:t.swissRounds,revision:t.revision||1,entries:t.entries.map(e=>({id:e.id,playerId:e.playerId,displayName:e.name+(e.slot?' · '+e.slot:'')})),matches:matches(t).map(m=>{
 const live=t.liveMatches?.[m.id],battle=t.battleHistory?.[m.id]||live?.battle||m.battle;
 const held=m.status==='complete'&&live?.stadiumId&&battle&&battle.syncState!=='verified'&&!battle.completedAt;
 return{...m,...(live||{}),target:m.stage==='elimination'?(t.finalTargetScore||4):(t.targetScore||4),battle,status:held?live.status||'in_progress':['complete','bye'].includes(m.status)?'complete':live?.status||m.status,...(held?{resultReviewPending:true,scoreA:null,scoreB:null,winner:null}:{})};
 })};}
async function save(tx,t,actor,command,before){t.revision=(t.revision||0)+1;await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(t),t.id]);await tx.query('INSERT INTO glory_audit(event_id,actor_id,command,before_state) VALUES($1,$2,$3,$4)',[t.id,actor.id,JSON.stringify(command),JSON.stringify(before)]);}
function applyRemote(t,remote){const history=new Map((t.remote?.matches||[]).map(m=>[m.id,m]));for(const m of remote.matches){const old=history.get(m.id);if(m.groupId==null&&old?.stage==='swiss'&&old.a===m.a&&old.b===m.b&&old.round===m.round)m.stage='swiss';}const prior=new Map(t.entries.map(e=>[e.id,e]));const previous=t.remote?.standings;if(remote.standings?.available===false&&t.remote?.slug===remote.slug&&previous?.available&&previous.rows.every(row=>remote.entries.some(e=>e.id===row.participantId))){remote.standings={...previous,stale:true,error:remote.standings.error};}t.remote=remote;t.title=remote.title;t.format=remote.format;t.entries=remote.entries.map(e=>({id:e.id,name:e.displayName,playerId:(prior.get(e.id)||prior.get(e.externalId))?.playerId||null,slot:'',checkedIn:true,group:e.groupId==null?'':String(e.groupId),withdrawn:false}));t.status=['complete'].includes(remote.state)?'ended':['pending','checking_in','checked_in'].includes(remote.state)?'draft':'live';t.stage=remote.state==='group_stages_underway'?'swiss':remote.format==='swiss'?'swiss':'elimination';t.rounds=[...new Set(remote.matches.map(m=>m.stage+':'+m.round))].map(key=>{const [stage,num]=key.split(':');return{stage,number:Number(num),matches:remote.matches.filter(m=>m.stage===stage&&m.round===Number(num))};});t.sourceSlug=remote.slug;return t;}
async function saveLocalBattle(tx,t,actor,op){
 t.revision=(t.revision||0)+1;
 const change=await tx.query(`WITH audited AS (
   INSERT INTO glory_audit(event_id,actor_id,command,before_state)
   SELECT id,$2,$3,state FROM glory_events WHERE id=$1 RETURNING event_id
 )
 UPDATE glory_events e SET state=$4 FROM audited WHERE e.id=audited.event_id RETURNING e.id`,
 [t.id,actor.id,JSON.stringify(op),JSON.stringify(t)]);
 if(change.rows.length!==1)fail('EVENT_NOT_FOUND');
}
async function gloryTournamentCommand(tx,id,actor,op,config,context){
 const before=context?.before??await gloryState(tx,id);if(!before)fail('SOURCE_NOT_CONFIGURED');if(!tournamentControlReady(before))fail('TOURNAMENT_NOT_LIVE');
 
 
 const syncBusy=context?.syncBusy??(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length;
 if(syncBusy)fail('CHALLONGE_SYNC_BUSY');
 const t=structuredClone(before);t.liveMatches||={};const m=matches(t).find(m=>m.id===op.matchId),admin=['admin','owner','head_judge'].includes(actor.role);
 if(!m?.a||!m.b||m.status!=='pending')fail('MATCH_UNAVAILABLE');
 if(m.stage==='swiss'&&Number(m.round)>t.swissRounds)fail('CHALLONGE_SWISS_EXTRA_ROUND');
 if(t.apiGroups?.mode==='challonge-api-groups'&&m.stage!==(t.apiGroups.status==='final_live'||t.format==='elimination'?'elimination':'swiss'))fail('MATCH_UNAVAILABLE');
 const current=t.liveMatches[m.id],stadium=config.stadiums.find(s=>s.id===(op.stadiumId||current?.stadiumId)),identitySource=context?.source??applyPlayerBindings(snapshot(t),await loadPlayerBindings(tx,id));
 if(op.type==='assign'){
  if(!admin&&actor.role!=='mc')fail('MC_REQUIRED');if(!stadium?.active||!stadium.available)fail('STADIUM_UNAVAILABLE');
  if(current?.stadiumId||Object.entries(t.liveMatches).some(([key,v])=>key!==m.id&&v.stadiumId===stadium.id&&matches(t).some(x=>x.id===key&&x.status==='pending')))fail('STADIUM_BUSY');
  const identities=[m.a,m.b].map(id=>identitySource.entries.find(e=>e.id===id)?.playerId).filter(Boolean);
  if(identities.length===2&&identities[0]===identities[1])fail('SELF_SLOT_RULING_REQUIRED');
  if(matches(t).some(x=>x.id!==m.id&&x.status==='pending'&&t.liveMatches[x.id]?.stadiumId&&[x.a,x.b].some(id=>identities.includes(identitySource.entries.find(e=>e.id===id)?.playerId))))fail('PLAYER_BUSY');
  t.liveMatches[m.id]={stadiumId:stadium.id,status:'assigned',callSequence:0};
 }else if(['open_match','arrival','call_player','finish','void_finish','swap_sides','administrative_result','void_administrative_result','complete_match'].includes(op.type)){
  const projected=identitySource,view=projected.matches.find(x=>x.id===m.id),target=view.target;
  const own=op.type==='open_match'?resolveOpenStadium(projected,config,actor,view,op.stadiumId):requireBattleJudge(config,actor,current?.stadiumId);
  const live=current?{...current,battle:current.battle||t.battleHistory?.[m.id]}:undefined;
  const result=applyBattleCommand(m,live,op,{actorId:actor.id,stadiumId:own.id,target,canAdjudicate:admin});
  if(op.type==='complete_match')fail('CHALLONGE_SYNC_REQUIRED');
  t.liveMatches[m.id]=result.live;t.battleHistory||={};t.battleHistory[m.id]=structuredClone(result.live.battle);
 }else{
  if(!current?.stadiumId)fail('ASSIGN_REQUIRED');const own=config.stadiums.find(s=>s.id===current.stadiumId);if(!own?.active||!own.available)fail('STADIUM_UNAVAILABLE');
  if(actor.role==='judge'&&![own?.assignedJudge,own?.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
  if(op.type==='call'){
   if(!admin&&!['mc','judge'].includes(actor.role))fail('STAFF_REQUIRED');if(!['assigned','called'].includes(current.status))fail('MATCH_NOT_WAITING');if(current.lastCalledAt&&Date.now()-Date.parse(current.lastCalledAt)<15000)fail('RECALL_COOLDOWN');Object.assign(current,{status:'called',callSequence:(current.callSequence||0)+1,lastCalledAt:new Date().toISOString()});
  }else if(op.type==='start'){
   if(current.battle||t.battleHistory?.[m.id])fail('INDIVIDUAL_ARRIVALS_REQUIRED');
   if(!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');if(current.status!=='called'||op.arrivalConfirmed!==true)fail('ARRIVAL_CONFIRMATION_REQUIRED');current.status='in_progress';
  }else if(op.type==='confirm_result'){if(current.battle||t.battleHistory?.[m.id])fail('DERIVED_BATTLE_SCORE_REQUIRED');fail('CHALLONGE_SYNC_REQUIRED');}
  else if(op.type==='transfer'){
   if(!admin||op.confirmed!==true||typeof op.reason!=='string'||!op.reason.trim())fail('AUTHORIZED_TRANSFER_REQUIRED');if(!stadium?.active||!stadium.available||stadium.id===current.stadiumId||Object.entries(t.liveMatches).some(([key,v])=>key!==m.id&&v.stadiumId===stadium.id&&matches(t).some(x=>x.id===key&&x.status==='pending')))fail('TRANSFER_TARGET_UNAVAILABLE');current.stadiumId=stadium.id;
  }else fail('INVALID_SOURCE_COMMAND');
 }
 await saveLocalBattle(tx,t,actor,op);const source=snapshot(t);return{source,match:source.matches.find(x=>x.id===m.id)};
}
function gloryService(repo,{sync=null}={}){return async(action,id,actor,input)=>{
 if(['directory','directory_update','claim'].includes(action))return judgeDirectory(repo)(action,id,actor,input);
 if(!actor?.id||!['owner','admin'].includes(actor.role)||actor.aal!=='aal2')fail('STAFF_MFA_REQUIRED');
 if(['sync','remote','configure','connection','native_auth','restore'].includes(action)){
  if(!sync)fail('CHALLONGE_NOT_CONFIGURED');
  if(id&&action!=='connection'){
   const chat=await repo.transaction(async tx=>(await tx.query("SELECT 1 FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1 AND (r.config->>'chatOnly'='true' OR e.state->>'engine'='queuex-chat' OR e.state->>'stage'='queuex' OR e.state->'queuex' IS NOT NULL)",[id])).rows.length);
   if(chat)fail('QUEUEX_COMMAND_NOT_ALLOWED');
  }
  return sync(action,id,actor,input);}
 return repo.transaction(async tx=>{
  
  if(action==='list')return{events:(await tx.query("SELECT id,state FROM glory_events WHERE state->>'engine' IS DISTINCT FROM 'queuex-chat' ORDER BY id")).rows.map(x=>({id:x.id,title:x.state.title,status:x.state.status,entries:x.state.entries.length}))};
  if(!/^[0-9a-f-]{36}$/i.test(id||''))fail('INVALID_EVENT_ID');
  if(action==='read'){
   const r=(await tx.query('SELECT e.state,r.revision FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1',[id])).rows[0];
   const before=r?.state;if(!before||isQueueX(before))fail('EVENT_NOT_FOUND');return{manualTies:before.tieBreaks&&before.status!=='draft'?tieCases(before):[],matchBattles:Object.fromEntries(snapshot(before).matches.filter(m=>m.battle).map(m=>[m.id,publicBattle({battle:m.battle,status:m.status},{target:m.target||4,match:m})])),state:before,revision:String(r.revision),standings:before.remote?.entries.map(e=>({id:e.id,rank:e.rank,group:e.groupId,...e.statistics}))||[],results:before.remote?.entries.filter(e=>e.rank).map(e=>({id:e.id,rank:e.rank}))||[],groups:[...new Set(before.entries.map(e=>e.group).filter(Boolean))]};}
  const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],before=await gloryState(tx,id);
  if(isQueueX(before)||r?.config?.chatOnly)fail('QUEUEX_COMMAND_NOT_ALLOWED');
  if(actor.preview===true&&r&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');
  if(action!=='command')fail('INVALID_ACTION');if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');const c=input.command,hash=createHash('sha256').update(JSON.stringify(c)).digest('hex');
  const old=(await tx.query('SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.requestId])).rows[0];if(old){if(old.fingerprint!==hash)fail('REQUEST_ID_REUSED');return old.result;}
  if(c?.type==='create'){
   if(before)fail('EVENT_ALREADY_EXISTS');const settings=draftSettings(c.config);if(!Number.isInteger(c.stadiumQuantity)||c.stadiumQuantity<1||c.stadiumQuantity>256)fail('INVALID_STADIUM_QUANTITY');
   const t={...settings,id,status:'draft',stage:'registration',entries:[],rounds:[],warnings:[],seedOrder:[],placementRounds:[],liveMatches:{},engine:'challonge-v2.1'};const cfg=newTournamentRoom(c.stadiumQuantity);cfg.judges=[];cfg.previewOnly=actor.preview===true;
   await tx.query('INSERT INTO glory_events VALUES($1,$2)',[id,JSON.stringify(t)]);await tx.query('INSERT INTO br_rooms(id,config) VALUES($1,$2)',[id,JSON.stringify(cfg)]);
  }else if(c?.type==='manual_tie'){
   if(!before||!r?.config?.enabled)fail('EVENT_NOT_FOUND');
   if(actor.preview||actor.emailVerified!==true)fail('REAL_GG_STAFF_MFA_REQUIRED');
   if(String(r.revision)!==String(input.expected))fail('REVISION_CONFLICT');
   if(before.status!=='live'||before.apiGroups?.status!=='live'||!before.tieBreaks||before.apiGroups.finalSource||before.apiGroups.dirty)fail('API_MANUAL_TIE_NOT_ENABLED');
   if(before.apiGroups.pendingSources?.length||(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');
   const t=structuredClone(before);
   for(const source of t.apiGroups.sources)assertSourceSettings(source,t);
   recordTieOrder(t,c,actor.id);
   updateProjection(t);
   await save(tx,t,actor,{type:c.type,key:c.key,order:c.order},before);
   await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  }else{
   if(!before)fail('EVENT_NOT_FOUND');if(String(r.revision)!==String(input.expected))fail('REVISION_CONFLICT');if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');if(before.sourceSlug&&c.type!=='organizer_plan')fail('CHALLONGE_IS_AUTHORITATIVE');if(before.status!=='draft')fail('DRAFT_REQUIRED');let t=structuredClone(before);
   if(c.type==='organizer_plan'){
    if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');
    editOrganizerPlan(t,c.command);
   }
   else if(c.type==='edit'){const settings=draftSettings(c.config);if(t.entries.some(e=>e.group&&!groupLabels(settings.groupCount).includes(e.group)))fail('GROUP_STILL_HAS_ENTRIES');t={...t,...settings};if(t.format==='elimination')delete t.tieBreaks;}
   else if(c.type==='add'){
    if(!Array.isArray(c.entries)||!c.entries.length||t.entries.length+c.entries.length>4096)fail('INVALID_ROSTER');
    for(const e of c.entries){if(!/^[a-f0-9-]{36}$/i.test(e.id)||t.entries.some(x=>x.id===e.id)||typeof e.name!=='string'||!e.name.trim()||e.name.length>80||String(e.playerId||'').length>100||String(e.slot||'').length>40||e.group&& !/^(?:[A-Z]|G\d+)$/.test(e.group))fail('INVALID_ENTRY');t.entries.push({id:e.id,name:e.name.trim(),playerId:e.playerId||null,slot:e.slot||'',group:e.group||'',checkedIn:false,withdrawn:false});}
   }else if(c.type==='group')planGroup(t,c);else if(c.type==='group_batch')planGroups(t,c);else if(c.type==='group_position')moveGroupPosition(t,c);else if(c.type==='checkin_all'){for(const e of t.entries)e.checkedIn=true;}
   else if(c.type==='checkin'){const e=t.entries.find(e=>e.id===c.id);if(!e)fail('ENTRY_NOT_FOUND');e.checkedIn=c.value===true;}
   else if(c.type==='seeds'){if(!Array.isArray(c.ids)||new Set(c.ids).size!==t.entries.length||c.ids.length!==t.entries.length||c.ids.some(id=>!t.entries.some(e=>e.id===id)))fail('INVALID_SEED');t.seedOrder=c.ids;}
   else fail('USE_CHALLONGE_CONTROL');
   if(t.apiGroups?.mode==='challonge-api-groups'){t.apiGroups.dirty=true;delete t.apiGroups.previewFingerprint;}
   await save(tx,t,actor,c,before);await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  }
  const result={ok:true,id};await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(result)]);return result;
 });
};}
return {gloryDDL,gloryState,matches,tournamentControlReady,snapshot,save,applyRemote,gloryTournamentCommand,gloryService};
})();
const __ggModule16=(()=>{
const {planCallPush,prepareCallPush,pushDeliveryKey}=__ggModule17;const {gloryState,snapshot}=__ggModule18;const {loadPlayerBindings}=__ggModule29;
const fail=code=>{throw Error(code);},hash=value=>createHash('sha256').update(value).digest('hex');
const bindings=rows=>rows.map(r=>({entryId:r.entry_id,accountId:r.account_id}));
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function validateSubscription(subscription){
 if(!subscription||typeof subscription.endpoint!=='string'||subscription.endpoint.length>2048)fail('INVALID_PUSH_SUBSCRIPTION');
 let u;try{u=new URL(subscription.endpoint);}catch{fail('INVALID_PUSH_SUBSCRIPTION');}
 const host=u.hostname.toLowerCase();
 const safe=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com')||host.endsWith('.notify.live.net');
 if(u.protocol!=='https:'||!safe||u.username||u.password||u.hash||(u.port&&u.port!=='443'))fail('INVALID_PUSH_ENDPOINT');
 const {p256dh,auth}=subscription.keys||{};
 if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[-_A-Za-z0-9]{86,88}={0,2}$/.test(p256dh)||!/^[-_A-Za-z0-9]{22,24}={0,2}$/.test(auth))fail('INVALID_PUSH_KEYS');
 const p=Buffer.from(p256dh,'base64url'),a=Buffer.from(auth,'base64url');if(p.length!==65||p[0]!==4||a.length!==16)fail('INVALID_PUSH_KEYS');
 return {endpoint:u.href,keys:{p256dh,auth}};
}
async function queueCallPush(tx,roomId,source,match,stadium,operation,knownBindings){
 if(match?.status!=='called'||!stadium)return;
 const intents=planCallPush({roomId,match,stadium,operation,bindings:bindings(knownBindings??await loadPlayerBindings(tx,roomId))});
 for(const intent of intents){
  await tx.query('INSERT INTO br_push_events(id,room_id,intent,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[intent.id,roomId,JSON.stringify(intent),intent.expiresAt]);
  const devices=(await tx.query('SELECT d.endpoint_hash,d.device_id FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND s.account_id=$1 AND s.room_id=$2 AND d.active AND s.enabled',[intent.accountId,roomId])).rows;
  for(const device of devices)await tx.query('INSERT INTO br_push_deliveries(id,event_id,endpoint_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[pushDeliveryKey(intent,String(device.device_id)),intent.id,device.endpoint_hash]);
 }
}
function pushRuntime(repo,{publicKey='',privateKey='',subject='',send=null}={}){
 const enabled=!!(publicKey&&privateKey&&subject&&send);
 async function action(name,roomId,actor,input={}){
  if(!actor?.id||actor.preview||!actor.emailVerified)fail('AUTH_REQUIRED');
  if(name==='push_unsubscribe'){
   if(!uuid(input.deviceId))fail('INVALID_PUSH_DEVICE');
   await repo.transaction(async tx=>{
    if(input.allRooms===true)await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE account_id=$1 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$1 AND device_id=$2)',[actor.id,input.deviceId]);
    else await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE room_id=$1 AND account_id=$2 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$2 AND device_id=$3)',[roomId,actor.id,input.deviceId]);
   });return {ok:true,subscribed:false};
  }
  return repo.transaction(async tx=>{
   const state=await gloryState(tx,roomId);if(!state)fail('EVENT_NOT_FOUND');
   const current=await loadPlayerBindings(tx,roomId),known=new Set(state.entries.map(e=>e.id));
   const mine=current.filter(b=>b.account_id===actor.id&&actor.playerIds?.includes(b.player_id)&&known.has(b.entry_id)).map(b=>b.entry_id);
   const subscribed=uuid(input.deviceId)&&(await tx.query('SELECT 1 FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND d.device_id=$2 AND d.active AND s.room_id=$3 AND s.account_id=$1 AND s.enabled LIMIT 1',[actor.id,input.deviceId,roomId])).rows.length>0;
   if(name==='push_config')return {enabled:enabled&&mine.length>0,publicKey:enabled?publicKey:null,subscribed:!!subscribed,...(!enabled?{reason:'SERVER_PUSH_NOT_CONFIGURED'}:!mine.length?{reason:'PLAYER_BINDING_REQUIRED'}:{})};
   if(name!=='push_subscribe')fail('INVALID_PUSH_ACTION');if(!enabled)fail('SERVER_PUSH_NOT_CONFIGURED');if(!mine.length)fail('PLAYER_BINDING_REQUIRED');
   if(!uuid(input.deviceId))fail('INVALID_PUSH_DEVICE');const s=validateSubscription(input.subscription),endpointHash=hash(s.endpoint);
   
   
   const old=(await tx.query('SELECT account_id FROM br_push_devices WHERE endpoint_hash=$1 FOR UPDATE',[endpointHash])).rows[0];
   if(old&&old.account_id!==actor.id)await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE endpoint_hash=$1',[endpointHash]);
   await tx.query('INSERT INTO br_push_devices(endpoint_hash,device_id,account_id,endpoint,p256dh,auth) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint_hash) DO UPDATE SET device_id=excluded.device_id,account_id=excluded.account_id,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,active=true,updated_at=now()',[endpointHash,input.deviceId,actor.id,s.endpoint,s.keys.p256dh,s.keys.auth]);
   await tx.query('INSERT INTO br_push_room_subscriptions(room_id,endpoint_hash,account_id) VALUES($1,$2,$3) ON CONFLICT(room_id,endpoint_hash) DO UPDATE SET account_id=excluded.account_id,enabled=true',[roomId,endpointHash,actor.id]);
   return {ok:true,subscribed:true};
  });
 }
 async function flush(limit=8){
  if(!enabled)return {configured:false,attempted:0};let attempted=0;
  for(let i=0;i<limit;i++){
   const job=await repo.transaction(async tx=>{
    await tx.query("UPDATE br_push_deliveries d SET state='expired' FROM br_push_events e WHERE d.event_id=e.id AND e.expires_at<=now() AND d.state IN ('pending','sending')");
    const row=(await tx.query("SELECT d.id,d.endpoint_hash,e.intent,p.endpoint,p.p256dh,p.auth,p.account_id,p.active,s.enabled FROM br_push_deliveries d JOIN br_push_events e ON e.id=d.event_id JOIN br_push_devices p ON p.endpoint_hash=d.endpoint_hash LEFT JOIN br_push_room_subscriptions s ON s.endpoint_hash=p.endpoint_hash AND s.room_id=e.room_id AND s.account_id=p.account_id WHERE d.state IN ('pending','sending') AND d.next_attempt_at<=now() AND (d.lease_until IS NULL OR d.lease_until<now()) AND e.expires_at>now() ORDER BY e.created_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED")).rows[0];
    if(!row)return null;
    const t=await gloryState(tx,row.intent.roomId),config=(await tx.query('SELECT config FROM br_rooms WHERE id=$1',[row.intent.roomId])).rows[0]?.config,source=t?snapshot(t):null,match=source?.matches.find(m=>m.id===row.intent.matchId),stadium=config?.stadiums.find(s=>s.id===row.intent.stadiumId);
    const message=row.active&&row.enabled&&row.account_id===row.intent.accountId?prepareCallPush(row.intent,{roomId:row.intent.roomId,match,stadium,bindings:bindings(await loadPlayerBindings(tx,row.intent.roomId))}):null;
    if(!message){await tx.query("UPDATE br_push_deliveries SET state='cancelled' WHERE id=$1",[row.id]);return {cancelled:true};}
    await tx.query("UPDATE br_push_deliveries SET state='sending',attempts=attempts+1,lease_until=now()+interval '20 seconds' WHERE id=$1",[row.id]);return {...row,message};
   });
   if(!job)break;if(job.cancelled)continue;attempted++;
   let status=0;try{const result=await send({endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth}},JSON.stringify(job.message.payload),{TTL:job.message.ttlSeconds,topic:job.message.topic,timeout:8000,vapidDetails:{subject,publicKey,privateKey}});status=result?.statusCode||201;}catch(error){status=Number(error?.statusCode)||0;}
   await repo.transaction(async tx=>{
    if([404,410].includes(status)){await tx.query('UPDATE br_push_devices SET active=false WHERE endpoint_hash=$1',[job.endpoint_hash]);await tx.query("UPDATE br_push_deliveries SET state='expired',provider_status=$1,lease_until=NULL WHERE id=$2",[status,job.id]);}
    else if(status>=200&&status<300)await tx.query("UPDATE br_push_deliveries SET state='accepted',provider_status=$1,accepted_at=now(),lease_until=NULL WHERE id=$2",[status,job.id]);
    else if(status===0||status===429||status>=500)await tx.query("UPDATE br_push_deliveries SET state='pending',provider_status=$1,next_attempt_at=now()+interval '10 seconds',lease_until=NULL WHERE id=$2",[status,job.id]);
    else await tx.query("UPDATE br_push_deliveries SET state='rejected',provider_status=$1,lease_until=NULL WHERE id=$2",[status,job.id]);
   });
  }return {configured:true,attempted};
 }
 return {action,flush,enabled};
}
return {validateSubscription,queueCallPush,pushRuntime};
})();
const __ggModule30=(()=>{

const fail=code=>{throw Error(code);};
const OFFICIAL_EMOTES=Object.freeze([{id:'gg-fire',name:'On Fire',shortcode:':ggfire:',category:'GG',glyph:'🔥',obsSafe:true},{id:'gg-rip',name:'Let It Rip',shortcode:':letrip:',category:'Battle',glyph:'⚔️',obsSafe:true},{id:'gg-wow',name:'Walao',shortcode:':walao:',category:'GG',glyph:'😲',obsSafe:true}]);
function safeText(value){if(typeof value!=='string')fail('TEXT_REQUIRED');const text=value.normalize('NFC').trim(),scan=text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'');if(!text||[...text].length>500)fail('MESSAGE_1_TO_500');if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))fail('INVALID_CONTROL_CHARACTER');
 
 if(/(?:https?:|www\.|[a-z0-9-]+\s*(?:\.|\[dot\])\s*(?:com|net|org|my|io|gg|xyz)\b|(?:mailto|javascript|data):)/i.test(scan))fail('EXTERNAL_LINK_BLOCKED');
 if(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(scan)||/(?:\+?60|0)\d[\d -]{7,12}\d/.test(scan))fail('PRIVATE_CONTACT_BLOCKED');
 if(/\b(?:fuck|nigger|porn|casino)\b/i.test(scan))fail('MODERATION_REVIEW_REQUIRED');return text;
}
function chatBlock(actor,member,now=Date.now(),archived=false){
 if(!actor?.id)return 'AUTH_REQUIRED';
 if(actor.emailVerified!==true)return 'VERIFIED_ACCOUNT_REQUIRED';
 if(!member)return 'MEMBER_NOT_FOUND';
 if(member.bannedUntil==='permanent'||Date.parse(member.bannedUntil)>now)return 'USER_BANNED';
 if(member.mutedUntil==='permanent'||Date.parse(member.mutedUntil)>now)return 'USER_MUTED';
 if(archived)return 'ROOM_ARCHIVED';
 return null;
}
function requireChat(actor,member,now,archived=false){
 const reason=chatBlock(actor,member,now,archived);
 if(reason)fail(reason);
}
function validateMessage(input,emotes=OFFICIAL_EMOTES){
 if(input.kind==='emote'){const e=emotes.find(e=>e.id===input.emoteId&&e.disabled!==true);if(!e)fail('EMOTE_UNAVAILABLE');return{kind:'emote',emoteId:e.id,text:''};}
 if(input.kind!=='text')fail('INVALID_MESSAGE_KIND');return{kind:'text',text:safeText(input.text),emoteId:null};
}
function publicMessage(row){return{id:String(row.id),kind:row.kind,text:row.deleted?'[Message removed]':row.text,emoteId:row.deleted?null:row.emoteId,
  displayName:row.displayName,badges:row.badges||[],createdAt:row.createdAt,replyTo:row.replyTo||null,deleted:!!row.deleted,systemKey:row.systemKey||null};}
return {OFFICIAL_EMOTES,safeText,chatBlock,requireChat,validateMessage,publicMessage};
})();
const __ggModule31=(()=>{
const {gloryState,snapshot,gloryTournamentCommand}=__ggModule18;const {applyPlayerBindings,loadPlayerBindings}=__ggModule29;
async function readRawSource(tx,id){const t=await gloryState(tx,id);if(!t)throw Error('EVENT_NOT_FOUND');return snapshot(t);}
async function readSource(tx,id){return applyPlayerBindings(await readRawSource(tx,id),await loadPlayerBindings(tx,id));}
async function readCommandChecks(tx,id,actorId,requestId){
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
async function readCommandSource(tx,id,checks){
 const before=await gloryState(tx,id);if(!before)throw Error('EVENT_NOT_FOUND');
 const bindings=checks?.bindings??await loadPlayerBindings(tx,id),raw=snapshot(before);
 return {before,bindings,syncBusy:checks?.sync_busy,source:bindings.length?applyPlayerBindings(raw,bindings):raw};
}
async function tournamentCommand(tx,id,actor,command,config,context){
 return gloryTournamentCommand(tx,id,actor,command,config,context);
}
return {readRawSource,readSource,readCommandChecks,readCommandSource,tournamentCommand};
})();
const __ggModule15=(()=>{
const {stadiumDestination,stadiumTitle}=__ggModule8;const {judgeStaff}=__ggModule13;const {queueCallPush}=__ggModule16;const {hydrateJudges}=__ggModule21;const {checkAccess,isQueueX,publicQueueX}=__ggModule6;const {gloryState}=__ggModule18;const {configureStadiums,projectStadiums,personalCall}=__ggModule9;const {OFFICIAL_EMOTES,chatBlock,requireChat,validateMessage,publicMessage}=__ggModule30;const {readSource,readRawSource,readCommandChecks,readCommandSource,tournamentCommand}=__ggModule31;const {observeVerifiedPlayers,loadPlayerBindings,applyPlayerBindings,personalEntryIds,listPlayerBindings,bindPlayerEntries,canManagePlayerBindings}=__ggModule29;const {applyBattleCommand,battleScores,publicBattle,hasAdministrativeResult,physicalSides}=__ggModule27;const {resolveOpenStadium,openStadiumIndex,requireBattleJudge}=__ggModule28;
const fail=code=>{throw Error(code);};
function staff(actor,roles=['owner','admin','mc']){if(!actor?.id)fail('AUTH_REQUIRED');if(!judgeStaff(actor)||!roles.includes(actor.role))fail('STAFF_MFA_REQUIRED');}
const cleanId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
function roomActor(actor,config){
 if(!actor)return null;
 if(['owner','admin','mc'].includes(actor.role))return actor;
 const judge=config.judges.find(j=>j.id===actor.id&&j.active&&!j.pending);return {...actor,judgeLoginVerified:actor.judgeLoginVerified===true&&judge?.ggEmailLogin===true&&!judge.headJudge,role:actor.emailVerified&&judge?(judge.headJudge?'head_judge':'judge'):'player'};
}
function sourcePermission(actor,operation){
 if(!operation||!['assign','call','start','transfer','confirm_result','open_match','arrival','call_player','finish','void_finish','swap_sides','administrative_result','void_administrative_result','complete_match'].includes(operation.type))fail('INVALID_SOURCE_COMMAND');
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(operation.type==='assign'&&!admin&&actor.role!=='mc')fail('MC_REQUIRED');
 if(operation.type==='transfer'&&!admin)fail('AUTHORIZED_TRANSFER_REQUIRED');
 if(['administrative_result','void_administrative_result'].includes(operation.type)&&!admin)fail('HEAD_JUDGE_REQUIRED');
 if(['start','confirm_result','open_match','arrival','call_player','finish','void_finish','swap_sides','complete_match'].includes(operation.type)&&!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');
}
const fastOperations=new Set(['open_match','arrival','call_player','finish','void_finish','swap_sides']);
function scoringContext(source,config,actor){
 const entries=new Map(source.entries.map(e=>[e.id,[e.id,e.playerId,e.displayName]]));
 const assignments=config.stadiums.map(s=>[s.id,s.number,s.label,s.active,s.available,s.assignedJudge,s.backupJudge]);
 const prefix=[source.id,source.status,source.phase,source.controlReady,source.rounds,actor.id,actor.role,
  config.enabled,config.archived,config.previewOnly,assignments];
 return match=>{
  const value=[prefix,entries.get(match.a),entries.get(match.b),match];
  const canonical=JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)
   ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
  return createHash('sha256').update(canonical).digest('hex');
 };
}
function validateScoreWrite(input,r,source,match,actor){
 const op=input.command.operation;
 if(!Object.hasOwn(input,'scoreVersion')||!fastOperations.has(op.type)){
  if(input.expected!==String(r.revision))fail('REVISION_CONFLICT');
  return;
 }
 if(input.fastScore!==true||typeof input.expected!=='string'||!/^(0|[1-9]\d{0,29})$/.test(input.expected)||
    BigInt(input.expected)>BigInt(r.revision)||typeof input.scoreVersion!=='string'||
    !/^[a-f0-9]{64}$/.test(input.scoreVersion)||!match||!source.id||!match.a||!match.b||
    (op.type==='open_match'?!!match.battle:!match.battle||!match.stadiumId)||
    scoringContext(source,r.config,actor)(match)!==input.scoreVersion)fail('REVISION_CONFLICT');
 
 
 if(op.type==='open_match')resolveOpenStadium(source,r.config,actor,match,op.stadiumId);
 else requireBattleJudge(r.config,actor,match.stadiumId);
}
function matchProjection(r,source,actor,ready){
  const names=new Map(source.entries.map(e=>[e.id,e.displayName]));
  const scoringStaff=judgeStaff(actor)&&['owner','admin','head_judge','judge'].includes(actor.role);
  const playIndex=scoringStaff?openStadiumIndex(source):null;
  const versionFor=scoringStaff&&ready?scoringContext(source,r.config,actor):null;
  const privileged=scoringStaff&&['owner','admin','head_judge'].includes(actor.role);
  const assigned=r.config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor?.id)),own=assigned.filter(s=>s.active&&s.available);
  const playStadium=own.length===1?{id:own[0].id,number:own[0].number,label:own[0].label||null}:null;
  const playBlockedReason=!ready?'TOURNAMENT_NOT_LIVE':!scoringStaff?'JUDGE_NOT_ASSIGNED':!privileged&&!own.length?(assigned.length?'STADIUM_UNAVAILABLE':'JUDGE_NOT_ASSIGNED'):!privileged&&own.length!==1?'STADIUM_SELECTION_REQUIRED':privileged&&!playStadium?'STADIUM_SELECTION_REQUIRED':null;
  function playAccess(match){
   if(!scoringStaff)return {canPlay:false,playBlockedReason:'JUDGE_NOT_ASSIGNED'};
   if(!ready)return {canPlay:false,playBlockedReason:'TOURNAMENT_NOT_LIVE'};
   if(!match.a||!match.b||['complete','cancelled','bye'].includes(match.status))return {canPlay:false,playBlockedReason:'MATCH_UNAVAILABLE'};
   const choices=actor.role==='judge'?[undefined]:match.stadiumId?[match.stadiumId]:r.config.stadiums.filter(s=>s.active&&s.available).map(s=>s.id);
   let error='STADIUM_UNAVAILABLE';
   for(const stadiumId of choices){try{resolveOpenStadium(source,r.config,actor,match,stadiumId,playIndex);return {canPlay:true,playBlockedReason:null};}catch(reason){error=/^[A-Z_]+$/.test(reason.message||'')?reason.message:'MATCH_UNAVAILABLE';}}
   return {canPlay:false,playBlockedReason:error};
  }
  const matchGroup=match=>match.stage==='elimination'?'final':match.groupId==null?'A':String(match.groupId);
  const projectMatch=(match,details=false)=>{
   const ledger=match.battle,battle=ledger?publicBattle({battle:ledger,status:match.status},{target:match.target||4,match}):null;
   if(battle&&ready&&scoringStaff&&!battle.completed&&!battle.targetReached&&!battle.administrativeResult&&!ledger.completionRequested&&!['pending','syncing','verified','needs_review'].includes(battle.syncState)&&['called','in_progress'].includes(match.status)){
    try{requireBattleJudge(r.config,actor,match.stadiumId);battle.canSwapSides=true;}catch{} 
   }
   if(battle){battle.historyAvailable=true;if(!details)battle.events=[];if(!ready&&!battle.completed){battle.canComplete=false;if(battle.targetReached)battle.syncState='needs_review';}if(match.status==='complete'&&(battle.scoreA!==match.scoreA||battle.scoreB!==match.scoreB))battle.syncState='mismatch';}
   const access=scoringStaff?playAccess(match):{};
   const version=details&&access.canPlay&&versionFor&&!battle?.completed?{scoreVersion:versionFor(match)}:{};
   return{id:match.id,a:match.a,b:match.b,playerAId:match.a,playerBId:match.b,sides:battle?.sides||physicalSides(match),playerA:names.get(match.a)||'TBC',playerB:match.b?names.get(match.b)||'TBC':'BYE',groupId:matchGroup(match),round:match.round||1,stage:match.stage||'swiss',status:match.status,stadiumId:match.stadiumId||null,scoreA:match.status==='complete'?match.scoreA??battle?.scoreA??null:battle?.scoreA??match.scoreA??null,scoreB:match.status==='complete'?match.scoreB??battle?.scoreB??null:battle?.scoreB??match.scoreB??null,target:match.target||4,battle,...access,...version};
  };
  return {scoringStaff,privileged,playStadium,playBlockedReason,matchGroup,projectMatch};
}
function roomService(repo,{allowAuthenticatedPreview=false,synchronizer=null}={}){
 async function room(tx,id,write=true){const {rows}=await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1'+(write?' FOR UPDATE':''),[id]);if(!rows[0]?.config.enabled)fail('ROOM_DISABLED');return rows[0];}
 async function member(tx,id,actor){if(!actor?.id)return null;return(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2',[id,actor.id])).rows[0]?.profile||null;}
 async function system(tx,id,key,text){const old=await tx.query('SELECT message_id FROM br_system_events WHERE room_id=$1 AND event_id=$2',[id,key]);if(old.rows.length)return;
  const record={kind:'system',text,displayName:'GG SYSTEM',badges:['SYSTEM'],createdAt:new Date().toISOString(),systemKey:key,obsApproved:true};
  const r=await tx.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[id,JSON.stringify(record)]);await tx.query('INSERT INTO br_system_events VALUES($1,$2,$3)',[id,key,r.rows[0].id]);}
 async function flushOutbox(id){return repo.transaction(async tx=>{const pending=(await tx.query('SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered LIMIT 100 FOR UPDATE SKIP LOCKED',[id])).rows;for(const e of pending){await system(tx,id,e.event_id,e.text);await tx.query('UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2',[id,e.event_id]);}});}
 async function control(id,actor,input){
  if(!cleanId(id))fail('INVALID_ROOM');if(!actor?.id)fail('AUTH_REQUIRED');if(actor.preview!==true&&!allowAuthenticatedPreview)fail('SOURCE_MUTATION_NOT_CONFIGURED');
  if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
  if(synchronizer&&['confirm_result','complete_match'].includes(input.command?.operation?.type)){const remote=await repo.transaction(tx=>gloryState(tx,id));if(isQueueX(remote))fail('QUEUEX_COMMAND_NOT_ALLOWED');if(remote?.sourceSlug||remote?.apiGroups?.mode==='challonge-api-groups'){
   const op=input.command.operation;let a=op.a,b=op.b;
   if(op.type==='complete_match'){
    if(op.confirmed!==true)fail('MATCH_COMPLETION_CONFIRM_REQUIRED');
    const match=remote.remote?.matches.find(m=>m.id===op.matchId),live=remote.liveMatches?.[op.matchId],ledger=live?.battle||remote.battleHistory?.[op.matchId];if(!match||!ledger)fail('BATTLE_NOT_OPEN');
    const target=match.stage==='elimination'?remote.finalTargetScore||4:remote.targetScore||4;
    let canAdjudicate=false;if(hasAdministrativeResult({battle:ledger})){canAdjudicate=await repo.transaction(async tx=>{const current=await room(tx,id);current.config=await hydrateJudges(tx,current.config);const resolved=roomActor(actor,current.config);if(!['owner','admin','head_judge'].includes(resolved?.role))fail('HEAD_JUDGE_REQUIRED');staff(resolved,['owner','admin','head_judge']);return true;});}
    const scores=match.status==='complete'?battleScores({battle:ledger}):applyBattleCommand(match,{...live,battle:ledger},op,{actorId:actor.id,stadiumId:live?.stadiumId,target,canAdjudicate}).scores;a=scores.a;b=scores.b;
   }
   return synchronizer('remote',id,actor,{operation:remote.apiGroups?'api_score':'score',matchId:op.matchId,a,b,completeBattle:op.type==='complete_match'||undefined,expected:input.expected,requestId:input.requestId});
  }}
  let acknowledgement=null,flushRequired=false;
  const result=await repo.transaction(async tx=>{
   const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!r?.config.enabled)fail('ROOM_DISABLED');if(r.config.chatOnly)fail('QUEUEX_COMMAND_NOT_ALLOWED');if(actor.preview===true&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');r.config=await hydrateJudges(tx,r.config);actor=roomActor(actor,r.config);staff(actor,['owner','admin','mc','judge','head_judge']);
   const command=input.command;sourcePermission(actor,command?.operation);const hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
   const checks=await readCommandChecks(tx,id,actor.id,input.requestId),receipt=checks.receipt;
   let context;
   if(actor.role==='judge'){
    context=await readCommandSource(tx,id,checks);
    const permissionSource=context.source,match=permissionSource.matches.find(m=>m.id===command.operation?.matchId),opening=command.operation?.type==='open_match';
    if(command.operation?.type==='complete_match'&&hasAdministrativeResult(match))fail('HEAD_JUDGE_REQUIRED');
    if(opening&&!match)fail('MATCH_UNAVAILABLE');
    const stadium=opening?resolveOpenStadium(permissionSource,r.config,actor,match,command.operation.stadiumId):r.config.stadiums.find(s=>s.id===match?.stadiumId);
    if(!stadium||![stadium.assignedJudge,stadium.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
   }
   if(receipt){if(receipt.fingerprint!==hash)fail('REQUEST_ID_REUSED');return receipt.result;}
   context??=await readCommandSource(tx,id,checks);
   const beforeSource=context.source,beforeMatch=beforeSource.matches.find(m=>m.id===command.operation.matchId);
   validateScoreWrite(input,r,beforeSource,beforeMatch,actor);
   const {source,match}=await tournamentCommand(tx,id,actor,command.operation,r.config,context),s=r.config.stadiums.find(s=>s.id===(match.stadiumId||beforeMatch?.stadiumId)),names=new Map(source.entries.map(e=>[e.id,e.displayName]));
   let event;const title=stadiumTitle(s),destination=stadiumDestination(s);
   if(['call','open_match'].includes(command.operation.type))event={id:`call:${match.id}:${match.callSequence}`,text:`${names.get(match.a)} & ${names.get(match.b)}, please proceed to ${destination}.`};
   if(command.operation.type==='call_player')event={id:`call-player:${match.id}:${match.callSequence}`,text:`${names.get(command.operation.side==='a'?match.a:match.b)}, please proceed to ${destination}.`};
   if(command.operation.type==='arrival'&&beforeMatch?.status!=='in_progress'&&match.status==='in_progress')event={id:`start:${match.id}:${source.revision}`,text:`${title} — ${names.get(match.a)} VS ${names.get(match.b)} · 比赛进行中`};
   if(command.operation.type==='start')event={id:`start:${match.id}:${source.revision}`,text:`${title} — ${names.get(match.a)} VS ${names.get(match.b)} · 比赛进行中`};
   if(command.operation.type==='transfer')event={id:`transfer:${match.id}:${source.revision}`,text:`${names.get(match.a)} VS ${names.get(match.b)} — moved to ${destination}.`};
   if(['confirm_result','complete_match'].includes(command.operation.type))event={id:`result:${match.id}:${match.resultRevision}`,text:`${title} — ${names.get(match.scoreA>match.scoreB?match.a:match.b)} WINS ${Math.max(match.scoreA,match.scoreB)}–${Math.min(match.scoreA,match.scoreB)} (PREVIEW).`};
   if(event)await tx.query('INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,event.id,event.text]);
   if(['call','open_match','call_player','transfer'].includes(command.operation.type))await queueCallPush(tx,id,source,match,s,command.operation,context.bindings);
   const {rows:[updated]}=await tx.query(`UPDATE br_rooms SET revision=revision+1 WHERE id=$1
    RETURNING revision,EXISTS(SELECT 1 FROM br_room_outbox WHERE room_id=$1 AND NOT delivered) AS pending`,[id]);
   if(updated?.revision==null)fail('REVISION_CONFLICT');
   const out={ok:true};
   await tx.query('INSERT INTO br_receipts VALUES($1,$2,$3,$4,$5)',[id,actor.id,input.requestId,hash,JSON.stringify(out)]);
   flushRequired=updated.pending;
   if(input.fastScore===true&&fastOperations.has(command.operation.type)&&match.battle){
    acknowledgement={r,source,match,bindings:context.bindings,revision:String(updated.revision)};
   }
   return out;
  });
  
  if(flushRequired)await flushOutbox(id).catch(()=>{});
  
  
  if(acknowledgement){
   try{
    const {r,source,match,bindings,revision}=acknowledgement;
    const view=bindings.length?applyPlayerBindings(source,bindings):source;
    const {scoringStaff,projectMatch}=matchProjection(r,view,actor,view.status==='live'&&view.controlReady!==false);
    if(scoringStaff)return {ok:true,scoreUpdate:{roomId:id,requestId:input.requestId,revision,...(input.scoreVersion?{acknowledgedVersion:input.scoreVersion}:{}),matchDetail:projectMatch(match,true)}};
   }catch{   }
  }
  return result;
 }
 async function read(id,actor,input={}){
  if(!cleanId(id))fail('INVALID_ROOM');
  
  
  for(let retry=0;;retry++){
   try{return await repo.transaction(tx=>readSnapshot(tx,id,actor,input));}
   catch(error){if(retry>=2||!['40001','40P01'].includes(error.code))throw error;}
  }
 }
 async function readSnapshot(tx,id,actor,input){
  await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
  const r=await room(tx,id,false),rawSource=await readRawSource(tx,id),bindings=await loadPlayerBindings(tx,id),source=bindings.length?applyPlayerBindings(rawSource,bindings):rawSource;
  checkAccess(r.config,actor,source);
  if(!r.config.chatOnly)r.config=await hydrateJudges(tx,r.config);
  actor=roomActor(actor,r.config);let m=await member(tx,id,actor);
  await observeVerifiedPlayers(tx,id,actor);
  if(actor?.id&&!m){
   const entries=actor.preview===true?source.entries.filter(e=>actor.playerIds?.includes(e.playerId)).map(e=>e.id):personalEntryIds(rawSource,actor,bindings);
   m={displayName:actor.displayName,synthetic:actor.preview===true,entryIds:entries};
   await tx.query('INSERT INTO br_members VALUES($1,$2,$3) ON CONFLICT(room_id,account_id) DO NOTHING',[id,actor.id,JSON.stringify(m)]);
  }else if(actor?.id&&actor.preview!==true&&m){
   const fresh=personalEntryIds(rawSource,actor,bindings);
   if(JSON.stringify(fresh)!==JSON.stringify(m.entryIds)){
    m.entryIds=fresh;
    await tx.query("UPDATE br_members SET profile=jsonb_set(profile,'{entryIds}',$1::jsonb) WHERE room_id=$2 AND account_id=$3",[JSON.stringify(fresh),id,actor.id]);
   }
  }
  const entryIds=m?.entryIds||[];
  const limit=60,before=String(input.before||'0'),after=String(input.after||'0');if(!/^\d{1,18}$/.test(before)||!/^\d{1,18}$/.test(after))fail('INVALID_CURSOR');
  const query=before!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id<$2 ORDER BY id DESC LIMIT $3':after!=='0'?'SELECT id,record FROM br_messages WHERE room_id=$1 AND id>$2 ORDER BY id ASC LIMIT $3':'SELECT id,record FROM br_messages WHERE room_id=$1 ORDER BY id DESC LIMIT $2';
  const args=before!=='0'||after!=='0'?[id,before!=='0'?before:after,limit]:[id,limit];
  let messages=(await tx.query(query,args)).rows;
  
  if(before!=='0'||after==='0')messages.reverse();
  const online=Number((await tx.query("SELECT count(*)::int AS n FROM br_presence WHERE room_id=$1 AND seen_at>now()-interval '75 seconds'",[id])).rows[0].n);
  const ready=source.status==='live'&&source.controlReady!==false&&!(await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1",[id])).rows.length;
  const {scoringStaff,privileged,playStadium,playBlockedReason,matchGroup,projectMatch}=matchProjection(r,source,actor,ready);
  const groups=[...new Set(source.matches.map(matchGroup))],selectedGroup=groups.includes(String(input.competitionGroup))?String(input.competitionGroup):source.phase?.startsWith('final')&&groups.includes('final')?'final':groups[0]||'A';
  const competitionOffset=Number(input.competitionOffset||0);if(!Number.isSafeInteger(competitionOffset)||competitionOffset<0)fail('INVALID_CURSOR');
  const groupMatches=source.matches.filter(match=>matchGroup(match)===selectedGroup);
  const block=chatBlock(actor,m,Date.now(),r.config.archived);
  const out={id,title:source.title,live:ready,archived:r.config.archived===true,phase:source.phase||source.status,round:source.round,rounds:source.rounds,online,onlineMetric:'active room identities in last 75 seconds',revision:String(r.revision),sourceRevision:source.revision,
   stadiums:projectStadiums(r.config,source,entryIds),myCalls:personalCall(r.config,source,entryIds),messages:messages.map(x=>publicMessage({id:x.id,...x.record})),emotes:OFFICIAL_EMOTES,
   viewer:actor?{displayName:actor.displayName,role:actor.role,accountId:actor.id,entryIds:[...entryIds],canChat:block===null,chatBlock:block,staff:judgeStaff(actor)&&['owner','admin','mc','judge','head_judge'].includes(actor.role)}:null};
  out.competition={groups,selectedGroup,phase:source.phase||source.status,format:source.format||'swiss',swissRounds:source.rounds,matches:groupMatches.slice(competitionOffset,competitionOffset+256).map(match=>projectMatch(match)),totalMatches:groupMatches.length,offset:competitionOffset,hasMore:competitionOffset+256<groupMatches.length};
  
  
  if(input.includeGroups===true&&competitionOffset===0&&groups.length>1&&source.matches.length<=128){
   const others=new Map(groups.filter(group=>group!==selectedGroup).map(group=>[group,[]]));
   for(const match of source.matches){
    const rows=others.get(matchGroup(match));
    if(rows)rows.push(projectMatch(match,false));
   }
   out.competition.otherGroups=Array.from(others,([group,matches])=>({group,matches}));
  }
  if(input.detailMatchId!=null){if(typeof input.detailMatchId!=='string'||input.detailMatchId.length>200)fail('INVALID_MATCH_ID');const match=source.matches.find(match=>match.id===input.detailMatchId);out.matchDetail=match?projectMatch(match,true):null;}
  out.judgeClaim=null; 
  out.removedMessageIds=(await tx.query("SELECT id FROM br_messages WHERE room_id=$1 AND record->>'deleted'='true' ORDER BY id DESC LIMIT 200",[id])).rows.map(r=>String(r.id));
  const matchOffset=Number(input.matchOffset||0),memberOffset=Number(input.memberOffset||0);if(!Number.isSafeInteger(matchOffset)||matchOffset<0||!Number.isSafeInteger(memberOffset)||memberOffset<0)fail('INVALID_CURSOR');
  if(judgeStaff(actor)&&['owner','admin','mc','judge','head_judge'].includes(actor.role)){const pending=source.matches.filter(m=>m.a&&m.b&&!['complete','cancelled','bye'].includes(m.status)&&(actor.role!=='judge'||!m.stadiumId||r.config.stadiums.some(s=>s.id===m.stadiumId&&[s.assignedJudge,s.backupJudge].includes(actor.id))));out.control={ready,playStadium:scoringStaff?playStadium:null,playBlockedReason,permissions:{canArrange:['owner','admin','mc','head_judge'].includes(actor.role),canScoreAll:['owner','admin','head_judge'].includes(actor.role),canChooseStadium:!!privileged},config:actor.role==='judge'?{...r.config,stadiums:r.config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor.id))}:r.config,matchOffset,totalPending:pending.length,matches:pending.slice(matchOffset,matchOffset+50).map(m=>({...projectMatch(m,true),a:source.entries.find(e=>e.id===m.a)?.displayName,b:source.entries.find(e=>e.id===m.b)?.displayName})),memberOffset,members:actor.role==='admin'||actor.role==='owner'?(await tx.query('SELECT account_id,profile FROM br_members WHERE room_id=$1 ORDER BY account_id LIMIT 50 OFFSET $2',[id,memberOffset])).rows:[]};}
  if(out.control){const privateBindings=await listPlayerBindings(tx,id,rawSource,actor,r.config,bindings);if(privateBindings)out.control.playerBindings=privateBindings;}
  if(source.queuex){
   out.queuex=publicQueueX(source.queuex,r.config);
   if(out.control){
    out.control.permissions={canArrange:false,canScoreAll:false,canChooseStadium:false};
    out.control.config={...out.control.config};
    delete out.control.config.queuexChanges;
   }
  }
  return out;
 }
 async function mutate(id,actor,input){if(input.command?.type==='source')return control(id,actor,input);if(!cleanId(id)||!actor?.id)fail('AUTH_REQUIRED');return repo.transaction(async tx=>{
  const r=await room(tx,id);if(actor.preview===true&&r.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');const command=input.command||{},source=await readSource(tx,id);
  checkAccess(r.config,actor,source,command);
  if(!r.config.chatOnly)r.config=await hydrateJudges(tx,r.config);
  actor=roomActor(actor,r.config);const config=r.config,m=await member(tx,id,actor),now=Date.now();
  if(!/^[0-9a-f-]{36}$/i.test(input.requestId||''))fail('INVALID_REQUEST_ID');
  const hash=createHash('sha256').update(JSON.stringify(command)).digest('hex');
  
  if(command.type==='send')requireChat(actor,m,now,config.archived);else if(command.type==='report'){if(!actor.emailVerified)fail('VERIFIED_ACCOUNT_REQUIRED');}else staff(actor,command.type==='player_binding'?['owner','admin','head_judge']:command.type==='source'?['owner','admin','mc','judge','head_judge']:['owner','admin','mc']);
  if(command.type==='player_binding'&&!canManagePlayerBindings(actor))fail('PLAYER_BINDING_STAFF_REQUIRED');
  const previous=(await tx.query('SELECT fingerprint,result FROM br_receipts WHERE room_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.requestId])).rows[0];
  if(previous){if(previous.fingerprint!==hash)fail('REQUEST_ID_REUSED');return previous.result;}
  if(command.type==='send'){
   const data=validateMessage(command),last=(await tx.query('SELECT record,created_at FROM br_messages WHERE room_id=$1 AND author_id=$2 ORDER BY id DESC LIMIT 1',[id,actor.id])).rows[0];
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
   if(command.type==='player_binding'){if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review') LIMIT 1",[id])).rows.length)fail('CHALLONGE_SYNC_BUSY');await bindPlayerEntries(tx,id,await readRawSource(tx,id),actor,config,command);}
   else if(['quantity','stadium_update','stadium_remove'].includes(command.type)){staff(actor,['owner','admin']);r.config=configureStadiums(config,command,source,config.judges);}
   else if(command.type==='judge_roster'){
    staff(actor,['owner','admin']);
    if(command.action==='bind_account'){
     if(!/^[0-9a-f-]{36}$/i.test(command.accountId||''))fail('INVALID_ACCOUNT_ID');
     const profile=await member(tx,id,{id:command.accountId});if(!profile?.displayName)fail('ACCOUNT_MUST_LOGIN_FIRST');
     if(config.judges.some(j=>j.id===command.accountId))fail('JUDGE_ALREADY_EXISTS');
     config.judges.push({id:command.accountId,displayName:profile.displayName,active:true});await tx.query('INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile',[command.accountId,JSON.stringify({displayName:profile.displayName,active:true,headJudge:false,synthetic:actor.preview===true})]);
    }else{
    if(command.action==='add'&&actor.preview!==true)fail('JUDGE_DIRECTORY_NOT_CONFIGURED');
    if(!/^demo-judge-[1-9]\d*$/.test(command.judgeId||'')&&!/^[0-9a-f-]{36}$/i.test(command.judgeId||''))fail('INVALID_JUDGE_ID');
    if(command.action==='add'&&!/^demo-judge-[1-9]\d*$/.test(command.judgeId||''))fail('INVALID_PREVIEW_JUDGE');
    const judge=config.judges.find(j=>j.id===command.judgeId);
    if(command.action==='add'){if(judge)fail('JUDGE_ALREADY_EXISTS');config.judges.push({id:command.judgeId,displayName:'DEMO JUDGE '+command.judgeId.split('-').at(-1),active:true});}
    else if(command.action==='activate'||command.action==='deactivate'){
     if(!judge)fail('JUDGE_NOT_IN_ROSTER');
     if(command.action==='deactivate'&&source.matches.some(m=>m.status==='in_progress'&&config.stadiums.some(s=>s.id===m.stadiumId&&s.assignedJudge===judge.id)))fail('JUDGE_HANDOVER_REQUIRED');judge.active=command.action==='activate';
    }else fail('INVALID_JUDGE_ACTION');
    }
   }
   else if(command.type==='moderate'){
    if(!['delete','approve_obs','feature','reject_obs'].includes(command.action))fail('INVALID_MODERATION');const target=(await tx.query('SELECT record FROM br_messages WHERE room_id=$1 AND id=$2',[id,String(command.messageId)])).rows[0];if(!target)fail('MESSAGE_NOT_FOUND');
    if(command.action==='delete'){target.record.deleted=true;target.record.obsApproved=false;target.record.featured=false;}else if(command.action==='reject_obs'){target.record.obsApproved=false;target.record.featured=false;}else{target.record.obsApproved=true;target.record.featured=command.action==='feature';}
    await tx.query('UPDATE br_messages SET record=$1 WHERE room_id=$2 AND id=$3',[JSON.stringify(target.record),id,String(command.messageId)]);
   }else if(command.type==='member'){
    staff(actor,['owner','admin']);const target=(await tx.query('SELECT profile FROM br_members WHERE room_id=$1 AND account_id=$2 FOR UPDATE',[id,command.accountId])).rows[0];if(!target)fail('MEMBER_NOT_FOUND');
    if(command.action==='mute')target.profile.mutedUntil=new Date(now+10*60000).toISOString();else if(command.action==='ban')target.profile.bannedUntil=command.permanent?'permanent':new Date(now+60*60000).toISOString();else if(command.action==='unmute'){target.profile.mutedUntil=null;target.profile.bannedUntil=null;}else fail('INVALID_MEMBER_ACTION');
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
 async function heartbeat(id,actor,sessionId){if(!cleanId(id)||!/^[0-9a-f-]{36}$/i.test(sessionId||''))fail('INVALID_SESSION');return repo.transaction(async tx=>{const r=await room(tx,id,false);checkAccess(r.config,actor);const identity=actor?.id?'account:'+actor.id:'guest:'+sessionId;await tx.query('INSERT INTO br_presence VALUES($1,$2,now()) ON CONFLICT(room_id,identity) DO UPDATE SET seen_at=now()',[id,identity]);await tx.query("DELETE FROM br_presence WHERE room_id=$1 AND seen_at<now()-interval '75 seconds'",[id]);return{ok:true};});}
 return{read,mutate,heartbeat,control,flushOutbox};
}
return {roomService};
})();
const __ggModule34=(()=>{
const {plans,sourceSlug,assertSource,assertSourceSettings,requireFreshPreview,previewFingerprint,apiPlanFingerprint,qualifiers,updateProjection}=__ggModule24;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=(code,text)=>{throw Error(code+'：'+text);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const validContext=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
function cleanPreview(source,t){
 requireFreshPreview(source,t);
 
 
 if(source.remote.matches.some(m=>m.b&&(m.scoreA!=null||m.scoreB!=null||m.winner!=null)))fail('API_SOURCE_SCORE_REVIEW_REQUIRED','原来源已有比分或胜者，记录已保留；不会接管为未计分预览。');
}
function checkContext(source,row,provider,actor,input){
 const current=provider.connectionContext,recorded=source.providerContext||row.result?.providerContext;
 if(!validContext(current))fail('API_SOURCE_CONTEXT_UNAVAILABLE','服务器尚未提供可核对的原连接标识，记录已保留，请联系 Owner。');
 if(recorded){
  if(!validContext(recorded)||recorded!==current||source.providerContext&&row.result?.providerContext&&source.providerContext!==row.result.providerContext)fail('API_SOURCE_CONTEXT_MISMATCH','当前 Challonge 连接与原创建记录不同，请恢复原连接；系统不会重建或清除记录。');
  return {type:'server_context_match',providerContext:current};
 }
 const reason=typeof input.connectionConfirmationReason==='string'?input.connectionConfirmationReason.trim():'';
 if(actor.role!=='owner'||input.sameConnectionConfirmed!==true||reason.length<8||reason.length>200||/[\u0000-\u001f\u007f]/.test(reason))fail('API_SOURCE_CONTEXT_CONFIRM_REQUIRED','旧记录没有连接标识。请 Owner 核实当前仍是原 Challonge 账号与应用后，明确确认再核对；不会自动重建或清除记录。');
 
 
 return {type:'owner_attested_legacy',providerContext:current,confirmedBy:actor.id,statement:'Owner confirmed the original Challonge account and application.'};
}
async function recoverSourceCreation(value,provider,row,actor,input={}){
 if(row.stage!=='needs_review')fail('API_SOURCE_OPERATION_BUSY','原创建请求可能仍在处理中，请稍后再核对；本次不会修改记录。');
 const t=structuredClone(value),g=t.apiGroups,operation=row.result?.request?.operation;
 const readReview=slug=>typeof provider.readForReview==='function'?provider.readForReview(slug):provider.read(slug);
 if(!['api_prepare','api_final_prepare'].includes(operation)||!g||g.mode!=='challonge-api-groups')fail('API_SOURCE_REVIEW_UNSUPPORTED','该记录不是可核对的创建操作，请保留记录联系 Owner。');
 if(typeof provider.inspectSource!=='function')fail('API_SOURCE_INSPECTION_REQUIRED','当前连接不支持安全核对创建结果，记录已保留。');
 if(!Array.isArray(g.pendingSources)||!g.pendingSources.length)fail('API_SOURCE_CHECKPOINT_REQUIRED','原创建缺少来源检查点，不能据此认定没有创建成功。');
 if(g.pendingSources.length>16||(operation==='api_final_prepare'&&g.sources.length>16))fail('API_SOURCE_REVIEW_BATCH_REQUIRED','待核对来源较多，需分批核对；本次未修改记录。');
 const evidence=[],observed=new Map(),seen=new Set(),now=new Date().toISOString();
 const definiteRejection=row.result?.error==='CHALLONGE_RATE_LIMITED'||Number(row.result?.providerStatus)===429;
 
 for(const source of g.pendingSources){
  const repair=operation==='api_prepare'&&source?.status==='correcting_rounds'&&source.kind==='swiss'&&g.status==='prepared'&&
   g.sources.some(s=>s.kind==='swiss'&&s.slug===source.slug&&s.label===source.label&&s.planFingerprint===source.planFingerprint&&s.providerContext===source.providerContext&&same(s.entryIds,source.entryIds));
  if(!source||seen.has(source.slug)||(!repair&&source.slug!==sourceSlug(t,row.request_id,source.label)))fail('API_SOURCE_CHECKPOINT_MISMATCH','原来源检查点不匹配该赛事与请求，记录已保留。');
  seen.add(source.slug);evidence.push({slug:source.slug,label:source.label,context:checkContext(source,row,provider,actor,input)});
 }
 let expectedPlans;
 if(operation==='api_prepare')expectedPlans=plans(t);
 else{
  if(t.format!=='swiss_cut'||!['live','final_prepared'].includes(g.status))fail('API_SOURCE_STAGE_MISMATCH','决赛创建记录与当前赛段不符，记录已保留。');
  
  
  for(const source of g.sources){source.remote=await readReview(source.slug);assertSource(source);assertSourceSettings(source,t);}
  const selected=qualifiers(t),order=row.result?.request?.seedOrder||selected;
  if(order.length!==selected.length||new Set(order).size!==selected.length||order.some(id=>!selected.includes(id)))fail('API_SOURCE_QUALIFIER_MISMATCH','原决赛名单与官方晋级结果不符，记录已保留。');
  expectedPlans=[{label:'FINAL',kind:'elimination',entries:order.map(id=>t.entries.find(e=>e.id===id)),fingerprint:hash(order)}];
 }
 for(const source of g.pendingSources){
  const plan=expectedPlans.find(p=>p.label===source.label&&p.kind===source.kind);
  if(!plan||source.planFingerprint!==plan.fingerprint||!same(source.entryIds,plan.entries.map(e=>e.id)))fail('API_SOURCE_PLAN_MISMATCH','原来源名单、种子或设置与当前草稿不符，记录已保留。');
 }
 for(const source of g.pendingSources){
  const inspection=await provider.inspectSource(source.slug);
  if(inspection?.status==='absent'&&inspection.providerStatus===404&&inspection.endpoint==='tournament'){
   
   
   if(!definiteRejection||source.status!=='creating')fail('API_SOURCE_ABSENCE_UNCERTAIN','上次创建未能明确证明未执行，当前未找到来源仍不能排除延迟或后续变更；记录已保留，不会重新创建。');
   observed.set(source.slug,{outcome:'absent',providerStatus:404});
  }
  else if(inspection?.status==='exists'&&inspection.remote){
   const checked={...structuredClone(source),remote:inspection.remote};
   
   
   try{cleanPreview(checked,t);}catch(error){fail('API_SOURCE_EXISTS_NEEDS_ATTENTION','原来源已存在，但名单、设置或未计分预览尚未完整核对。记录已保留，不会重复上传或开赛。');}
   observed.set(source.slug,{outcome:'prepared',source:{...checked,status:'prepared',providerContext:provider.connectionContext}});
  }else fail('API_SOURCE_INSPECTION_UNCERTAIN','未能确定原来源的创建结果，记录已保留；不会重建或清除记录。');
 }
 const adopted=[],missing=[];
 for(const plan of expectedPlans){
  const pending=g.pendingSources.find(s=>s.label===plan.label&&s.kind===plan.kind),check=pending&&observed.get(pending.slug);
  if(check?.outcome==='prepared'){adopted.push(check.source);continue;}
  if(check?.outcome==='absent'){missing.push(plan.label);continue;}
  const previous=operation==='api_prepare'?g.sources.find(s=>s.label===plan.label&&s.kind===plan.kind&&s.planFingerprint===plan.fingerprint):null;
  if(previous){const checked={...structuredClone(previous),remote:await readReview(previous.slug)};try{cleanPreview(checked,t);}catch{fail('API_SOURCE_EXISTS_NEEDS_ATTENTION','原有小组来源需要进一步核对，记录已保留。');}adopted.push(checked);}
  else missing.push(plan.label); 
 }
 const originalCheckpoints=structuredClone(g.pendingSources),checks=evidence.map(e=>({...e,outcome:observed.get(e.slug).outcome,checkedAt:now}));
 g.recoveryHistory||=[];g.recoveryHistory.push({operation,requestId:row.request_id,actorId:actor.id,checkedAt:now,originalCheckpoints,checks,missingLabels:missing});
 g.retiredSources||=[];
 for(const source of originalCheckpoints)if(observed.get(source.slug).outcome==='absent')g.retiredSources.push({...source,status:'confirmed_absent',recoveryRequestId:row.request_id,checkedAt:now});
 if(operation==='api_prepare'){
  for(const old of g.sources)if(!adopted.some(s=>s.slug===old.slug)&&!g.retiredSources.some(s=>s.slug===old.slug))g.retiredSources.push(structuredClone(old));
  g.sources=adopted;g.status='prepared';g.dirty=missing.length>0;
  if(!missing.length){g.planFingerprint=apiPlanFingerprint(t);g.previewFingerprint=previewFingerprint(adopted);}
  else{delete g.planFingerprint;delete g.previewFingerprint;}
 }else if(!missing.length){
  if(g.finalSource&&!adopted.some(s=>s.slug===g.finalSource.slug))g.retiredSources.push(structuredClone(g.finalSource));
  g.finalSource=adopted[0];g.finalSeedOrder=adopted[0].entryIds;g.status='final_prepared';g.previewFingerprint=previewFingerprint(adopted);
 }else{
  
  
  
  if(g.finalSource){if(!g.retiredSources.some(s=>s.slug===g.finalSource.slug))g.retiredSources.push(structuredClone(g.finalSource));delete g.finalSource;delete g.finalSeedOrder;}
  g.status='live';delete g.previewFingerprint;
 }
 
 
 g.pendingSources=[];updateProjection(t);
 const outcome=!missing.length?'prepared':adopted.length?'partially_prepared':'not_applied';
 const stage=outcome==='prepared'?'verified':outcome==='partially_prepared'?'reviewed_partial':'reviewed_not_applied';
 return {state:t,stage,recovery:{operation,requestId:row.request_id,outcome,checks,adoptedLabels:adopted.map(s=>s.label),missingLabels:missing,providerWrites:0,requiresExplicitStart:outcome==='prepared',requiresExplicitPrepare:outcome!=='prepared'},message:outcome==='prepared'?'已只读核对原来源并恢复预览；尚未开赛，请核对后明确点击开始。':outcome==='partially_prepared'?'已保留核对成功的小组，未创建的来源已记录；可明确重新生成预览，仅补缺少的小组，不会重传已有名单。':'已只读确认原来源未创建，原名单和分组已保留；可明确重新生成预览，本次没有创建或开赛。'};
}
return {recoverSourceCreation};
})();
const __ggModule35=(()=>{

function providerErrorMetadata(error,{secret=''}={}){
 const clean=(value,max=80)=>{
  let text=typeof value==='string'?value:'';
  if(secret)text=text.split(secret).join('[redacted]');
  return text.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/https?:\/\/\S+/g,'[provider URL]').replace(/(authorization|api[_ -]?key|client[_ -]?secret)\s*[:=]\s*[^\s,;]+/gi,'$1=[redacted]').slice(0,max);
 };
 const status=Number(error?.providerStatus),out={};
 if(Number.isInteger(status)&&status>=100&&status<=599)out.providerStatus=status;
 const detail=clean(error?.providerDetail,500);if(detail)out.providerDetail=detail;
 const retry=clean(error?.retryAfter);if(retry)out.retryAfter=retry;
 const remaining=clean(error?.rateLimitRemaining,40);if(/^\d{1,12}$/.test(remaining))out.rateLimitRemaining=remaining;
 const reset=clean(error?.rateLimitReset);if(reset)out.rateLimitReset=reset;
 return out;
}
return {providerErrorMetadata};
})();
const __ggModule33=(()=>{
const {stadiumTitle}=__ggModule8;const {judgeCompletion}=__ggModule13;const {gloryState,save}=__ggModule18;const {applyBattleCommand,battleScores}=__ggModule27;const {prepareGroups,verifyAndRelease,refreshGroups,scoreGroup,prepareFinal,releaseFinal,finalizeFinal,updateProjection,assertSourceSettings}=__ggModule24;const {recoverSourceCreation}=__ggModule34;const {providerErrorMetadata}=__ggModule35;
const fail=code=>{throw Error(code);};
const uuid=value=>/^[0-9a-f-]{36}$/i.test(value||'');
const operations=new Set(['api_prepare','api_start','api_refresh','api_score','api_final_prepare','api_final_start','api_finalize','api_review']);
const metadata=input=>({operation:input.operation,matchId:input.matchId,a:input.a,b:input.b,previewFingerprint:input.previewFingerprint,seedOrder:input.seedOrder,expected:input.expected,completeBattle:input.completeBattle===true?true:undefined});
const successful=(id,message='已核对 Challonge 返回的比赛数据。')=>({ok:true,id,message});
function scoreBinding(t,matchId){
 const m=t.remote?.matches?.find(item=>item.id===matchId);
 if(!m)return null;
 const source=[...(t.apiGroups?.sources??[]),t.apiGroups?.finalSource].find(s=>s?.slug===m.sourceSlug);
 return JSON.stringify([m.sourceSlug,source?.remote?.id,m.sourceMatchId,m.round,m.stage,m.sourceA,m.sourceB,m.a,m.b]);
}
async function queueVerifiedResults(tx,id,t,before,config){
 const previous=new Map((before?.remote?.matches||[]).map(m=>[m.id,m])),names=new Map(t.entries.map(e=>[e.id,e.name+(e.slot?' · '+e.slot:'')]));
 for(const m of t.remote?.matches||[]){
  if(m.status!=='complete'||!m.b||![m.scoreA,m.scoreB].every(Number.isInteger))continue;
  const old=previous.get(m.id);if(old?.status==='complete'&&old.scoreA===m.scoreA&&old.scoreB===m.scoreB&&old.winner===m.winner)continue;
  const stadium=config.stadiums.find(s=>s.id===before?.liveMatches?.[m.id]?.stadiumId),prefix=stadium?stadiumTitle(stadium)+' — ':'';
  const text=m.scoreA===m.scoreB?prefix+names.get(m.a)+' '+m.scoreA+'–'+m.scoreB+' '+names.get(m.b)+' · DRAW.':prefix+names.get(m.winner)+' WINS '+Math.max(m.scoreA,m.scoreB)+'–'+Math.min(m.scoreA,m.scoreB)+'.';
  const key='api-result:'+m.id+':'+createHash('sha256').update(JSON.stringify([m.scoreA,m.scoreB,m.winner])).digest('hex');
  await tx.query('INSERT INTO br_room_outbox(room_id,event_id,text) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,key,text]);
 }
}
function makeAPIGroupsService(repo,{getProvider,authorize}){
 const inFlight=new Set();
 return async function apiGroupsService(id,actor,input={}){
  if(!actor?.id||actor.preview||actor.emailVerified!==true||actor.aal!=='aal2'&&!judgeCompletion(actor,input))fail('REAL_GG_STAFF_MFA_REQUIRED');
  if(!uuid(id))fail('INVALID_EVENT_ID');
  const op=input.operation;if(!operations.has(op))fail('INVALID_CHALLONGE_OPERATION');
  const authorized=await authorize(id,actor,{...input,expected:null},{judge:op==='api_score',allowReplay:true});
  const rawProvider=getProvider();if(!rawProvider?.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  if(inFlight.has(id))fail('CHALLONGE_SYNC_BUSY');inFlight.add(id);
  let t,expected,ticket=false,writeStarted=false,opMeta,reviewRow=null;
  const authorization=op==='api_score'?{matchId:input.matchId,stadiumId:authorized.liveMatches?.[input.matchId]?.stadiumId||null}:null;
  const provider={...rawProvider};
  for(const method of ['create','participants','control','score','updateSettings'])if(typeof rawProvider[method]==='function')provider[method]=async(...args)=>{
   
   
   await authorize(id,actor,{...input,expected},{judge:op==='api_score'});
   writeStarted=true;return rawProvider[method](...args);
  };
  const flushResults=async()=>repo.transaction(async tx=>{
   const pending=(await tx.query("SELECT event_id,text FROM br_room_outbox WHERE room_id=$1 AND NOT delivered AND event_id LIKE 'api-result:%' LIMIT 100 FOR UPDATE",[id])).rows;
   for(const e of pending){
    if(!(await tx.query('SELECT 1 FROM br_system_events WHERE room_id=$1 AND event_id=$2',[id,e.event_id])).rows.length){
     const record={kind:'system',text:e.text,displayName:'GG SYSTEM',badges:['SYSTEM'],createdAt:new Date().toISOString(),systemKey:e.event_id,obsApproved:true};
     const row=await tx.query('INSERT INTO br_messages(room_id,record) VALUES($1,$2) RETURNING id',[id,JSON.stringify(record)]);
     await tx.query('INSERT INTO br_system_events VALUES($1,$2,$3)',[id,e.event_id,row.rows[0].id]);
    }
    await tx.query('UPDATE br_room_outbox SET delivered=true WHERE room_id=$1 AND event_id=$2',[id,e.event_id]);
   }
  });
  const commit=async(command)=>{await repo.transaction(async tx=>{
   const room=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!room||String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
   const before=await gloryState(tx,id);await save(tx,t,actor,command,before);await queueVerifiedResults(tx,id,t,before,room.config);
   
   if(t.apiGroups?.sources?.some(source=>source.remote)){
    room.config.previewOnly=false;await tx.query('UPDATE br_rooms SET config=$1 WHERE id=$2',[JSON.stringify(room.config),id]);
   }
   await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
  });
   
   
   await flushResults().catch(()=>{});
  };
  try{
   const initial=await repo.transaction(async tx=>{
    const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],value=await gloryState(tx,id);
    if(!room||!value)fail('EVENT_NOT_FOUND');
    if(op==='api_refresh'||op==='api_review'){
     if(input.expected!=null&&String(input.expected)!==String(room.revision))fail('REVISION_CONFLICT');
     return {t:value,expected:String(room.revision)};
    }
    if(!uuid(input.requestId))fail('INVALID_REQUEST_ID');
    const fingerprint=createHash('sha256').update(JSON.stringify(metadata(input))).digest('hex');
    const old=(await tx.query('SELECT * FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2',[id,input.requestId])).rows[0];
    if(old){
     if(old.actor_id!==actor.id||old.fingerprint!==fingerprint)fail('REQUEST_ID_REUSED');
     if(['verified','reviewed_not_applied','reviewed_partial'].includes(old.stage))return {replay:old.result};fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    }
    if(input.expected==null||String(input.expected)!==String(room.revision))fail('REVISION_CONFLICT');
    if((await tx.query("SELECT 1 FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows.length)fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    if(op==='api_score'){
     authorization.pairing=scoreBinding(value,input.matchId);
     if(!authorization.pairing)fail('MATCH_UNAVAILABLE');
    }
    const info={request:metadata(input),authorization,...(rawProvider.connectionContext?{providerContext:rawProvider.connectionContext}:{})};
    await tx.query('INSERT INTO glory_sync_ops VALUES($1,$2,$3,$4,$5,$6)',[id,input.requestId,actor.id,fingerprint,'pending',JSON.stringify(info)]);
    return {t:value,expected:String(room.revision),ticket:true};
   });
   if(initial.replay)return initial.replay.response||initial.replay;
   ({t,expected,ticket}=initial);
   if(op==='api_refresh'){
    if(!t.apiGroups)fail('API_GROUPS_NOT_PREPARED');
    await refreshGroups(t,provider);await commit({type:'api_refresh_readback'});
    return successful(id,'已回读 Challonge API 的实际比赛状态；没有重发写入或解除待核对操作。');
   }
   if(op==='api_review'){
    if(input.confirmed!==true)fail('API_REVIEW_CONFIRM_REQUIRED');
    if(!t.apiGroups)fail('API_GROUPS_NOT_PREPARED');
    const pending=await repo.transaction(async tx=>(await tx.query("SELECT * FROM glory_sync_ops WHERE event_id=$1 AND stage IN ('pending','needs_review')",[id])).rows);
    if(t.apiGroups.pendingSources?.length||pending.some(row=>['api_prepare','api_final_prepare'].includes(row.result?.request?.operation))){
     if(!['owner','admin'].includes(actor.role))fail('OWNER_REQUIRED');
     if(pending.length!==1||!['api_prepare','api_final_prepare'].includes(pending[0].result?.request?.operation))fail('API_SOURCE_REVIEW_JOURNAL_MISMATCH：创建核对记录不唯一或不匹配，记录已保留，请联系 Owner。');
     reviewRow=pending[0];
     if(reviewRow.stage!=='needs_review')fail('API_SOURCE_OPERATION_BUSY：原创建请求可能仍在处理中，请稍后再核对；本次不会修改记录。');
     const recovered=await recoverSourceCreation(t,rawProvider,reviewRow,actor,input);
     const response={ok:true,id,message:recovered.message,recovery:recovered.recovery};
     await authorize(id,actor,{...input,expected},{judge:false});
     await repo.transaction(async tx=>{
      const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!room||String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
      const journal=(await tx.query('SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE',[id,reviewRow.request_id])).rows[0];
      if(!journal||journal.stage!=='needs_review')fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      const before=await gloryState(tx,id);await save(tx,recovered.state,actor,{type:'api_source_creation_readonly_review',recovery:recovered.recovery},before);
      const result={...journal.result,response,recovery:recovered.recovery};
      await tx.query('UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4',[recovered.stage,JSON.stringify(result),id,reviewRow.request_id]);
      await tx.query('UPDATE br_rooms SET revision=revision+1 WHERE id=$1',[id]);
     });
     return response;
    }
    await refreshGroups(t,provider);
    for(const row of pending){
     const request=row.result?.request;
     if(request?.operation==='api_score'){
      const pairing=row.result?.authorization?.pairing;
      if(pairing&&pairing!==scoreBinding(t,request.matchId))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      const m=t.remote?.matches.find(m=>m.id===request.matchId),source=[...(t.apiGroups?.sources||[]),...(t.apiGroups?.finalSource?[t.apiGroups.finalSource]:[])].find(source=>source.slug===m?.sourceSlug),actual=source?.remote?.matches.find(match=>match.id===m.sourceMatchId);
      if(!m||!actual||actual.status!=='complete'||actual.scoreA!==request.a||actual.scoreB!==request.b||actual.winner!==(request.a===request.b?null:request.a>request.b?m.sourceA:m.sourceB))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
      assertSourceSettings(source,t);
      if(request.completeBattle){const ledger=t.battleHistory?.[request.matchId];if(!ledger)fail('BATTLE_NOT_OPEN');const scores=battleScores({battle:ledger});if(scores.a!==request.a||scores.b!==request.b)fail('DERIVED_BATTLE_SCORE_REQUIRED');ledger.syncState='verified';ledger.completedAt=new Date().toISOString();ledger.completionRequested=true;}
     }else if(request?.operation==='api_finalize'){
      const sources=t.format==='swiss_cut'?[t.apiGroups.finalSource]:t.apiGroups.sources;
      if(sources.length!==1||sources.some(source=>source?.remote?.state!=='complete'))fail('CHALLONGE_OPERATION_NEEDS_REVIEW');t.apiGroups.status='complete';
     }else fail('CHALLONGE_OPERATION_NEEDS_REVIEW');
    }
    updateProjection(t);await commit({type:'api_readonly_review'});
    await repo.transaction(async tx=>{for(const row of pending)await tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify({response:successful(id,'已回读确认上次操作成功，没有重复提交。'),authorization:row.result?.authorization||null}),id,row.request_id]);});
    return successful(id,'已只读核对实际结果；没有重发任何比分或开赛请求。');
   }
   opMeta=metadata(input);
   const onSource=async(source,value)=>{
    t=value;
    
    await repo.transaction(async tx=>{
     const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(String(room.revision)!==String(expected))fail('REVISION_CONFLICT');
     await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(t),id]);
    });
   };
   
   const onWriteAttempt=()=>{};
   if(op==='api_prepare'){
    if(t.sourceSlug)fail('API_EXISTING_SOURCE_REQUIRES_REVIEW');
    t.engineMode='api-groups';await prepareGroups(t,provider,{generationToken:input.requestId,onSource,onWriteAttempt});
   }else if(op==='api_start')await verifyAndRelease(t,provider,input.previewFingerprint);
   else if(op==='api_score'){
    const live=t.liveMatches?.[input.matchId],ledger=live?.battle||t.battleHistory?.[input.matchId];let completedBattle;
    if(ledger){
     if(input.completeBattle!==true)fail('DERIVED_BATTLE_SCORE_REQUIRED');
     const match=t.remote?.matches.find(match=>match.id===input.matchId),target=match?.stage==='elimination'?t.finalTargetScore||4:t.targetScore||4;
     completedBattle=applyBattleCommand(match,{...live,battle:ledger},{type:'complete_match',confirmed:true},{actorId:actor.id,stadiumId:live?.stadiumId,target,canAdjudicate:true}).live.battle;
     const scores=battleScores({battle:ledger});if(scores.a!==input.a||scores.b!==input.b)fail('DERIVED_BATTLE_SCORE_REQUIRED');
    }else if(input.completeBattle)fail('BATTLE_NOT_OPEN');
    await scoreGroup(t,provider,input.matchId,input.a,input.b,{onWriteAttempt});
    if(completedBattle){completedBattle.syncState='verified';completedBattle.completedAt=new Date().toISOString();t.battleHistory||={};t.battleHistory[input.matchId]=completedBattle;updateProjection(t);}
   }else if(op==='api_final_prepare')await prepareFinal(t,provider,{generationToken:input.requestId,seedOrder:input.seedOrder,onSource,onWriteAttempt});
   else if(op==='api_final_start')await releaseFinal(t,provider,input.previewFingerprint);
   else if(op==='api_finalize')await finalizeFinal(t,provider,{onWriteAttempt});
   await commit({type:op,matchId:input.matchId});
   const message=op==='api_prepare'?(t.format==='elimination'?'淘汰赛真实签位已由 Challonge API 生成。Glory Go 尚未开赛，录分仍锁定。':'各组真实对手已由 Challonge API 生成。Glory Go 尚未开赛，录分仍锁定。'):op==='api_start'?'Glory Go 已开赛；当前对手已与 Challonge API 再次核对。':op==='api_final_prepare'?'晋级选手已按 Challonge 排名产生，决赛真实对阵已生成；请核对签位后确认决赛开赛。':undefined;
   const result=successful(id,message);
   if(op==='api_prepare'&&t.remote?.settings?.swissTieBreaks?.verified===false)result.message='对手预览已保存。Swiss 同分规则还未核对通过，暂不能开赛。请刷新比赛及排名并检查赛事设置。';
   if(op==='api_final_prepare'&&t.manualTieOrders)result.message='已按 Challonge 排名及本场同分裁定生成淘汰赛预览，请核对签位。';
   await repo.transaction(tx=>tx.query("UPDATE glory_sync_ops SET stage='verified',result=$1 WHERE event_id=$2 AND request_id=$3",[JSON.stringify({response:result,authorization}),id,input.requestId]));
   return result;
  }catch(error){
   const providerMeta=typeof rawProvider.errorMetadata==='function'?rawProvider.errorMetadata(error):providerErrorMetadata(error);
   if(op==='api_review'&&reviewRow){
    
    
    await repo.transaction(async tx=>{
     const room=(await tx.query('SELECT revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];
     if(!room||String(room.revision)!==String(expected))return;
     const row=(await tx.query('SELECT stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2 FOR UPDATE',[id,reviewRow.request_id])).rows[0];
     if(!row||row.stage!=='needs_review')return;
     const code=String(error.message||'REQUEST_FAILED').split('：')[0];
     const lastReview={at:new Date().toISOString(),actorId:actor.id,error:/^[A-Z0-9_]+$/.test(code)?code:'REQUEST_FAILED',...providerMeta,providerWrites:0};
     await tx.query('UPDATE glory_sync_ops SET result=$1 WHERE event_id=$2 AND request_id=$3',[JSON.stringify({...row.result,lastReview}),id,reviewRow.request_id]);
    });
   }
   if(ticket){
    const code=Number(error.providerStatus??error.status),pending=t?.apiGroups?.pendingSources||[];
    const knownNoSource=code>=400&&code<500&&code!==429&&!t?.apiGroups?.sources?.length&&pending.every(source=>source.status==='creating');
    if((knownNoSource||!writeStarted)&&t?.apiGroups)t.apiGroups.pendingSources=(t.apiGroups.pendingSources||[]).filter(source=>source.status!=='creating');
    const uncertain=writeStarted&&!knownNoSource;
    await repo.transaction(async tx=>{
     
     
     
     const current=await gloryState(tx,id);
     if(current&&t){
      if(writeStarted){current.apiGroups=t.apiGroups;current.engineMode=t.engineMode;}
      else if(current.apiGroups?.pendingSources)current.apiGroups.pendingSources=current.apiGroups.pendingSources.filter(source=>source.status!=='creating');
      await tx.query('UPDATE glory_events SET state=$1 WHERE id=$2',[JSON.stringify(current),id]);
     }
     await tx.query('UPDATE glory_sync_ops SET stage=$1,result=$2 WHERE event_id=$3 AND request_id=$4',[uncertain?'needs_review':'rejected',JSON.stringify({request:opMeta||metadata(input),authorization,error:error.message,...providerMeta,...(rawProvider.connectionContext?{providerContext:rawProvider.connectionContext}:{})}),id,input.requestId]);
    });
   }
   throw error;
  }finally{inFlight.delete(id);}
 };
}
return {makeAPIGroupsService};
})();
const __ggModule32=(()=>{
const {judgeCompletion}=__ggModule13;const {makeChallonge}=__ggModule25;const {gloryState}=__ggModule18;const {makeAPIGroupsService}=__ggModule33;const {hasAdministrativeResult}=__ggModule27;
const fail=code=>{throw Error(code);};
function makeSynchronizer(repo,{key='',allowed=[],providerFactory=options=>makeChallonge(options),nativeOrganizerFactory=null,nativeAuth=null,apiGroupsEnabled=false}={}){
 let provider=providerFactory({key,allowed});const inFlight=new Set();
 function realStaff(actor,input){if(!actor?.id||actor.preview===true||actor.emailVerified!==true||actor.aal!=='aal2'&&!judgeCompletion(actor,input))fail('REAL_GG_STAFF_MFA_REQUIRED');}
 async function inspect(id,actor,input,{judge=false,allowReplay=false}={}){return repo.transaction(async tx=>{
  const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],t=await gloryState(tx,id);if(!r?.config.enabled||!t)fail('EVENT_NOT_FOUND');
  const directory=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows[0]?.profile;const admin=['owner','admin'].includes(actor.role)||directory?.active===true&&directory.synthetic!==true&&directory.headJudge===true,assigned=directory?.active===true&&directory.synthetic!==true;if(directory?.pending===true||actor.aal!=='aal2'&&(!judge||admin||!assigned||directory.ggEmailLogin!==true||!judgeCompletion(actor,input)))fail('JUDGE_NOT_ASSIGNED');if(!admin&&!(judge&&assigned))fail('JUDGE_NOT_ASSIGNED');
  if(judge&&!admin&&hasAdministrativeResult({battle:t.liveMatches?.[input.matchId]?.battle||t.battleHistory?.[input.matchId]}))fail('HEAD_JUDGE_REQUIRED');
  if(input.expected!=null&&String(input.expected)!==String(r.revision))fail('REVISION_CONFLICT');
  if(!admin){
   const live=t.liveMatches?.[input.matchId];
   let stadiumId=live?.status==='in_progress'?live.stadiumId:null;
   
   
   if(!stadiumId&&allowReplay&&/^[0-9a-f-]{36}$/i.test(input.requestId||'')){
    const receipt=(await tx.query('SELECT actor_id,stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2',[id,input.requestId])).rows[0],authorization=receipt?.result?.authorization;
    if(receipt?.actor_id===actor.id&&receipt.stage==='verified'&&authorization?.matchId===input.matchId)stadiumId=authorization.stadiumId;
   }
   const s=r.config.stadiums.find(s=>s.id===stadiumId);if(!s?.active||!s.available||![s.assignedJudge,s.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
  }
  return t;
 });}

 const apiGroups=makeAPIGroupsService(repo,{getProvider:()=>provider,authorize:inspect});
 return async function sync(action,id,actor,input={}){
  realStaff(actor,action==='remote'?input:null);
  if(action==='connection')return {configured:provider.configured,engine:'Challonge v2.1',engineMode:'api-groups',testOnly:false,nativeOrganizerAvailable:false,serverKeyPersistent:true,canConfirmSourceContext:actor.role==='owner'&&actor.aal==='aal2'};
  if(['score','refresh'].includes(input.operation))input={...input,operation:input.operation==='score'?'api_score':'api_refresh'};
  if(action!=='remote'||!apiGroupsEnabled||!/^api_/.test(input.operation||''))fail('INVALID_CHALLONGE_OPERATION');
  if(!/^[0-9a-f-]{36}$/i.test(id||''))fail('INVALID_EVENT_ID');
  if(!provider.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  return apiGroups(id,actor,input);
 };
}
return {makeSynchronizer};
})();
const __ggModule36=(()=>{
const {makeChallonge}=__ggModule25;const {providerErrorMetadata}=__ggModule35;
const fail=code=>{throw Error(code);};
const validSlug=value=>typeof value==='string'&&/^gg_glory_[a-f0-9]{32}_(?:[a-z]|g\d+|final)$/.test(value);
function eventSources(state){
 const groups=state?.apiGroups;
 return [...(groups?.sources||[]),...(groups?.pendingSources||[]),...(groups?.retiredSources||[]),...(groups?.finalSource?[groups.finalSource]:[])]
  .map(s=>s?.slug).filter(validSlug);
}
function productionProvider(repo,eventId,{key='',fetchImpl=fetch,deadline=Date.now()+105000}={}){
 const boundedFetch=async(url,options)=>{
  const remaining=deadline-Date.now();if(remaining<1500)fail('CHALLONGE_OPERATION_DEADLINE');
  return fetchImpl(url,{...options,signal:AbortSignal.any([options.signal,AbortSignal.timeout(Math.min(12000,remaining))].filter(Boolean))});
 };
 const base=makeChallonge({key,allowed:[],fetchImpl:boundedFetch});
 async function owned(slug){
  if(!validSlug(slug))fail('CHALLONGE_SOURCE_NOT_OWNED');
  const state=await repo.transaction(async tx=>(await tx.query('SELECT state FROM glory_events WHERE id=$1',[eventId])).rows[0]?.state);
  if(!state||!eventSources(state).includes(slug))fail('CHALLONGE_SOURCE_NOT_OWNED');
  if(deadline-Date.now()<1500)fail('CHALLONGE_OPERATION_DEADLINE');
 }
 return {configured:base.configured,allowed:[],connectionContext:key?createHash('sha256').update('gg-glory-provider-context-v1\0'+key).digest('hex'):null,
  errorMetadata:error=>providerErrorMetadata(error,{secret:key}),
  inspectSource:async slug=>{await owned(slug);return base.inspectSource(slug);},
  readForReview:async slug=>{await owned(slug);return base.readForReview(slug);},
  read:async slug=>{await owned(slug);return base.read(slug);},
  readMatch:async(slug,id)=>{await owned(slug);return base.readMatch(slug,id);},
  create:async attributes=>{await owned(attributes?.url);return base.create(attributes);},
  participants:async(slug,...args)=>{await owned(slug);return base.participants(slug,...args);},
  updateSettings:async(slug,...args)=>{await owned(slug);return base.updateSettings(slug,...args);},
  score:async(slug,...args)=>{await owned(slug);return base.score(slug,...args);},
  control:async(slug,...args)=>{await owned(slug);return base.control(slug,...args);},
 };
}
return {eventSources,productionProvider};
})();
const __ggModule12=(()=>{
const {resolveJudgeLogin}=__ggModule13;const {authenticateGG}=__ggModule14;const {roomService}=__ggModule15;const {gloryService}=__ggModule18;const {makeSynchronizer}=__ggModule32;const {productionProvider}=__ggModule36;const {pushRuntime}=__ggModule16;
const ORIGIN='https://gaminggenius.my';
const remoteOperations=new Set(['api_prepare','api_start','api_refresh','api_score','api_final_prepare','api_final_start','api_finalize','api_review']);
const gloryActions=new Set(['queuex_events','public_list','read','list','command','remote','connection','directory','directory_update','claim']);
const roomActions=new Set(['state','heartbeat','command','identity','judge_claim','push_config','push_subscribe','push_unsubscribe']);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const fail=code=>{throw Error(code);};
async function boundedBody(request,max=262144){
 const size=Number(request.headers.get('content-length'));if(Number.isFinite(size)&&size>max)fail('REQUEST_TOO_LARGE');
 if(!request.body)return '';const reader=request.body.getReader(),decoder=new TextDecoder();let bytes=0,text='';
 try{for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>max){await reader.cancel();fail('REQUEST_TOO_LARGE');}text+=decoder.decode(value,{stream:true});}return text+decoder.decode();}finally{reader.releaseLock();}
}
function safeError(error){
 const raw=String(error?.message||'REQUEST_FAILED'),message=/^[A-Z0-9_]+$/.test(raw)||(/[\u3400-\u9fff]/.test(raw)&&raw.length<180)?raw:'REQUEST_FAILED';
 const recoveryMessage=/^(API_SOURCE_[A-Z_]+)：([\s\S]+)$/.exec(message);
 const status=message==='REQUEST_TOO_LARGE'?413:message==='AUTH_REQUIRED'?401:/REQUIRED|NOT_ASSIGNED|NOT_ALLOWED|NOT_OWNED|APPROVAL|MUTED|BANNED/.test(message)?403:/CONFLICT|BUSY|REUSED|NEEDS_REVIEW/.test(message)?409:/RATE_LIMITED|SLOW_MODE/.test(message)?429:400;
 return {status,body:{error:recoveryMessage?recoveryMessage[1]:message,...(recoveryMessage?{message:recoveryMessage[2]}:{}),...(Number.isInteger(error?.providerStatus)?{providerStatus:error.providerStatus,providerDetail:String(error.providerDetail||'').slice(0,500),retryAfter:error.retryAfter||null,rateLimitRemaining:error.rateLimitRemaining||null,rateLimitReset:error.rateLimitReset||null}:{})}};
}
function authReader(authenticate=authenticateGG,{now=Date.now,ttl=15000,max=128}={}){
 const cache=new Map();return async(header,cacheable,sourceWrite=false)=>{
  if(!header)return null;const hash=createHash('sha256').update(header).digest('hex'),entry=cache.get(hash);
  if(!sourceWrite&&cacheable&&entry&&entry.until>now())return entry.actor;
  const actor=await authenticate(header,{skipDashboard:sourceWrite});
  if(!sourceWrite&&cacheable&&actor){if(cache.size>=max)cache.delete(cache.keys().next().value);cache.set(hash,{actor,until:now()+ttl});}
  else cache.delete(hash);
  return actor;
 };
}
function createHandler(repo,{key='',readQueueX=null,autoQueueX=null,authenticate=authenticateGG,push={},waitUntil=promise=>promise.catch(()=>{}),fetchImpl=fetch}={}){
 const auth=authReader(authenticate),notifications=pushRuntime(repo,push),publicSnapshots=new Map();
 return async function handler(request){
  const origin=request.headers.get('origin'),headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin',...(origin===ORIGIN?{'Access-Control-Allow-Origin':ORIGIN,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Max-Age':'600'}:{})};
  const json=(status,body)=>new Response(JSON.stringify(body),{status,headers});
  if(origin&&origin!==ORIGIN)return json(403,{error:'ORIGIN_NOT_ALLOWED'});
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return json(405,{error:'POST_REQUIRED'});
  try{
   if(!request.headers.get('content-type')?.startsWith('application/json'))return json(415,{error:'JSON_REQUIRED'});
   const raw=await boundedBody(request);
   let input;try{input=JSON.parse(raw);}catch{fail('INVALID_JSON');}if(!input||Array.isArray(input)||typeof input!=='object')fail('INVALID_INPUT');
   const {scope,action}=input;if(scope!=='glory'&&scope!=='room')fail('INVALID_SCOPE');
   if(!(scope==='glory'?gloryActions:roomActions).has(action))return json(404,{error:'NOT_FOUND'});
   if(scope==='room'&&action==='judge_claim'||scope==='glory'&&action==='claim')return json(403,{error:'JUDGE_SELF_ASSIGNMENT_DISABLED',message:'Stadium 由 Owner／Admin 赛前分配；请联系工作人员设置本人场地。'});
   if(scope==='glory'&&action==='queuex_events'){
    if(autoQueueX)try{return json(200,await autoQueueX.list());}catch{ }
    return json(503,{error:'QUEUEX_UNAVAILABLE'});
   }
   if(action==='public_list'){
    const events=await repo.transaction(async tx=>(await tx.query("SELECT e.id,e.state->>'title' AS title,e.state->>'status' AS status FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.state->>'status' IN ('live','ended') AND r.config->>'enabled'='true' AND r.config->>'previewOnly'='false' AND r.config->>'chatOnly' IS DISTINCT FROM 'true' AND e.state->>'engine' IS DISTINCT FROM 'queuex-chat' ORDER BY e.id DESC LIMIT 100")).rows);
    return json(200,{events});
   }
   if(scope==='glory'&&action==='remote'&&!remoteOperations.has(input.operation))fail('INVALID_CHALLONGE_OPERATION');
   if(scope==='room'&&action==='command'&&input.command?.type==='judge_roster')fail('USE_FIXED_JUDGE_DIRECTORY');
   const id=scope==='glory'?input.id:input.roomId;
   if(!['connection','list','directory','directory_update','identity'].includes(action)&&!(action==='push_unsubscribe'&&input.allRooms===true)&&!uuid(id))fail('INVALID_EVENT_ID');
   const cacheable=scope==='room'&&['state','identity','heartbeat','push_config'].includes(action);
   const sourceWrite=scope==='room'&&action==='command'&&input.command?.type==='source';
   let actor=await auth(request.headers.get('authorization'),cacheable,sourceWrite);
   if(actor?.preview===true)fail('REAL_ACCOUNT_REQUIRED');
   if(scope==='room'&&(action==='state'||action==='command'&&input.command?.type==='source'))actor=await resolveJudgeLogin(repo,actor);
   
   
   const reply=value=>{
    if(scope!=='room'||action!=='state'||typeof input.ifRoomDigest!=='string')return json(200,value);
    const roomDigest=createHash('sha256').update(JSON.stringify(value)).digest('hex');
    return json(200,input.ifRoomDigest===roomDigest?{id,roomDigest,unchanged:true}:{...value,roomDigest});
   };
   let publicCacheKey,listingUntil=Infinity;
   if(scope==='room'&&['state','heartbeat'].includes(action)&&!actor){
    if(action==='state'){
     publicCacheKey=id+':'+createHash('sha256').update(JSON.stringify({...input,ifRoomDigest:undefined})).digest('hex');
     const cached=publicSnapshots.get(publicCacheKey);if(cached&&cached.until>Date.now())return reply(cached.value);
    }
    const published=await repo.transaction(async tx=>(await tx.query("SELECT 1 FROM glory_events e JOIN br_rooms r ON r.id=e.id WHERE e.id=$1 AND e.state->>'status' IN ('live','ended') AND r.config->>'enabled'='true' AND r.config->>'previewOnly'='false'",[id])).rows.length>0);
    if(!published)fail('PUBLIC_EVENT_REQUIRED');
   }
   const sync=makeSynchronizer(repo,{key,apiGroupsEnabled:true,providerFactory:options=>productionProvider(repo,id,{...options,fetchImpl,deadline:Date.now()+105000})});
   const glory=gloryService(repo,{sync}),room=roomService(repo,{allowAuthenticatedPreview:true,synchronizer:sync});
   let result;
   if(scope==='glory')result=await glory(action,id,actor,input);
   else if(action==='identity')result={viewer:actor?{displayName:actor.displayName,role:actor.role,preview:false}:null};
   else if(action==='state'){
    result=await room.read(id,actor,input);
    
    
    if(result.queuex?.auto){
     if(!autoQueueX)fail('PUBLIC_EVENT_REQUIRED');
     const listing=await autoQueueX.resolve(result);
     listingUntil=listing.until;
     result.title=listing.event.name;
     if(input.before==null)result.queuexBoard=await autoQueueX.read(result);
    }else if(result.queuex&&input.before==null){
     result.queuexBoard=null;
     if(readQueueX)try{result.queuexBoard=await readQueueX(result);}catch{ }
    }
   }
   else if(action==='heartbeat')result=await room.heartbeat(id,actor,input.sessionId);
   else if(action==='command')result=await room.mutate(id,actor,input);
   else if(action==='judge_claim')result=await glory('claim',id,actor,input);
   else if(action.startsWith('push_')){
    if(action!=='push_unsubscribe'&&actor&&await repo.transaction(async tx=>(await tx.query("SELECT 1 FROM br_rooms WHERE id=$1 AND config->>'chatOnly'='true'",[id])).rows.length))fail('QUEUEX_COMMAND_NOT_ALLOWED');
    result=await notifications.action(action,id,actor,input);
   }
   else fail('INVALID_ACTION');
   if(publicCacheKey){
    if(publicSnapshots.size>=16)publicSnapshots.delete(publicSnapshots.keys().next().value);
    publicSnapshots.set(publicCacheKey,{value:result,until:Math.min(Date.now()+1500,listingUntil,result.queuexBoard?.nextRefreshAt??Infinity)});
   }else if((scope==='room'&&['command','judge_claim'].includes(action))||(scope==='glory'&&['command','remote','directory_update','claim'].includes(action))){
    for(const cacheKey of publicSnapshots.keys())if(!id||cacheKey.startsWith(id+':'))publicSnapshots.delete(cacheKey);
   }
   
   
   
   const pointOnly=sourceWrite&&['finish','void_finish'].includes(input.command.operation?.type);
   if(notifications.enabled&&!pointOnly)waitUntil(notifications.flush(3));
   return reply(result);
  }catch(error){const safe=safeError(error);return json(safe.status,safe.body);}
 };
}
return {authReader,createHandler};
})();
__ggResolve21();
const {postgresRepository}=__ggModule1;const {gloryJsonType}=__ggModule2;const {createAutoQueueX}=__ggModule3;const {createRoomBoard}=__ggModule10;const {sharedCache}=__ggModule4;const {createHandler}=__ggModule12;
const dbUrl=Deno.env.get('SUPABASE_DB_URL');
if(!dbUrl)throw Error('SUPABASE_DB_URL_REQUIRED');
const sql=postgres(dbUrl,{prepare:false,max:1,idle_timeout:5,connect_timeout:8,ssl:{rejectUnauthorized:true},types:{gloryJson:gloryJsonType}});
const repo=postgresRepository(sql);
const key=Deno.env.get('GG_QUEUEX_API_KEY'),eventId=Deno.env.get('GG_QUEUEX_EVENT_ID'),roomId=Deno.env.get('GG_QUEUEX_ROOM_ID');
const readQueueX=key&&eventId&&roomId ? createRoomBoard({key,eventId,roomId,
 shared:sharedCache(repo,[key.startsWith('qx_test_')?'test':'live',roomId,eventId].join(':'))}) : null;
const hostSlug=Deno.env.get('GG_QUEUEX_AUTO_HOST');
const autoQueueX=hostSlug==='gaminggenius' && key && /^qx_live_[\w-]+$/.test(key)
 ? createAutoQueueX({repo,key,hostSlug}) : null;
Deno.serve(createHandler(repo,{
 autoQueueX,
 readQueueX,
 key:Deno.env.get('GG_GLORY_CHALLONGE_API_KEY')||'',
 push:{publicKey:Deno.env.get('GG_GLORY_VAPID_PUBLIC_KEY')||'',privateKey:Deno.env.get('GG_GLORY_VAPID_PRIVATE_KEY')||'',subject:Deno.env.get('GG_GLORY_VAPID_SUBJECT')||'',send:webpush.sendNotification.bind(webpush)},
 waitUntil:promise=>EdgeRuntime.waitUntil(promise.catch(()=>{})),
}));
