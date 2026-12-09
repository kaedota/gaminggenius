import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';
const token=process.env.GH_TOKEN,repo=process.env.GITHUB_REPOSITORY,sha=process.env.GITHUB_SHA;
const duration=90*60*1000;
async function status(state,target,description){
 const r=await fetch('https://api.github.com/repos/'+repo+'/statuses/'+sha,{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json'},body:JSON.stringify({state,context:'gg/pwa-device-preview',target_url:target,description})});
 if(!r.ok)throw Error('Cannot publish preview status: '+r.status);
}
await status('pending','https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Starting isolated device preview');
const page='download/index.html';
let html=await fs.readFile(page,'utf8');
html=html.replace('<h1>Gaming Genius App</h1>','<h1>Gaming Genius · iPhone / Android 内测</h1><section style="border:2px solid #ff0046;padding:16px;margin:20px 0"><strong>独立限时测试 · 官网不受影响</strong><p>先测试安装、公开页面和手机版面。这里仍引用原有后台；暂不测试付款、充值、TAC 或设备控制。Google 登录回跳及部分限域接口尚未配置到这个临时域名。</p><p>iPhone：Safari → 分享 → 添加到主屏幕。Android：Chrome → 安装应用／添加到主屏幕。</p></section>');
await fs.writeFile(page,html);
const server=spawn(process.execPath,['mobile/device-preview-server.mjs'],{stdio:'inherit'});
// Public-site installation preview only. GG account/API authorization is unchanged.
// An external Access broker can be installed instead of GG on iOS; keep it out of this preview.
const tunnel=spawn('/tmp/cloudflared',['tunnel','--url','http://127.0.0.1:4174','--protocol','http2','--no-autoupdate'],{stdio:['ignore','pipe','pipe']});
let announced=false,resolveURL,rejectURL;const urlReady=new Promise((r,j)=>{resolveURL=r;rejectURL=j});let log='';
function read(chunk){const value=chunk.toString();process.stdout.write(value);log=(log+value).slice(-10000);const match=log.match(/https:\/\/([a-z0-9]+-)+[a-z0-9]+\.trycloudflare\.com/);if(match&&!announced){announced=true;resolveURL(match[0]);}}
tunnel.stdout.on('data',read);tunnel.stderr.on('data',read);tunnel.on('exit',code=>{if(!announced)rejectURL(Error('Tunnel exited '+code));});
let activeURL;
try{
 activeURL=await Promise.race([urlReady,new Promise((_,j)=>setTimeout(()=>j(Error('No tunnel URL after 90 seconds')),90000))]);
 const expires=new Date(Date.now()+duration).toISOString(),install=activeURL+'/download/';
 let checked=false;
 for(let n=0;n<30;n++){
  try{
   const r=await fetch(install,{redirect:'manual'});
   if(r.status!==200)throw Error('Install page '+r.status);
   const body=await r.text();if(!body.includes('Gaming Genius · iPhone / Android 内测')||!body.includes('rel="apple-touch-icon"'))throw Error('Not the GG installation page');
   const m=await fetch(activeURL+'/manifest.webmanifest',{redirect:'manual'});if(m.status!==200)throw Error('Manifest unavailable');const manifest=await m.json();
   if(manifest.name!=='Gaming Genius'||manifest.display!=='standalone'||!manifest.start_url.startsWith('/index.html'))throw Error('Invalid install metadata');
   for(const file of ['/mobile/icons/apple-touch-icon.png','/mobile/icons/icon-192.png','/sw.js','/index.html?source=pwa']){const a=await fetch(activeURL+file,{redirect:'manual'});if(a.status!==200)throw Error('Unavailable '+file);await a.arrayBuffer();}
   checked=true;break;
  }catch(e){console.log('Waiting for HTTPS preview: '+e.message);await new Promise(r=>setTimeout(r,2000));}
 }
 if(!checked)throw Error('HTTPS PWA installation checks failed');
 await fs.appendFile(process.env.GITHUB_STEP_SUMMARY,'## Isolated GG device preview\n\n'+install+'\n\nExpires approximately '+expires+'. Unlisted public-page installation preview; no Cloudflare email gate. GG authorization unchanged. Production site unchanged.\n');
 await status('success',install,'iPhone/Android preview; expires '+expires.slice(11,16)+' UTC');
 console.log('GG_DEVICE_PREVIEW '+JSON.stringify({install,expires,productionChanged:false}));
 await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,duration);tunnel.once('exit',code=>{clearTimeout(timer);reject(Error('Tunnel ended '+code));});server.once('exit',code=>{clearTimeout(timer);reject(Error('Server ended '+code));});});
}finally{
 tunnel.kill('SIGTERM');server.kill('SIGTERM');
 await status('error','https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Preview ended; restart device preview for a new URL');
}
