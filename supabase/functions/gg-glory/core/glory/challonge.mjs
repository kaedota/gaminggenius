// Server-only. External writes are gated by real GG Owner/Admin MFA and an explicit tournament allowlist.
import {createHash} from 'node:crypto';
import {normalizeStandings} from './standings.mjs';
const fail=c=>{throw Error(c);};const BASE='https://api.challonge.com/v2.1/';
export function sourceSlug(value){if(typeof value!=='string')fail('INVALID_CHALLONGE_SLUG');let slug=value.trim();if(slug.startsWith('https://')){const u=new URL(slug);if(u.hostname!=='challonge.com'||u.search||u.hash)fail('INVALID_CHALLONGE_SLUG');slug=u.pathname.replace(/^\/+|\/+$/g,'');}if(!/^[A-Za-z0-9_-]{1,100}$/.test(slug))fail('INVALID_CHALLONGE_SLUG');return slug;}
export function makeChallonge({key,allowed=[],fetchImpl=fetch}){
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
export function normalize(slug,t,p,ms){
 const a=t?.attributes;if(!a||!['swiss','single elimination'].includes(a.tournament_type)||a.group_stage_enabled&&a.group_stage_options?.stage_type!=='swiss')fail('CHALLONGE_UNSUPPORTED_FORMAT');
 const entries=p.map(e=>{if(!/^\d+$/.test(String(e.id))||typeof e.attributes?.name!=='string')fail('CHALLONGE_INVALID_PARTICIPANT');return{id:String(e.id),displayName:e.attributes.name,seed:e.attributes.seed,externalId:typeof e.attributes.misc==='string'?e.attributes.misc:null,groupId:e.attributes.group_id??null,rank:e.attributes.final_rank||null,statistics:{points:e.attributes.points??null,wins:e.attributes.wins??null,losses:e.attributes.losses??null,ties:e.attributes.ties??null}};});
 const matches=normalizeMatches(a,entries,ms);
 return{id:String(t.id),slug,title:a.name,state:a.state,format:a.group_stage_enabled?'swiss_cut':a.tournament_type==='swiss'?'swiss':'elimination',settings:{groupStage:a.group_stage_options||null,swiss:a.swiss_options||null,matchOptions:a.match_options||null,tieBreaks:a.tie_breaks||[]},entries,matches,syncedAt:new Date().toISOString()};
}
// Match detail and score responses use the same representation as list rows.
// Never infer a missing player, winner or score from the outgoing request.
export function singleMatch(remote,response){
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
export const sourceFingerprint=m=>createHash('sha256').update(JSON.stringify([m.id,m.a,m.b,m.scoreA,m.scoreB,m.winner,m.status])).digest('hex');
