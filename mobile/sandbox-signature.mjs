// Isolated Node equivalent of existing worker.ts validSignature; no production changes.
import {createHmac,timingSafeEqual} from 'node:crypto';
export function signature(params,key){
  const seen=new Set(),values=[];
  for(const[k,v]of params){if(seen.has(k))throw Error('DUPLICATE_PARAMETER');seen.add(k);if(k!=='x_signature')values.push(k.replace(/[\[\]]/g,'')+v);}
  values.sort((a,b)=>a.toLowerCase()<b.toLowerCase()?-1:a.toLowerCase()>b.toLowerCase()?1:0);
  return createHmac('sha256',key).update(values.join('|')).digest('hex');
}
export function validSignature(params,key){
  const sig=params.get('x_signature');if(!key||!sig||!/^[a-f0-9]{64}$/i.test(sig))return false;
  try{return timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(signature(params,key),'hex'));}catch{return false;}
}
