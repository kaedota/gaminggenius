-- Glory Go only. No existing GG, payments, Camp, PosPal or tournament tables are changed.
BEGIN;
CREATE SCHEMA IF NOT EXISTS gg_glory_private;
REVOKE ALL ON SCHEMA gg_glory_private FROM PUBLIC, anon, authenticated;
SET LOCAL search_path TO gg_glory_private, pg_temp;
CREATE TABLE IF NOT EXISTS br_rooms(id text PRIMARY KEY,config jsonb NOT NULL,revision bigint NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS br_members(room_id text NOT NULL,account_id text NOT NULL,profile jsonb NOT NULL,PRIMARY KEY(room_id,account_id));
CREATE TABLE IF NOT EXISTS br_messages(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,author_id text,client_id text,record jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(room_id,author_id,client_id));
CREATE INDEX IF NOT EXISTS br_messages_page ON br_messages(room_id,id DESC);
CREATE TABLE IF NOT EXISTS br_system_events(room_id text NOT NULL,event_id text NOT NULL,message_id bigint NOT NULL,PRIMARY KEY(room_id,event_id));
CREATE TABLE IF NOT EXISTS br_room_outbox(room_id text NOT NULL,event_id text NOT NULL,text text NOT NULL,delivered boolean NOT NULL DEFAULT false,PRIMARY KEY(room_id,event_id));
CREATE TABLE IF NOT EXISTS br_presence(room_id text NOT NULL,identity text NOT NULL,seen_at timestamptz NOT NULL,PRIMARY KEY(room_id,identity));
CREATE TABLE IF NOT EXISTS br_receipts(room_id text NOT NULL,actor_id text NOT NULL,request_id text NOT NULL,fingerprint text NOT NULL,result jsonb NOT NULL,PRIMARY KEY(room_id,actor_id,request_id));
CREATE TABLE IF NOT EXISTS br_moderation(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,target text,created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS br_reports(room_id text NOT NULL,account_id text NOT NULL,message_id bigint NOT NULL,created_at timestamptz DEFAULT now(),PRIMARY KEY(room_id,account_id,message_id));

CREATE TABLE IF NOT EXISTS br_judge_directory(account_id text PRIMARY KEY,profile jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_events(id text PRIMARY KEY,state jsonb NOT NULL); CREATE TABLE IF NOT EXISTS glory_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,event_id text NOT NULL,actor_id text NOT NULL,command jsonb NOT NULL,before_state jsonb NOT NULL,created_at timestamptz DEFAULT now()); CREATE TABLE IF NOT EXISTS glory_sync_ops(event_id text NOT NULL,request_id text NOT NULL,actor_id text NOT NULL,fingerprint text NOT NULL,stage text NOT NULL,result jsonb,PRIMARY KEY(event_id,request_id));

CREATE TABLE IF NOT EXISTS br_player_presence(room_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,display_name text NOT NULL,account_name text NOT NULL,verified_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,account_id,player_id));
CREATE TABLE IF NOT EXISTS br_entry_bindings(room_id text NOT NULL,entry_id text NOT NULL,account_id text NOT NULL,player_id text NOT NULL,assigned_by text NOT NULL,assigned_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,entry_id));
CREATE TABLE IF NOT EXISTS br_player_binding_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL,actor_id text NOT NULL,action text NOT NULL,entry_ids jsonb NOT NULL,before_bindings jsonb NOT NULL,after_binding jsonb,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS br_push_devices(
 endpoint_hash text PRIMARY KEY,device_id uuid NOT NULL,account_id text NOT NULL,
 endpoint text NOT NULL,p256dh text NOT NULL,auth text NOT NULL,active boolean NOT NULL DEFAULT true,
 updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS br_push_devices_owner ON br_push_devices(account_id,device_id);
CREATE TABLE IF NOT EXISTS br_push_room_subscriptions(
 room_id text NOT NULL,endpoint_hash text NOT NULL REFERENCES br_push_devices(endpoint_hash),
 account_id text NOT NULL,enabled boolean NOT NULL DEFAULT true,
 PRIMARY KEY(room_id,endpoint_hash));
CREATE TABLE IF NOT EXISTS br_push_events(
 id text PRIMARY KEY,room_id text NOT NULL,intent jsonb NOT NULL,expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS br_push_deliveries(
 id text PRIMARY KEY,event_id text NOT NULL REFERENCES br_push_events(id),endpoint_hash text NOT NULL,
 state text NOT NULL DEFAULT 'pending',attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),lease_until timestamptz,
 provider_status integer,accepted_at timestamptz);
CREATE INDEX IF NOT EXISTS br_push_deliveries_pending ON br_push_deliveries(state,next_attempt_at);

DO $private$ DECLARE item record; BEGIN
 FOR item IN SELECT tablename FROM pg_tables WHERE schemaname='gg_glory_private' LOOP
  EXECUTE format('ALTER TABLE gg_glory_private.%I ENABLE ROW LEVEL SECURITY',item.tablename);
 END LOOP;
END $private$;
REVOKE ALL ON ALL TABLES IN SCHEMA gg_glory_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA gg_glory_private FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA gg_glory_private REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA gg_glory_private REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
COMMIT;
