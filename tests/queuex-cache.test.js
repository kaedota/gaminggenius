import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sharedCache} from '../supabase/functions/gg-queuex/shared-cache.mjs';

const scope='test:room:evt_demo';
const envelope=(n,status=200)=>({checkpoint:{n},body:{score:n},status,until:Date.now()+15000});
function setup() {
  const rows=new Map();
  let leases=0;
  const repo={transaction:async work=>work({query:async(sql,[id,ticket,json])=>{
    assert.match(sql,/gg_glory_private\.queuex_board_cache/);
    const row=rows.get(id) ?? {};
    const ready=row.data?.until>Date.now() ? row.data : null;
    if (sql.startsWith('SELECT')) return {rows:[{ready,busy:!!row.owner}]};
    if (sql.startsWith('INSERT')) {
      if (ready||row.owner) return {rows:[]};
      row.owner=++leases;
      rows.set(id,row);
      return {rows:[{lease_id:row.owner,previous:row.data?.checkpoint ?? null}]};
    }
    assert.match(sql,/^UPDATE/);
    if (row.owner!==ticket) return {rows:[]};
    row.owner=null;
    row.data=JSON.parse(json);
    return {rows:[{envelope:row.data}]};
  }})};
  return {rows,worker:(id=scope)=>sharedCache(repo,id)};
}

test('workers share one request, including error envelopes, then resume from just the checkpoint',async()=>{
  const {rows,worker}=setup();
  let count=0;
  const error=envelope(1,429);
  const load=async previous=>{assert.equal(previous,null);count++;return error;};
  const results=await Promise.all(Array.from({length:8},worker.bind(null,scope))
    .flatMap(shared=>[shared(load),shared(load)]));
  assert.equal(count,1);
  for (const item of results) assert.deepEqual(item,error);
  results[0].body.score=999;
  assert.deepEqual(await worker()(load),error);
  assert.equal(count,1);
  rows.get(scope).data.until=Date.now()-1;
  const next=envelope(2);
  assert.deepEqual(await worker()(async prior=>{assert.deepEqual(prior,{n:1});return next;}),next);
  assert.deepEqual(await worker('live:room:evt_demo')(load),error);
  assert.equal(count,2);
});

test('late owner cannot overwrite a successor or return stale data',async()=>{
  const {rows,worker}=setup();
  const successor=envelope(2);
  await assert.rejects(worker()(async()=>{
    rows.get(scope).owner=null;
    await worker()(async()=>successor);
    return envelope(1);
  }),/QX_CACHE_UNAVAILABLE/);
  assert.deepEqual(await worker()(()=>assert.fail()),successor);
});

test('DB failure and malformed or expired responses never fall back to uncontrolled reads',async()=>{
  let loads=0;
  const failed=sharedCache({transaction:async()=>{throw Error('sensitive');}},scope);
  await assert.rejects(failed(async()=>{loads++;return envelope(1);}),{message:'QX_CACHE_UNAVAILABLE'});
  assert.equal(loads,0);
  for (const patch of [{until:Date.now()-1},{status:NaN},{checkpoint:'raw'},{body:undefined}]) {
    const {worker,rows}=setup();
    await assert.rejects(worker()(async()=>({...envelope(1),...patch})),/QX_CACHE_UNAVAILABLE/);
    assert.equal(rows.get(scope).data,undefined);
  }
});
