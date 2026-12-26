import {requestListing} from './hub.mjs?v=20261226-matchday';

// The fixture directory is shared with Glory Go. The local schedule alone never implies live play.
const start = Date.parse('2026-12-26T00:00:00+08:00');
const end = Date.parse('2026-12-27T00:00:00+08:00');
export function projectMatches(list, mega, now) {
  const matches = !list || list.stale || (mega && (now < start || now >= end)) ? [] :
    list.events.filter(e => (!mega || /\bmega[\s-]*battle\b/i.test(e.name)) &&
      (e.status === 'live' || e.status === 'completed'));
  const live = matches.filter(e => e.status === 'live');
  const sessions = [1,2,3].map(n => {
    const pattern = new RegExp('\\b(?:session|s)[\\s-]*0?' + n + '\\b','i');
    return live.find(e => pattern.test(e.name)) || matches.find(e =>
      pattern.test(e.name) && e.start >= start && e.start < end);
  });
  return {live, sessions};
}

export function mountMatches(root, onSessions) {
  const mega = root.dataset.ggMatches === 'mega';
  const link = root.querySelector('a');
  const name = root.querySelector('strong');
  let active, timer, latest, validUntil = 0;
  function draw() {
    const {live,sessions} = projectMatches(Date.now() < validUntil ? latest : null, mega, Date.now());
    const zh = document.documentElement.lang.startsWith('zh');
    root.hidden = !live.length;
    if (live.length) {
      const target = live.length === 1 ? live[0].href : '/glorygo/?list=1';
      const label = live.length === 1 ? live[0].name :
        (zh ? live.length+' 场赛事进行中' : live.length+' tournaments in progress');
      if (name.textContent !== label) name.textContent = label;
      if (link.getAttribute('href') !== target) link.href = target;
    } else link.removeAttribute('href');
    onSessions?.(sessions);
  }
  function pause() {
    clearTimeout(timer);
    active?.abort();
    active = null;
  }
  async function refresh() {
    if (active || document.hidden) return;
    clearTimeout(timer);
    const now = Date.now();
    if (mega && (now < start || now >= end)) {
      draw();
      if (now < start) timer = setTimeout(refresh, Math.min(start-now, 86400000));
      return;
    }
    const ctrl = active = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 10000);
    let delay = 30000;
    try {
      const api = await import('/glory/api-config.mjs');
      if (active !== ctrl) return;
      const list = await requestListing(api, ctrl.signal);
      if (active !== ctrl) return;
      latest = list;
      delay = Math.max(15000, list.delay);
      validUntil = Date.now() + delay + 12000;
    } catch {
      if (active === ctrl) latest = null;
    } finally {
      clearTimeout(timeout);
      if (active === ctrl) {
        active = null;
        draw();
        if (!document.hidden) timer = setTimeout(refresh, delay);
      }
    }
  }
  const resume = () => { draw(); void refresh(); };
  new MutationObserver(draw).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  document.addEventListener('visibilitychange',() => document.hidden ? pause() : resume());
  window.addEventListener('pagehide',pause);
  window.addEventListener('pageshow',e => { if (e.persisted) resume(); });
  void refresh();
}

if (typeof document !== 'undefined') {
  const home = document.querySelector('[data-gg-matches="home"]');
  if (home) mountMatches(home);
}
