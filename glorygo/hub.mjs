const shareURL = 'https://gaminggenius.my/glorygo';
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const secret = /qx_(?:test|live|app)_/i;
const groups = [
  ['live', 'Live now', 'Watch'],
  ['upcoming', 'Upcoming', 'View'],
  ['completed', 'Recent results', 'Results']
];
const myTime = options => new Intl.DateTimeFormat('en-GB', {timeZone:'Asia/Kuala_Lumpur', ...options});
const day = myTime({weekday:'short', day:'numeric', month:'short'});
const clock = myTime({hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
const count = n => Number.isSafeInteger(n) && n >= 0;

export function readListing(body) {
  if (!Array.isArray(body?.events)) throw Error('Invalid event list');
  const ids = new Set(), rooms = new Set();
  const events = body.events.map(e => {
    if (typeof e?.id !== 'string' || !/^evt_[\w-]{1,196}$/.test(e.id) ||
        typeof e.roomId !== 'string' || !uuid.test(e.roomId) || ids.has(e.id) || rooms.has(e.roomId) ||
        typeof e.name !== 'string' || !e.name.trim() || e.name.length > 200 ||
        secret.test(e.id) || secret.test(e.name) || !groups.some(([status]) => status === e.status) ||
        e.test || e.is_test || e.isTest || (e.mode != null && e.mode !== 'live') ||
        (e.visibility != null && e.visibility !== 'public')) throw Error('Invalid public event');
    ids.add(e.id);
    rooms.add(e.roomId);
    const date = typeof e.start === 'string' ? Date.parse(e.start) : NaN;
    return {
      name:e.name.trim(), status:e.status, start:Number.isFinite(date) ? date : null,
      href:'/battle-room/?tournament=' + e.roomId,
      entries:count(e.entries) ? e.entries : null,
      capacity:count(e.capacity) && e.capacity > 0 ? e.capacity : null,
      registration:['open','closed','not_open'].includes(e.registration) ? e.registration : null
    };
  });
  const section = status => groups.findIndex(([id]) => id === status);
  events.sort((a,b) => section(a.status) - section(b.status) ||
    (a.start == null || b.start == null ? Number(a.start == null) - Number(b.start == null)
      : (a.start - b.start) * (a.status === 'upcoming' ? 1 : -1)));
  const hostUrl = typeof body.hostUrl === 'string' && !secret.test(body.hostUrl) &&
    /^https:\/\/queuex\.co\/host\/[a-z0-9_-]+\/?$/.test(body.hostUrl)
    ? body.hostUrl : 'https://queuex.co/';
  const delay = Number.isFinite(body.refreshAfterMs) ? Math.max(1000, Math.min(60000, body.refreshAfterMs)) : 15000;
  return {events, hostUrl, delay, stale:body.stale === true};
}

export function singleLive(list, search, navigation, returning) {
  if (list.stale || returning || navigation === 'back_forward' ||
      new URLSearchParams(search).get('list') === '1') return null;
  const live = list.events.filter(e => e.status === 'live');
  return live.length === 1 ? live[0].href : null;
}

export function registrationText(e) {
  const parts = [];
  if (e.entries != null) parts.push(e.entries + (e.capacity ? ' / ' + e.capacity : '') + ' registered');
  if (e.capacity && e.entries >= e.capacity) parts.push('Full');
  else if (e.registration === 'open') parts.push('Sign-ups open');
  else if (e.registration === 'closed') parts.push('Sign-ups closed');
  else if (e.registration === 'not_open') parts.push('Sign-ups soon');
  return parts.join(' · ');
}

export async function requestListing({apiConfiguration,gloryFetch}, signal, request = fetch) {
  const {endpoint,publicKey} = apiConfiguration();
  const response = await gloryFetch(request,endpoint,{
    method:'POST',signal,credentials:'omit',cache:'no-store',redirect:'error',
    headers:{apikey:publicKey,'Content-Type':'application/json'},
    body:JSON.stringify({scope:'glory',action:'queuex_events'})
  });
  if (!response.ok) throw Error('Listing unavailable');
  return readListing(await response.json());
}

export async function shareHub(device) {
  if (typeof device.share === 'function') {
    try {
      await device.share({url:shareURL});
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }
  try {
    await device.clipboard.writeText(shareURL);
    return 'copied';
  } catch {
    return 'manual';
  }
}

function element(tag,cls,text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function render(root,events) {
  const focused = root.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null;
  const blocks = [];
  let restore;
  for (const [status,title,action] of groups) {
    const rows = events.filter(e => e.status === status);
    if (!rows.length) continue;
    const section = element('section',status);
    const heading = element('h3','',title);
    heading.append(element('span','count', String(rows.length)));
    section.append(heading);
    const list = element('div','list');
    for (const event of rows) {
      const row = element('a','event');
      row.href = event.href;
      if (focused === event.href) restore = row;
      const info = element('div','info');
      info.append(element('strong','name',event.name));
      const details = element('div','meta');
      if (event.start != null) {
        const time = element('time','',day.format(event.start)+' · '+clock.format(event.start));
        time.dateTime = new Date(event.start).toISOString();
        details.append(time);
      } else if (status === 'upcoming') details.append(element('span','','Time to be confirmed'));
      if (status === 'upcoming') {
        const registration = registrationText(event);
        if (registration) details.append(element('span','entries',registration));
      }
      if (details.childElementCount) info.append(details);
      row.append(info,element('span','action',action));
      list.append(row);
    }
    section.append(list);
    blocks.push(section);
  }
  root.replaceChildren(...blocks);
  restore?.focus({preventScroll:true});
}

function startHub() {
  const $ = id => document.getElementById(id);
  const share = $('share'), copy = $('copy-link'), feedback = $('feedback'), refresh = $('refresh');
  const status = $('status'), rooms = $('rooms');
  const navigation = performance.getEntriesByType('navigation')[0]?.type;
  let first = !history.state?.gloryList, timer, toast, active, previous;
  // A return visit, a manual refresh or a tap on the page always keeps the list open.
  const stay = () => { first = false; };
  document.addEventListener('pointerdown',stay,{once:true});
  document.addEventListener('keydown',stay,{once:true});
  share.hidden = refresh.hidden = false;
  if (typeof navigator.share !== 'function') share.querySelector('span').textContent = 'Copy link';
  copy.onclick = () => copy.select();
  share.onclick = async () => {
    stay();
    clearTimeout(toast);
    share.disabled = true;
    copy.hidden = true;
    feedback.textContent = '';
    const result = await shareHub(navigator);
    share.disabled = false;
    if (result === 'manual') {
      feedback.textContent = 'Select and copy this link';
      copy.value = shareURL;
      copy.hidden = false;
      copy.focus();
      copy.select();
    } else if (result === 'copied') {
      feedback.textContent = 'Glory Go link copied';
      toast = setTimeout(() => { feedback.textContent = ''; }, 3000);
    }
  };
  function stop() {
    stay();
    clearTimeout(timer);
    active?.abort();
    active = null;
  }
  async function load() {
    if (document.hidden || active) return;
    clearTimeout(timer);
    const ctrl = new AbortController();
    active = ctrl;
    const timeout = setTimeout(() => ctrl.abort(),12000);
    refresh.disabled = true;
    if (!previous) status.textContent = 'Loading tournaments…';
    let delay = 10000;
    try {
      const api = await import('/glory/api-config.mjs');
      if (ctrl !== active) return;
      const list = await requestListing(api, ctrl.signal);
      if (ctrl !== active || document.hidden) return;
      delay = list.delay;
      $('provider').href = list.hostUrl;
      const next = JSON.stringify(list.events);
      if (next !== previous) render(rooms,list.events);
      previous = next;
      rooms.classList.toggle('stale',list.stale);
      $('update').textContent = list.stale ? '' : 'Updated '+clock.format(Date.now());
      status.textContent = list.stale ? 'QueueX updates are delayed. Waiting for fresh results…' :
        !list.events.length ? 'No tournaments yet. New battle rooms will appear here.' : '';
      const target = singleLive(list,location.search,navigation,!first);
      // If the viewer arrived early, keep watching for kickoff. Once a live
      // choice has appeared, never move them to a different session unasked.
      if (list.events.some(e=>e.status==='live')) stay();
      if (target) {
        history.replaceState({...history.state,gloryList:true},'');
        location.assign(target);
      }
    } catch {
      if (ctrl !== active) return;
      rooms.classList.add('stale');
      status.textContent = previous && rooms.childElementCount
        ? 'Connection lost. Showing the last update while we reconnect…'
        : 'Can’t load tournaments. Retrying shortly, or tap refresh.';
    } finally {
      clearTimeout(timeout);
      if (ctrl === active) {
        active = null;
        refresh.disabled = false;
        if (!document.hidden) timer = setTimeout(load,delay);
      }
    }
  }
  refresh.onclick = () => { stay(); void load(); };
  document.addEventListener('visibilitychange',() => document.hidden ? stop() : void load());
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',event => { if (event.persisted) { stay(); void load(); } });
  window.addEventListener('online',() => void load());
  void load();
}
if (typeof document !== 'undefined' && document.getElementById('rooms') && document.getElementById('share')) startHub();
