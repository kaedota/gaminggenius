import {chromium} from 'playwright';
import fs from 'node:fs/promises';
const browser=await chromium.launch({headless:true});
const rows=[];
// No sign-in, payment, SMS, inventory or equipment mutations in these smoke checks.
for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
 const context=await browser.newContext({viewport});
 const page=await context.newPage();
 for(const route of ['/download/','/index.html','/shop.html','/member-test/index.html?mode=login','/member-test/booking.html','/member-test/play-passes.html','/member-test/join.html','/weekend-camp.html','/live.html']){
  const errors=[];const onError=e=>errors.push(e.message);page.on('pageerror',onError);
  await page.goto('http://127.0.0.1:4173'+route,{waitUntil:'domcontentloaded'});
  await page.waitForTimeout(1200);
  rows.push({route,width:viewport.width,title:await page.title(),overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),pwaMetadata:await page.locator('link[rel=manifest]').count()>0,errors});
  page.off('pageerror',onError);
 }
 await context.close();
}
const context=await browser.newContext();const page=await context.newPage();await page.goto('http://127.0.0.1:4173/download/');await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller);await fetch('http://127.0.0.1:4173/__gg_test/disconnect',{method:'POST'});await page.goto('http://127.0.0.1:4173/member-test/booking.html').catch(()=>{});const offlineText=await page.locator('body').innerText();const offlineFallback=offlineText.includes('No transaction status can be confirmed');console.log(JSON.stringify({offlineFallback,offlineText}));await context.close();await browser.close();
await fs.mkdir('mobile-artifacts',{recursive:true});await fs.writeFile('mobile-artifacts/browser-smoke.json',JSON.stringify({rows,offlineFallback,scope:'Read-only smoke checks; not transaction or physical-device acceptance'},null,2));
if(!offlineFallback)throw Error('Offline fallback not shown');
console.log(JSON.stringify({pages:rows.length,overflow:rows.filter(x=>x.overflow).map(x=>({route:x.route,width:x.width})),runtimeErrors:rows.filter(x=>x.errors.length),offlineFallback},null,2));
