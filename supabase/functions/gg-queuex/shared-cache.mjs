// The scope comes from server configuration only. Checkpoints must contain
// sanitized board data, never upstream credentials, headers or raw responses.
const sleep = ms => new Promise(resolve=>setTimeout(resolve,ms));
const table = 'gg_glory_private.queuex_board_cache';
const valid = row => Number.isSafeInteger(row?.until) && row.until>Date.now() &&
  Number.isInteger(row.status) && row.status>=200 && row.status<=599 &&
  row.body!==undefined && (row.checkpoint===null ||
    (typeof row.checkpoint==='object' && !Array.isArray(row.checkpoint)));

export function sharedCache(repo,scope) {
  async function readOrClaim() {
    return repo.transaction(async tx=>{
      // Hits and waiting readers use a plain MVCC read, without a row lock.
      const [row]=(await tx.query(`SELECT CASE WHEN expires_at>clock_timestamp() THEN envelope END AS ready,
        lease_until>clock_timestamp() AS busy FROM ${table} WHERE scope=$1`,[scope])).rows;
      if (row?.ready || row?.busy) return row;
      const [lease]=(await tx.query(`INSERT INTO ${table} AS c (scope,lease_id,lease_until)
        VALUES ($1,gen_random_uuid(),clock_timestamp()+interval '15 seconds')
        ON CONFLICT (scope) DO UPDATE SET lease_id=excluded.lease_id,lease_until=excluded.lease_until
        WHERE c.expires_at<=clock_timestamp() AND c.lease_until<=clock_timestamp()
        RETURNING lease_id,envelope->'checkpoint' AS previous`,[scope])).rows;
      return lease;
    });
  }
  async function run(load) {
    if (typeof scope!=='string' || !scope.trim() || scope.length>512) throw Error();
    const deadline=Date.now()+7000;
    for (let attempt=0;attempt<12 && Date.now()<deadline;attempt++) {
      const row=await readOrClaim();
      if (row?.ready) return row.ready;
      if (!row?.lease_id) {
        await sleep(Math.min(100*2**attempt,800,deadline-Date.now()));
        continue;
      }
      // The lease transaction has committed. Do not hold a connection while
      // waiting for QueueX. A crashed loader loses ownership automatically.
      const result=await load(row.previous ?? null);
      if (!valid(result)) throw Error();
      const {checkpoint,until,body,status}=result;
      const json=JSON.stringify({checkpoint,until,body,status});
      const [saved]=await repo.transaction(async tx=>(await tx.query(`UPDATE ${table}
        SET envelope=$3::jsonb,expires_at=to_timestamp($4::double precision/1000),
            lease_id=NULL,lease_until='-infinity'
        WHERE scope=$1 AND lease_id=$2 AND lease_until>clock_timestamp()
          AND to_timestamp($4::double precision/1000)>clock_timestamp()
        RETURNING envelope`,[scope,row.lease_id,json,until])).rows);
      return saved?.envelope;
    }
    throw Error();
  }
  // A single waiter per worker. On a DB failure never bypass the lease.
  let pending;
  return async function shared(load) {
    try {
      pending ??= run(load).finally(()=>{pending=null;});
      const result=await pending;
      if (!valid(result)) throw Error();
      return structuredClone(result);
    } catch { throw Error('QX_CACHE_UNAVAILABLE'); }
  };
}
