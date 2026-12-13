import {apiConfiguration} from '/glory/api-config.mjs';
const actions=new Set(['state','heartbeat','command','identity','judge_claim','push_config','push_subscribe','push_unsubscribe']);
export function createBattleAPI({getToken=()=>null,getPreviewToken=()=>null,getRoomId,fetchImpl=fetch,timeoutMs=action=>action==='command'?180000:25000}={}){
 return async(action,data={})=>{
  if(!actions.has(action))throw Object.assign(Error('PRODUCTION_ACTION_UNAVAILABLE'),{http:true});
  const {endpoint,publicKey}=apiConfiguration(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),typeof timeoutMs==='function'?timeoutMs(action):timeoutMs);
  try{
   const token=getToken(),response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:publicKey,...(token?{Authorization:'Bearer '+token}:{})},credentials:'omit',cache:'no-store',signal:controller.signal,body:JSON.stringify({...data,roomId:getRoomId(),scope:'room',action})});
   const body=await response.json();
   if(getToken()!==token)throw Object.assign(Error('GG_SESSION_CHANGED'),{http:true});
   if(!response.ok)throw Object.assign(Error(body?.error||'GG_REQUEST_FAILED'),{http:true,providerStatus:body?.providerStatus,providerDetail:body?.providerDetail});
   return body;
  }catch(error){if(error.http)throw error;throw Error(['command','judge_claim','push_subscribe','push_unsubscribe'].includes(action)?'GG_BATTLE_REQUEST_UNCERTAIN':controller.signal.aborted?'GG_REQUEST_TIMEOUT':'GG_CONNECTION_FAILED');}
  finally{clearTimeout(timer);}
 };
}
