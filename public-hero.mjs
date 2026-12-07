import {upcomingEvents} from './event-utils.js';
import {initHomePromotions} from './home-promotions.mjs?v=20261207-v1';
export function heroEvent(events,today){return upcomingEvents(events,today).find(event=>event.homeHero===true)||null;}
export function heroRecap(events,today){return events.find(event=>event.id==='elmina'&&event.public!==false&&(!event.status||event.status==='confirmed')&&event.startDate&&(event.endDate||event.startDate)<today)||null;}
export function renderPublicHero(events,today){initHomePromotions(today);}
