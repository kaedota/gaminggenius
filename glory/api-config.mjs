import gg from '/member-test/config.js';

// Keep database-heavy Glory Go requests close to this project's Mumbai database.
// After a gateway/network failure, let Supabase route subsequent calls. Never replay a write.
let defaultRoutingUntil=0;
export async function gloryFetch(fetchImpl,endpoint,options){
 const regional=Date.now()>=defaultRoutingUntil;
 try{
  const response=await fetchImpl(regional?endpoint+'?forceFunctionRegion=ap-south-1':endpoint,options);
  if(regional&&response.status>=500)defaultRoutingUntil=Date.now()+60000;
  return response;
 }catch(error){
  if(regional)defaultRoutingUntil=Date.now()+60000;
  throw error;
 }
}
const PROJECT='https://fpogdariltzvqzbhrhnl.supabase.co';
function publicKey(key){
 if(typeof key!=='string')return false;
 if(key.startsWith('sb_publishable_'))return true;
 try{return JSON.parse(atob(key.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).role==='anon';}catch{return false;}
}
export function apiConfiguration(){
 if(gg?.enabled!==true||gg.supabaseUrl!==PROJECT||!publicKey(gg.publishableKey))throw Error('GG_PUBLIC_CONFIG_INVALID');
 return{endpoint:PROJECT+'/functions/v1/gg-glory',publicKey:gg.publishableKey};
}
