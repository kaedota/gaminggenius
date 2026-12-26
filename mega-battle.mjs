const FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSc_m1vZhqn96vpq945qWOQNe7si5L8e2L9OYyzL-eRVInH9tQ/viewform';
const AVAILABILITY_URL = 'https://script.google.com/macros/s/AKfycbysV1g_OL8gBZE2ZbHwLQOlr6zNqkojiFbOBtw_E0pv8CGb8PSJ4T_E_MYEAFiULDt_1g/exec';
const closeAt = Date.parse('2026-12-26T00:00:00+08:00');
const firstBattle = Date.parse('2026-12-26T11:00:00+08:00');
const grandFinal = Date.parse('2026-12-26T20:30:00+08:00');
const nextDay = Date.parse('2026-12-27T00:00:00+08:00');
const two = n => String(n).padStart(2, '0');

// Reject unexpected fields and malformed flags. Each session has one public status.
export function parseAvailability(data) {
  const flags = data?.available;
  if (!Array.isArray(flags) || flags.length !== 3 || Object.keys(data).length !== 1 ||
      !Array.from(flags).every(flag => typeof flag === 'boolean')) {
    throw new Error('Invalid session availability');
  }
  return flags;
}

export function eventState(now, available) {
  const soldOut = available?.every(flag => flag === false);
  const registration = now >= nextDay ? 'past' : now >= closeAt ? 'closed' : soldOut ? 'full' : 'online';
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
  let sessions = [];
  const instructions = main.querySelectorAll('.mega-entry small, .mega-cutoff, #schedule .mega-intro');
  const dialog = main.querySelector('.mega-zoom');
  if (dialog?.showModal) {
    main.querySelectorAll('.mega-display a').forEach(link => {
      link.setAttribute('aria-haspopup', 'dialog');
      link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        const photo = link.querySelector('img').cloneNode();
        photo.loading = 'eager';
        const item = document.createElement('span');
        item.className = link.className;
        item.append(photo);
        dialog.querySelector('.mega-detail').replaceChildren(item);
        dialog.querySelector('#zoom-name').textContent = photo.alt;
        dialog.showModal();
      });
    });
    dialog.querySelector('button').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
  }
  const labels = [...main.querySelectorAll('[data-zh]')].map(el => [el, el.textContent]);
  const formReady = /^https:\/\/(?:docs\.google\.com\/forms\/|forms\.gle\/)/.test(FORM_URL);
  let zh, available = null, request = null, timer;
  const text = (en, cn) => zh ? cn : en;
  function set(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }

  function updateTime() {
    const now = Date.now();
    const state = eventState(now, available);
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
      full: text('SOLD OUT', '已满'),
      past: text('Registration closed', '报名已结束')
    };
    set(status, messages[state.registration]);
    const closed = now >= closeAt;
    instructions.forEach(el => { if (el.hidden !== closed) el.hidden = closed; });
    cards.forEach((card, index) => {
      const match = sessions[index];
      const live = match?.status === 'live';
      const show = match && now >= closeAt && now < nextDay;
      const caption = card.querySelector('.mega-slots span');
      const value = card.querySelector('.mega-slots strong');
      card.toggleAttribute('data-match-live', Boolean(show && live));
      if (show) {
        card.removeAttribute('data-full');
        set(caption, text('Glory Go','比赛现场'));
        let link = value.querySelector('a');
        if (!link) {
          link = document.createElement('a');
          value.replaceChildren(link);
        }
        if (link.getAttribute('href') !== match.href) link.href = match.href;
        set(link, live ? text('Live scores ↗','实时比分 ↗') : text('Results ↗','查看赛果 ↗'));
        return;
      }
      set(caption, text('Online entry','线上报名'));
      const open = available?.[index];
      card.toggleAttribute('data-full', closed || open === false);
      set(value, closed ? text('Closed', '已截止')
        : open == null ? text('Check form', '请查看表单')
        : open ? text('Open', '可报名') : messages.full);
    });
  }

  function language() {
    // The site language module may re-apply lang on every text update.
    const nextZh = document.documentElement.lang.startsWith('zh');
    if (zh === nextZh) return;
    zh = nextZh;
    labels.forEach(([el, en]) => set(el, text(en, el.dataset.zh)));
    updateTime();
  }
  async function refresh() {
    clearTimeout(timer);
    if (request || document.hidden || Date.now() >= closeAt) return;
    request = new AbortController();
    const timeout = setTimeout(() => request?.abort(), 10000);
    try {
      const response = await fetch(AVAILABILITY_URL, {
        signal:request.signal, credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer'
      });
      if (!response.ok) throw new Error('Session status unavailable');
      available = parseAvailability(await response.json());
    } catch {
      available = null;
    } finally {
      clearTimeout(timeout);
      request = null;
      updateTime();
      if (!document.hidden && Date.now() < closeAt) timer = setTimeout(refresh, 60000);
    }
  }
  button.addEventListener('click', event => {
    updateTime();
    if (button.hidden) event.preventDefault();
  });
  language();
  const strip = main.querySelector('[data-gg-matches="mega"]');
  if (strip && Date.now() < nextDay) {
    import('./glorygo/now.mjs?v=20261226-matchday').then(({mountMatches}) => {
      mountMatches(strip, rows => { sessions = rows; updateTime(); });
    }).catch(() => { strip.hidden = true; });
  }
  new MutationObserver(language).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
  window.addEventListener('pageshow', () => { updateTime(); refresh(); });
  document.addEventListener('visibilitychange', () => { updateTime(); refresh(); });
  setInterval(() => { if (!document.hidden) updateTime(); }, 1000);
  refresh();
}

if (typeof document !== 'undefined') mount();
