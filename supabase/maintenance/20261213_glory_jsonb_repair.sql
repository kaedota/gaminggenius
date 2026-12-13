-- REVIEWED ADMIN REPAIR, not an automatic migration. Deploy the serializer fix
-- first. Changes only parseable, double-encoded JSON in gg_glory_private.
-- Keeps every event, participant and receipt. Every original value is backed
-- up in the existing private glory_audit table before its update, atomically.
BEGIN;
SET LOCAL search_path TO gg_glory_private, pg_temp;
SET LOCAL statement_timeout='15000';
DO $repair$
DECLARE
 col record; item record; parsed jsonb; expected_kind text; row_key jsonb;
 batch constant text := '20261213-postgres-jsonb-wire-v1';
 repaired integer := 0; skipped integer := 0;
BEGIN
 FOR col IN
  SELECT c.table_name,c.column_name FROM information_schema.columns c
  WHERE c.table_schema='gg_glory_private' AND c.data_type='jsonb'
  ORDER BY c.table_name,c.column_name
 LOOP
  expected_kind := CASE WHEN col.table_name='br_player_binding_audit' AND col.column_name IN ('entry_ids','before_bindings') THEN 'array' ELSE 'object' END;
  FOR item IN EXECUTE format('SELECT ctid AS repair_ctid,to_jsonb(t) AS repair_row,%I AS original FROM gg_glory_private.%I t WHERE jsonb_typeof(%I)=''string'' FOR UPDATE',col.column_name,col.table_name,col.column_name)
  LOOP
   BEGIN parsed := (item.original #>> '{}')::jsonb;
   EXCEPTION WHEN invalid_text_representation THEN skipped:=skipped+1;CONTINUE;
   END;
   IF jsonb_typeof(parsed) IS DISTINCT FROM expected_kind THEN skipped:=skipped+1;CONTINUE;END IF;
   row_key:=jsonb_strip_nulls(jsonb_build_object('id',item.repair_row->'id','room_id',item.repair_row->'room_id','event_id',item.repair_row->'event_id','account_id',item.repair_row->'account_id','actor_id',item.repair_row->'actor_id','request_id',item.repair_row->'request_id'));
   INSERT INTO gg_glory_private.glory_audit(event_id,actor_id,command,before_state)
   VALUES(coalesce(item.repair_row->>'event_id',item.repair_row->>'room_id',item.repair_row->>'id','jsonb-repair'),
    'system:jsonb-repair-20261213',
    jsonb_build_object('type','postgres_jsonb_wire_repair','batch',batch,'table',col.table_name,'column',col.column_name,'row_key',row_key,'decoded_kind',expected_kind),
    jsonb_build_object('original_value',item.original,'row_key',row_key));
   EXECUTE format('UPDATE gg_glory_private.%I SET %I=$1 WHERE ctid=$2 AND %I=$3',col.table_name,col.column_name,col.column_name)
    USING parsed,item.repair_ctid,item.original;
   repaired:=repaired+1;
  END LOOP;
 END LOOP;
 RAISE NOTICE 'Glory JSON repair: % values repaired, % unparseable/unexpected values preserved; batch %',repaired,skipped,batch;
END $repair$;
COMMIT;

-- Counts only; no customer data or original JSON is returned.
SELECT command->>'table' AS repaired_table,command->>'column' AS repaired_column,count(*) AS backed_up_values
FROM gg_glory_private.glory_audit
WHERE command->>'type'='postgres_jsonb_wire_repair' AND command->>'batch'='20261213-postgres-jsonb-wire-v1'
GROUP BY 1,2 ORDER BY 1,2;
