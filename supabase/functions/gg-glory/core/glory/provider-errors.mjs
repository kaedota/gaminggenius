// Store only bounded, sanitized provider diagnostics. No credential, URL,
// response object, request header or arbitrary stack enters a journal.
export function providerErrorMetadata(error,{secret=''}={}){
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
