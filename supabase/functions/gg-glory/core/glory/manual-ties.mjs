// Manual mode resolves equal statistics. With four automatic criteria the
// provider's rank is authoritative unless it reports a shared rank.
import {createHash} from 'node:crypto';
import {validTieBreaks,swissRankingKeys} from './settings.mjs';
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

export function tieCases(t){
 if(!enabled(t))return [];const out=[];for(const source of sources(t))if(source?.kind==='swiss'){const data=inspect(t,source,null);if(data)out.push(...data.cases);}return out;
}

// Authorization (Owner/Admin + existing AAL2) belongs to the transaction
// caller. This pure function accepts only that caller's server-owned actor ID.
export function recordTieOrder(t,input={},actorId){
 const {key,order}=object(input)?input:{};
 if(!enabled(t))fail('API_MANUAL_TIE_NOT_ENABLED');if(!id(actorId))fail('AUTH_REQUIRED');
 if(t.status!=='live'||t.stage!=='swiss'||t.apiGroups?.status!=='live'||t.apiGroups.finalSource)fail('API_SWISS_STAGE_REQUIRED');
 if(typeof key!=='string'||!/^[0-9a-f]{64}$/.test(key))fail('API_MANUAL_TIE_CASE_CHANGED');
 const current=tieCases(t).find(c=>c.key===key);if(!current)fail('API_MANUAL_TIE_CASE_CHANGED');if(!validOrder(order,current.ids))fail('API_INVALID_TIE_ORDER');
 if(t.manualTieOrders!=null&&!object(t.manualTieOrders))fail('API_INVALID_TIE_ORDER');
 const record={order:[...order],actorId,at:new Date().toISOString()};t.manualTieOrders||={};t.manualTieOrders[key]=record;return structuredClone(record);
}

export function orderedRows(t,source,rows,{requireDecision=false}={}){
 if(!Array.isArray(rows))fail('CHALLONGE_INVALID_STANDINGS');const out=rows.slice();if(!enabled(t)||source?.kind==='elimination')return out;
 if(source?.kind!=='swiss'){if(requireDecision)fail('CHALLONGE_INVALID_STANDINGS');return out;}
 const data=inspect(t,source,rows,{strict:requireDecision});if(!data)return out;
 const byLocal=new Map(rows.map(row=>[data.mapping.get(row.participantId),row]));
 for(const c of data.cases){if(requireDecision&&c.required&&!c.order)fail('API_QUALIFIER_TIE_REQUIRES_RULING');if(c.order)out.splice(c.start-1,c.ids.length,...c.order.map(localID=>byLocal.get(localID)));}
 return out;
}
