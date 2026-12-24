// Server only. Pass one complete, successfully validated public live-key host
// listing. Never pass a partial page or substitute [] for a failed QX request.
import {buildRoom} from '../gg-glory/core/queuex-room.mjs';

const secret=/qx_(?:test|live|app)_/i;
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const select=`SELECT m.event_id,m.room_id,m.listed,
  (e.state @> jsonb_build_object('id',m.room_id,'queuexAuto',true,'engine','queuex-chat',
    'stage','queuex','queuex',jsonb_build_object('eventId',m.event_id,'mode','live'))
    AND r.config @> '{"queuexAuto":true,"previewOnly":false,"chatOnly":true}'
    AND r.config->'queuexListed'=to_jsonb(m.listed)) AS owned,
  (r.config @> '{"enabled":true,"archived":false}'
    AND e.state->>'status' IN ('live','ended')) AS active
  FROM queuex_auto_rooms m LEFT JOIN glory_events e ON e.id=m.room_id
  LEFT JOIN br_rooms r ON r.id=m.room_id WHERE m.scope=$1`;

export function autoRooms(repo,scope) {
  if (typeof scope!=='string'||!/^[a-z0-9_-]{1,200}$/i.test(scope)||secret.test(scope))
    throw Error('INVALID_QUEUEX_HOST');
  async function lookup(roomId) {
    if (typeof roomId!=='string'||!uuid.test(roomId)) return null;
    return repo.transaction(async tx=>{
      const {rows:[r]}=await tx.query(select+' AND m.listed AND m.room_id=$2',[scope,roomId]);
      return r?.owned && r.active ? {eventId:r.event_id,roomId:r.room_id} : null;
    });
  }
  async function sync(events) {
    if (!Array.isArray(events)) throw Error('INVALID_QUEUEX_DIRECTORY');
    const wanted=new Map();
    for (const e of events) {
      if (!['live','upcoming','completed'].includes(e?.status) ||
          typeof e.id!=='string'||!/^evt_[\w-]{1,196}$/.test(e.id)||secret.test(e.id)||
          typeof e.name!=='string'||!e.name.trim()||e.name.length>200||secret.test(e.name)||
          /[\x00-\x1f\x7f]/.test(e.name)||e.is_test||e.test||e.isTest||
          (e.mode!=null&&e.mode!=='live')||(e.visibility!=null&&e.visibility!=='public'))
        throw Error('INVALID_QUEUEX_DIRECTORY');
      wanted.set(e.id,e);
    }
    return repo.transaction(async tx=>{
      // Serialize only short directory mutations for this host, never a network request.
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('gg-qx-auto:'||$1::text,0))",[scope]);
      const {rows}=await tx.query(select+` AND (m.listed OR m.event_id IN
        (SELECT jsonb_array_elements_text($2::jsonb)))`,[scope,JSON.stringify([...wanted.keys()])]);
      const known=new Map(rows.map(r=>[r.event_id,r])),fresh=[],flips=[],result=[];
      for (const r of rows) {
        const listed=wanted.has(r.event_id);
        if (r.owned && listed!==r.listed) flips.push({id:r.room_id,listed});
      }
      for (const [eventId,e] of wanted) {
        const r=known.get(eventId);
        if (r && (!r.owned||!r.active)) continue;
        const roomId=r?.room_id ?? crypto.randomUUID();
        if (!r) {
          const {state,config}=buildRoom({roomId,eventId,title:e.name,mode:'live',players:[]});
          state.queuexAuto=true;
          config.queuexAuto=config.queuexListed=true;
          fresh.push({roomId,eventId,state,config});
        }
        result.push({...e,roomId});
      }
      // Plain inserts: a collision must roll back, never adopt or overwrite a room.
      if (fresh.length) {
        const data=JSON.stringify(fresh);
        await tx.query(`INSERT INTO glory_events(id,state)
          SELECT x->>'roomId',x->'state' FROM jsonb_array_elements($1::jsonb) x`,[data]);
        await tx.query(`INSERT INTO br_rooms(id,config)
          SELECT x->>'roomId',x->'config' FROM jsonb_array_elements($1::jsonb) x`,[data]);
        await tx.query(`INSERT INTO queuex_auto_rooms(scope,event_id,room_id)
          SELECT $1,x->>'eventId',x->>'roomId' FROM jsonb_array_elements($2::jsonb) x`,[scope,data]);
      }
      if (flips.length) {
        const changes=JSON.stringify(flips);
        const changed=await tx.query(`UPDATE br_rooms r SET
          config=jsonb_set(r.config,'{queuexListed}',to_jsonb(f.listed)),revision=r.revision+1
          FROM jsonb_to_recordset($1::jsonb) AS f(id text,listed boolean)
          WHERE r.id=f.id AND r.config @> '{"queuexAuto":true,"previewOnly":false,"chatOnly":true}'
          RETURNING r.id`,[changes]);
        if (changed.rows.length!==flips.length) throw Error('QUEUEX_ROOM_MISMATCH');
        await tx.query(`UPDATE queuex_auto_rooms m SET listed=f.listed
          FROM jsonb_to_recordset($2::jsonb) AS f(id text,listed boolean)
          WHERE m.scope=$1 AND m.room_id=f.id`,[scope,changes]);
      }
      return result;
    });
  }
  return {sync,lookup};
}
