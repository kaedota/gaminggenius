// Ephemeral provider integration probe. No PosPal credentials, GG DB, or production API.
import http from 'node:http';import fs from 'node:fs/promises';
import {spawn} from 'node:child_process';import assert from 'node:assert/strict';
import {signature,validSignature} from './sandbox-signature.mjs';
const apiKey=process.env.BILLPLZ_SANDBOX_API_KEY?.trim(),sigKey=process.env.BILLPLZ_SANDBOX_X_SIGNATURE?.trim();
assert(apiKey&&sigKey,'Both Sandbox secrets are required');
const collection='3dz697hf',apiOrigin='https://www.billplz-sandbox.com';
const evidence={sandboxOnly:true,productionChanged:false,realCreditApplied:false,providerCallbackVerified:false,
  failedCallbackVerified:false,returnSignatureVerified:false,duplicateCallbackSafe:false,tamperedSignatureRejected:false,
  wrongAmountRejected:false,settlementCount:0,fakeBalanceCents:0,fakeGiftCents:0,fakeAccumulatedRechargeCents:0};
let bill,activeURL,tunnel,paidBody,finishStarted=false,resolveComplete;
const completed=new Promise(r=>resolveComplete=r);
await fs.mkdir('sandbox-checks',{recursive:true});
async function save(){await fs.writeFile('sandbox-checks/callback-result.json',JSON.stringify({...evidence,billId:bill?.id,checkedAt:new Date().toISOString()},null,2));}
async function provider(path,body){
  assert(/^bills(?:\/[A-Za-z0-9_-]+)?$/.test(path));
  const r=await fetch(apiOrigin+'/api/v3/'+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Basic '+Buffer.from(apiKey+':').toString('base64'),...(body?{'Content-Type':'application/x-www-form-urlencoded'}:{})},body});
  if(!r.ok)throw Error('SANDBOX_API_HTTP_'+r.status);return r.json();
}
function match(b,paid=false){
  if(!bill||b.id!==bill.id||b.collection_id!==collection||Number(b.amount)!==10000)throw Error('PAYMENT_MISMATCH');
  if(paid&&(b.paid!==true||b.state!=='paid'||b.paid_amount!==10000))throw Error('PAYMENT_MISMATCH');
}
async function callback(body){
 const p=new URLSearchParams(body);
 if(!validSignature(p,sigKey))return 401;
 try{match(Object.fromEntries(p));}catch{return 422;}
 // An unpaid notification must never settle, even if signed.
 if(p.get('paid')!=='true'){evidence.failedCallbackVerified=true;await save();return 200;}
 if(p.get('state')!=='paid'||p.get('paid_amount')!=='10000')return 422;
 const b=await provider('bills/'+bill.id);match(b,true);
 // Atomic synchronous fake-ledger update after provider readback. No external credit adapter exists here.
 if(evidence.settlementCount===0){evidence.settlementCount=1;evidence.fakeBalanceCents=12000;evidence.fakeGiftCents=2000;evidence.fakeAccumulatedRechargeCents=10000;}
 evidence.providerCallbackVerified=true;paidBody=body;await save();return 200;
}
async function finish(){
 if(finishStarted||!evidence.providerCallbackVerified||!evidence.returnSignatureVerified)return;finishStarted=true;
 try{
  assert.equal(evidence.failedCallbackVerified,true,'Need failed payment before successful retry');
  const bad=new URLSearchParams(paidBody);bad.set('x_signature','0'.repeat(64));evidence.tamperedSignatureRejected=await callback(bad.toString())===401;
  const wrong=new URLSearchParams(paidBody);wrong.set('amount','1');wrong.set('x_signature',signature(wrong,sigKey));evidence.wrongAmountRejected=await callback(wrong.toString())===422;
  const replay=await Promise.all([callback(paidBody),callback(paidBody)]);
  evidence.duplicateCallbackSafe=replay.every(x=>x===200)&&evidence.settlementCount===1&&evidence.fakeBalanceCents===12000;
  assert(evidence.tamperedSignatureRejected&&evidence.wrongAmountRejected&&evidence.duplicateCallbackSafe);
  evidence.passed=true;await save();console.log('SANDBOX_CALLBACK_ACCEPTANCE '+JSON.stringify(evidence));
  await status('success',activeURL,'Sandbox signed callback and return verified; fake ledger only');
 }catch{evidence.passed=false;evidence.error='CALLBACK_ACCEPTANCE_FAILED';await save();process.exitCode=1;}
 resolveComplete();
}
function reply(res,status,body,type='text/html; charset=utf-8'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"});res.end(body);}
const server=http.createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');
  if(req.method==='POST'&&u.pathname==='/callback'){
   if(!(req.headers['content-type']||'').startsWith('application/x-www-form-urlencoded'))return reply(res,415,'Unsupported');
   let body='';for await(const c of req){body+=c.toString();if(body.length>16384)return reply(res,413,'Too large');}
   const code=await callback(body);reply(res,code,code===200?'OK':'Rejected','text/plain');void finish();return;
  }
  if(req.method!=='GET')return reply(res,405,'Method not allowed');
  if(u.pathname==='/return'){
   const p=new URLSearchParams();for(const[k,v]of u.searchParams){if(k.startsWith('billplz['))p.append(k.replace(/^billplz\[([^\]]+)\]$/,'$1'),v);}
   // Redirect signature source keeps the flattened billplz prefix.
   const signed=new URLSearchParams();for(const[k,v]of u.searchParams){if(k==='billplz[x_signature]')signed.append('x_signature',v);else if(k.startsWith('billplz['))signed.append(k,v);}
   if(!validSignature(signed,sigKey)||p.get('id')!==bill?.id)return reply(res,401,'Return signature invalid. No credit applied.');
   if(p.get('paid')==='true'){const b=await provider('bills/'+bill.id);match(b,true);evidence.returnSignatureVerified=true;await save();}
   reply(res,200,'<h1>GG Sandbox payment return</h1><p>Virtual test only. '+(p.get('paid')==='true'?'Paid return verified.':'Failed payment: no balance added.')+'</p><p><a href="/">View test status / retry original bill</a></p>');void finish();return;
  }
  if(u.pathname==='/')return reply(res,200,'<html><meta name="viewport" content="width=device-width"><style>body{background:#101114;color:white;font:20px sans-serif;padding:30px}a{color:#ff3769}</style><h1>GG Sandbox acceptance</h1><p>Virtual RM100 only. No real member credit or booking.</p>'+(bill?'<p><a href="'+bill.url+'">Open RM100 simulator bill</a></p>':'<p>Preparing test bill.</p>')+'<pre>'+JSON.stringify(evidence,null,2)+'</pre></html>');
  reply(res,404,'Not found');
 }catch{reply(res,502,'Sandbox check failed; no real credit applied.');}
});
await new Promise(r=>server.listen(4175,'127.0.0.1',r));
async function status(state,target,description){
 const r=await fetch('https://api.github.com/repos/'+process.env.GITHUB_REPOSITORY+'/statuses/'+process.env.GITHUB_SHA,{method:'POST',headers:{Authorization:'Bearer '+process.env.GH_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({state,context:'gg/sandbox-callback-test',target_url:target,description})});if(!r.ok)throw Error('STATUS_FAILED');
}
try{
 await status('pending','https://github.com/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+process.env.GITHUB_RUN_ID,'Starting isolated Sandbox callback test');
 for(let attempt=0;attempt<3;attempt++){
  tunnel=spawn('/tmp/cloudflared',['tunnel','--url','http://127.0.0.1:4175','--protocol','http2','--no-autoupdate'],{stdio:['ignore','pipe','pipe']});
  try{
   activeURL=await new Promise((resolve,reject)=>{let log='';const timer=setTimeout(()=>reject(Error('TUNNEL_TIMEOUT')),90000);const read=c=>{log=(log+c.toString()).slice(-16000);const m=log.match(/https:\/\/([a-z0-9]+-)+[a-z0-9]+\.trycloudflare\.com/);if(m){clearTimeout(timer);resolve(m[0]);}};tunnel.stderr.on('data',read);tunnel.stdout.on('data',read);tunnel.once('exit',code=>{clearTimeout(timer);console.log('Tunnel startup exit '+code+'; rate limited: '+/429/.test(log));reject(Error(/429/.test(log)?'TUNNEL_RATE_LIMITED':'TUNNEL_ENDED'));});});
   break;
  }catch(error){tunnel.kill();if(error.message!=='TUNNEL_RATE_LIMITED'||attempt===2)throw error;console.log('Waiting for provider rate limit before retry');await new Promise(r=>setTimeout(r,120000*(attempt+1)));}
 }
 console.log('SANDBOX_TUNNEL '+activeURL);
 let reachable=false;for(let n=0;n<60;n++){try{const r=await fetch(activeURL,{redirect:'manual',signal:AbortSignal.timeout(5000)});const text=await r.text();if(r.ok&&text.includes('GG Sandbox acceptance')){reachable=true;break;}if(n===0||n===59)console.log('Tunnel health HTTP '+r.status+'; redirect origin '+(r.headers.get('location')?.split('/').slice(0,3).join('/')||'none'));}catch(error){if(n===0||n===59)console.log('Tunnel health connection '+(error.cause?.code||error.name));}await new Promise(r=>setTimeout(r,1500));}assert(reachable,'HTTPS tunnel unavailable');
 bill=await provider('bills',new URLSearchParams({collection_id:collection,email:'gaminggeniusmy+pwa-test@gmail.com',name:'GG Sandbox Test',amount:'10000',description:'Isolated GG signed callback test. No real member credit.',callback_url:activeURL+'/callback',redirect_url:activeURL+'/return',deliver:'false'}));
 assert(/^[A-Za-z0-9_-]{1,64}$/.test(bill.id));match(bill);assert.equal(bill.url,apiOrigin+'/bills/'+bill.id);assert.equal(bill.paid,false);
 await save();await status('success',activeURL,'Sandbox test ready: fail payment first, then retry successfully');
 console.log('SANDBOX_TEST_READY '+JSON.stringify({testURL:activeURL,billId:bill.id,billURL:bill.url}));
 let timer;const timeout=new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('ACCEPTANCE_TIMEOUT')),25*60*1000));
 try{await Promise.race([completed,timeout]);}finally{clearTimeout(timer);}
 // Give browser enough time to read the return before terminating the ephemeral server.
 await new Promise(r=>setTimeout(r,20000));
}catch(error){evidence.passed=false;evidence.error=error.code==='ERR_ASSERTION'?'ASSERTION: '+String(error.message).split('\n')[0].slice(0,160):/^[A-Z0-9_]+$/.test(error.message||'')?error.message:'SANDBOX_SETUP_FAILED';await save();console.error(evidence.error);process.exitCode=1;}
finally{tunnel?.kill();await new Promise(r=>server.close(r));}
