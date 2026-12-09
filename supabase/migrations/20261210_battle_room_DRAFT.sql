-- DRAFT ONLY. Not applied. No existing tournament/account/ranking/payment table is modified.
-- Production adapter and staff/age-policy review are required before deployment.
BEGIN;
CREATE SCHEMA IF NOT EXISTS gg_battle_room;
REVOKE ALL ON SCHEMA gg_battle_room FROM PUBLIC,anon,authenticated;
SET LOCAL search_path TO gg_battle_room;
CREATE TABLE rooms(id text PRIMARY KEY,config jsonb NOT NULL DEFAULT '{"enabled":false,"archived":false,"stadiums":[],"judges":[],"slowModeSeconds":3}',revision bigint NOT NULL DEFAULT 1);
-- Stadiums are stable-ID configuration records in config.stadiums. There is no fixed array length or 12/16/20 CHECK constraint.
-- Match state is NOT stored here: authoritative Tournament adapter owns assignment/call/start/result.
CREATE TABLE members(room_id text NOT NULL REFERENCES rooms,account_id uuid NOT NULL REFERENCES auth.users,profile jsonb NOT NULL,PRIMARY KEY(room_id,account_id));
CREATE TABLE messages(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL REFERENCES rooms,author_id uuid REFERENCES auth.users,client_id uuid,record jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(room_id,author_id,client_id));
CREATE INDEX message_paging ON messages(room_id,id DESC);
CREATE TABLE system_events(room_id text NOT NULL REFERENCES rooms,event_id text NOT NULL,message_id bigint NOT NULL REFERENCES messages,PRIMARY KEY(room_id,event_id));
CREATE TABLE presence(room_id text NOT NULL REFERENCES rooms,identity text NOT NULL,seen_at timestamptz NOT NULL,PRIMARY KEY(room_id,identity));
CREATE INDEX presence_expiry ON presence(room_id,seen_at);
CREATE TABLE receipts(room_id text NOT NULL REFERENCES rooms,actor_id uuid NOT NULL REFERENCES auth.users,request_id uuid NOT NULL,fingerprint text NOT NULL,result jsonb NOT NULL,PRIMARY KEY(room_id,actor_id,request_id));
CREATE TABLE moderation(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,room_id text NOT NULL REFERENCES rooms,actor_id uuid NOT NULL REFERENCES auth.users,action text NOT NULL,target text,created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reports(room_id text NOT NULL REFERENCES rooms,account_id uuid NOT NULL REFERENCES auth.users,message_id bigint NOT NULL REFERENCES messages,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(room_id,account_id,message_id));
ALTER TABLE rooms ENABLE ROW LEVEL SECURITY;ALTER TABLE members ENABLE ROW LEVEL SECURITY;ALTER TABLE messages ENABLE ROW LEVEL SECURITY;ALTER TABLE system_events ENABLE ROW LEVEL SECURITY;ALTER TABLE presence ENABLE ROW LEVEL SECURITY;ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;ALTER TABLE moderation ENABLE ROW LEVEL SECURITY;ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA gg_battle_room FROM PUBLIC,anon,authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA gg_battle_room FROM PUBLIC,anon,authenticated;
-- Deliberately no anon/authenticated write policies or public RPCs. No service keys in the client.
COMMIT;
