import { renderHomeRecaps } from './home-recaps.mjs?v=20261215-night-video';
import { renderPublicHero } from './public-hero.mjs?v=20261207-v1';
import { setupEventGallery } from './event-gallery.js';
import { startAnalytics } from './analytics.js?v=20261228-gg';
import { entryElement, appendEntrySummary } from './event-entry.mjs';
import { trackFunnel } from './attribution.mjs';
import { renderFeaturedFilm } from './featured-film.js?v=20261102-elmina';
import { eventState, sortNewest, upcomingEvents, malaysiaDate, rankingEventLabel } from './event-utils.js';

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};
const dialog = $('event-dialog');
const gallery = setupEventGallery(pauseEventVideos);
let events = [], weeklyExpanded = false, previousHash = '#events';
let seasonInfo = null;
let archiveFilter = 'all';
let today = malaysiaDate();
$('copyright-year').textContent = today.slice(0, 4);

function safeLink(url, text, className = 'button outline') {
  const parsed = new URL(url, location.href);
  if (!['https:', 'http:', 'mailto:'].includes(parsed.protocol)) throw Error('Unsupported link');
  const a = el('a', text, className);
  a.href = parsed.href;
  if (parsed.origin !== location.origin && parsed.protocol !== 'mailto:') {
    a.target = '_blank'; a.rel = 'noopener noreferrer';
  }
  return a;
}
// Show promos beside the upcoming poster and below the full poster in the event dialog.
function battlePreview(event) {
  return event.kind === 'weekly' && event.videos?.find(film => film.battlePreview);
}
function pauseBattlePreviews(except) {
  document.querySelectorAll('.battle-player video').forEach(v => { if (v !== except) v.pause(); });
}
function battlePlayer(film) {
  const frame = el('div', undefined, 'battle-player');
  const video = el('video');
  video.playsInline = true;
  video.preload = 'none';
  video.poster = film.poster;
  video.width = film.width;
  video.height = film.height;
  video.setAttribute('aria-label', film.title);
  const play = el('button', undefined, 'battle-play');
  play.type = 'button';
  play.setAttribute('aria-label', 'Play video / 播放视频 · ' + film.title);
  const duration = Math.round(film.durationSeconds);
  play.append(el('span', Math.floor(duration / 60) + ':' + String(duration % 60).padStart(2, '0'), 'battle-time'));
  const link = safeLink(film.src, 'Open video ↗ / 打开视频', 'battle-fallback');
  link.hidden = true;
  function showPreview() {
    video.controls = false;
    play.hidden = false;
  }
  play.addEventListener('click', () => {
    play.hidden = true;
    video.controls = true;
    video.focus({preventScroll:true});
    video.play().catch(() => { if (!video.error) showPreview(); });
  });
  video.addEventListener('play', () => {
    pauseBattlePreviews(video);
    dialog.querySelectorAll('.event-film video').forEach(other => other.pause());
  });
  video.addEventListener('ended', () => {
    showPreview();
    video.load();
  });
  video.addEventListener('error', () => {
    play.hidden = true;
    video.controls = false;
    link.hidden = false;
  });
  video.src = film.src;
  frame.append(video, play, link);
  return frame;
}
function pauseEventVideos() { dialog.querySelectorAll('video').forEach(video => video.pause()); }
function closeDialog() { pauseEventVideos(); gallery.clear(); dialog.close(); }
$('dialog-close').addEventListener('click', closeDialog);
dialog.addEventListener('click', e => {
  if (e.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeDialog();
});
dialog.addEventListener('close', () => {
  pauseEventVideos();
  gallery.clear();
  if (location.hash.startsWith('#event/')) history.replaceState(null, '', location.pathname + location.search + previousHash);
});
function resetDialog(label, title, meta, mediaOnly = false) {
  pauseBattlePreviews();
  pauseEventVideos();
  dialog.scrollTop = 0;
  gallery.clear();
  $('event-media').replaceChildren();
  $('event-media').hidden = true;
  $('dialog-label').textContent = label;
  $('dialog-title').textContent = title;
  $('dialog-meta').textContent = meta;
  for (const id of ['dialog-entry', 'dialog-art', 'dialog-description', 'dialog-metrics', 'dialog-details', 'dialog-actions']) $(id).replaceChildren();
  document.querySelector('.dialog-content').classList.toggle('media-only', mediaOnly);
}
function showMedia(path, title, label = 'GG / ORIGINAL PHOTOGRAPH', meta = 'Original supplied image') {
  resetDialog(label, title, meta, true);
  const image = el('img'); image.src = path; image.alt = title;
  $('dialog-art').append(image);
  if (!dialog.open) dialog.showModal();
}
document.querySelectorAll('[data-photo]').forEach(button => button.addEventListener('click', () => showMedia(button.dataset.photo, button.dataset.title)));
document.querySelectorAll('[data-qr]').forEach(button => button.addEventListener('click', () => showMedia(button.dataset.qr, button.dataset.title, 'SCAN TO CONNECT')));

function appendRankingTag(container,event) { const label=rankingEventLabel(event,seasonInfo); if(label)container.append(el('p',label,'event-tier')); }
function mountEntry(parent, event) {
  const entry=entryElement(event, (_id,kind)=>trackFunnel('tournament',kind==='register'?'registration_click':'registration_inquiry'),refreshSchedule);
  if (!entry) return;
  parent.append(entry);
  appendEntrySummary(parent,event,entry);
}
function openEvent(event, updateHash = true) {
  const state = eventState(event, today);
  const labels = { weekly: 'WEEKLY / NIGHT BATTLE', junior: 'ESPORTS / LITTLE RACERS', mall: 'GG / EVENT ARCHIVE' };
  resetDialog(labels[event.kind] || 'GG EVENT', event.title, [event.dateLabel, event.venue, state.label].filter(Boolean).join(' · '));
  const image = el('img'); image.src = event.poster; image.alt = `${event.title} supplied poster`;
  $('dialog-art').append(image);
  $('dialog-description').textContent = event.description;
  appendRankingTag($('dialog-details'),event);
  $('dialog-details').append(el('p', event.details));
  $('dialog-actions').append(safeLink(event.poster, 'OPEN POSTER ↗'));
  mountEntry($('dialog-entry'),event);
  const community = document.querySelector('[data-link="community"]').href;
  if (event.registrationUrl !== community && !$('dialog-entry').children.length) {
    $('dialog-actions').append(safeLink(community, 'GG COMMUNITY ↗'));
  }
  const copy = el('button', 'COPY EVENT LINK ⧉', 'button outline');
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(new URL(`#event/${event.id}`, location.origin + location.pathname).href); copy.textContent = 'LINK COPIED ✓'; }
    catch { copy.textContent = 'COPY THIS PAGE URL'; }
  });
  $('dialog-actions').append(copy);
  gallery.render(event);
  const awards = $('event-gallery');
  awards.classList.toggle('unlocked', !!event.prizesUnlocked);
  if (event.prizesUnlocked && event.photos?.length) {
    awards.querySelector('.eyebrow').textContent = 'WEEKLY NIGHT BATTLE · UNLOCKED';
    awards.querySelector('h3').textContent = 'PRIZE UPGRADE + LUCKY DRAW';
    event.photos.forEach((photo, i) => $('dialog-actions').append(safeLink(photo.src, i ? 'LUCKY DRAW ↗' : 'PRIZE UPGRADE ↗')));
  }
  const preview = battlePreview(event);
  if (preview) {
    const player = battlePlayer(preview);
    $('dialog-art').append(player);
    const watch = el('button', undefined, 'button red');
    watch.append(el('span', 'WATCH VIDEO ↓', 'gg-full-en'), el('span', '观看视频 ↓', 'gg-full-zh'));
    watch.addEventListener('click', () => {
      player.scrollIntoView({block:'center', behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'});
      const play = player.querySelector('.battle-play');
      if (!play.hidden) play.click();
      else player.querySelector('video').play().catch(() => {});
    });
    if ($('dialog-entry').children.length) watch.className = 'button outline';
    $('dialog-actions').prepend(watch);
  }
  const films = (event.videos || []).filter(film => film !== preview);
  if (films.length) {
    const media = $('event-media');
    media.hidden = false;
    media.append(el('p', 'THE MOMENTS THAT STAY', 'eyebrow'), el('h3', 'EVENT FILMS'));
    for (const film of films) {
      const article = el('article', undefined, 'event-film');
      article.append(el('h4', film.title), el('p', film.description || '', 'film-description'));
      const video = el('video');
      video.controls = true;
      video.preload = 'none';
      video.addEventListener('play', () => {
        pauseBattlePreviews();
        dialog.querySelectorAll('video').forEach(other => { if (other !== video) other.pause(); });
      });
      video.playsInline = true;
      video.poster = film.poster;
      const setRatio = (width, height) => {
        if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
          video.style.aspectRatio = width + ' / ' + height;
          video.style.setProperty('--film-ratio', String(width / height));
        }
      };
      setRatio(film.width, film.height);
      video.addEventListener('loadedmetadata', () => setRatio(video.videoWidth, video.videoHeight));
      video.setAttribute('aria-label', film.title);
      const source = el('source'); source.src = film.src; source.type = film.type || 'video/mp4';
      video.append(source, 'Your browser does not support this video.');
      const videoLink = safeLink(film.src, 'OPEN VIDEO IN A NEW TAB ↗', 'text-link film-link');
      videoLink.target = '_blank'; videoLink.rel = 'noopener noreferrer';
      article.append(video, videoLink);
      const error = el('p', 'The video could not load. Try opening it in a new tab.', 'film-error');
      error.hidden = true;
      const showError = () => { error.hidden = false; };
      source.addEventListener('error', showError); video.addEventListener('error', showError);
      article.append(error); media.append(article);
    }
    const watch = el('button', event.id === 'racers-1' ? 'WATCH EVENT RECAP ↓' : 'WATCH EVENT VIDEOS ↓', 'button red');
    watch.addEventListener('click', () => media.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }));
    if ($('dialog-entry').children.length) watch.className = 'button outline';
    $('dialog-actions').prepend(watch);
  }
  if (updateHash) {
    previousHash = !location.hash.startsWith('#event/') && location.hash || (state.id==='archived'?'#events':'#upcoming');
    history.pushState(null, '', `#event/${event.id}`);
  }
  if (!dialog.open) dialog.showModal();
}
function eventCard(event) {
  const article = el('article', undefined, 'event-card');
  const art = el('button', undefined, 'event-art');
  art.setAttribute('aria-label', `View ${event.title}, ${event.dateLabel}`);
  const image = el('img'); image.src = event.thumbnail; image.alt = `${event.title} event poster`; image.loading = 'lazy'; image.decoding = 'async';
  art.append(image); art.addEventListener('click', () => openEvent(event));
  const copy = el('div', undefined, 'event-card-copy');
  const meta = el('div', undefined, 'event-card-meta');
  const state = eventState(event, today);
  meta.append(el('span', event.dateLabel, 'event-date'), el('span', state.label, `status ${state.id}`));
  const title = el('h3', undefined, 'event-title');
  const button = el('button', event.title); button.addEventListener('click', () => openEvent(event)); title.append(button);
  copy.append(meta, title, el('p', event.venue, 'event-venue')); appendRankingTag(copy,event);
  article.append(art, copy);
  return article;
}
function renderArchive() {
  const list = sortNewest(events.filter(e => e.kind !== 'weekly' && (archiveFilter === 'all' || e.category === archiveFilter)));
  $('event-count').textContent = `${list.length} EVENTS`;
  $('event-grid').replaceChildren(...list.map(eventCard));
  if (!list.length) $('event-grid').append(el('p', 'No events in this category yet.', 'load-state'));
}
function renderWeekly() {
  const list = sortNewest(events.filter(e => e.kind === 'weekly'));
  $('weekly-count').textContent = `${list.length} DATED BATTLE NIGHTS`;
  $('weekly-toggle').hidden = list.length <= 5;
  $('weekly-toggle').textContent = weeklyExpanded ? 'SHOW RECENT BATTLES ↑' : 'SHOW ALL BATTLES ↓';
  $('weekly-toggle').setAttribute('aria-expanded', String(weeklyExpanded));
  $('weekly-grid').replaceChildren(...(weeklyExpanded ? list : list.slice(0, 5)).map(eventCard));
}
function renderUpcoming() {
  const list = upcomingEvents(events, today).slice(0, 2);
  $('upcoming-grid').replaceChildren(...list.map(event => {
    const card = el('article', undefined, 'next-card');
    const art = el('button', undefined, 'next-poster'); art.setAttribute('aria-label', `View ${event.title} poster`);
    const image = el('img'); image.src = event.thumbnail; image.alt = `${event.title} poster`; image.loading = 'lazy';
    art.append(image); art.addEventListener('click', () => openEvent(event));
    const copy = el('div', undefined, 'next-copy');
    copy.append(el('span', event.dateLabel + (event.time ? ` / ${event.time}` : ''), 'next-meta'), el('h3', event.title), el('p', event.venue));
    appendRankingTag(copy,event);
    if (event.prizesUnlocked) copy.append(el('p', 'UNLOCKED · PRIZE UPGRADE + LUCKY DRAW', 'prize-unlocked'));
    mountEntry(copy,event);
    const details = el('button', 'VIEW EVENT DETAILS ↗', 'button outline');
    details.addEventListener('click', () => openEvent(event));
    copy.append(details);
    const preview = battlePreview(event);
    card.append(art);
    if (preview) {
      card.classList.add('with-battle-preview');
      card.append(battlePlayer(preview));
    }
    card.append(copy);
    return card;
  }));
  if (!list.length) $('upcoming-grid').append(el('p', 'The next event is on its way. Join the WhatsApp community for announcements.', 'no-upcoming'));
}
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  archiveFilter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); });
  renderArchive();
}));
$('weekly-toggle').addEventListener('click', () => { weeklyExpanded = !weeklyExpanded; renderWeekly(); });

async function getJSON(path) {
  const response = await fetch(path, {cache:'no-cache'});
  if (!response.ok) throw Error(`Could not load ${path}`);
  return response.json();
}
function handleHash() {
  if (location.hash === '#ranking') {
    location.replace('/rankings/#board');
    return;
  }
  if (!location.hash.startsWith('#event/')) { if (dialog.open) dialog.close(); return; }
  const id = location.hash.slice(7);
  const match = events.find(e => e.id === id);
  if (match) {
    if (!dialog.open) previousHash = ['upcoming','today'].includes(eventState(match,today).id) ? '#upcoming' : '#events';
    openEvent(match, false);
  } else if (events.length) {
    if (dialog.open) dialog.close();
    history.replaceState(null, '', location.pathname + location.search + '#upcoming');
    $('upcoming').scrollIntoView({block:'start'});
  }
}
function refreshSchedule() {
  if (!events.length) return;
  today=malaysiaDate();
  renderUpcoming();renderWeekly();renderArchive();
  if (dialog.open && location.hash.startsWith('#event/')) handleHash();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden && today!==malaysiaDate()) refreshSchedule()});
window.addEventListener('pageshow',e=>{if(e.persisted) refreshSchedule()});
document.addEventListener('click', e=>{
  const link=e.target.closest?.('a[href]');
  if(!link || link.origin!==location.origin)return;
  const service={'/member-test/booking.html':'gaming','/member-test/play-passes.html':'pass','/shop.html':'shop','/weekend-camp.html':'camp'}[link.pathname];
  if(service)trackFunnel(service,'service_click');
});
window.addEventListener('hashchange', handleHash);
window.addEventListener('popstate', handleHash);
// Handle old bookmarks even if the event feed is unavailable.
if (location.hash === '#ranking') handleHash();
getJSON('data/events.json?v=20261229-unlocked').then(data => {
  events = data.filter(e=>e.public!==false && (!e.status||e.status==='confirmed')); renderHomeRecaps(events, dialog); renderPublicHero(events, today, showMedia); startAnalytics('G-CYS5Q3VHJT', events.map(event => event.id)); renderFeaturedFilm(events, today, openEvent, dialog); renderUpcoming(); renderArchive(); renderWeekly(); handleHash();
}).catch(() => {
  for (const id of ['event-grid', 'weekly-grid', 'upcoming-grid']) $(id).replaceChildren(el('p', 'Events could not load. Please refresh or contact GG.', 'load-state'));
});
// The archive's event badges and the season rules share the public season file.
function renderSeasonRules(config) {
  const p = config.points;
  const scores = [p.champion, p.runnerUp, p.third, p.topCut, p.participation];
  document.querySelectorAll('[data-regular]').forEach((cell, i) => { cell.textContent = scores[i]; });
  document.querySelectorAll('[data-major]').forEach((cell, i) => { cell.textContent = scores[i] * 2; });
  $('rulebook-label').textContent = (config.shortName || config.name.toUpperCase()) + ' RULES';
  $('rulebook-description').textContent = 'Only announced GG season points events count. Check eligibility and multiplier before registering.';
}
getJSON('data/season.json?v=20261228-slots').then(config => {
  const { name, shortName, startDate, endDate, events: settings } = config;
  seasonInfo = { name, shortName, startDate, endDate, events: settings };
  renderSeasonRules(config);
  if (!events.length) return;
  renderUpcoming();
  renderArchive();
  renderWeekly();
  handleHash();
}).catch(error => {
  // Keep the static rules and event listings usable without the season feed.
  console.warn('Could not load season details.', error);
});
