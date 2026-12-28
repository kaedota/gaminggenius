import { eventState, malaysiaDate } from './event-utils.js';

export function entryFor(event, day = malaysiaDate(), now = Date.now()) {
  if (!event || event.public === false || (event.status && event.status !== 'confirmed') ||
      !['today','upcoming'].includes(eventState(event, day).id)) return null;
  if (event.registrationStatus === 'closed' ||
      (event.registrationEndDate && day > event.registrationEndDate)) {
    return {kind:'closed',en:'Registration closed',zh:'报名已截止'};
  }
  if (event.registrationStatus === 'full') return {kind:'full',en:'Fully booked',zh:'名额已满'};
  if (event.battleStartsAt && now >= Date.parse(event.battleStartsAt) && day === event.startDate) {
    return {kind:'started',en:'Battle time · Check with GG at the venue',zh:'已到开赛时间，请向现场工作人员查询'};
  }
  if (event.registrationMode === 'onsite') return {kind:'onsite',en:'Register at the venue',zh:'到店现场报名'};
  if (event.registrationUrl) {
    try {
      const url = new URL(event.registrationUrl);
      if (url.protocol === 'https:' && !url.username && !url.password) {
        if (url.hostname === 'chat.whatsapp.com') {
          return {kind:'register',href:url.href,en:'WhatsApp group sign-up ↗',zh:'进入 WhatsApp 群报名 ↗'};
        }
        return {kind:'register',href:url.href,en:'Register now ↗',zh:'立即报名 ↗'};
      }
    } catch { /* A malformed form URL must not take down the schedule. */ }
  }
  const title = [event.title,event.dateLabel || event.startDate].join(' · ');
  const direct = event.registrationMode === 'whatsapp';
  const message = direct ? 'I would like to register for ' : 'How do I register for ';
  return { kind:direct ? 'register' : 'inquiry',
    href:'https://wa.me/60123515699?text=' + encodeURIComponent('Hi GG! ' + message + title +
      (direct ? '. Please confirm availability.' : '? Are places still available?') + ' (GG website)'),
    en:direct ? 'Register on WhatsApp ↗' : 'Ask about registration ↗',
    zh:direct ? 'WhatsApp 私聊报名 ↗' : 'WhatsApp 查询报名 ↗' };
}

// Recheck on activation, including when the browser restored an old event tab.
export function entryElement(event, onActivate, refresh) {
  const action = entryFor(event);
  if (!action) return null;
  const node = document.createElement(action.href ? 'a' : 'p');
  node.className = action.href ? 'button red gg-entry' : 'gg-entry-status';
  node.setAttribute('data-no-translate','');
  if (action.href) {
    node.href = action.href;
    node.rel = 'noopener noreferrer';
    if (new URL(node.href).origin !== location.origin) node.target = '_blank';
    node.addEventListener('click', e => {
      if (entryFor(event)?.href !== action.href) { e.preventDefault(); refresh(); return; }
      onActivate(event.id,action.kind);
    });
  }
  for (const lang of ['en','zh']) {
    const label=document.createElement('span');
    label.lang=lang;
    label.className='gg-full-'+lang;
    label.textContent=action[lang];
    node.append(label);
  }
  return node;
}

export function appendEntrySummary(parent,event,entry) {
  if(!entry.href || !event.entrySummary)return;
  const summary=document.createElement('p');
  summary.className='entry-summary';
  summary.setAttribute('data-no-translate','');
  for(const lang of ['en','zh']){
    const label=document.createElement('span');
    label.lang=lang;
    label.className='gg-full-'+lang;
    label.textContent=event.entrySummary[lang] || event.entrySummary.en;
    summary.append(label);
  }
  parent.append(summary);
}
