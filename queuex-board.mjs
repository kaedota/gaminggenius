const labels = {
  en: {
    live:'MATCH CENTRE', upcoming:'UP NEXT', completed:'EVENT RESULTS', floor:'Stadiums', entries:'Entries',
    wait:'Queue', table:'Standings', end:'Final standings', playing:'Playing', called:'Called',
    open:'Open', stadium:'Stadium', player:'Blader', rank:'Rank', record:'W–L–T', diff:'Diff',
    empty:'No matches here yet.', none:'No matching players in this view.', search:'Find a blader',
    preview:'Test event', offline:'Match data unavailable. Check with the judges for calls.',
    delayed:'Updates may be delayed. Follow the judge’s call at the venue.',
    noResults:'Standings will appear after results are submitted.', eventOnly:'Event standings only · GG season points are calculated separately.',
    waiting:'Matches waiting', limit:'Only the first 25 matches are shown.', time:'Starts', updated:'Checked'
  },
  zh: {
    live:'赛场动态', upcoming:'下场赛事', completed:'赛事结果', floor:'对战台', entries:'报名名额', wait:'等候叫号',
    table:'本场排名', end:'最终排名', playing:'对战中', called:'已叫号', open:'空闲', stadium:'对战台',
    player:'选手', rank:'名次', record:'胜–负–平', diff:'净胜分', empty:'目前没有待显示的对战。',
    none:'当前列表没有找到这名选手。', search:'搜索选手昵称', preview:'测试赛事',
    offline:'暂时无法更新赛事数据，请以现场裁判叫号为准。', delayed:'网页可能有延迟，叫号以现场裁判为准。',
    noResults:'裁判提交成绩后将显示本场排名。', eventOnly:'这里只显示本场名次，GG 赛季积分另行计算。',
    waiting:'等候场次', limit:'仅显示前 25 场。', time:'开赛', updated:'上次查询'
  }
};

function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = String(value);
  if (cls) el.className = cls;
  return el;
}
const text = (value, cls) => node('p', value, cls);
const shown = n => Number.isSafeInteger(n) ? n : '–';

export function mountBoard(root, load) {
  const top = node('div', null, 'qx-top');
  const nav = node('div', null, 'qx-controls');
  const tabs = {};
  const search = node('input');
  search.type = 'search';
  search.maxLength = 80;
  search.autocomplete = 'off';
  const body = node('div', null, 'qx-body');
  body.tabIndex = 0;
  const footer = node('div', null, 'qx-foot');
  let model, checked, selected = 'floor', timer, busy = false;
  for (const view of ['floor','wait','table']) {
    const btn = node('button');
    btn.type = 'button';
    btn.onclick = () => { selected = view; draw(); body.scrollTop = 0; };
    tabs[view] = btn;
    nav.append(btn);
  }
  search.oninput = () => { draw(); body.scrollTop = 0; };
  nav.append(search);
  root.replaceChildren(top, nav, body, footer);

  function draw() {
    if (model === undefined || document.hidden) return;
    const lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
    const t = labels[lang];
    const event = model?.event;
    root.setAttribute('aria-label', t.live);
    root.hidden = !!model && !event;
    if (root.hidden) return;
    const live = event?.status === 'live';
    const upcoming = event?.status === 'upcoming';
    const open = upcoming ? model.floor?.stadiums?.filter(s => s.state === 'open') : null;
    const ready = live || event?.status === 'completed';
    nav.hidden = !ready;
    body.hidden = !ready && !open?.length;
    footer.hidden = !event;
    top.replaceChildren();
    body.replaceChildren();
    footer.replaceChildren();
    if (!event) {
      top.append(text(t.offline, 'qx-info'));
      return;
    }
    const heading = node('div');
    heading.append(text(t[event.status], 'eyebrow'), node('h2', event.name));
    if (upcoming && Number.isInteger(event.entries))
      heading.append(text(t.entries + ' · ' + event.entries + (event.capacity ? ' / ' + event.capacity : ''), 'qx-info'));
    top.append(heading);
    if (model.test) top.append(node('strong', t.preview, 'qx-test'));
    const stamp = date => new Intl.DateTimeFormat(lang === 'en' ? 'en-MY' : 'zh-CN', {
      timeZone:'Asia/Kuala_Lumpur', hourCycle:'h23', hour:'2-digit', minute:'2-digit',
      ...(date ? {day:'numeric',month:'short',year:'numeric'} : {second:'2-digit'})
    }).format(date ? new Date(date) : checked) + ' MYT';
    const info = !ready && event.start ? t.time + ' · ' + stamp(event.start) :
      t.updated + ' · ' + stamp(null);
    const link = node('a','Powered by QueueX');
    link.href = event.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    footer.append(node('span', info), link);
    if (body.hidden) return;
    if (!live) selected = upcoming ? 'floor' : 'table';
    const {floor, table} = model;
    const query = search.value.trim().toLowerCase();
    const matches = str => str.toLowerCase().includes(query);
    search.placeholder = t.search;
    search.setAttribute('aria-label', t.search);
    for (const [name, button] of Object.entries(tabs)) {
      button.hidden = !live && name !== 'table';
      button.textContent = name === 'table' && table?.final ? t.end : t[name];
      button.setAttribute('aria-pressed', String(name === selected));
    }
    if (selected === 'table') {
      if (!table) return body.append(text(t.offline, 'qx-info'));
      body.append(text(t.eventOnly, 'qx-info'));
      const rows = table.rows.filter(r => matches(r.player));
      if (!rows.length) return body.append(text(query ? t.none : t.noResults));
      const list = node('table');
      const head = list.createTHead().insertRow();
      for (const v of [t.rank,t.player,t.record,t.diff]) head.append(node('th', v));
      const tbody = list.createTBody();
      for (const row of rows) {
        const tr = tbody.insertRow();
        for (const v of [(row.shared ? '=' : '') + shown(row.rank), row.player || '–',
          [row.wins,row.losses,row.ties].map(shown).join('–'), shown(row.diff)]) {
          tr.append(node('td', v));
        }
      }
      body.append(list);
      return;
    }
    if (!floor) return body.append(text(t.offline, 'qx-info'));
    const wait = selected === 'wait';
    const rows = open ?? (wait ? floor.waiting : floor.stadiums).filter(m => !query || m.sides.some(p => matches(p.name)));
    if (!upcoming) body.append(text(wait ? t.waiting + ' · ' + shown(floor.count) +
      (floor.count > 25 ? '  /  ' + t.limit : '') : t.delayed, 'qx-info'));
    if (!rows.length) return body.append(text(query ? t.none : t.empty));
    const grid = node('div', null, 'qx-grid');
    for (const m of rows) {
      const card = node('article', null, 'qx-match ' + (m.state || 'waiting'));
      const line = node('div', null, 'qx-line');
      const title = wait ? '#' + shown(m.position) :
        (/^\d+$/.test(m.name) ? t.stadium + ' ' + m.name : m.name);
      line.append(node('b', title), node('span', wait ? t.wait : t[m.state]));
      card.append(line);
      if (m.state !== 'open') {
        for (const side of m.sides) {
          const item = node('div', null, 'qx-side');
          item.append(node('span', side.name || '–'), node('b', shown(side.score)));
          card.append(item);
        }
      }
      grid.append(card);
    }
    body.append(grid);
  }

  async function update() {
    if (busy || document.hidden) return;
    clearTimeout(timer);
    busy = true;
    try {
      const next = await load();
      if (next?.event?.status !== model?.event?.status || next?.event?.url !== model?.event?.url) {
        selected = 'floor';
        search.value = '';
      }
      model = next;
      checked = new Date();
      draw();
    } catch {
      model = null;
      draw();
    } finally {
      busy = false;
      timer = setTimeout(update, model?.event?.status === 'live' ? 15000 : 60000);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timer); root.hidden = true; }
    else void update();
  });
  window.addEventListener('gg-language-change', draw);
  window.addEventListener('storage', e => { if (e.key === 'gg-language') queueMicrotask(draw); });
  void update();
  return update;
}

const root = document.querySelector('#queuex-board');
if (root && ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
    && new URLSearchParams(location.search).get('queuex') === 'demo') {
  import('./tests/queuex-preview.mjs').then(({showDemo}) => showDemo(root, mountBoard));
} else if (root?.dataset.queuex === 'on') {
  mountBoard(root, async () => {
    const {default: config} = await import('./member-test/config.js');
    const response = await fetch(config.supabaseUrl + '/functions/v1/gg-queuex', {
      cache:'no-store', credentials:'omit', signal:AbortSignal.timeout(10000)
    });
    if (!response.ok) throw Error('board unavailable');
    return response.json();
  });
}
