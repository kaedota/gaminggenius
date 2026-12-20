const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSc_m1vZhqn96vpq945qWOQNe7si5L8e2L9OYyzL-eRVInH9tQ/viewform';
const COUNTS_URL = 'https://script.google.com/macros/s/AKfycbysV1g_OL8gBZE2ZbHwLQOlr6zNqkojiFbOBtw_E0pv8CGb8PSJ4T_E_MYEAFiULDt_1g/exec';
const capacity = 60;
const closeAt = Date.parse('2026-12-26T00:00:00+08:00');
const firstBattle = Date.parse('2026-12-26T11:00:00+08:00');
const grandFinal = Date.parse('2026-12-26T20:30:00+08:00');
const nextDay = Date.parse('2026-12-27T00:00:00+08:00');
const two = n => String(n).padStart(2, '0');

// Only accept aggregate slot counts. Never display raw response text or error bodies.
export function parseCounts(data) {
  const counts = Array.isArray(data) ? data : data?.counts;
  if (!Array.isArray(counts) || counts.length !== 3 ||
      !Array.from(counts).every(n => Number.isInteger(n) && n >= 0 && n <= capacity)) {
    throw new Error('Unavailable slot counts');
  }
  let updatedAt = null;
  if (data.updatedAt != null) {
    updatedAt = Date.parse(data.updatedAt);
    if (!Number.isFinite(updatedAt)) throw new Error('Invalid slot timestamp');
  }
  return {counts, updatedAt};
}

export function eventState(now, counts) {
  const soldOut = !!counts && counts.every(n => n === capacity);
  const registration = now >= nextDay ? 'past' : soldOut ? 'full' : now >= closeAt ? 'closed' : 'online';
  const target = now < firstBattle ? firstBattle : now < grandFinal ? grandFinal : null;
  const seconds = target ? Math.ceil((target - now) / 1000) : 0;
  const digits = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24,
    Math.floor(seconds / 60) % 60, seconds % 60].map(two);
  return {registration, target, digits};
}

function mount() {
  const main = document.querySelector('.mega');
  if (!main) return;
  const clock = main.querySelector('#clock');
  const digits = clock.querySelectorAll('b');
  const label = main.querySelector('#clock-label');
  const button = main.querySelector('#register');
  const status = main.querySelector('#entry-status');
  const cards = main.querySelectorAll('.mega-session');
  const note = main.querySelector('#count-info');
  const labels = [...main.querySelectorAll('[data-zh]')].map(el => [el, el.textContent]);
  const formReady = /^https:\/\/(?:docs\.google\.com\/forms\/|forms\.gle\/)/.test(FORM_URL);
  const countsReady = /^https:\/\/|^\.{0,2}\//.test(COUNTS_URL);
  let zh, snapshot = null, pending = countsReady && Date.now() < nextDay, request = null, timer;
  const text = (en, cn) => zh ? cn : en;
  function set(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }

  function updateTime() {
    const now = Date.now();
    const state = eventState(now, snapshot?.counts);
    clock.hidden = !state.target;
    if (state.target) {
      set(label, state.target === firstBattle
        ? text('First battle in', '距离首场开赛')
        : text('Grand Final in', '距离总决赛开始'));
      digits.forEach((el, i) => set(el, state.digits[i]));
    } else {
      set(label, now >= nextDay ? text('Event date passed', '比赛日期已过') : text('Grand Final · 8:30 PM MYT', '总决赛 · 晚上 8:30'));
    }
    const canRegister = formReady && state.registration === 'online';
    button.hidden = !canRegister;
    if (!canRegister) button.removeAttribute('href');
    else if (!button.hasAttribute('href')) button.href = FORM_URL;
    const messages = {
      online: formReady ? '' : text('Registration link pending', '报名链接待公布'),
      closed: text('Online registration closed', '线上报名已截止'),
      full: text('SOLD OUT', '已满额'),
      past: text('Registration closed', '报名已结束')
    };
    set(status, messages[state.registration]);
  }

  function updateSlots() {
    cards.forEach((card, index) => {
      const n = snapshot?.counts[index];
      const bar = card.querySelector('progress');
      bar.hidden = n == null;
      card.toggleAttribute('data-full', n === capacity);
      if (n != null) bar.value = n;
      else bar.removeAttribute('value');
      set(card.querySelector('.mega-slots span'), n == null
        ? text('60 slots', '限额 60')
        : text(n + ' / 60 registered', '已报名 ' + n + ' / 60'));
      set(card.querySelector('.mega-slots strong'), n == null ? '' : n === capacity
        ? text('SOLD OUT', '已满额')
        : text((capacity - n) + ' left', '剩余 ' + (capacity - n)));
    });
    if (!snapshot) {
      set(note, pending ? text('Checking slot availability…', '正在查询名额…')
        : text('Current slot counts are unavailable.', '暂时无法显示各场已报名及剩余名额。'));
    } else {
      const time = snapshot.updatedAt == null ? '' : new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-GB', {
        timeZone:'Asia/Kuala_Lumpur', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'
      }).format(snapshot.updatedAt);
      const stamp = time ? text('Updated ' + time + ' MYT. ', '更新于 ' + time + '（马来西亚时间）。') : '';
      set(note, stamp + text('Recent entries may take a few minutes to appear.', '最新报名资料可能需要几分钟才会显示。'));
    }
    updateTime();
  }

  function language() {
    // The site language module may re-apply lang on every text update.
    const nextZh = document.documentElement.lang.startsWith('zh');
    if (zh === nextZh) return;
    zh = nextZh;
    labels.forEach(([el, en]) => set(el, text(en, el.dataset.zh)));
    updateSlots();
  }
  async function refresh() {
    clearTimeout(timer);
    if (request || !countsReady || document.hidden || Date.now() >= nextDay) return;
    request = new AbortController();
    const timeout = setTimeout(() => request?.abort(), 10000);
    try {
      const response = await fetch(COUNTS_URL, {
        signal:request.signal, credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'
      });
      if (!response.ok) throw new Error('Counts unavailable');
      snapshot = parseCounts(await response.json());
    } catch {
      snapshot = null;
    } finally {
      clearTimeout(timeout);
      request = null;
      pending = false;
      updateSlots();
      if (!document.hidden) timer = setTimeout(refresh, 60000);
    }
  }
  button.addEventListener('click', event => {
    updateTime();
    if (button.hidden) event.preventDefault();
  });
  language();
  new MutationObserver(language).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
  window.addEventListener('pageshow', () => { updateTime(); refresh(); });
  document.addEventListener('visibilitychange', () => { updateTime(); refresh(); });
  setInterval(() => { if (!document.hidden) updateTime(); }, 1000);
  refresh();
}

if (typeof document !== 'undefined') mount();
