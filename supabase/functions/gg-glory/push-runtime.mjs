import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
import {planCallPush,prepareCallPush,pushDeliveryKey} from './core/server/push-events.mjs';
import {gloryState,snapshot} from './core/glory/store.mjs';
import {loadPlayerBindings} from './core/server/player-bindings.mjs';
const fail=code=>{throw Error(code);},hash=value=>createHash('sha256').update(value).digest('hex');
const bindings=rows=>rows.map(r=>({entryId:r.entry_id,accountId:r.account_id}));
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function validateSubscription(subscription){
 if(!subscription||typeof subscription.endpoint!=='string'||subscription.endpoint.length>2048)fail('INVALID_PUSH_SUBSCRIPTION');
 let u;try{u=new URL(subscription.endpoint);}catch{fail('INVALID_PUSH_SUBSCRIPTION');}
 const host=u.hostname.toLowerCase();
 const safe=['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(host)||host.endsWith('.push.apple.com')||host.endsWith('.notify.windows.com')||host.endsWith('.notify.live.net');
 if(u.protocol!=='https:'||!safe||u.username||u.password||u.hash||(u.port&&u.port!=='443'))fail('INVALID_PUSH_ENDPOINT');
 const {p256dh,auth}=subscription.keys||{};
 if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[-_A-Za-z0-9]{86,88}={0,2}$/.test(p256dh)||!/^[-_A-Za-z0-9]{22,24}={0,2}$/.test(auth))fail('INVALID_PUSH_KEYS');
 const p=Buffer.from(p256dh,'base64url'),a=Buffer.from(auth,'base64url');if(p.length!==65||p[0]!==4||a.length!==16)fail('INVALID_PUSH_KEYS');
 return {endpoint:u.href,keys:{p256dh,auth}};
}
export async function queueCallPush(tx,roomId,source,match,stadium,operation,knownBindings){
 if(match?.status!=='called'||!stadium)return;
 const intents=planCallPush({roomId,match,stadium,operation,bindings:bindings(knownBindings??await loadPlayerBindings(tx,roomId))});
 for(const intent of intents){
  await tx.query('INSERT INTO br_push_events(id,room_id,intent,expires_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[intent.id,roomId,JSON.stringify(intent),intent.expiresAt]);
  const devices=(await tx.query('SELECT d.endpoint_hash,d.device_id FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND s.account_id=$1 AND s.room_id=$2 AND d.active AND s.enabled',[intent.accountId,roomId])).rows;
  for(const device of devices)await tx.query('INSERT INTO br_push_deliveries(id,event_id,endpoint_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[pushDeliveryKey(intent,String(device.device_id)),intent.id,device.endpoint_hash]);
 }
}
export function pushRuntime(repo,{publicKey='',privateKey='',subject='',send=null}={}){
 const enabled=!!(publicKey&&privateKey&&subject&&send);
 async function action(name,roomId,actor,input={}){
  if(!actor?.id||actor.preview||!actor.emailVerified)fail('AUTH_REQUIRED');
  if(name==='push_unsubscribe'){
   if(!uuid(input.deviceId))fail('INVALID_PUSH_DEVICE');
   await repo.transaction(async tx=>{
    if(input.allRooms===true)await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE account_id=$1 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$1 AND device_id=$2)',[actor.id,input.deviceId]);
    else await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE room_id=$1 AND account_id=$2 AND endpoint_hash IN (SELECT endpoint_hash FROM br_push_devices WHERE account_id=$2 AND device_id=$3)',[roomId,actor.id,input.deviceId]);
   });return {ok:true,subscribed:false};
  }
  return repo.transaction(async tx=>{
   const state=await gloryState(tx,roomId);if(!state)fail('EVENT_NOT_FOUND');
   const current=await loadPlayerBindings(tx,roomId),known=new Set(state.entries.map(e=>e.id));
   const mine=current.filter(b=>b.account_id===actor.id&&actor.playerIds?.includes(b.player_id)&&known.has(b.entry_id)).map(b=>b.entry_id);
   const subscribed=uuid(input.deviceId)&&(await tx.query('SELECT 1 FROM br_push_devices d JOIN br_push_room_subscriptions s ON s.endpoint_hash=d.endpoint_hash WHERE d.account_id=$1 AND d.device_id=$2 AND d.active AND s.room_id=$3 AND s.account_id=$1 AND s.enabled LIMIT 1',[actor.id,input.deviceId,roomId])).rows.length>0;
   if(name==='push_config')return {enabled:enabled&&mine.length>0,publicKey:enabled?publicKey:null,subscribed:!!subscribed,...(!enabled?{reason:'SERVER_PUSH_NOT_CONFIGURED'}:!mine.length?{reason:'PLAYER_BINDING_REQUIRED'}:{})};
   if(name!=='push_subscribe')fail('INVALID_PUSH_ACTION');if(!enabled)fail('SERVER_PUSH_NOT_CONFIGURED');if(!mine.length)fail('PLAYER_BINDING_REQUIRED');
   if(!uuid(input.deviceId))fail('INVALID_PUSH_DEVICE');const s=validateSubscription(input.subscription),endpointHash=hash(s.endpoint);
   // Browser storage may outlive a logout: a shared device cannot retain the
   // previous account's private subscription when its owner changes.
   const old=(await tx.query('SELECT account_id FROM br_push_devices WHERE endpoint_hash=$1 FOR UPDATE',[endpointHash])).rows[0];
   if(old&&old.account_id!==actor.id)await tx.query('UPDATE br_push_room_subscriptions SET enabled=false WHERE endpoint_hash=$1',[endpointHash]);
   await tx.query('INSERT INTO br_push_devices(endpoint_hash,device_id,account_id,endpoint,p256dh,auth) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint_hash) DO UPDATE SET device_id=excluded.device_id,account_id=excluded.account_id,endpoint=excluded.endpoint,p256dh=excluded.p256dh,auth=excluded.auth,active=true,updated_at=now()',[endpointHash,input.deviceId,actor.id,s.endpoint,s.keys.p256dh,s.keys.auth]);
   await tx.query('INSERT INTO br_push_room_subscriptions(room_id,endpoint_hash,account_id) VALUES($1,$2,$3) ON CONFLICT(room_id,endpoint_hash) DO UPDATE SET account_id=excluded.account_id,enabled=true',[roomId,endpointHash,actor.id]);
   return {ok:true,subscribed:true};
  });
 }
 async function flush(limit=8){
  if(!enabled)return {configured:false,attempted:0};let attempted=0;
  for(let i=0;i<limit;i++){
   const job=await repo.transaction(async tx=>{
    await tx.query("UPDATE br_push_deliveries d SET state='expired' FROM br_push_events e WHERE d.event_id=e.id AND e.expires_at<=now() AND d.state IN ('pending','sending')");
    const row=(await tx.query("SELECT d.id,d.endpoint_hash,e.intent,p.endpoint,p.p256dh,p.auth,p.account_id,p.active,s.enabled FROM br_push_deliveries d JOIN br_push_events e ON e.id=d.event_id JOIN br_push_devices p ON p.endpoint_hash=d.endpoint_hash LEFT JOIN br_push_room_subscriptions s ON s.endpoint_hash=p.endpoint_hash AND s.room_id=e.room_id AND s.account_id=p.account_id WHERE d.state IN ('pending','sending') AND d.next_attempt_at<=now() AND (d.lease_until IS NULL OR d.lease_until<now()) AND e.expires_at>now() ORDER BY e.created_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED")).rows[0];
    if(!row)return null;
    const t=await gloryState(tx,row.intent.roomId),config=(await tx.query('SELECT config FROM br_rooms WHERE id=$1',[row.intent.roomId])).rows[0]?.config,source=t?snapshot(t):null,match=source?.matches.find(m=>m.id===row.intent.matchId),stadium=config?.stadiums.find(s=>s.id===row.intent.stadiumId);
    const message=row.active&&row.enabled&&row.account_id===row.intent.accountId?prepareCallPush(row.intent,{roomId:row.intent.roomId,match,stadium,bindings:bindings(await loadPlayerBindings(tx,row.intent.roomId))}):null;
    if(!message){await tx.query("UPDATE br_push_deliveries SET state='cancelled' WHERE id=$1",[row.id]);return {cancelled:true};}
    await tx.query("UPDATE br_push_deliveries SET state='sending',attempts=attempts+1,lease_until=now()+interval '20 seconds' WHERE id=$1",[row.id]);return {...row,message};
   });
   if(!job)break;if(job.cancelled)continue;attempted++;
   let status=0;try{const result=await send({endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth}},JSON.stringify(job.message.payload),{TTL:job.message.ttlSeconds,topic:job.message.topic,timeout:8000,vapidDetails:{subject,publicKey,privateKey}});status=result?.statusCode||201;}catch(error){status=Number(error?.statusCode)||0;}
   await repo.transaction(async tx=>{
    if([404,410].includes(status)){await tx.query('UPDATE br_push_devices SET active=false WHERE endpoint_hash=$1',[job.endpoint_hash]);await tx.query("UPDATE br_push_deliveries SET state='expired',provider_status=$1,lease_until=NULL WHERE id=$2",[status,job.id]);}
    else if(status>=200&&status<300)await tx.query("UPDATE br_push_deliveries SET state='accepted',provider_status=$1,accepted_at=now(),lease_until=NULL WHERE id=$2",[status,job.id]);
    else if(status===0||status===429||status>=500)await tx.query("UPDATE br_push_deliveries SET state='pending',provider_status=$1,next_attempt_at=now()+interval '10 seconds',lease_until=NULL WHERE id=$2",[status,job.id]);
    else await tx.query("UPDATE br_push_deliveries SET state='rejected',provider_status=$1,lease_until=NULL WHERE id=$2",[status,job.id]);
   });
  }return {configured:true,attempted};
 }
 return {action,flush,enabled};
}
