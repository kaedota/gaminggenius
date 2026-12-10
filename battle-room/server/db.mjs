import {gloryDDL} from '../glory/store.mjs';
import {fileURLToPath} from 'node:url';
const modulePath=process.env.PGLITE_MODULE||fileURLToPath(new URL('../../../repository/player-system/node_modules/@electric-sql/pglite/dist/index.js',import.meta.url));
const {PGlite}=await import(modulePath.startsWith('/')?new URL('file://'+modulePath).href:/^[A-Z]:/i.test(modulePath)?new URL('file:///'+modulePath.replaceAll('\\','/')).href:modulePath);
export const ddl=`CREATE TABLE IF NOT EXISTS br_rooms(id text PRIMARY KEY,config jsonb NOT NULL,revision bigint NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS br_members(room_id text NOT NULL,account_id text NOT NULL,profile jsonb NOT NULL,PRIMARY KEY(room_id,account_id));
CREATE TABLE IF NOT EXISTS br_messages(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,author_id text,client_id text,record jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(room_id,author_id,client_id));
CREATE INDEX IF NOT EXISTS br_messages_page ON br_messages(room_id,id DESC);
CREATE TABLE IF NOT EXISTS br_system_events(room_id text NOT NULL,event_id text NOT NULL,message_id bigint NOT NULL,PRIMARY KEY(room_id,event_id));
CREATE TABLE IF NOT EXISTS br_preview_outbox(room_id text NOT NULL,event_id text NOT NULL,text text NOT NULL,delivered boolean NOT NULL DEFAULT false,PRIMARY KEY(room_id,event_id));
CREATE TABLE IF NOT EXISTS br_presence(room_id text NOT NULL,identity text NOT NULL,seen_at timestamptz NOT NULL,PRIMARY KEY(room_id,identity));
CREATE TABLE IF NOT EXISTS br_receipts(room_id text NOT NULL,actor_id text NOT NULL,request_id text NOT NULL,fingerprint text NOT NULL,result jsonb NOT NULL,PRIMARY KEY(room_id,actor_id,request_id));
CREATE TABLE IF NOT EXISTS br_moderation(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,target text,created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS br_reports(room_id text NOT NULL,account_id text NOT NULL,message_id bigint NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(room_id,account_id,message_id));
CREATE TABLE IF NOT EXISTS br_preview_source(id text PRIMARY KEY,snapshot jsonb NOT NULL);`;
export async function database(path){const db=new PGlite(path);await db.exec(ddl);await db.exec(gloryDDL);let tail=Promise.resolve();return{db,transaction:fn=>{const p=tail.then(()=>db.transaction(fn));tail=p.catch(()=>{});return p;},close:()=>db.close()};}
