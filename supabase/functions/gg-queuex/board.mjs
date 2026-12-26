import {progressFormat, progressMatch, progressBoard} from './progress.mjs';

// One operator-selected event per broadcast. Never take a URL or event ID from the viewer.
const label = value => typeof value === 'string' ? value : '';
const number = value => Number.isSafeInteger(value) ? value : null;
export function publicEvent(data, eventId, ggSpectators = false) {
  // An entry code gates registration. Only the verified GG host may relay
  // a started code-required event. Never return codes, sign-up data or links.
  const coded = ggSpectators && data?.visibility === 'code_required' &&
    ['live','completed'].includes(data.status) && !data.test && !data.is_test && !data.isTest &&
    (data.mode == null || data.mode === 'live');
  if (!data || data.id !== eventId || (!coded && data.visibility !== 'public') ||
      !['live', 'upcoming', 'completed'].includes(data.status) || !label(data.name)) return null;
  let url;
  try { url = new URL(data.url); } catch { return null; }
  if (!['https://queuex.co', 'https://qxc.app', 'https://www.queuex.co'].includes(url.origin)
      || url.username || url.password) return null;
  url.search = url.hash = '';
  const signup = data.status === 'upcoming' && number(data.players_count) !== null && data.players_count >= 0
    ? {entries:data.players_count, capacity:number(data.capacity) > 0 ? data.capacity : null} : {};
  if (data.status === 'upcoming' && ['open','not_open','closed'].includes(data.registration))
    signup.registration = data.registration;
  return {id: eventId, name: data.name, status: data.status, ...(coded ? {} : {url:url.href}), ...signup,
    start: Number.isFinite(Date.parse(data.starts_at)) ? data.starts_at : null};
}

function pairing(match) {
  const side = p => ({id: typeof p?.id==='string' && /^ply_[0-9a-zA-Z_-]{1,180}$/.test(p.id) && !/qx_(test|live|app)_/i.test(p.id) ? p.id : null,
    name: !p ? '' : safe(p.blader_name) ? p.blader_name : 'GG Player', score: number(p?.score)});
  return [side(match?.player1), side(match?.player2)];
}

// Before the event starts, show unoccupied stadiums only. Never announce early
// pairings, even if the provider switches to live between these two requests.
function preStart(data) {
  if (data?.event_status !== 'upcoming' || !Array.isArray(data.stadiums)) return null;
  const stadiums = data.stadiums.filter(s => s?.state === 'open' && s.match === null && label(s.name).trim())
    .map(s => ({name:s.name, state:'open', sides:[]}));
  return stadiums.length ? {stadiums, count:null, waiting:[]} : null;
}

const publicFixture = (value,eventId,showCoded) =>
  (value?.event_id==null || value.event_id===eventId) &&
  (value?.event_status==null || ['live','completed'].includes(value.event_status)) &&
  (value?.visibility==null || value.visibility==='public' || (showCoded && value.visibility==='code_required'));

function queue(data,eventId,withProgress,showCoded) {
  if (data?.event_status !== 'live' || !Array.isArray(data.stadiums) ||
      !Array.isArray(data.waiting) || !publicFixture(data,eventId,showCoded)) return null;
  const eligible=m=>validMatch(m,eventId) && publicFixture(m,eventId,showCoded);
  const stadiums=data.stadiums.filter(s=>['playing','called','open'].includes(s?.state) &&
    (!withProgress || (safe(s.name) && (s.state==='open' ? s.match==null : eligible(s.match)))));
  const waiting=withProgress ? data.waiting.filter(w=>eligible(w?.match)) : data.waiting;
  // Internal identity checks for the secondary feed. Do not publish the lookup.
  const rounds = new Map();
  for (const {match:m} of [...stadiums,...waiting.slice(0,25)].filter(Boolean)) {
    if (!m?.id || typeof m.id !== 'string') continue;
    rounds.set(m.id,rounds.has(m.id) || m.bye === true ||
      (m.event_id != null && m.event_id !== eventId) ? null : number(m.round?.number));
  }
  const queueRows = withProgress ? [
    ...stadiums.filter(s=>s.state!=='open'),
    ...waiting.slice(0,800)
  ].slice(0,800).map(item=>progressMatch(item?.match,eventId)).filter(Boolean) : undefined;
  return {rounds,queueRows,floor:{
    stadiums: stadiums.map(s => ({matchId:label(s.match?.id), name: label(s.name), state: s.state, sides: pairing(s.state === 'open' ? null : s.match)})),
    count: number(data.waiting_count),
    waiting: waiting.slice(0, 25).map(w => ({matchId:label(w.match?.id), position: number(w.position), sides: pairing(w.match)}))
  }};
}

function standings(result) {
  if (!Array.isArray(result?.data)) return null;
  return {final: result.final === true, rows: result.data.map(s => ({
    rank: number(s.rank), shared: s.rank_shared === true, player: safe(s.blader_name) ? s.blader_name : 'GG Player',
    wins: number(s.wins), losses: number(s.losses), ties: number(s.ties), diff: number(s.points_diff)
  }))};
}

const safe = value => typeof value === 'string' && value.trim() && value.length <= 160 &&
  !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(value);
const validMatch = (m,eventId) => m && m.bye !== true && (m.event_id == null || m.event_id === eventId) &&
  typeof m.id === 'string' && /^mat_[\w-]{1,180}$/.test(m.id) && !/qx_(test|live|app)_/i.test(m.id);
const validPage = (result,eventId) => Array.isArray(result?.data) && result.data.length <= 100 &&
  (result.event_id == null || result.event_id === eventId);
// The cut can restart at round 1. The existing four-result strip must remain
// score-only even when the private checkpoint also carries bracket positions.
const isCut = m => m.stage==='cut' || m.stage==='third';
const latest = rows => [...rows.values()].sort((a,b)=>isCut(b)-isCut(a) || (b.round ?? 0)-(a.round ?? 0))
  .slice(0,4).map(({matchId,round,stadium,sides})=>({matchId,round,stadium,
    sides:sides.map(({name,score})=>({name,score}))}));

// /matches has round numbers, not completion times. Keep the confirmed score
// separate from live calls. Never derive a winner or an arrival time.
function collectFinals(rows,data,eventId) {
  const side = p => ({name:safe(p.blader_name) ? p.blader_name.trim() : 'GG Player',score:p.score});
  for (const m of data) {
    if (m?.status !== 'completed' || !validMatch(m,eventId) ||
        ![m.player1,m.player2].every(p => Number.isSafeInteger(p?.score) && p.score >= 0)) continue;
    rows.set(m.id,{matchId:m.id,round:number(m.round?.number),stadium:safe(m.stadium) ? m.stadium.trim() : null,
      sides:[side(m.player1),side(m.player2)]});
  }
}

async function completedResults(read,eventId) {
  const rows = new Map(), seen = new Set();
  const signal = AbortSignal.timeout(1800);
  // Bound the optional lookup and its total deadline even on a very large event.
  let cursor = null;
  for (let page=0; page<4; page++) {
    const path = '/matches?status=completed&limit=100' + (cursor ? '&cursor='+encodeURIComponent(cursor) : '');
    const result = await read(path,signal);
    if (!validPage(result,eventId)) return [];
    collectFinals(rows,result.data,eventId);
    cursor = result.next_cursor;
    if (cursor == null) break;
    if (typeof cursor !== 'string' || !cursor || cursor.length>1024 || seen.has(cursor)) return [];
    seen.add(cursor);
  }
  return latest(rows);
}

// Never promote an unassigned fixture, infer a call from a start, or replay a
// snapshot over a newer queue. Only the queue supplies names and seat identity.
function activeRows(data,eventId) {
  const rows = [], ids = new Set(), duplicates = new Set();
  for (const m of data) {
    if (!validMatch(m,eventId)) continue;
    if (ids.has(m.id)) duplicates.add(m.id);
    ids.add(m.id);
    if (!['called','in_progress'].includes(m.status) || !safe(m.stadium) ||
        !(number(m.round?.number)>0)) continue;
    const players=[m.player1,m.player2];
    const playing=m.status==='in_progress';
    if (!players.every(p=>typeof p?.id==='string' && /^ply_[\w-]{1,180}$/.test(p.id) &&
      !/qx_(test|live|app)_/i.test(p.id) && (!playing || (Number.isSafeInteger(p.score) && p.score>=0))) ||
        players[0].id===players[1].id) continue;
    rows.push({id:m.id,stadium:m.stadium,round:m.round.number,playing,
      players:players.map(p=>({id:p.id,score:playing?p.score:null}))});
  }
  return rows.filter(r=>!duplicates.has(r.id) && rows.filter(o=>o.stadium===r.stadium).length===1);
}

function mergeLive(snapshot,active,finals) {
  if (!snapshot) return null;
  const {rounds}=snapshot;
  const floor=structuredClone(snapshot.floor);
  const busy=new Set();
  for (const seat of floor.stadiums) {
    if (finals.has(seat.matchId)) Object.assign(seat,{state:'open',matchId:'',sides:[]});
    if (seat.state!=='open') for (const p of seat.sides) busy.add(p.id);
  }
  const moved=new Set();
  for (const m of active) {
    if (finals.has(m.id) || rounds.get(m.id)!==m.round) continue;
    const seats=floor.stadiums.filter(s=>s.name===m.stadium);
    if (seats.length!==1) continue;
    const seat=seats[0];
    const vacant=seat.state==='open' && !seat.matchId;
    const source=vacant ? floor.waiting.find(w=>w.matchId===m.id) : seat;
    if (source?.matchId!==m.id || (seat.state==='playing' && !m.playing) ||
        !source.sides.every((p,i)=>safe(p.name) && p.id===m.players[i].id &&
          (!vacant || !busy.has(p.id)) &&
          (seat.state!=='playing' || p.score==null || m.players[i].score>=p.score))) continue;
    Object.assign(seat,{matchId:m.id,state:m.playing?'playing':'called',
      sides:source.sides.map((p,i)=>({...p,score:m.players[i].score}))});
    moved.add(m.id);
    for (const p of seat.sides) busy.add(p.id);
  }
  const waiting=floor.waiting.filter(w=>!moved.has(w.matchId) && !finals.has(w.matchId));
  if (floor.count!=null) floor.count=Math.max(0,floor.count-floor.waiting.length+waiting.length);
  return {...floor,waiting};
}

// The official unpaged bracket carries each round once. Keep the same bounds
// as the cursor feed and retain any more specific per-match round information.
function bracketSnapshot(result,eventId,showCoded) {
  if (!publicFixture(result,eventId,showCoded)) return {blocked:true};
  if (!result?.event_status || !Array.isArray(result.data)) return null;
  const data=[];
  let partial=result.data.length>800;
  outer: for (const round of result.data.slice(0,800)) {
    if (!publicFixture(round,eventId,showCoded)) return {blocked:true};
    if (!Array.isArray(round?.matches)) return null;
    for (const match of round.matches) {
      if (data.length===800) { partial=true; break outer; }
      if (!publicFixture(match,eventId,showCoded)) return {blocked:true};
      data.push({...match,round:{
        number:number(match?.round?.number) ?? number(match?.round) ?? number(round.number),
        label:label(match?.round?.label) || label(round.label)
      }});
    }
  }
  if (data.length && !data.some(m=>progressMatch(m,eventId))) return null;
  const n=number(result.current_round);
  return {data,next_cursor:null,partial,currentRound:n>0 && n<=64 ? n : null};
}

// One snapshot feeds the bracket, confirmed results and faster score checks.
// A cursor is used only to construct the next GET. Never checkpoint it or any
// unprojected matches. A truncated snapshot cannot promote calls on the floor.
async function progressFeed(read,eventId,confirmed,preferBracket,showCoded) {
  const signal=AbortSignal.timeout(3000);
  const unique=new Map(), seen=new Set();
  let bracket=null;
  if (preferBracket) {
    try { bracket=bracketSnapshot(await read('/bracket',signal),eventId,showCoded); }
    catch { /* Unsupported endpoints use /matches within the same timeout and rate limit. */ }
    if (bracket?.blocked) return {blocked:true};
  }
  let cursor=null, partial=!!bracket?.partial || signal.aborted;
  for (let page=0;page<8 && !signal.aborted;page++) {
    let result;
    try {
      const path='/matches?limit=100'+(cursor ? '&cursor='+encodeURIComponent(cursor) : '');
      result=bracket ?? await read(path,signal);
    } catch { partial=true; break; }
    if (!bracket && (!validPage(result,eventId) || !publicFixture(result,eventId,showCoded))) {
      partial=true;
      break;
    }
    for (const m of result.data) {
      const row=publicFixture(m,eventId,showCoded) && progressMatch(m,eventId);
      if (!row) { partial=true; continue; }
      const previous=unique.get(row.matchId);
      if (previous) {
        // Pages may overlap as the event changes. Do not decide which of
        // two conflicting updates was newer without provider timestamps.
        if (JSON.stringify(previous.row)!==JSON.stringify(row)) previous.conflict=true;
        partial=true;
      } else unique.set(row.matchId,{row,raw:m});
    }
    cursor=result.next_cursor;
    if (cursor==null) {
      if (cursor===undefined && result.data.length===100) partial=true;
      break;
    }
    if (typeof cursor!=='string' || !cursor.trim() || cursor.length>1024 ||
        seen.has(cursor) || page===7 || signal.aborted) { partial=true; break; }
    seen.add(cursor);
  }
  // Explicit resets and removals on a complete read release old finals.
  // A lagging call alone must never put a finished game back on the floor.
  if (!partial) {
    for (const id of confirmed.keys()) {
      const state=unique.get(id)?.row.state;
      if (!state || state==='pending' || state==='bye') confirmed.delete(id);
    }
  }
  const rows=[], raw=[];
  for (const {row,raw:m,conflict} of unique.values()) {
    if (conflict) continue;
    if (row.state==='completed' && row.sides.every(p=>p.score!=null))
      confirmed.set(row.matchId,row);
    const final=confirmed.get(row.matchId);
    rows.push(final?.state==='completed' ? final : row);
    raw.push(m);
  }
  if (partial) {
    for (const final of confirmed.values()) {
      if (rows.length>=800) break;
      if (final.state==='completed' && !unique.has(final.matchId)) rows.push(final);
    }
  }
  return {rows,partial,currentRound:bracket?.currentRound ?? null,
    paginated:seen.size>0,active:partial ? [] : activeRows(raw,eventId)};
}

export function createBoard({key, eventId, request = fetch, now = Date.now, fastMatches = true, checkpoint = null, withProgress = false, ggSpectators = false}) {
  const configured = /^qx_(test|live)_[A-Za-z0-9_-]+$/.test(key) && /^evt_[A-Za-z0-9_-]+$/.test(eventId);
  const cache = new Map();
  let retryAt = 0, firstLive, paginated=false, format;
  const small = new WeakSet(), confirmed = new Map();
  const test = configured && key.startsWith('qx_test_');
  // Only the private server cache can supply a checkpoint. Restore each
  // resource's original deadline so cold workers keep the staggered reads.
  if (configured && checkpoint?.version===1 && checkpoint.eventId===eventId && checkpoint.test===test) {
    retryAt=checkpoint.retryAt;
    firstLive=checkpoint.firstLive;
    paginated=checkpoint.paginated;
    if (withProgress) format=checkpoint.format;
    for (const [id,row] of checkpoint.confirmed) confirmed.set(id,row);
    for (const {path,started,until,value,failed,fast} of checkpoint.entries) {
      if (until<=now()) continue;
      if (path==='' && fast && fastMatches && value) small.add(value);
      const restored=path==='/queue' && value ? {...value,rounds:new Map(value.rounds)} : value;
      cache.set(path,{started,until,task:Promise.resolve(restored),failed});
    }
  }
  async function capture() {
    const entries=[];
    for (const [path,entry] of cache) {
      if (entry.until<=now()) continue;
      let value=null, failed=!!entry.failed;
      try { value=await entry.task; } catch { failed=true; }
      if (path==='/queue' && value) value={...value,rounds:[...value.rounds]};
      entries.push({path,value,started:entry.started,until:entry.until,failed,fast:small.has(value)});
    }
    const visible=entries.some(e=>e.path==='' && e.value && !e.failed);
    return {version:1,eventId,test,retryAt,firstLive:visible ? firstLive : undefined,
      ...(withProgress && visible ? {format} : {}),
      paginated:visible && paginated,confirmed:visible ? [...confirmed].slice(withProgress ? -800 : -100) : [],
      entries:visible ? entries : entries.filter(e=>e.path==='')};
  }

  async function read(path,signal=AbortSignal.timeout(4000)) {
    if (retryAt > now()) throw Error('paused');
    const response = await request('https://api.queuex.co/v1/events/' + eventId + path, {
      method: 'GET', headers: {Authorization: 'Bearer ' + key, Accept: 'application/json'},
      signal, redirect: 'error'
    });
    if (!response.ok) {
      if ([401,403,429].includes(response.status)) {
        const retry = Number(response.headers.get('Retry-After')) || 60;
        retryAt = Math.max(retryAt, now() + Math.max(15, retry) * 1000);
      }
      throw Error('upstream');
    }
    return response.json();
  }
  // A single in-flight request per resource per warm worker. Do not cache raw upstream data.
  async function cached(cacheKey, ttl, load) {
    const hit = cache.get(cacheKey);
    if (hit && hit.until > now()) {
      if (hit.failed) throw Error('unavailable');
      return hit.task;
    }
    if (retryAt > now()) throw Error('paused');
    const started = now();
    const entry = {started, until: Infinity, task: null};
    entry.task = (async () => {
      const value = await load();
      entry.until = started + (typeof ttl === 'function' ? ttl(value) : ttl);
      return value;
    })().catch(() => {
      entry.until = now() + 15000;
      throw Error('unavailable');
    });
    cache.set(cacheKey, entry);
    return entry.task;
  }
  const get = (path,ttl,project,cacheKey=path) => cached(cacheKey,ttl,async()=>project(await read(path)));

  // Refresh signup counts and detect kickoff without increasing idle stadium or live event requests.
  const eventTtl = event => event?.status === 'upcoming' ? 15000 : 60000;
  // Viewers joining mid-cycle should wait only for the remainder of the shared cache.
  const refreshAfter = path => Math.max(0, Math.min(15000, (cache.get(path)?.until ?? Infinity) - now()));
  const currentEvent = () => configured ? get('', eventTtl, r => {
    const event=publicEvent(r.data,eventId,ggSpectators && !test);
    if (withProgress) format=event && event.status!=='upcoming' ? progressFormat(r.data) : undefined;
    const n=number(r.data?.players_count);
    if (fastMatches && event?.status==='live' && n>=2 && n<=32) small.add(event);
    return event;
  }) : Promise.resolve(null);

  function liveMatches() {
    // No background work. The first viewer after the five-second offset starts
    // this worker's shared read. A multi-page event falls back to bounded finals.
    if (now()<firstLive+5000) return null;
    return cached('live-matches',10000,async()=>{
      const result=await read('/matches?limit=100',AbortSignal.timeout(1800));
      if (!validPage(result,eventId)) return [];
      if (result.next_cursor!=null || (result.data.length===100 && result.next_cursor===undefined)) {
        paginated=true;
        return [];
      }
      collectFinals(confirmed,result.data,eventId);
      return activeRows(result.data,eventId);
    }).catch(()=>[]);
  }
  function fixtures(path,live,fast,showCoded) {
    if (fast && now()<firstLive+5000) return null;
    return cached(path, feed=>!live ? 60000 : fast && !feed.paginated ? 10000 : 15000, async()=>{
      const feed=await progressFeed(read,eventId,confirmed,format?.bracket,showCoded);
      if (feed.paginated) paginated=true;
      return feed;
    }).catch(()=>null);
  }
  const handler = async req => {
    const origin = req.headers.get('Origin');
    const headers = {
      'Access-Control-Allow-Origin': ['https://gaminggenius.my', 'https://www.gaminggenius.my',
        'https://kaedota.github.io'].includes(origin) ? origin : 'https://gaminggenius.my',
      'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Allow-Headers': 'apikey',
      'Vary': 'Origin', 'Cache-Control': 'no-store'
    };
    const reply = (data, status = 200) => Response.json(data, {status, headers});
    if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
    if (req.method !== 'GET') return reply({error:'read_only'}, 405);
    if (!configured) return reply({error:'not_configured'}, 503);
    try {
      const event = await currentEvent();
      if (!event) return reply({event:null});
      if (event.status === 'upcoming') {
        const floor = await get('/queue', 60000, r => preStart(r.data), 'pre-start').catch(() => null);
        return reply({test, event, floor, table:null, refreshAfterMs:refreshAfter('')});
      }
      const live = event.status === 'live';
      const showCoded = ggSpectators && !test && !event.url;
      const fast=small.has(event) && !paginated;
      if (fast) firstLive ??= now();
      const finals=()=>cached('results',live ? 15000 : 60000,()=>completedResults(read,eventId)).catch(()=>[]);
      const feedPath=live ? 'fixtures-live' : 'fixtures-final';
      const [snapshot, table, matches] = await Promise.all([
        live ? get('/queue',15000,r=>queue(r.data,eventId,withProgress,showCoded)).catch(()=>null) : null,
        get('/standings',live ? 15000 : 60000,standings).catch(()=>null),
        withProgress ? fixtures(feedPath,live,fast,showCoded) : fast ? liveMatches() : finals()
      ]);
      if (withProgress && matches?.blocked) return reply({event:null});
      let floor=snapshot?.floor ?? null, results, refreshAfterMs;
      if (withProgress || (fast && !paginated)) {
        // Compare request generations, not provider timestamps (there are none).
        const path=withProgress ? feedPath : 'live-matches';
        const matchRead=cache.get(path);
        const newer=matchRead?.started > cache.get('/queue')?.started;
        const active=withProgress ? matches?.active : matches;
        floor=mergeLive(snapshot,newer ? active || [] : [],confirmed);
        results=latest(confirmed);
        refreshAfterMs=Math.min(refreshAfter('/queue'),refreshAfter('/standings'),
          matchRead ? refreshAfter(path) : Math.max(0,firstLive+5000-now()));
      } else {
        results=fast ? await finals() : matches;
        // Keep already-confirmed results through the handoff if the paginated
        // or final endpoint is lagging or temporarily unavailable.
        if (confirmed.size) {
          for (const row of results) confirmed.set(row.matchId,row);
          results=latest(confirmed);
        }
        refreshAfterMs=Math.min(refreshAfter('/queue'),refreshAfter('/standings'),refreshAfter('results'));
      }
      if (live) {
        refreshAfterMs=Math.min(refreshAfterMs,refreshAfter(''));
        if (retryAt>now()) refreshAfterMs=Math.min(15000,retryAt-now());
      }
      const progress=withProgress
        ? progressBoard({...format,currentRound:matches?.currentRound ?? null},
          matches?.rows ?? [...confirmed.values()].filter(m=>m.state==='completed'),
          snapshot?.queueRows ?? [],floor,matches?.partial ?? true)
        : undefined;
      return reply({test,event,floor,table,results,progress,...(live ? {refreshAfterMs} : {})});
    } catch {
      return reply({error:'unavailable'}, 503);
    }
  };
  return Object.assign(handler, { currentEvent, capture });
}
