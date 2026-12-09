import {spawn} from 'node:child_process';import fs from 'node:fs/promises';
import {database} from './db.mjs';import {seed} from './seed.mjs';import {roomService} from './service.mjs';import {makeServer} from './http.mjs';
const repo=await database();await seed(repo,128);let activeURL,tunnel;const server=makeServer(roomService(repo),{root:new URL('../',import.meta.url),allowDemo:true,publicOrigin:()=>activeURL});await new Promise(r=>server.listen(4187,'127.0.0.1',r));
async function status(state,url,description){const r=await fetch('https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+'/statuses/'+process.env.GITHUB_SHA,{method:'POST',headers:{Authorization:'Bearer '+process.env.GH_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({state,context:'gg/battle-room-preview',target_url:url,description})});if(!r.ok)throw Error('STATUS_FAILED');}
try{
 await status('pending','https://github.com/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Starting isolated Battle Room; production unchanged');
 for(let attempt=0;attempt<3;attempt++){
  tunnel=spawn('/tmp/cloudflared',['tunnel','--url','http://127.0.0.1:4187','--protocol','http2','--no-autoupdate'],{stdio:['ignore','pipe','pipe']});
  try{activeURL=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('TUNNEL_TIMEOUT')),90000);const read=c=>{log=(log+c.toString()).slice(-16000);const m=log.match(/https:\/\/([a-z0-9]+-)+[a-z0-9]+\.trycloudflare\.com/);if(m){clearTimeout(timer);resolve(m[0]);}};tunnel.stderr.on('data',read);tunnel.stdout.on('data',read);tunnel.once('exit',()=>{clearTimeout(timer);reject(Error(/429|Too Many Requests/i.test(log)?'RATE_LIMITED':'TUNNEL_ENDED'));});});break;}
  catch(e){tunnel.kill();if(e.message!=='RATE_LIMITED'||attempt===2)throw e;console.log('Waiting before retrying provider rate limit');await new Promise(r=>setTimeout(r,120000*(attempt+1)));}
 }
 console.log('BATTLE_ROOM_TUNNEL '+activeURL);let ready=false;for(let n=0;n<100;n++){try{const r=await fetch(activeURL+'/battle-room/',{redirect:'manual',signal:AbortSignal.timeout(5000)});if(r.status===200&&(await r.text()).includes('GG Battle Room')){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,1500));}if(!ready)throw Error('PREVIEW_UNAVAILABLE');
 const expires=new Date(Date.now()+90*60000).toISOString(),url=activeURL+'/battle-room/?tournament=weekly-preview';
 await status('success',url,'Isolated preview; expires '+expires.slice(11,16)+' UTC');console.log('BATTLE_ROOM_READY '+JSON.stringify({url,expires,productionChanged:false}));
 await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'## GG Battle Room isolated preview\n\n'+url+'\n\nExpires '+expires+'. Demo identities and matches only. Real GG login uses existing Auth; unapproved accounts stay read-only. No production deploy.\n');
 await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,90*60000);tunnel.once('exit',()=>{clearTimeout(timer);reject(Error('TUNNEL_ENDED'));});});
}finally{tunnel?.kill();await new Promise(r=>server.close(r));await repo.close();}
