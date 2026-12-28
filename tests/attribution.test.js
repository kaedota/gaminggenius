import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAttribution,resolveSource,stream} from '../attribution.mjs';
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),all:()=>[...m.values()].join()}};
const make=()=>({navigator:{},crypto:globalThis.crypto,sessionStorage:store(),localStorage:store(),
 location:{hostname:'gaminggenius.my',search:'?utm_source=whatsapp&name=private'},document:{referrer:''},addEventListener(){}});
const payment={service:'shop',amount:75.90,orderId:'ORDER-PRIVATE-TEST'};
test('approved channel survives payment redirect, no unrestricted campaign or referrer text',()=>{
 assert.equal(resolveSource('?utm_source=whatsapp&phone=123','','google'),'whatsapp');
 assert.equal(resolveSource('?utm_source=private','https://l.instagram.com/?name=private'),'instagram');
 assert.equal(resolveSource('','https://www.billplz.com/bills/secret','whatsapp'),'whatsapp');
 assert.equal(resolveSource('','https://google.com.fake.test/xyz'),'referral');
 assert.equal(resolveSource('?utm_source=private',''),'direct');
});
test('deferred purchase once for a verified order, meaningful source and amount, no raw order id or query',async()=>{
 let t=1e6;const w=make(),a=createAttribution(w,()=>t);
 a.trackFunnel('tournament','registration_click');a.trackFunnel('camp','camp_whatsapp_click');
 await a.trackPurchase(payment);await a.trackPurchase(payment);
 assert.doesNotMatch(w.localStorage.all(),/private/i);
 w.location.search='?utm_source=facebook';const b=createAttribution(w,()=>t+1000);
 const rows=[];b.connect((name,fields)=>rows.push({name,...fields}));
 assert.deepEqual(rows.map(r=>r.name),['registration_click','camp_whatsapp_click','purchase']);
 const sale=rows.at(-1);assert.equal(sale.gg_source,'whatsapp');assert.equal(sale.currency,'MYR');
 assert.equal(sale.gg_service,'shop');assert.equal(sale.value,75.9);assert.match(sale.transaction_id,/^gg-[0-9a-f]{32}$/);
 assert.doesNotMatch(JSON.stringify(rows),/private/i);
 await b.trackPurchase(payment);assert.equal(rows.length,3);
});
test('opt-out, private browser and preview never expose transactions or break purchase',async()=>{
 for(const change of [w=>w.location.hostname='localhost',w=>w.navigator.doNotTrack='1',w=>w.navigator.globalPrivacyControl=true,w=>w['ga-disable-'+stream]=true]){
  const w=make();change(w);const a=createAttribution(w),arr=[];a.connect((...v)=>arr.push(v));
  await a.trackPurchase(payment);a.trackFunnel('shop','checkout_start');assert.equal(arr.length,0);assert.equal(w.localStorage.all(),'');assert.equal(w.sessionStorage.all(),'');
 }
 const w=make();Object.defineProperty(w,'localStorage',{get(){throw Error('storage blocked')}});
 await createAttribution(w).trackPurchase(payment);
});
test('expiry, invalid payments, unsupported actions and unknown service never send',async()=>{
 const w=make(),a=createAttribution(w,()=>1000);await a.trackPurchase(payment);
 const b=createAttribution(w,()=>1000+24*60*60*1000),rows=[];
 b.connect((...p)=>rows.push(p));b.trackFunnel('camp','purchase');b.trackFunnel('private','registration_click');
 for(const o of [{amount:0},{amount:-10},{amount:NaN},{service:'camp'},{orderId:''}])await b.trackPurchase({...payment,...o});
 assert.deepEqual(rows,[]);
});
