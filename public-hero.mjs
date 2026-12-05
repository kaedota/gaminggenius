import {upcomingEvents} from './event-utils.js';
// Explicit campaign opt-in: weekly events remain in the upcoming list below.
export function heroEvent(events,today){return upcomingEvents(events,today).find(event=>event.homeHero===true)||null;}
// Owner-selected closing campaign; a newly approved major event takes precedence.
export function heroRecap(events,today){return events.find(event=>event.id==='elmina'&&event.public!==false&&(!event.status||event.status==='confirmed')&&event.startDate&&(event.endDate||event.startDate)<today)||null;}
export function renderPublicHero(events,today,showMedia){
 const host=document.querySelector('#home .hero-copy');if(!host)return;
 const event=heroEvent(events,today),pebs=events.find(e=>e.id==='g3-pebs-20261205'&&e.startDate>=today),recap=event?null:heroRecap(events,today);host.replaceChildren();
 if(pebs){
 const title=document.createElement('h1');title.className='visually-hidden';title.textContent='Gaming Genius × PeBS · 12 December 2026 · 2× Ranking Points';
 const image=document.createElement('img');image.src='assets/pebs-home-20261206.png';image.alt=title.textContent;image.width=1672;image.height=941;image.fetchPriority='high';
 const link=document.createElement('a');link.className='hero-poster-open';link.href=pebs.registrationUrl||'#event/'+encodeURIComponent(pebs.id);link.setAttribute('aria-label','Register for Gaming Genius × PeBS');link.append(image);host.append(title,link);
 }
 else if(recap){
  const title=document.createElement('h1');title.className='visually-hidden';title.textContent='GTA VI Play Pass — RM350 · 30 sessions of 2 hours';
  const image=document.createElement('img');image.src='assets/gta-play-pass-home-20261128.png';image.alt=title.textContent;image.width=1672;image.height=941;image.fetchPriority='high';image.decoding='async';
  const box=document.createElement('a');box.href='member-test/play-passes.html';box.className='hero-poster-open';box.setAttribute('aria-label','View GTA VI Play Pass details');box.append(image);host.append(title,box);
 }
 else if(!event){
  const title=document.createElement('h1');title.className='visually-hidden';title.textContent='Gaming Genius — Play, compete, belong.';
  const image=document.createElement('img');image.src='assets/gg-brand-hero-20261116-v4.webp';image.alt='Gaming Genius — Play, compete, belong.';image.width=1672;image.height=941;image.fetchPriority='high';image.decoding='async';
  const box=document.createElement('button');box.type='button';box.className='hero-poster-open';box.setAttribute('aria-label','View Gaming Genius poster');box.addEventListener('click',()=>showMedia(image.getAttribute('src'),title.textContent,'GAMING GENIUS','PLAY · COMPETE · BELONG'));box.append(image);host.append(title,box);
 }
 else{
  const title=document.createElement('h1');title.className='visually-hidden';title.textContent=event.title;
  const meta=document.createElement('p');meta.className='hero-event-meta';meta.textContent=[event.dateLabel||event.startDate,event.time,event.venue].filter(Boolean).join(' · ');
  const button=document.createElement('button');button.className='hero-poster-open';button.dataset.photo=event.poster;button.dataset.title=event.title;button.setAttribute('aria-label','View '+event.title+' poster');
  button.addEventListener('click',()=>showMedia(event.poster,event.title));
  const image=document.createElement('img');image.src=event.poster;image.alt=event.title;image.fetchPriority='high';image.decoding='async';button.append(image);host.append(title,meta,button);
 }
 const actions=document.createElement('div');actions.className='hero-actions';
 for(const [label,href,style] of [[pebs?'REGISTER NOW':event?'VIEW EVENT DETAILS':recap?'VIEW PLAY PASS':'UPCOMING EVENTS',pebs?(pebs.registrationUrl||'#event/'+encodeURIComponent(pebs.id)):event?'#event/'+encodeURIComponent(event.id):recap?'member-test/play-passes.html':'calendar.html','red'],['GG RANKINGS','#ranking','outline']]){const link=document.createElement('a');link.className='button '+style;link.href=href;link.textContent=label;actions.append(link);}
 host.append(actions);
}
