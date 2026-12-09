import fs from 'node:fs/promises';
import {spawn,spawnSync} from 'node:child_process';
const token=process.env.GH_TOKEN,repo=process.env.GITHUB_REPOSITORY,sha=process.env.GITHUB_SHA;
const duration=90*60*1000;
async function status(state,target,description){
 const r=await fetch('https://api.github.com/repos/'+repo+'/statuses/'+sha,{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},body:JSON.stringify({state,context:'gg/pwa-device-preview',target_url:target,description})});
 if(!r.ok)throw Error('Cannot publish preview status: '+r.status);
}
await status('pending','https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Starting isolated device preview');
let html=await fs.readFile('download/index.html','utf8');
html=html.replace('<!-- gg-preview-notice -->','<section class="preview-notice"><strong>Gaming Genius · iPhone / Android 内测</strong><p>独立测试入口，官网不受影响。暂不进行真实付款、充值、TAC 或设备控制；部分限域接口及 Google 回跳仍待验收。</p></section>');
await fs.writeFile('download/index.html',html);
const server=spawn(process.execPath,['mobile/device-preview-server.mjs'],{stdio:'inherit'});
let tunnel;
async function startTunnel(){
 for(let attempt=0;attempt<3;attempt++){
  const process=spawn('/tmp/cloudflared',['tunnel','--url','http://127.0.0.1:4174','--protocol','http2','--no-autoupdate'],{stdio:['ignore','pipe','pipe']});
  let log='',done=false;
  try{
   const url=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{if(!done){done=true;process.kill();reject(Error('No tunnel URL after 90 seconds'));}},90000);
    const read=chunk=>{const value=chunk.toString();globalThis.process.stdout.write(value);log=(log+value).slice(-16000);const match=log.match(/https:\/\/([a-z0-9]+-)+[a-z0-9]+\.trycloudflare\.com/);if(match&&!done){done=true;clearTimeout(timer);resolve(match[0]);}};
    process.stdout.on('data',read);process.stderr.on('data',read);
    process.once('exit',code=>{if(!done){done=true;clearTimeout(timer);reject(Error(/status 429/.test(log)?'TUNNEL_RATE_LIMITED':'Tunnel exited '+code));}});
   });
   return{tunnel:process,url};
  }catch(e){
   process.kill();
   if(e.message!=='TUNNEL_RATE_LIMITED'||attempt===2)throw e;
   const pause=120000*(attempt+1);console.log('Provider rate limited; waiting '+pause/1000+' seconds before retry.');await new Promise(r=>setTimeout(r,pause));
  }
 }
}
try{
 const connection=await startTunnel();tunnel=connection.tunnel;const activeURL=connection.url,install=activeURL+'/download/';
 const qr=spawnSync('python',['mobile/generate-install-qr.py','--url',install,'--output','download/preview-qr.svg'],{stdio:'inherit'});
 if(qr.status!==0)throw Error('Preview QR generation failed');
 let checked=false;
 for(let n=0;n<90;n++){
  try{
   const r=await fetch(install,{redirect:'manual'});if(r.status!==200)throw Error('Install page '+r.status);
   const body=await r.text();if(!body.includes('Gaming Genius · iPhone / Android 内测')||!body.includes('rel="apple-touch-icon"'))throw Error('Not the GG installation page');
   const m=await fetch(activeURL+'/manifest.webmanifest',{redirect:'manual'});if(m.status!==200)throw Error('Manifest unavailable');const manifest=await m.json();
   if(manifest.name!=='Gaming Genius'||manifest.display!=='standalone'||!manifest.start_url.startsWith('/index.html'))throw Error('Invalid installation metadata');
   for(const file of ['/mobile/icons/apple-touch-icon.png','/mobile/icons/icon-192.png','/sw.js','/index.html?source=pwa']){const a=await fetch(activeURL+file,{redirect:'manual'});if(a.status!==200)throw Error('Unavailable '+file);await a.arrayBuffer();}
   const q=await fetch(activeURL+'/download/preview-qr.svg');if(q.status!==200||!(await q.text()).includes(install))throw Error('Preview QR is not the current test URL');
   checked=true;break;
  }catch(e){console.log('Waiting for HTTPS preview: '+e.message+' '+(e.cause?.code||'')+' '+(e.cause?.message||''));await new Promise(r=>setTimeout(r,2000));}
 }
 if(!checked)throw Error('HTTPS PWA installation checks failed');
 const expires=new Date(Date.now()+duration).toISOString();
 await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'## Isolated GG device preview\n\n'+install+'\n\nExpires approximately '+expires+'. Test QR points to this URL, not the unpublished production installer. Production unchanged.\n');
 await status('success',install,'iPhone/Android preview; expires '+expires.slice(11,16)+' UTC');
 console.log('GG_DEVICE_PREVIEW '+JSON.stringify({install,expires,productionChanged:false}));
 await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,duration);tunnel.once('exit',code=>{clearTimeout(timer);reject(Error('Tunnel ended '+code));});server.once('exit',code=>{clearTimeout(timer);reject(Error('Server ended '+code));});});
}finally{
 tunnel?.kill('SIGTERM');server.kill('SIGTERM');
 await status('error','https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Preview ended; restart device preview for a new URL');
}
