import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {makeCheckoutObserver,checkoutObserver} from '../purchase-events.mjs';
import {createAttribution} from '../attribution.mjs';
import {webcrypto} from 'node:crypto';

const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const paid = {id, paid:true, state:'paid', total:3400};
const tick = () => new Promise(resolve => setImmediate(resolve));
function mock() {
  const map = new Map(), sales = [], funnel = [];
  const store = {getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  let now = 123456;
  const start = () => makeCheckoutObserver({store, now:()=>now,
    trackPurchase:event=>sales.push(event),trackFunnel:(...args)=>funnel.push(args)});
  return {map,sales,funnel,start,advance:ms=>{now+=ms;}};
}

test('FPX redirect alone, unrelated bookings and refund review do not count',async()=>{
  const {start,sales,funnel} = mock();
  const begin = start();
  begin.redirect('gaming', id);
  const back = start(); // same tab, new document
  const ok = {...paid,booking_payment_status:'paid',booking_confirmed:true,phone:'must not leave'};
  back.gaming({...ok, id:other});
  back.gaming({...ok, state:'paid_unallocated',booking_confirmed:false});
  back.gaming({...ok, requires_staff_review:true});
  back.gaming({...ok, paid:false});
  back.gaming({...ok, total:0});
  back.gaming({...ok, total:34.5});
  await tick();
  assert.deepEqual(sales,[]);
  assert.deepEqual(funnel,[['gaming','payment_pending']]);
  back.gaming(ok);
  start().gaming(ok);
  await tick();
  assert.deepEqual(sales,[{service:'gaming',orderId:id,amount:34}]);
});

test('shop matches recent intent only, validates money, ignores replay and expired/cancelled orders',async()=>{
  const {start,sales,advance,map}=mock();
  const events=start();
  assert.equal(events.awaitingShop(id),false);
  events.shop(paid);
  events.redirect('shop',id);
  assert.equal(events.awaitingShop(id),true);
  assert.equal(events.awaitingShop(other),false);
  events.shop({...paid,state:'due'});
  events.shop({...paid,total:'3400'});
  events.shop({...paid,state:'cancelled'});
  events.shop(paid);
  events.redirect('shop',other);
  advance(30*60*1000+1);
  assert.equal(events.awaitingShop(other),false);
  events.shop({...paid,id:other});
  events.redirect('shop',id);
  events.shop({...paid,total:7590,phone:'sensitive',items:[{product:'sample'}]});
  events.shop(paid);
  await tick();
  assert.deepEqual(sales,[{service:'shop',orderId:id,amount:75.9}]);
  assert.equal(map.size,0);
});

test('conflicting payment details, refund flags and non-MYR orders never count',async()=>{
  const {start,sales}=mock();
  const events=start();
  for(const bad of [{currency:'USD'},{paid:'false'},{paid:null},{refunded:true},
    {refund_state:'review'},{refund_state:'refunded'},{refunded_at:'2026-12-25'}]){
    events.redirect('shop',id);
    events.shop({...paid,...bad});
    events.redirect('gaming',id);
    events.gaming({...paid,booking_confirmed:true,booking_payment_status:'paid',...bad});
  }
  await tick();
  assert.deepEqual(sales,[]);
});

test('simulated bank return queues one anonymised purchase across duplicate callbacks',async()=>{
  function storage(){
    const m=new Map();
    return {getItem:k=>m.get(k),setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),
      dump:()=>JSON.stringify([...m])};
  }
  const w={navigator:{},crypto:webcrypto,sessionStorage:storage(),localStorage:storage(),
    location:{hostname:'gaminggenius.my',search:'?utm_source=whatsapp&phone=private'},
    document:{referrer:''},addEventListener(){}};
  const pending=[];
  function checkout(){
    const a=createAttribution(w);
    return makeCheckoutObserver({store:w.sessionStorage,trackFunnel:a.trackFunnel,
      trackPurchase:r=>pending.push(a.trackPurchase(r))});
  }
  checkout().redirect('shop',id);
  await tick();
  w.location.search='?order='+id+'&paid=true';
  w.document.referrer='https://www.billplz.com/bills/private';
  const receipt={id,state:'paid',total:7590,phone:'private',recipient:'private'};
  const back=checkout();
  back.shop({...receipt,state:'due'});
  await tick();
  assert.equal(pending.length,0);
  back.shop(receipt);
  back.shop(receipt);
  checkout().shop(receipt);
  await tick();
  await Promise.all(pending);
  const publicPage=createAttribution(w),rows=[];
  const capture=(name,data)=>rows.push({name,...data});
  publicPage.connect(capture);
  createAttribution(w).connect(capture);
  const sales=rows.filter(e=>e.name==='purchase');
  assert.equal(sales.length,1);
  assert.equal(sales[0].gg_source,'whatsapp');
  assert.equal(sales[0].value,75.90);
  assert.equal(sales[0].currency,'MYR');
  assert.doesNotMatch(w.localStorage.dump()+JSON.stringify(rows),new RegExp(id+'|private|billplz|phone','i'));
});

test('only fresh, paid and issued pass orders count; redemptions and historical recoveries do not',async()=>{
  const {start,sales}=mock();
  const record={stage:'purchase',requestId:other};
  const order={...paid,request_id:other,cents:35000,currency:'MYR',issued:true};
  const settled={phase:'complete',record,order};
  start().pass(settled);
  start().pass({phase:'submitting',record});
  start().pass({...settled,record:{stage:'redeem',requestId:other}});
  start().pass({...settled,order:{...order,request_id:id}});
  start().pass({...settled,order:{...order,currency:'USD'}});
  start().pass({...settled,order:{...order,issued:false}});
  start().pass({...settled,phase:'paid_review'});
  await tick();
  assert.deepEqual(sales,[]);
  start().pass(settled);
  start().pass(settled);
  await tick();
  assert.deepEqual(sales,[{service:'pass',orderId:id,amount:350}]);
});

test('storage disabled and optional analytics failures cannot break payment',async()=>{
  const events=makeCheckoutObserver({store:{getItem(){throw Error('disabled');}},
    trackFunnel:async()=>{throw Error('offline');},trackPurchase(){assert.fail();}});
  events.start('gaming','checkout_start');
  events.redirect('shop',id);
  events.shop(paid);
  await tick();
});

test('privacy signals or preview hostname skip all checkout analytics', async t=>{
  function stub(key,value) {
    const previous = Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>{if(previous)Object.defineProperty(globalThis,key,previous);else delete globalThis[key];});
  }
  stub('navigator',{});
  stub('location',{hostname:'localhost'});
  stub('ga-disable-G-CYS5Q3VHJT',false);
  assert.equal(await checkoutObserver(),null);
  globalThis.location.hostname='gaminggenius.my';
  navigator.globalPrivacyControl=true;
  assert.equal(await checkoutObserver(),null);
  navigator.globalPrivacyControl=false;navigator.doNotTrack='1';
  assert.equal(await checkoutObserver(),null);
  navigator.doNotTrack='0';globalThis['ga-disable-G-CYS5Q3VHJT']=true;
  assert.equal(await checkoutObserver(),null);
});

test('commerce scripts only opt in through an optional observer; pages retain their payment CSP',()=>{
  for(const [path,asset] of [['member-test/booking.html','booking.mjs'],['member-test/play-passes.html','gg-play-pass/pass-page.mjs']]){
    const text=readFileSync(new URL('../'+path,import.meta.url),'utf8');
    assert.ok(text.includes(asset+'?v='));
    assert.ok(text.includes("script-src 'self';"));
    assert.ok(!text.includes('googletagmanager'));
  }
});
