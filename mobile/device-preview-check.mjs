import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const server=spawn(process.execPath,['mobile/device-preview-server.mjs'],{stdio:'inherit'});
try{
 let ready=false;for(let n=0;n<50;n++){try{const r=await fetch('http://127.0.0.1:4174/download/');if(r.ok){ready=true;break;}}catch{}await delay(100);}
 assert.ok(ready,'preview started');
 for(const p of ['/download/','/index.html','/shop.html','/manifest.webmanifest','/sw.js','/mobile/offline.html','/mobile/icons/icon-192.png']){
  const r=await fetch('http://127.0.0.1:4174'+p);assert.equal(r.status,200,p);assert.match(r.headers.get('x-robots-tag'),/noindex/);
 }
 for(const p of ['/.git/config','/supabase/functions/gg-camp/index.ts','/android/app/build.gradle','/mobile/device-preview-session.mjs','/mobile/build-receipt.json']){
  assert.equal((await fetch('http://127.0.0.1:4174'+p)).status,404,p);
 }
 assert.equal((await fetch('http://127.0.0.1:4174/download/',{method:'POST'})).status,405);
 const a=await fetch('http://127.0.0.1:4174/mobile/builds/Gaming-Genius-0.1.0-internal-debug.apk',{headers:{Range:'bytes=0-3'}});
 assert.equal(a.status,206);assert.equal((await a.arrayBuffer()).byteLength,4);
 console.log('GG_DEVICE_SERVER_CHECKS_PASSED');
}finally{server.kill('SIGTERM');}
