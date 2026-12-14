import {apiConfiguration,gloryFetch} from './api-config.mjs?v=20261215-region';
const actions=new Set(['read','list','public_list','command','remote','connection','directory','directory_update','claim']);

// A timed-out provider write is uncertain and must never be automatically retried.
export function createAPI({getToken=()=>null,fetchImpl=fetch,timeoutMs=action=>action==='remote'?180000:25000}={}){
 return async function api(action,data={}){
  if(!actions.has(action))throw Error('SERVER_CONFIGURATION_REQUIRED');
  const {endpoint,publicKey}=apiConfiguration(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),typeof timeoutMs==='function'?timeoutMs(action):timeoutMs);
  try{
   const token=getToken(),response=await gloryFetch(fetchImpl,endpoint,{method:'POST',headers:{'Content-Type':'application/json',apikey:publicKey,...(token?{Authorization:'Bearer '+token}:{})},credentials:'omit',cache:'no-store',signal:controller.signal,body:JSON.stringify({...data,scope:'glory',action})});
   const result=await response.json();
   if(getToken()!==token)throw Object.assign(Error('GG_SESSION_CHANGED'),{serverResponse:true});
   if(!response.ok)throw Object.assign(Error(typeof result?.error==='string'?result.error:'GG_REQUEST_FAILED'),{serverResponse:true,providerStatus:result.providerStatus,providerDetail:result.providerDetail});
   return result;
  }catch(error){if(error.serverResponse)throw error;throw Error(action==='remote'?'CHALLONGE_NETWORK_UNCERTAIN':action==='command'?'GG_REQUEST_UNCERTAIN':controller.signal.aborted?'GG_REQUEST_TIMEOUT':'GG_CONNECTION_FAILED');}
  finally{clearTimeout(timer);}
 };
}
