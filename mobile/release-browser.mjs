import {chromium,webkit,devices} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
const origin='http://127.0.0.1:4173',supa='https://fpogdariltzvqzbhrhnl.supabase.co';
const uid='11111111-1111-4111-8111-111111111111',rechargeId='22222222-2222-4222-8222-222222222222',bookingId='33333333-3333-4333-8333-333333333333',orderId='44444444-4444-4444-8444-444444444444';
const user={id:uid,aud:'authenticated',role:'authenticated',email:'pwa-fixture@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z',app_metadata:{provider:'email',providers:['email']},user_metadata:{name:'PWA fixture'},created_at:'2026-01-01T00:00:00Z',identities:[]};
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),access=b64({alg:'HS256',typ:'JWT'})+'.'+b64({sub:uid,aud:'authenticated',role:'authenticated',aal:'aal1',exp:Math.floor(Date.now()/1000)+3600})+'.fixture-not-real';
const session={access_token:access,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,refresh_token:'fixture-not-a-real-refresh-token',user};
await fs.mkdir('release-checks',{recursive:true});
const results=[];
async function visible(page,selector){await page.waitForSelector(selector,{state:'visible',timeout:15000});}
async function login(page){
 await page.goto(origin+'/member-test/index.html?mode=login');
 await page.waitForFunction(()=>document.querySelector('#submit')&&!document.querySelector('#submit').disabled);
 await page.locator('#email').fill(user.email);await page.locator('#password').fill('FixtureOnly-NotARealPassword123');
 await page.locator('#submit').click();await visible(page,'#account');
}
for(const [engine,device,label] of [[webkit,devices['iPhone 13'],'iphone-webkit'],[chromium,devices['Pixel 7'],'android-chromium']]){
 const browser=await engine.launch();
 // Service workers can bypass Playwright routing. Business fixtures must never reach live APIs.
 // SW cache/offline behavior is covered by the separate worker tests and read-only smoke checks.
 const context=await browser.newContext({...device,timezoneId:'Asia/Kuala_Lumpur',serviceWorkers:'block'});
 await context.addInitScript(()=>localStorage.setItem('gg-language','en'));
 let authed=false,guestPaid=false,bookPaid=false,unallocated=false,networkFail=false,creates=[],bookingCreates=0,unknown=[],outboundBlocked=[],authRequests=[];
 let bDate='',startMinute=780;
 const tomorrow=new Date(Date.now()+86400000+8*3600000).toISOString().slice(0,10);
 function order(){return{id:orderId,state:bookPaid?(unallocated?'paid_unallocated':'paid'):'due',allocation_policy:'payment_success_only',total:2800,paid:bookPaid,booking_confirmed:bookPaid&&!unallocated,booking_id:bookPaid&&!unallocated?bookingId:null,pool:'PS5',business_date:bDate||tomorrow,start_minute:startMinute,minutes:60,people:2,bill_url:bookPaid?null:'https://www.billplz.com/bills/fixtureBooking',booking_payment_status:bookPaid?'paid':null,booking_status:bookPaid&&!unallocated?'confirmed':null,refund_state:unallocated?'review':null,requires_staff_review:unallocated};}
 function guest(){return{member:guestPaid?{name:'PWA fixture',number:'FIXTURE',balance:120,points:0}:null,minimum_cents:guestPaid?5000:10000,orders:creates.length?[{id:rechargeId,state:guestPaid?'settled':'due',cents:10000,bonus_cents:2000,total_cents:12000,bill_url:guestPaid?null:'https://www.billplz.com/bills/fixtureRecharge'}]:[]};}
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());
  if(u.pathname.includes('/auth/'))authRequests.push({method:req.method(),url:u.origin+u.pathname});
  if(u.origin===origin)return route.continue();
  if(u.hostname==='www.billplz.com')return route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><title>Fixture bank page — no real payment</title><h1>Isolated payment redirect fixture</h1>'});
  if(u.origin!==supa){outboundBlocked.push(u.hostname);return route.abort();}
  const response=(body,status=200)=>route.fulfill({status,headers:{'Content-Type':'application/json','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-api-version','Access-Control-Allow-Credentials':'true','Access-Control-Allow-Methods':'GET,POST,OPTIONS'},body:status===204?'':JSON.stringify(body)});
  if(req.method()==='OPTIONS')return response(null,204);
  const body=req.postDataJSON?.()||{};
  if(u.pathname==='/auth/v1/settings')return response({external:{google:true,email:true}});
  if(u.pathname==='/auth/v1/token'){authed=true;return response(session);}
  if(u.pathname==='/auth/v1/user')return response(authed?user:{message:'invalid token'},authed?200:401);
  if(u.pathname==='/auth/v1/logout'){authed=false;return response(null,204);}
  if(u.pathname==='/auth/v1/authorize')return route.fulfill({status:200,contentType:'text/html',body:'<h1>Google OAuth request captured; not sent to Google</h1>'});
  if(u.pathname.includes('/rest/v1/rpc/')){
   const name=u.pathname.split('/').at(-1);
   if(name==='gg_session')return response({role:'player',enabled:true});
   if(name==='gg_dashboard')return response({players:[],claims:[],feedback:[]});
   if(name==='gg_booking_catalog')return response({enabled:true,timezone:'Asia/Kuala_Lumpur',stations:['PS5','Switch'].flatMap(console=>[1,2,3].map(n=>({id:console+'-'+n,console,enabled:true}))),rates:['PS5','Switch'].flatMap(console=>[60,120,180].map(minutes=>({console,minutes,cents:minutes/60*(console==='PS5'?2800:2000)})))});
   if(name==='gg_booking_availability'){const date=body.p_date;return response({business_date:date,busy:[1,2].map(n=>({station_id:'PS5-'+n,start_at:date+'T00:00:00+08:00',end_at:date+'T23:59:00+08:00'}))});}
   if(name==='gg_booking_mine')return response([]);
   return response(null);
  }
  if(u.pathname.endsWith('/functions/v1/gg-shop')){
   if(body.action==='booking_catalog')return response({enabled:true,allocation_policy:'payment_success_only',pending_reserves_slot:false});
   if(body.action==='booking_mine')return response(bookingCreates?[order()]:[]);
   if(body.action==='booking_create'){bookingCreates++;bDate=body.date;startMinute=body.startMinute;return response(order());}
   if(body.action==='booking_refresh')return response(order());
   return response({error:'FIXTURE_UNSUPPORTED'},400);
  }
  if(u.pathname.endsWith('/functions/v1/gg-pospal')){
   if(body.action==='guest_start')return response({ok:true});
   if(body.action==='guest_verify')return body.code==='123456'?response(guest()):response({error:'TAC_INVALID'},400);
   if(body.action==='guest_status')return response(guest());
   if(body.action==='guest_refresh_recharge')return response({state:guestPaid?'settled':'due'});
   if(body.action==='guest_create_recharge'){
    creates.push({request:body.request_id,cents:body.cents});
    if(networkFail){networkFail=false;return route.abort();}
    return response({id:rechargeId,state:'due',bill_url:'https://www.billplz.com/bills/fixtureRecharge'});
   }
   return response({error:'FIXTURE_UNSUPPORTED'},400);
  }
  unknown.push(u.pathname);return response({error:'FIXTURE_UNSUPPORTED'},400);
 });
 const page=await context.newPage();
 page.on('console',message=>{if(message.type()==='error')console.error('GG_FIXTURE_CONSOLE '+message.text());});
 page.on('pageerror',error=>console.error('GG_FIXTURE_PAGEERROR '+error.message));
 page.on('requestfailed',request=>console.error('GG_FIXTURE_REQUEST_FAILED '+request.url()+' '+request.failure()?.errorText));
 try{
  await page.goto(origin+'/download/');await visible(page,'#device-title');
  assert.equal(await page.locator('#install').isVisible(),false);
  await page.locator('#instructions').click();await visible(page,'#steps');
  assert.equal(await page.locator('#step-list li').count(),3);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  if(label==='android-chromium'){
   await page.evaluate(()=>{window.fixturePromptCount=0;const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>window.fixturePromptCount++;e.userChoice=Promise.resolve({outcome:'dismissed'});window.dispatchEvent(e);});
   assert.equal(await page.evaluate(()=>window.fixturePromptCount),0);
   await page.locator('#install').click();assert.equal(await page.evaluate(()=>window.fixturePromptCount),1);
   await visible(page,'#steps');
  }
  results.push({browser:label,test:'device installation UI and optional browser prompt',passed:true,environment:'isolated fixture'});
  await page.screenshot({path:'release-checks/'+label+'-install.png',fullPage:true});
  await login(page);
  assert.ok(authRequests.some(x=>x.method==='POST'&&x.url.endsWith('/auth/v1/token')),'Fixture must capture the auth request');
  assert.equal(await page.evaluate(()=>Object.values(localStorage).some(x=>x.includes('fixture-not-real'))),false);
  results.push({browser:label,test:'email/password UI, verified profile, per-tab token storage',passed:true,environment:'mock Supabase auth; not a real account login'});
  await page.goto(origin+'/member-test/booking.html');
  await visible(page,'#date');await page.locator('#date').fill(tomorrow);await page.locator('#date').dispatchEvent('change');
  await page.waitForFunction(()=>{const b=document.querySelector('#review');return b&&!b.disabled;});
  await page.locator('#review').click();await visible(page,'#booking-phone');
  await page.locator('#booking-phone').fill('0123456789');await page.locator('#create-hold').click();
  await page.waitForURL('https://www.billplz.com/bills/fixtureBooking');
  assert.equal(bookingCreates,1);
  await page.goto(origin+'/member-test/booking.html?payment='+orderId+'&billplz[paid]=true');
  await page.waitForFunction(()=>document.querySelector('#mine-list')?.textContent.includes('Awaiting payment'));
  assert.ok(!(await page.locator('#booking-status').innerText()).includes('Booking confirmed'));
  bookPaid=true;await page.locator('#refresh-mine').click();
  await page.waitForFunction(()=>document.querySelector('#mine-list')?.textContent.toLowerCase().includes('booking confirmed'));
  results.push({browser:label,test:'booking selection → external payment → forged paid query stays unpaid → verified fixture status confirms',passed:true,environment:'isolated API/payment fixtures; no actual reservation or bank'});
  unallocated=true;await page.locator('#refresh-mine').click();
  await page.waitForFunction(()=>document.querySelector('#mine-list')?.textContent.includes('refund'));
  results.push({browser:label,test:'paid without allocation shows review, not confirmed booking',passed:true,environment:'isolated payment fixture'});
  await page.screenshot({path:'release-checks/'+label+'-booking-review.png',fullPage:true});
  await page.goto(origin+'/member-test/index.html?mode=login');await visible(page,'#account');await page.locator('#logout').click();await visible(page,'#auth');
  assert.equal(await page.locator('#account').isVisible(),false);
  results.push({browser:label,test:'logout clears visible private account',passed:true,environment:'mock auth'});
  await page.goto(origin+'/member-test/join.html');
  await page.getByLabel('Name',{exact:true}).fill('PWA fixture');await page.getByLabel('Mobile number',{exact:true}).fill('0123456789');
  await page.locator('#guest-member input[type=checkbox]').check();await page.getByRole('button',{name:'Send TAC',exact:true}).click();
  await page.getByLabel('6-digit SMS TAC',{exact:true}).fill('111111');await page.getByRole('button',{name:'Verify and continue',exact:true}).click();
  await visible(page,'#guest-member [role=alert]');
  await page.getByLabel('6-digit SMS TAC',{exact:true}).fill('123456');await page.getByRole('button',{name:'Verify and continue',exact:true}).click();
  await visible(page,'#guest-member select');assert.equal(await page.locator('#guest-member option[value="5000"]').count(),0);
  networkFail=true;await page.getByRole('button',{name:/Confirm and continue to FPX/}).click();
  await visible(page,'#guest-member [role=alert]');await page.getByRole('button',{name:'Recover original recharge request',exact:true}).click();
  await page.waitForURL('https://www.billplz.com/bills/fixtureRecharge');
  assert.equal(creates.length,2);assert.equal(creates[0].request,creates[1].request);assert.equal(creates[0].cents,10000);
  await page.goto(origin+'/member-test/join.html?recharge='+rechargeId+'&billplz[paid]=true');
  await page.waitForFunction(()=>document.querySelector('#guest-member')?.textContent.includes('Awaiting payment'));
  assert.ok(!(await page.locator('#guest-member').innerText()).includes('Recharge successful'));
  guestPaid=true;await page.getByRole('button',{name:'Refresh original payment / credit',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#guest-member')?.textContent.includes('Recharge successful'));
  assert.ok((await page.locator('#guest-member').innerText()).includes('RM 120.00'));
  results.push({browser:label,test:'guest recharge: TAC rejection, first RM100 minimum, same request after disconnect, untrusted paid query ignored, confirmed balance shown',passed:true,environment:'mock SMS/Billplz/PosPal; no real credit'});
  assert.equal(unknown.length,0,'Unknown external endpoint must not be silently used');
  await page.screenshot({path:'release-checks/'+label+'-recharge.png',fullPage:true});
 }catch(e){await page.screenshot({path:'release-checks/'+label+'-failure.png',fullPage:true}).catch(()=>{});const body=await page.locator('body').innerText();console.error('GG_FAILURE_PAGE '+body);console.error('GG_FIXTURE_DIAGNOSTICS '+JSON.stringify({authed,unknown,bookingCreates,creates,authRequests,outboundBlocked}));await fs.writeFile('release-checks/'+label+'-failure.txt',String(e.stack)+'\n'+body);throw e;}
 finally{await browser.close();await fs.writeFile('release-checks/results.json',JSON.stringify({results,realPayments:0,realSMS:0,realReservations:0,realMemberCredits:0,livePaymentSandbox:'NOT CONFIGURED',physicalDeviceAcceptance:'PENDING'},null,2));}
}
console.log('GG_RELEASE_FIXTURE_RESULTS '+JSON.stringify(results));
