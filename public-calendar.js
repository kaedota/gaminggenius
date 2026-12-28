import { malaysiaDate, upcomingEvents } from './event-utils.js';

import {entryElement,appendEntrySummary} from './event-entry.mjs';
import {publicMeasurement,trackFunnel} from './attribution.mjs';
publicMeasurement('/calendar.html','Event calendar');
const list = document.getElementById('calendar-list');
const status = document.getElementById('calendar-status');

function makeElement(tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function link(label, href, style) {
  const anchor = makeElement('a', label, 'button ' + style);
  anchor.href = href;
  return anchor;
}


try {
  const response = await fetch('data/events.json?v=20261228-register', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Schedule unavailable');
  const events = await response.json();
  const today = malaysiaDate();
  // Existing public records predate the optional visibility and status fields.
  const publicEvents = events.filter(event => event.public !== false && (!event.status || event.status === 'confirmed'));
  const scheduled = upcomingEvents(publicEvents, today);
  for (const event of scheduled) {
    const card = makeElement('li', '', 'v2-card');
    const date = [event.dateLabel || event.startDate, event.time].filter(Boolean).join(' · ');
    const actions = makeElement('div', '', 'v2-actions');
    const entry=entryElement(event,(_id,kind)=>trackFunnel('tournament',kind==='register'?'registration_click':'registration_inquiry'),()=>location.reload());
    if(entry)actions.append(entry);
    actions.append(link('Event details →', './#event/' + encodeURIComponent(event.id), 'outline'));
    card.append(makeElement('p', date, 'eyebrow'), makeElement('h2', event.title), makeElement('p', event.venue || 'Venue to be announced'), actions);
    if (entry) appendEntrySummary(card,event,entry);
    list.append(card);
  }
  status.textContent = scheduled.length ? '' : 'No upcoming events are listed. Check back for new dates.';
} catch {
  status.textContent = 'The schedule could not be loaded. Try refreshing this page.';
}

