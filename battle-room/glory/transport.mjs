// A timeout never means a write was cancelled on the server. Never auto-retry.
export function createAPI({getToken=()=>null,fetchImpl=fetch,timeoutMs=action=>['remote','sync'].includes(action)?45000:20000}={}) {
  return async function api(action,data={}) {
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),action==='remote'&&String(data.operation||'').startsWith('native_')?180000:action==='native_auth'?45000:typeof timeoutMs==='function'?timeoutMs(action):timeoutMs);
    try {
      const token=getToken();
      const response=await fetchImpl('/glory/api/'+action,{
        method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
        body:JSON.stringify(data),credentials:'same-origin',signal:controller.signal,
      });
      const result=await response.json();
      if(!response.ok){const error=Error(typeof result?.error==='string'?result.error:'GG_REQUEST_FAILED');error.serverResponse=true;throw error;}
      return result;
    } catch(error) {
      if(error.serverResponse)throw error;
      throw Error(['remote','sync'].includes(action)?'CHALLONGE_NETWORK_UNCERTAIN':action==='command'?'GG_REQUEST_UNCERTAIN':controller.signal.aborted?'GG_REQUEST_TIMEOUT':'GG_CONNECTION_FAILED');
    } finally {clearTimeout(timer);}
  };
}
