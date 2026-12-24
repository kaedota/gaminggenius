import postgres from 'npm:postgres@3.4.7';
import webpush from 'npm:web-push@3.6.7';
import {postgresRepository} from './postgres-repo.mjs';
import {gloryJsonType} from './json-parameter-types.mjs';
import {createAutoQueueX} from '../gg-queuex/directory.mjs';
import {createRoomBoard} from '../gg-queuex/room-board.mjs';
import {sharedCache} from '../gg-queuex/shared-cache.mjs';
import {createHandler} from './edge-handler.mjs';
const dbUrl=Deno.env.get('SUPABASE_DB_URL');
if(!dbUrl)throw Error('SUPABASE_DB_URL_REQUIRED');
const sql=postgres(dbUrl,{prepare:false,max:1,idle_timeout:5,connect_timeout:8,ssl:{rejectUnauthorized:true},types:{gloryJson:gloryJsonType}});
const repo=postgresRepository(sql);
const key=Deno.env.get('GG_QUEUEX_API_KEY'),eventId=Deno.env.get('GG_QUEUEX_EVENT_ID'),roomId=Deno.env.get('GG_QUEUEX_ROOM_ID');
const readQueueX=key&&eventId&&roomId ? createRoomBoard({key,eventId,roomId,
 shared:sharedCache(repo,[key.startsWith('qx_test_')?'test':'live',roomId,eventId].join(':'))}) : null;
const hostSlug=Deno.env.get('GG_QUEUEX_AUTO_HOST');
const autoQueueX=hostSlug==='gaminggenius' && key && /^qx_live_[\w-]+$/.test(key)
 ? createAutoQueueX({repo,key,hostSlug}) : null;
Deno.serve(createHandler(repo,{
 autoQueueX,
 readQueueX,
 key:Deno.env.get('GG_GLORY_CHALLONGE_API_KEY')||'',
 push:{publicKey:Deno.env.get('GG_GLORY_VAPID_PUBLIC_KEY')||'',privateKey:Deno.env.get('GG_GLORY_VAPID_PRIVATE_KEY')||'',subject:Deno.env.get('GG_GLORY_VAPID_SUBJECT')||'',send:webpush.sendNotification.bind(webpush)},
 waitUntil:promise=>EdgeRuntime.waitUntil(promise.catch(()=>{})),
}));
