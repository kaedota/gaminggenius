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
  const status = main.querySelector('#entry-status');
  const cards = main.querySelectorAll('.mega-session');
  let sessions = [];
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
  let zh;
  const text = (en, cn) => zh ? cn : en;
  function set(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }

  function updateTime() {
    const now = Date.now();
    const state = eventState(now);
    clock.hidden = !state.target;
    if (state.target) {
      set(label, state.target === firstBattle
        ? text('First battle in', '距离首场开赛')
        : text('Grand Final in', '距离总决赛开始'));
      digits.forEach((el, i) => set(el, state.digits[i]));
    } else {
      set(label, now >= nextDay ? text('Event date passed', '比赛日期已过') : text('Grand Final · 8:30 PM MYT', '总决赛 · 晚上 8:30'));
    }
    // This is the 26 Dec archive. A stale device clock must never reopen payment.
    set(status, text('Registration closed', '报名已结束'));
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
      card.toggleAttribute('data-full', true);
      set(value, text('Closed', '已截止'));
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
  language();
  const strip = main.querySelector('[data-gg-matches="mega"]');
  if (strip && Date.now() < nextDay) {
    import('./glorygo/now.mjs?v=20261226-matchday').then(({mountMatches}) => {
      mountMatches(strip, rows => { sessions = rows; updateTime(); });
    }).catch(() => { strip.hidden = true; });
  }
  new MutationObserver(language).observe(document.documentElement, {attributes:true, attributeFilter:['lang']});
  window.addEventListener('pageshow', () => { updateTime(); });
  document.addEventListener('visibilitychange', () => { updateTime(); });
  setInterval(() => { if (!document.hidden) updateTime(); }, 1000);
}

if (typeof document !== 'undefined') mount();
