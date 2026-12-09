import config from '../member-test/config.js';
import fs from 'node:fs/promises';
const out={checkedAt:new Date().toISOString(),scope:'Production read-only/unauthorized checks only; no login, TAC, payment creation, booking, credit or equipment command',checks:[]};
const headers={apikey:config.publishableKey,Origin:'https://gaminggenius.my','Content-Type':'application/json'};
async function read(path,body){const r=await fetch(config.supabaseUrl+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});return{status:r.status,data:await r.json()};}
try{
 const auth=await read('/auth/v1/settings');out.checks.push({name:'Auth provider settings',status:auth.status,google:auth.data.external?.google,email:auth.data.external?.email});
 const catalog=await read('/rest/v1/rpc/gg_booking_catalog',{});out.checks.push({name:'Booking public catalog',status:catalog.status,enabled:catalog.data.enabled,timezone:catalog.data.timezone,stationCount:catalog.data.stations?.length});
 for(const [route,action] of [['gg-pospal','guest_status'],['gg-shop','booking_mine']]){
  const r=await read('/functions/v1/'+route,{action});const denied=[400,401,403].includes(r.status)&&!!r.data.error;out.checks.push({name:route+' unauthorized '+action,status:r.status,error:r.data.error,denied});if(!denied)throw Error('Unauthenticated data access unexpectedly accepted');
 }
 if(auth.status!==200||catalog.status!==200)throw Error('Live configuration check failed');
}catch(e){out.error=e.message;process.exitCode=1;}
await fs.mkdir('release-checks',{recursive:true});await fs.writeFile('release-checks/live-readonly.json',JSON.stringify(out,null,2));console.log('GG_LIVE_READONLY '+JSON.stringify(out));
