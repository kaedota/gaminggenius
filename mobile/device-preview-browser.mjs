import {chromium,webkit,devices} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const headers={Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'};
const api='https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY;
let url;
for(let n=0;n<180;n++){
 const r=await fetch(api+'/commits/'+process.env.GITHUB_SHA+'/status',{headers});if(!r.ok)throw Error('Cannot read preview status '+r.status);
 const p=(await r.json()).statuses.find(x=>x.context==='gg/pwa-device-preview'&&x.state==='success');
 if(p){url=p.target_url;break;}await new Promise(r=>setTimeout(r,3000));
}
if(!url||!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/download\/$/.test(url))throw Error('No current preview URL');
await fs.mkdir('preview-checks',{recursive:true});
const checks=[];
for(const [engine,device,label] of [[webkit,devices['iPhone 13'],'iphone-webkit'],[chromium,devices['Pixel 7'],'android-chromium']]){
 const b=await engine.launch();
 try{
  const context=await b.newContext(device),page=await context.newPage();
  const r=await page.goto(url,{waitUntil:'networkidle',timeout:60000});
  assert.equal(r.status(),200);assert.equal(new URL(page.url()).origin,new URL(url).origin);
  assert.ok((await page.locator('h1').innerText()).includes('Gaming Genius'));
  assert.equal(await page.locator('link[rel=manifest]').count(),1);
  const manifestURL=await page.locator('link[rel=manifest]').getAttribute('href');
  const m=await context.request.get(new URL(manifestURL,url).href);assert.equal(m.status(),200);
  const manifest=await m.json();assert.equal(manifest.name,'Gaming Genius');assert.equal(manifest.display,'standalone');
  const icon=await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const image=await context.request.get(new URL(icon,url).href);assert.equal(image.status(),200);assert.match(image.headers()['content-type'],/image\/png/);
  await page.screenshot({path:'preview-checks/'+label+'-install.png',fullPage:true});
  const start=new URL(manifest.start_url,url).href;
  await page.goto(start,{waitUntil:'domcontentloaded',timeout:60000});
  assert.equal(new URL(page.url()).origin,new URL(url).origin);assert.ok(!page.url().includes('cloudflareaccess'));
  assert.ok(!(await page.locator('body').innerText()).includes('Log in to Auth Broker Authentication Path'));
  await page.screenshot({path:'preview-checks/'+label+'-start.png',fullPage:true});
  checks.push({browser:label,installPage:200,manifest:200,appleIcon:200,startPage:page.url(),externalEmailRedirect:false,scope:'Browser engine simulation; home-screen installation still needs the physical phone'});
 }finally{await b.close();}
}
await fs.writeFile('preview-checks/results.json',JSON.stringify(checks,null,2));
console.log('GG_MOBILE_PREVIEW_CHECKS '+JSON.stringify(checks));
const s=await fetch(api+'/statuses/'+process.env.GITHUB_SHA,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({state:'success',context:'gg/pwa-preview-health',target_url:url,description:'iPhone WebKit + Android Chromium: GG start, manifest and icons passed'})});
if(!s.ok)throw Error('Cannot save health status '+s.status);
