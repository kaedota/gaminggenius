import {drawRounds} from './qx-rounds.mjs?v=20261225-rounds2';

// Only bind "your match" to an explicitly linked tournament entry. A display name
// can be shared, renamed, or used for several slots in the same event.
const floorViews = new WeakMap();
const floorCopy = {
  en: {
    live: 'Live', upcoming: 'Upcoming', completed: 'Completed', test: 'Test event',
    registration: 'Register on QueueX', details: 'View event on QueueX', full: 'Full',
    closed: 'Registration closed', pending: 'Registration hasn’t opened yet',
    demoRegistration: 'Preview only. No registration will be submitted.',
    stations: 'Stadiums', queue: 'Queue', standings: 'Standings', final: 'Final standings', entries:'Entries',
    stadium: 'Stadium', called: 'Called', playing: 'Playing', open: 'Open',
    history: 'Recent activity · MYT', results: 'QueueX results', pastCall: 'Past call', result: 'Final score',
    go: 'Your turn', playingNow: 'Your match', me: 'You', search: 'Find a blader',
    none: 'No matching players in this list.', noWaiting: 'No matches waiting.',
    noStadiums: 'No stadiums assigned yet.', noResults: 'No standings yet.',
    awaitingFinal: 'The event has ended. Waiting for final standings from QueueX.',
    noEvent: 'No public event selected.', offline: 'Updates unavailable. Check with the judge.',
    delayed: 'Updates may be delayed. Follow the judge’s call.',
    limited: 'Only the first 25 matches are visible.', eventOnly: 'This event only. GG season points are separate.',
    rank: 'Rank', player: 'Blader', record: 'W–L–T', diff: 'Diff', waiting: 'Waiting', starts: 'Starts'
  },
  zh: {
    live: '比赛中', upcoming: '即将开赛', completed: '已结束', test: '测试赛事',
    registration: '去 QueueX 报名', details: '在 QueueX 查看赛事', full: '名额已满',
    closed: '报名已截止', pending: '报名尚未开放', demoRegistration: '仅供预览，不会提交报名。',
    stations: '对战台', queue: '等候叫号', standings: '本场排名', final: '最终排名', entries:'报名名额',
    stadium: '对战台', called: '已叫号', playing: '对战中', open: '空闲',
    history: '最近记录 · 马来西亚时间', results: 'QueueX 赛果', pastCall: '叫号记录', result: '终场比分',
    go: '轮到你了', playingNow: '你的对战', me: '你', search: '搜索选手昵称',
    none: '当前列表找不到这名选手。', noWaiting: '暂无等候中的对战。',
    noStadiums: '暂未分配对战台。', noResults: '暂无排名。',
    awaitingFinal: '赛事已结束，正在等待 QueueX 确认最终排名。',
    noEvent: '暂无公开赛事。', offline: '暂时无法更新，请向现场裁判确认。',
    delayed: '网页可能有延迟，叫号以现场裁判为准。',
    limited: '仅显示前 25 场。', eventOnly: '这里只显示本场名次，GG 赛季积分另行计算。',
    rank: '名次', player: '选手', record: '胜–负–平', diff: '净胜分', waiting: '等候中', starts: '开赛时间'
  }
};

function floorEl(tag, cls, value) {
  const el = document.createElement(tag);
  if (cls) el.className = 'qxf-' + cls;
  if (value !== undefined) el.textContent = value;
  return el;
}

function floorEventURL(value) {
  try {
    const url = new URL(value);
    if (!url.username && !url.password && url.pathname !== '/' &&
        ['https://qxc.app','https://queuex.co','https://www.queuex.co'].includes(url.origin)) return url.origin + url.pathname;
  } catch { /* Only open provider-owned event pages. */ }
  return null;
}

function initFloor(root) {
  const toolbar = floorEl('div','tools');
  const ui = {
    head: floorEl('div','head'), personal: floorEl('div','personal'), toolbar,
    search: floorEl('input','search'), tabs: {}, content: floorEl('div','content'),
    note: floorEl('div','note'), view: 'stations'
  };
  root.classList.add('qxf');
  root.dataset.noTranslate = '';
  ui.personal.setAttribute('role','status');
  ui.personal.setAttribute('aria-atomic','true');
  ui.content.tabIndex = 0;
  for (const view of ['stations','queue','swiss','cut','standings']) {
    const button = floorEl('button','tab');
    button.type = 'button';
    button.onclick = () => { ui.view = view; ui.paint(); ui.content.scrollTop = 0; };
    ui.tabs[view] = button;
    toolbar.append(button);
  }
  ui.search.type = 'search';
  ui.search.autocomplete = 'off';
  ui.search.maxLength = 80;
  ui.search.oninput = () => { ui.paint(); ui.content.scrollTop = 0; };
  toolbar.append(ui.search);
  root.replaceChildren(ui.head, ui.personal, toolbar, ui.content, ui.note);
  floorViews.set(root, ui);
  return ui;
}

const floorNumber = n => Number.isSafeInteger(n) ? n : '–';
const floorList = rows => Array.isArray(rows) ? rows.filter(Boolean) : [];
const localTime = new Intl.DateTimeFormat('en-GB',{
  timeZone:'Asia/Kuala_Lumpur',hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'
});
function floorHistory(history,t,recovered=false) {
  const section = floorEl('section','history');
  section.append(floorEl('h3','history-title',recovered ? t.results : t.history));
  for (const c of history) {
    const final = recovered || c.state === 'open';
    const [a,b] = c.sides;
    const row = floorEl('div','record');
    row.dataset.kind = final ? 'result' : 'call';
    const place = /^\d+$/.test(c.stadium) ? t.stadium+' '+c.stadium : c.stadium || '–';
    const stamp = recovered ? floorEl('span','when',Number.isInteger(c.round) ? 'R'+c.round : 'QX')
      : floorEl('time','when',localTime.format(c.at));
    if (!recovered) stamp.dateTime = new Date(c.at).toISOString();
    row.append(stamp,floorEl('span','what',final ? t.result : t.pastCall),
      floorEl('span','where',place),floorEl('span','pair',
        a.name+'   '+(final ? a.score+' – '+b.score : 'vs')+'   '+b.name));
    section.append(row);
  }
  return section;
}

function floorTable(rows, t) {
  const table = floorEl('table','table');
  const head = table.createTHead().insertRow();
  for (const value of [t.rank,t.player,t.record,t.diff]) {
    const th = floorEl('th', '', value);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    const cells = [(row.shared ? '=' : '') + floorNumber(row.rank),row.player || '–',
      [row.wins,row.losses,row.ties].map(floorNumber).join('–'),floorNumber(row.diff)];
    for (const value of cells) tr.append(floorEl('td','',value));
  }
  return table;
}

export function renderFloor(root, model, myEntryIds = []) {
  const ui = floorViews.get(root) || initFloor(root);
  const zh = document.documentElement.lang.startsWith('zh');
  const t = floorCopy[zh ? 'zh' : 'en'];
  const event = model?.event?.visibility && model.event.visibility !== 'public' ? null : model?.event;
  const live = event?.status === 'live';
  const complete = event?.status === 'completed';
  const upcoming = event?.status === 'upcoming';
  const eventKey = event?.id || event?.url || event?.name;
  if (event && ui.eventKey !== eventKey) {
    ui.view = 'stations';
    ui.search.value = '';
    ui.content.scrollTop = 0;
    ui.eventKey = eventKey;
  }
  if (complete && ['stations','queue'].includes(ui.view)) ui.view = 'standings';
  if (upcoming) { ui.view = 'stations'; ui.search.value = ''; }
  const floor = live || upcoming ? model.floor : null;
  const notices = upcoming ? floorList(model.notices).filter(m=>['called','playing'].includes(m.state)) : [];
  const stations = notices.length ? notices :
    floorList(floor?.stadiums).filter(m => m.state === 'open' || (live && ['called','playing'].includes(m.state)));
  const mine = new Set(myEntryIds || []);
  const isMe = p => !!p?.id && mine.has(p.id);
  const activeMine = m => m.state !== 'open' && floorList(m.sides).some(isMe);
  const nameOf = m => /^\d+$/.test(m.name) ? t.stadium + ' ' + m.name : m.name || t.stadium;
  const alerts = stations.filter(activeMine).map(m => (m.state === 'called' ? t.go : t.playingNow) + ' · ' + nameOf(m));
  const alert = alerts.join('  /  ');
  // Avoid repeating an unchanged call with every refresh.
  if (ui.personal.textContent !== alert) ui.personal.textContent = alert;
  ui.personal.hidden = !alert;
  ui.head.replaceChildren();
  ui.toolbar.hidden = !live && !complete;
  ui.note.replaceChildren();
  ui.note.hidden = !live && !upcoming && !complete;
  ui.content.hidden = upcoming && !stations.length;
  if (!live && !upcoming && !complete) {
    ui.paint = () => {};
    ui.content.replaceChildren(floorEl('p','empty', model ? t.noEvent : t.offline));
    ui.head.hidden = true;
    return;
  }

  ui.head.hidden = false;
  const label = notices.length ? (zh ? 'QX 现场通知' : 'QX match notice') : t[event.status];
  ui.head.append(floorEl('h2','name',event.name),floorEl('span','status',model.test ? t.test : label));
  const link = model.test === false && floorEventURL(event.url);
  function eventLink(cls, label) {
    const anchor = floorEl('a',cls,label);
    anchor.href = link;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }
  ui.note.append(link ? eventLink('source','Powered by QueueX') : floorEl('span','','Powered by QueueX'));
  const hint = floorEl('span','hint');
  ui.note.prepend(hint);
  if (notices.length) {
    hint.textContent = zh ? '对战台更新中，请听从裁判叫号。' : 'Refreshing stadiums. Follow the judge’s call.';
  } else if (upcoming) {
    if (Number.isInteger(event.entries))
      ui.head.append(floorEl('span','status',t.entries + ' · ' + event.entries + (event.capacity ? ' / ' + event.capacity : '')));
    const full = Number.isInteger(event.capacity) && event.capacity > 0 &&
      Number.isInteger(event.entries) && event.entries >= event.capacity;
    const unavailable = event.registration === 'closed' ? t.closed :
      event.registration === 'not_open' ? t.pending : null;
    const register = event.registration === 'open' && !full;
    const label = register ? t.registration : t.details;
    const cls = register ? 'register' : 'details';
    if (unavailable || full) ui.head.append(floorEl('span','status',unavailable || t.full));
    if (!unavailable && link) ui.head.append(eventLink(cls,label));
    else if (!unavailable && model.test) {
      const demo = floorEl('details','preview');
      demo.append(floorEl('summary',cls,label),floorEl('small','',t.demoRegistration));
      ui.head.append(demo);
    }
    const start = Date.parse(event.start);
    hint.textContent = Number.isFinite(start) ? t.starts + ' · ' +
      new Intl.DateTimeFormat(zh ? 'zh-CN':'en-MY', {dateStyle:'medium',timeStyle:'short',hourCycle:'h23',timeZone:'Asia/Kuala_Lumpur'}).format(start) + ' MYT' : t.upcoming;
  }
  ui.search.placeholder = t.search;
  ui.search.setAttribute('aria-label', t.search);
  ui.paint = () => {
    const waiting = ui.view === 'queue';
    const table = ui.view === 'standings';
    for (const [key,btn] of Object.entries(ui.tabs)) {
      btn.hidden = !live && !(complete && ['standings','swiss','cut'].includes(key));
      btn.setAttribute('aria-pressed', String(key === ui.view));
      btn.textContent = key === 'swiss' ? 'Swiss' : key === 'cut' ? 'Top Cut' :
        key === 'queue' && Number.isInteger(floor?.count) ? t.queue + ' ' + floor.count :
        key === 'standings' && model.table?.final ? t.final : t[key];
    }
    const area = ui.content;
    const empty = message => area.replaceChildren(floorEl('p','empty',message));
    if (upcoming && !stations.length) return area.replaceChildren();
    if (!upcoming) hint.textContent = table ? t.eventOnly : waiting && floor?.count > 25 ? t.limited : t.delayed;
    const query = ui.search.value.trim().toLowerCase();
    if (ui.view === 'swiss' || ui.view === 'cut') {
      hint.textContent = zh ? '左右滑动查看各轮 · 比分由 QX 更新' : 'Swipe across rounds · Scores from QX';
      return drawRounds(area,model.progress,ui.view,query,zh,eventKey);
    }
    const matches = name => String(name || '').toLowerCase().includes(query);
    // Keep past records out of the active stadiums, queue and personal alerts.
    const notes = !waiting && (!table || complete) && !upcoming;
    const history = notes ? floorList(model.history)
      .filter(c=>!(c.state === 'called' && stations.some(s=>s.state === 'called' && s.matchId === c.matchId))
        && c.sides.some(p=>matches(p.name))).slice(0,4) : [];
    const shown = new Set(history.filter(c=>c.state==='open').map(c=>c.matchId));
    const results = notes ? floorList(model.results)
      .filter(c=>!shown.has(c.matchId) && c.sides.some(p=>matches(p.name))).slice(0,4) : [];
    const display = node => {
      area.replaceChildren(node);
      if (history.length) area.append(floorHistory(history,t));
      if (results.length) area.append(floorHistory(results,t,true));
    };
    if (table) {
      if (complete && model.awaitingFinal) return display(floorEl('p','empty',t.awaitingFinal));
      if (!Array.isArray(model.table?.rows)) return display(floorEl('p','empty',t.offline));
      const rows = floorList(model.table.rows).filter(r => matches(r.player));
      if (!rows.length) return display(floorEl('p','empty',query ? t.none : t.noResults));
      return display(floorTable(rows,t));
    }
    if (!floor) return display(floorEl('p','empty',t.offline));
    const rows = (waiting ? floorList(floor.waiting) : stations).filter(m => !query ||
      (m.state !== 'open' && floorList(m.sides).some(p => matches(p.name))));
    if (!rows.length && !history.length && !results.length) return empty(query ? t.none : waiting ? t.noWaiting : t.noStadiums);
    const grid = floorEl('div','grid');
    for (const match of rows) {
      const card = floorEl('article','station');
      card.dataset.status = waiting ? 'waiting' : match.state;
      card.dataset.mine = String(!waiting && activeMine(match));
      const line = floorEl('div','line');
      line.append(floorEl('b','', waiting ? '#' + floorNumber(match.position) : nameOf(match)),
        floorEl('span','state', waiting ? t.waiting : t[match.state]));
      card.append(line);
      if (match.state !== 'open') {
        for (const side of floorList(match.sides)) {
          const row = floorEl('div','side');
          const caption = floorEl('span','player',side.name || '–');
          if (isMe(side)) caption.append(floorEl('small','me',t.me));
          row.append(caption);
          if (match.state === 'playing') row.append(floorEl('b','score',floorNumber(side.score)));
          card.append(row);
        }
      }
      grid.append(card);
    }
    display(grid);
  };
  ui.paint();
}
