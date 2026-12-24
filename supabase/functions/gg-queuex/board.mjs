// One operator-selected event per broadcast. Never take a URL or event ID from the viewer.
const label = value => typeof value === 'string' ? value : '';
const number = value => Number.isSafeInteger(value) ? value : null;
function publicEvent(data, eventId) {
  if (!data || data.id !== eventId || data.visibility !== 'public' ||
      !['live', 'upcoming', 'completed'].includes(data.status) || !label(data.name)) return null;
  let url;
  try { url = new URL(data.url); } catch { return null; }
  if (!['https://queuex.co', 'https://qxc.app', 'https://www.queuex.co'].includes(url.origin)
      || url.username || url.password) return null;
  const signup = data.status === 'upcoming' && number(data.players_count) !== null && data.players_count >= 0
    ? {entries:data.players_count, capacity:number(data.capacity) > 0 ? data.capacity : null} : {};
  if (data.status === 'upcoming' && ['open','not_open','closed'].includes(data.registration))
    signup.registration = data.registration;
  return {id: eventId, name: data.name, status: data.status, url: url.href, ...signup,
    start: Number.isFinite(Date.parse(data.starts_at)) ? data.starts_at : null};
}

function pairing(match) {
  const side = p => ({id: /^ply_[0-9a-zA-Z_-]+$/.test(p?.id) ? p.id : null, name: label(p?.blader_name), score: number(p?.score)});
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

function queue(data) {
  if (data?.event_status !== 'live' || !Array.isArray(data.stadiums) ||
      !Array.isArray(data.waiting)) return null;
  return {
    stadiums: data.stadiums.filter(s => ['playing','called','open'].includes(s?.state))
      .map(s => ({matchId:label(s.match?.id), name: label(s.name), state: s.state, sides: pairing(s.state === 'open' ? null : s.match)})),
    count: number(data.waiting_count),
    waiting: data.waiting.slice(0, 25).map(w => ({matchId:label(w.match?.id), position: number(w.position), sides: pairing(w.match)}))
  };
}

function standings(result) {
  if (!Array.isArray(result?.data)) return null;
  return {final: result.final === true, rows: result.data.map(s => ({
    rank: number(s.rank), shared: s.rank_shared === true, player: label(s.blader_name),
    wins: number(s.wins), losses: number(s.losses), ties: number(s.ties), diff: number(s.points_diff)
  }))};
}

export function createBoard({key, eventId, request = fetch, now = Date.now}) {
  const configured = /^qx_(test|live)_[A-Za-z0-9_-]+$/.test(key) && /^evt_[A-Za-z0-9_-]+$/.test(eventId);
  const cache = new Map();
  let retryAt = 0;

  // A single in-flight request per resource per warm worker. Do not cache raw upstream data.
  async function get(path, ttl, project, cacheKey = path) {
    const hit = cache.get(cacheKey);
    if (hit && hit.until > now()) return hit.task;
    if (retryAt > now()) throw Error('paused');
    const started = now();
    const entry = {until: Infinity, task: null};
    entry.task = (async () => {
      const response = await request('https://api.queuex.co/v1/events/' + eventId + path, {
        method: 'GET', headers: {Authorization: 'Bearer ' + key, Accept: 'application/json'},
        signal: AbortSignal.timeout(4000), redirect: 'error'
      });
      if (!response.ok) {
        if ([401,403,429].includes(response.status)) {
          const retry = Number(response.headers.get('Retry-After')) || 60;
          retryAt = Math.max(retryAt, now() + Math.max(15, retry) * 1000);
        }
        throw Error('upstream');
      }
      const value = project(await response.json());
      entry.until = started + (typeof ttl === 'function' ? ttl(value) : ttl);
      return value;
    })().catch(() => {
      entry.until = now() + 15000;
      throw Error('unavailable');
    });
    cache.set(cacheKey, entry);
    return entry.task;
  }

  // Refresh signup counts and detect kickoff without increasing idle stadium or live event requests.
  const eventTtl = event => event?.status === 'upcoming' ? 15000 : 60000;
  // Viewers joining mid-cycle should wait only for the remainder of the shared cache.
  const refreshAfter = path => Math.max(0, Math.min(15000, (cache.get(path)?.until ?? Infinity) - now()));
  const currentEvent = () => configured ? get('', eventTtl, r => publicEvent(r.data, eventId)) : Promise.resolve(null);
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
      const test = key.startsWith('qx_test_');
      if (event.status === 'upcoming') {
        const floor = await get('/queue', 60000, r => preStart(r.data), 'pre-start').catch(() => null);
        return reply({test, event, floor, table:null, refreshAfterMs:refreshAfter('')});
      }
      const live = event.status === 'live';
      const [floor, table] = await Promise.all([
        live ? get('/queue', 15000, r => queue(r.data)).catch(() => null) : null,
        get('/standings', live ? 15000 : 60000, standings).catch(() => null)
      ]);
      return reply({test, event, floor, table, ...(live ? {refreshAfterMs:refreshAfter('/queue')} : {})});
    } catch {
      return reply({error:'unavailable'}, 503);
    }
  };
  return Object.assign(handler, { currentEvent });
}
