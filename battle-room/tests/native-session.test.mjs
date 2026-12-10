import test from 'node:test';import assert from 'node:assert/strict';import {createNativeSession} from '../server/native-session.mjs';
const owner={id:'real-owner',role:'owner',emailVerified:true,aal:'aal2',preview:false};
test('dedicated browser is opt-in, requires real staff MFA and rejects other staff access',async()=>{
 let launches=0,closed=false;const page={locator:()=>({innerText:async()=>''}),isClosed:()=>false,goto:async()=>{},url:()=> 'https://challonge.com/dashboard',screenshot:async()=>Buffer.from('fixture'),mouse:{click:async()=>{}},keyboard:{insertText:async()=>{},press:async()=>{}}};
 const launch=async()=>{launches++;return{newContext:async()=>({route:async()=>{},newPage:async()=>page}),close:async()=>{closed=true;}};};
 const disabled=createNativeSession({launch,expectedOwner:'GamingGenius'});await assert.rejects(disabled.auth(owner,{operation:'open'}),/APPROVAL_REQUIRED/);assert.equal(launches,0);
 const session=createNativeSession({launch,expectedOwner:'GamingGenius',enabled:true});await assert.rejects(session.auth({...owner,preview:true},{operation:'open'}),/MFA_REQUIRED/);assert.equal(launches,0);
 const view=await session.auth(owner,{operation:'open'});assert.equal(launches,1);assert.match(view.image,/^data:image\/jpeg;base64,/);
 await assert.rejects(session.auth({...owner,id:'other-staff'},{operation:'view'}),/OWNED_BY_OTHER_STAFF/);
 await assert.rejects(session.auth(owner,{operation:'navigate',url:'https://example.com'}),/INVALID_INPUT/);await assert.rejects(session.auth(owner,{operation:'key',key:'F12'}),/INVALID_INPUT/);
 page.url=()=> 'https://example.com';await assert.rejects(session.auth(owner,{operation:'view'}),/ORIGIN_BLOCKED/);await session.close();assert(closed);
});
