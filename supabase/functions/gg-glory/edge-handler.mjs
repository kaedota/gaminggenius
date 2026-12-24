import {resolveJudgeLogin} from './core/server/judge-login.mjs';
import {createHash} from 'node:crypto';
import {authenticateGG} from './core/server/auth.mjs';
import {roomService} from './core/server/service.mjs';
import {gloryService} from './core/glory/store.mjs';
import {makeSynchronizer} from './core/glory/sync.mjs';
import {productionProvider} from './provider.mjs';
import {pushRuntime} from './push-runtime.mjs';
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
// Only successful reads share a bounded 15s token-hash cache. Every mutation
// revalidates Auth/RPC and current SQL permissions. Tokens are never retained.
export function authReader(authenticate=authenticateGG,{now=Date.now,ttl=15000,max=128}={}){
 const cache=new Map();return async(header,cacheable,sourceWrite=false)=>{
  if(!header)return null;const hash=createHash('sha256').update(header).digest('hex'),entry=cache.get(hash);
  if(!sourceWrite&&cacheable&&entry&&entry.until>now())return entry.actor;
  const actor=await authenticate(header,{skipDashboard:sourceWrite});
  if(!sourceWrite&&cacheable&&actor){if(cache.size>=max)cache.delete(cache.keys().next().value);cache.set(hash,{actor,until:now()+ttl});}
  else cache.delete(hash);
  return actor;
 };
}
export function createHandler(repo,{key='',readQueueX=null,autoQueueX=null,authenticate=authenticateGG,push={},waitUntil=promise=>promise.catch(()=>{}),fetchImpl=fetch}={}){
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
    if(autoQueueX)try{return json(200,await autoQueueX.list());}catch{/* Retry without disclosing upstream errors. */}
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
   // Check the full viewer-specific response after authorization. A room revision
   // alone cannot represent roster changes, chat moderation, or a different view.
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
    // Do not hold a room transaction across provider I/O. Cache only the
    // board across viewers, never their chat, permissions or private data.
    if(result.queuex?.auto){
     if(!autoQueueX)fail('PUBLIC_EVENT_REQUIRED');
     const listing=await autoQueueX.resolve(result);
     listingUntil=listing.until;
     result.title=listing.event.name;
     if(input.before==null)result.queuexBoard=await autoQueueX.read(result);
    }else if(result.queuex&&input.before==null){
     result.queuexBoard=null;
     if(readQueueX)try{result.queuexBoard=await readQueueX(result);}catch{/* Chat stays available. */}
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
   // Finishes and corrections never enqueue a call. Avoid occupying the single
   // SQL connection with a push scan between points. Calls still flush at once
   // and room polling, heartbeats and other actions keep servicing retries.
   const pointOnly=sourceWrite&&['finish','void_finish'].includes(input.command.operation?.type);
   if(notifications.enabled&&!pointOnly)waitUntil(notifications.flush(3));
   return reply(result);
  }catch(error){const safe=safeError(error);return json(safe.status,safe.body);}
 };
}
