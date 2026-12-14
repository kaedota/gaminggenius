import {stadiumDestination} from '../stadium-names.mjs';
// Server-side preparation only. No subscriptions, sender, routes or credentials.
// `bindings` must come from the server's verified tournament/account bindings,
// never from a browser-supplied list of recipients.
import {createHash} from 'node:crypto';

export const DEFAULT_CALL_PUSH_TTL_MS=90_000;
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('base64url');
const fail=code=>{throw Error(code);};
const opaque=value=>typeof value==='string'&&/^[A-Za-z0-9_.:-]{1,200}$/.test(value);
const sideEntry=(match,side)=>match[side];
const arrived=(match,side)=>match.battle?.arrivals?.[side]===true||match.arrivals?.[side]===true;
const time=value=>{const n=typeof value==='number'?value:Date.parse(value);if(!Number.isFinite(n))fail('INVALID_PUSH_TIME');return n;};
const iso=value=>new Date(value).toISOString();
function context(roomId,match,stadium){
 if(typeof roomId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(roomId))fail('INVALID_PUSH_ROOM');
 if(!opaque(match?.id)||!opaque(match.a)||!opaque(match.b)||!opaque(stadium?.id)||match.stadiumId!==stadium.id)fail('INVALID_PUSH_MATCH');
 if(!Number.isSafeInteger(match.callSequence)||match.callSequence<1)fail('INVALID_PUSH_CALL_SEQUENCE');
}
function bindingFor(bindings,entryId,accountId){
 return bindings.some(binding=>binding.entryId===entryId&&binding.accountId===accountId&&binding.revoked!==true);
}

/** Build private outbox intents from an already-committed waiting/call event. */
export function planCallPush({roomId,match,stadium,bindings=[],operation,now=Date.now(),ttlMs=DEFAULT_CALL_PUSH_TTL_MS}){
 context(roomId,match,stadium);now=time(now);
 if(!Number.isInteger(ttlMs)||ttlMs<5_000||ttlMs>300_000)fail('INVALID_PUSH_TTL');
 if(!Array.isArray(bindings))fail('INVALID_PUSH_BINDINGS');
 if(!['open_match','call','call_player','transfer'].includes(operation?.type))fail('INVALID_PUSH_OPERATION');
 if(operation.type==='call_player'&&!['a','b'].includes(operation.side))fail('INVALID_PUSH_SIDE');
 if(match.status!=='called'||stadium.active===false||stadium.available===false)return [];
 const sides=operation.type==='call_player'?[operation.side]:['a','b'];
 const recipients=new Map();
 for(const side of sides){
  if(arrived(match,side))continue;
  const entryId=sideEntry(match,side);
  for(const binding of bindings){
   if(binding.entryId!==entryId||binding.revoked===true||!opaque(binding.accountId))continue;
   if(!recipients.has(binding.accountId))recipients.set(binding.accountId,new Set());
   recipients.get(binding.accountId).add(entryId);
  }
 }
 return [...recipients].map(([accountId,entries])=>({
  id:hash(['glory-call-v1',roomId,match.id,stadium.id,match.callSequence,accountId]),
  kind:'match_call',roomId,matchId:match.id,stadiumId:stadium.id,callSequence:match.callSequence,
  accountId,entryIds:[...entries].sort(),createdAt:iso(now),expiresAt:iso(now+ttlMs),
 }));
}

/** Recheck current state immediately before delivery; stale calls are dropped. */
export function prepareCallPush(intent,{roomId,match,stadium,bindings=[],now=Date.now()}){
 if(!match||!stadium)return null;
 context(roomId,match,stadium);now=time(now);
 if(intent?.kind!=='match_call'||!opaque(intent.accountId)||!Array.isArray(intent.entryIds)||!opaque(intent.id))return null;
 if(intent.roomId!==roomId||intent.matchId!==match.id||intent.stadiumId!==stadium.id||intent.callSequence!==match.callSequence)return null;
 if(now<time(intent.createdAt)||now>=time(intent.expiresAt)||match.status!=='called'||stadium.active===false||stadium.available===false)return null;
 const waiting=intent.entryIds.some(entryId=>['a','b'].some(side=>sideEntry(match,side)===entryId&&!arrived(match,side))&&bindingFor(bindings,entryId,intent.accountId));
 if(!waiting)return null;
 const label=String(stadium.label||stadium.number||'').trim();
 if(!label||label.length>12||!(/^[A-Za-z0-9 -]+$/).test(label))fail('INVALID_PUSH_STADIUM_LABEL');
 const url='/glory/?room='+encodeURIComponent(roomId)+'&match='+encodeURIComponent(match.id);
 const tag='glory-call-'+hash([roomId,match.id,intent.accountId]).slice(0,28);
 // No account/player ID, email, phone, subscription endpoint or auth token is
 // included in the payload shown to the browser/lock screen.
 return {ttlSeconds:Math.max(1,Math.ceil((time(intent.expiresAt)-now)/1000)),topic:hash([roomId,match.id,intent.accountId]).slice(0,32),
  payload:{version:1,eventId:intent.id,type:'match_call',title:'Glory Go · Your match is called',body:'Please proceed to '+stadiumDestination({label})+'.',
   roomId,matchId:match.id,stadiumId:stadium.id,stadiumLabel:label,url,tag,expiresAt:intent.expiresAt},
 };
}

/** Unique outbox/device key; sender storage must enforce a UNIQUE constraint. */
export function pushDeliveryKey(intent,deviceId){
 if(!opaque(intent?.id)||!opaque(deviceId))fail('INVALID_PUSH_DELIVERY');
 return hash(['glory-push-delivery-v1',intent.id,deviceId]);
}
