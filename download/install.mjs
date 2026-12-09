import {installed} from '../mobile/pwa.mjs';
const ua=navigator.userAgent;
const apple=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const android=/Android/.test(ua);
document.getElementById(apple?'apple':android?'android':'desktop').hidden=false;
document.getElementById('test-url').textContent=location.origin+'/download/';
let promptEvent;
function reflectInstalled(){if(installed()){document.getElementById('installed').hidden=false;document.getElementById('install').hidden=true;document.getElementById('install-help').hidden=true;}}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;if(!installed())document.getElementById('install').hidden=false;});
document.getElementById('install').onclick=async()=>{if(!promptEvent)return;await promptEvent.prompt();await promptEvent.userChoice;promptEvent=null;document.getElementById('install').hidden=true;};
window.addEventListener('appinstalled',reflectInstalled);reflectInstalled();
fetch('/mobile/app-version.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json();}).then(v=>{
  // Never invent an APK, version hash or size before a successful build.
  if(typeof v.apk!=='string'||!v.apk.startsWith('/mobile/builds/')||!Number.isInteger(v.bytes)||v.bytes<=0||!/^[a-f0-9]{64}$/.test(v.sha256||''))return;
  const link=document.getElementById('apk');link.href=v.apk;link.hidden=false;document.getElementById('apk-state').textContent=`Internal ${v.version} · ${(v.bytes/1024/1024).toFixed(2)} MB · SHA256 ${v.sha256}`;
}).catch(()=>{});
