import gg from '/member-test/config.js';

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
