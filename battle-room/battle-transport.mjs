import {apiConfiguration,gloryFetch} from '/glory/api-config.mjs?v=20261215-region';
const actions=new Set(['state','heartbeat','command','identity','judge_claim','push_config','push_subscribe','push_unsubscribe']);
export function createBattleAPI({getToken=()=>null,getPreviewToken=()=>null,getRoomId,fetchImpl=fetch,timeoutMs=(action,data)=>action==='command'&&!(data.fastScore===true&&data.command?.type==='source'&&data.command.operation?.type==='finish')?180000:25000}={}){
 // One in-memory copy of the last server projection. Never persist accounts,
 // names or scores locally or reuse the UI's mutable view as a server response.
 let previous=null;
 return async(action,data={})=>{
  if(!actions.has(action))throw Object.assign(Error('PRODUCTION_ACTION_UNAVAILABLE'),{http:true});
  const {endpoint,publicKey}=apiConfiguration(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),typeof timeoutMs==='function'?timeoutMs(action,data):timeoutMs);
  try{
   const token=getToken(),input={...data,roomId:getRoomId(),scope:'room',action};
   const poll=action==='state'&&input.before==null;
   if(previous&&token!==previous.token)previous=null;
   const cached=poll?previous:null;
   if(poll)input.ifRoomDigest=cached?.digest||'';
   const response=await gloryFetch(fetchImpl,endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:publicKey,...(token?{Authorization:'Bearer '+token}:{})},credentials:'omit',cache:'no-store',signal:controller.signal,body:JSON.stringify(input)});
   if(action==='command'&&(response.status===408||response.status>=500))throw Error('GG_BATTLE_REQUEST_UNCERTAIN');
   const body=await response.json();
   if(getToken()!==token)throw Object.assign(Error('GG_SESSION_CHANGED'),{http:true});
   if(!response.ok)throw Object.assign(Error(body?.error||'GG_REQUEST_FAILED'),{http:true,providerStatus:body?.providerStatus,providerDetail:body?.providerDetail});
   if(poll&&body.unchanged===true){
    if(!cached||cached.digest!==body.roomDigest||body.id!==input.roomId)throw Error('INVALID_SNAPSHOT');
    return JSON.parse(cached.json);
   }
   if(poll&&body.id===input.roomId&&/^[a-f0-9]{64}$/.test(body.roomDigest||'')){
    previous={token,digest:body.roomDigest,json:JSON.stringify(body)};
   }
   return body;
  }catch(error){if(error.http)throw error;throw Error(['command','judge_claim','push_subscribe','push_unsubscribe'].includes(action)?'GG_BATTLE_REQUEST_UNCERTAIN':controller.signal.aborted?'GG_REQUEST_TIMEOUT':'GG_CONNECTION_FAILED');}
  finally{clearTimeout(timer);}
 };
}
