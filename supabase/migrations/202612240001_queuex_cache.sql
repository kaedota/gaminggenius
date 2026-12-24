-- Run after Glory Go. The server-only QX read cache never locks a Battle Room.
BEGIN;
CREATE TABLE IF NOT EXISTS gg_glory_private.queuex_board_cache (
  scope text PRIMARY KEY CHECK (length(scope) BETWEEN 1 AND 512),
  envelope jsonb CHECK (jsonb_typeof(envelope) = 'object'),
  expires_at timestamptz NOT NULL DEFAULT '-infinity',
  lease_id uuid,
  lease_until timestamptz NOT NULL DEFAULT '-infinity'
);
ALTER TABLE gg_glory_private.queuex_board_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON gg_glory_private.queuex_board_cache FROM PUBLIC, anon, authenticated;
COMMIT;
