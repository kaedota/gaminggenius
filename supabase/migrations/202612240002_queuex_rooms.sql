-- Host-owned public directory pointers only. Existing rooms remain unmanaged.
BEGIN;
CREATE TABLE IF NOT EXISTS gg_glory_private.queuex_auto_rooms (
  scope text NOT NULL,
  event_id text NOT NULL,
  room_id text NOT NULL UNIQUE,
  listed boolean NOT NULL DEFAULT true,
  PRIMARY KEY (scope,event_id)
);
ALTER TABLE gg_glory_private.queuex_auto_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gg_glory_private.queuex_auto_rooms FROM PUBLIC, anon, authenticated;
COMMIT;
