// Node-only preflight for the host. Never import into the public site or log raw API data.
import { pathToFileURL } from 'node:url';

const entryId = id => typeof id === 'string' && /^ply_[A-Za-z0-9_-]+$/.test(id) && !/qx_(test|live|app)_/i.test(id);
function publicAlias(value) {
  if (typeof value !== 'string') return '未提供昵称';
  const name = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim();
  if (/@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/i.test(name)) return '已隐藏';
  return name.slice(0,80) || '未提供昵称';
}

export function assessRoster(players, {b4 = false} = {}) {
  if (!Array.isArray(players)) throw Error('名单格式异常，无法估算。');
  const threshold = b4 === true ? 50 : 70;
  const entries = new Map(), people = new Map(), issues = [];
  let extras = 0, excluded = 0, unknown = 0, unlinked = 0, linked = 0, checkedIn = 0;
  function flag(row, kind, reason) {
    if (kind === 'unknown') unknown++;
    issues.push({name:publicAlias(row?.blader_name), id:entryId(row?.id) ? row.id : '—', kind, reason});
  }
  for (const row of players) {
    if (['withdrawn','waitlisted'].includes(row?.status)) { excluded++; continue; }
    if (!['registered','checked_in'].includes(row?.status) || !entryId(row.id)) {
      flag(row, 'unknown', '报名状态或参赛 ID 不明，未计入估算');
      continue;
    }
    const old = entries.get(row.id);
    if (old) {
      if (old.slot?.of !== row.slot?.of || old.linked !== row.linked || old.status !== row.status) {
        flag(row, 'unknown', '跨页记录不一致，请重新检查');
      }
      continue;
    }
    if (row.slot != null && (!entryId(row.slot.of) || row.slot.of === row.id ||
        !Number.isInteger(row.slot.number) || row.slot.number < 2)) {
      flag(row, 'unknown', '额外名额未能对应主 ID，未计入估算');
      continue;
    }
    entries.set(row.id, row);
    const id = row.slot?.of ?? row.id;
    if (!people.has(id)) people.set(id, []);
    people.get(id).push(row);
    if (row.slot) {
      extras++;
      flag(row, 'extra', '额外名额 #' + row.slot.number + '，与 ' + id + ' 属于同一人，参赛人数只算一次');
    }
  }
  for (const [id, group] of people) {
    const main = group.find(p => p.id === id && p.slot == null);
    if (group.some(p => p.status === 'checked_in')) checkedIn++;
    if (!main) {
      flag(group[0], 'unknown', '缺少有效的主名额，请核实 ' + id);
    } else if (main.linked === true) linked++;
    else if (main.linked === false) {
      unlinked++;
      flag(main,'unlinked','主名额未关联 QX 账号，请选手在开赛前核实');
    } else flag(main,'unknown','主名额账号关联状态不明');
  }
  const total = people.size;
  const need = Math.ceil(total * threshold / 100);
  return {total, entries:entries.size, checkedIn, linked, unlinked, unknown, extras, excluded, threshold, need,
    qualifiesEstimate:unknown === 0 && total >= 16 && linked >= need, issues};
}

// For trusted local tools only. The raw rows must never be served to browsers.
export async function fetchRoster({key, eventId, request = fetch}) {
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
  if (event?.id !== eventId) throw Error('赛事 ID 不一致，已停止检查。');
  const players = [], seen = new Set();
  let cursor = null;
  do {
    const query = new URLSearchParams({limit:'100'});
    if (cursor !== null) query.set('cursor',cursor);
    const page = await get('/players?' + query);
    if (!Array.isArray(page?.data)) throw Error('名单读取不完整，已停止检查。');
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

export async function readRoster({key, eventId, request = fetch, b4 = false}) {
  const {event, players} = await fetchRoster({key,eventId,request});
  const result = assessRoster(players,{b4});
  return {...result, test:key.startsWith('qx_test_'),
    eventStatus:['upcoming','live','completed','cancelled','draft'].includes(event.status) ? event.status : 'unknown',
    countsForRankings:typeof event.counts_for_rankings === 'boolean' ? event.counts_for_rankings : null};
}

export function formatCheck(r) {
  const lines = [
    'QX 赛前检查 · ' + (r.threshold === 50 ? '官方 B4' : '普通赛事') + (r.test ? ' · 测试模式，不计个人胜负和榜分' : ''),
    '已报名及已签到共 ' + r.entries + ' 个名额，按主名额估算 ' + r.total + ' 人，其中已签到 ' + r.checkedIn + ' 人。',
    '已关联 ' + r.linked + ' 人' + (r.total ? '（' + (100*r.linked/r.total).toFixed(1) + '%）' : '') + '，未关联 ' + r.unlinked + ' 人，额外名额 ' + r.extras + ' 个，待查 ' + r.unknown + ' 项。',
    '至少 16 位真人，账号关联比例至少 ' + r.threshold + '%。当前人数下至少要关联 ' + r.need + ' 人。',
    '报名人数和关联比例' + (r.unknown ? '尚需核实。' : r.qualifiesEstimate ? '初步达标。' : '暂未达标。')
  ];
  if (r.eventStatus === 'cancelled') lines.push('赛事已取消。');
  // A test event can return counts_for_rankings=true before it starts.
  // That flag does not establish player credit or override the key's mode.
  if (r.test && r.countsForRankings === true)
    lines.push('测试赛的 API 排名标记为开启。请勿据此确认榜分或个人战绩。');
  if (!r.test && r.extras > 0)
    lines.push('正式赛各名额的有效战绩都计入个人档案，排行榜每场只取表现最好的一个名额。');
  if (!r.test && r.eventStatus === 'completed' && r.countsForRankings != null)
    lines.push(r.countsForRankings ? 'QX 已将该赛事标记为计入排名。' : 'QX 已将该赛事标记为不计入排名。');
  for (const row of r.issues) lines.push('• ' + row.name + ' [' + row.id + ']  ' + row.reason);
  lines.push('这是名单估算，无法验证实际到场、真人身份或个人战绩。积分及战绩以完赛后 QX 官方判定为准。');
  return lines.join('\n');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--b4')) {
    console.error('用法 node tools/qx-roster-check.mjs [--b4]。只有已确认的官方 B4 赛事可使用 --b4。');
    process.exitCode = 2;
  } else {
    try {
      const report = await readRoster({key:process.env.GG_QUEUEX_API_KEY, eventId:process.env.GG_QUEUEX_EVENT_ID, b4:args[0] === '--b4'});
      console.log(formatCheck(report));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
