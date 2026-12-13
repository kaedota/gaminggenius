import postgres from 'npm:postgres@3.4.7';
import webpush from 'npm:web-push@3.6.7';
import {postgresRepository} from './postgres-repo.mjs';
import {gloryJsonType} from './json-parameter-types.mjs';
import {createHandler} from './edge-handler.mjs';
const dbUrl=Deno.env.get('SUPABASE_DB_URL');
if(!dbUrl)throw Error('SUPABASE_DB_URL_REQUIRED');
const sql=postgres(dbUrl,{prepare:false,max:1,idle_timeout:5,connect_timeout:8,ssl:{rejectUnauthorized:true},types:{gloryJson:gloryJsonType}});
const repo=postgresRepository(sql);
Deno.serve(createHandler(repo,{
 key:Deno.env.get('GG_GLORY_CHALLONGE_API_KEY')||'',
 push:{publicKey:Deno.env.get('GG_GLORY_VAPID_PUBLIC_KEY')||'',privateKey:Deno.env.get('GG_GLORY_VAPID_PRIVATE_KEY')||'',subject:Deno.env.get('GG_GLORY_VAPID_SUBJECT')||'',send:webpush.sendNotification.bind(webpush)},
 waitUntil:promise=>EdgeRuntime.waitUntil(promise.catch(()=>{})),
}));
