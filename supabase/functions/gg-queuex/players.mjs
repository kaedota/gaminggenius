// For server and trusted host tools only. The raw rows must never be served to browsers.
export async function fetchRoster({key, eventId, request = fetch, forRoom = false}) {
  if (typeof key !== 'string' || !/^qx_(test|live)_[\w-]+$/.test(key) ||
      typeof eventId !== 'string' || !/^evt_[\w-]+$/.test(eventId)) {
    throw Error('请在本机环境设置 GG_QUEUEX_API_KEY 和 GG_QUEUEX_EVENT_ID。');
  }
  const base = 'https://api.queuex.co/v1/events/' + eventId;
  async function get(path) {
    let res;
    try {
      res = await request(base + path, {method:'GET', redirect:'error', signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer ' + key, Accept:'application/json'}});
    } catch { throw Error('无法读取 QX，请稍后重试。'); }
    if (!res.ok) throw Error(res.status === 429 ? 'QX 暂时限流，请稍后重试。' : '读取失败，请检查赛事 ID 和只读权限。');
    try { return await res.json(); } catch { throw Error('QX 返回格式异常，无法估算。'); }
  }
  const event = (await get(''))?.data;
  if (forRoom && (event?.id !== eventId || event.visibility !== 'public' ||
      !['upcoming','live'].includes(event.status))) {
    throw Error('A matching public upcoming or live event ID is required.');
  }
  if (event?.id !== eventId) throw Error('赛事 ID 不一致，已停止检查。');
  const players = [], seen = new Set();
  let cursor = null;
  do {
    const query = new URLSearchParams({limit:'100'});
    if (cursor !== null) query.set('cursor',cursor);
    const page = await get('/players?' + query);
    if (!Array.isArray(page?.data)) throw Error('名单读取不完整，已停止检查。');
    if (forRoom && (!Object.hasOwn(page,'next_cursor') || page.data.length > 100 ||
        players.length + page.data.length > 4096)) throw Error('INCOMPLETE_ROSTER');
    players.push(...page.data);
    cursor = page.next_cursor ?? null;
    if (cursor !== null) {
      if (typeof cursor !== 'string' || !cursor || seen.has(cursor) || seen.size >= 99)
        throw Error('分页异常，已停止检查。');
      seen.add(cursor);
    }
  } while (cursor !== null);
  return {event,players};
}
