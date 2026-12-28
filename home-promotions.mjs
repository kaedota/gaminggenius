import { malaysiaDate } from './event-utils.js';

export function promotionSlides(today = malaysiaDate()) {
  if (today > '2026-12-26') return [];
  const open = today <= '2026-12-25';
  return [{
    id: 'year-end-mega-battle-20261226',
    title: 'GG YEAR-END MEGA BATTLE · DOUBLE RANKING POINTS',
    image: 'assets/posters/mega-20261226/arena.webp',
    href: 'year-end-mega-battle.html',
    width: 1672, height: 941,
    en: open ? 'EVENT & REGISTRATION ↗' : 'EVENT DETAILS ↗',
    zh: open ? '赛事详情及报名 ↗' : '查看赛事详情 ↗'
  }];
}

// Keep the normal homepage as the static fallback. Only request artwork on the celebration day.
const birthdayEnd = Date.parse('2026-12-28T00:00:00+08:00');
function showBirthday(host, fallback) {
  const hero = host.closest('#home');
  const side = hero.querySelector('.hero-media');
  const title = make('h1', 'visually-hidden', 'Happy Birthday, Mea!');
  const picture = make('picture', 'mea-feature');
  const phone = make('source');
  phone.media = '(max-width: 640px)';
  phone.width = 1280;
  phone.height = 1074;
  const image = make('img', 'mega-key-art');
  image.width = 1280;
  image.height = 988;
  image.fetchPriority = 'high';
  picture.append(phone, image);
  let language;
  function localize() {
    const lang = document.documentElement.lang.startsWith('zh') ? 'zh' : 'en';
    if (language === lang) return;
    language = lang;
    const path = 'assets/home/20261227/' + lang;
    phone.srcset = path + '-mobile.jpg';
    image.alt = lang === 'zh'
      ? 'Happy Birthday, Mea! · 2026 年 12 月 27 日 · 星期日 · Gaming Genius · 给小小赛车手 Mea · 愿每个弯道都藏着惊喜，每次冲线都有好朋友陪你！'
      : 'Happy Birthday, Mea! · Sunday, 27 December 2026 · Gaming Genius · To our little racer, Mea · May you find joy at every turn and friends at every finish line!';
    image.src = path + '.jpg';
  }
  localize();
  const observer = new MutationObserver(localize);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  const actions = fallback.querySelector('.hero-actions').cloneNode(true);
  actions.querySelector('.red').classList.replace('red', 'mega-action');
  const bar = make('div', 'mega-bar');
  bar.append(actions);
  const sideBar = bar.cloneNode(true);
  hero.classList.add('birthday-active');
  host.replaceChildren(title, picture, bar);
  side.append(sideBar);
  return () => {
    observer.disconnect();
    sideBar.remove();
    hero.classList.remove('birthday-active');
  };
}

function initFeature(host, today) {
  const fallback = host.querySelector('template')?.content || host.querySelector('.hero-placeholder');
  let expiry, clearBirthday;
  function refresh(day) {
    clearTimeout(expiry);
    const remainingBirthday = birthdayEnd - Date.now();
    if (day === '2026-12-27' && remainingBirthday > 0 && fallback?.querySelector('.hero-actions .red')) {
      if (!clearBirthday) clearBirthday = showBirthday(host, fallback);
      expiry = setTimeout(resume, Math.min(remainingBirthday, 86400000));
      return;
    }
    if (clearBirthday) {
      clearBirthday();
      clearBirthday = null;
    }
    const [slide] = promotionSlides(day);
    if (!slide) {
      if (!fallback) showLegacyHero(host);
      else if (fallback.parentNode !== host) host.replaceChildren(fallback.cloneNode(true));
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
      return;
    }
    if (host.querySelector('[data-promotion]')?.dataset.promotion === slide.id) {
      host.querySelector('[data-register-en]').textContent = slide.en;
      host.querySelector('[data-register-zh]').textContent = slide.zh;
    } else showLegacyHero(host, slide);
    const deadline = day < '2026-12-26' ? '2026-12-26' : '2026-12-27';
    const remaining = Date.parse(deadline + 'T00:00:00+08:00') - Date.now();
    if (remaining > 0) expiry = setTimeout(resume, Math.min(remaining, 86400000));
  }
  function resume() { refresh(malaysiaDate()); }
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pageshow', resume);
  refresh(today);
}

// Cached index pages can still have the old static event poster and registration URL.
function showLegacyHero(host, slide) {
  const zh = document.documentElement.lang.startsWith('zh');
  const title = make('h1', slide ? 'visually-hidden' : '', slide?.title || 'GAMING GENIUS');
  const actions = make('div','hero-actions');
  const cta = make('a','button red', slide ? (zh ? slide.zh : slide.en) : (zh ? '查看赛事' : 'EXPLORE EVENTS'));
  cta.href = slide?.href || '#upcoming';
  const ranking = make('a','button outline', zh ? 'GG 排名' : 'GG RANKINGS');
  ranking.href = '/rankings/';
  actions.append(cta,ranking);
  host.replaceChildren(title,actions);
  if (slide) {
    const banner = make('a','hero-poster-open'), image = make('img');
    banner.href = slide.href;
    image.src = slide.image;
    image.alt = slide.title;
    banner.append(image);
    actions.before(banner);
  }
}

const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
export function initHomePromotions(today=malaysiaDate()) {
 const host=document.querySelector('#home .hero-copy');if(!host||host.dataset.heroReady)return;
 host.dataset.heroReady=host.dataset.carouselReady='true';host.setAttribute('data-no-translate','');
 const slides=promotionSlides(today);
 if(slides.length<=1){initFeature(host,today);return;}
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let current=0,timer,hover=false,focused=false,manualPause=false,start=null,dragged=false;
 const region=make('section','promo-carousel');region.setAttribute('aria-roledescription','carousel');region.setAttribute('aria-label','最新活动 / Latest promotions');
 const stage=make('div','promo-stage');stage.style.touchAction='pan-y';
 const heading=make('h1','visually-hidden','Gaming Genius · 最新活动 / Latest promotions');
 const panels=slides.map((s,i)=>{const a=make('a','promo-slide');a.href=s.href;a.dataset.promotion=s.id;a.setAttribute('aria-label',s.title);const img=make('img');img.src=s.image;img.alt=s.title;img.width=s.width||1920;img.height=s.height||1080;img.decoding='async';if(i===0)img.fetchPriority='high';a.append(img);stage.append(a);return a;});
 const controls=make('div','promo-controls'),prev=make('button','promo-arrow','‹'),next=make('button','promo-arrow','›'),dots=make('div','promo-dots'),pause=make('button','promo-pause');
 prev.type=next.type=pause.type='button';prev.setAttribute('aria-label','上一张 / Previous promotion');next.setAttribute('aria-label','下一张 / Next promotion');
 const dotButtons=slides.map((s,i)=>{const b=make('button','promo-dot');b.type='button';b.setAttribute('aria-label',s.title);b.addEventListener('click',()=>show(i));dots.append(b);return b;});
 const actions=make('div','hero-actions'),cta=make('a','button red'),ranking=make('a','button outline');ranking.href='/rankings/';actions.append(cta,ranking);
 const caption=make('p','promo-caption');caption.setAttribute('aria-live','off');
 function schedule(){clearTimeout(timer);if(!manualPause&&!hover&&!focused&&!document.hidden&&!reduced.matches)timer=setTimeout(()=>show(current+1),5000);}
 function labels(){const zh=document.documentElement.lang.startsWith('zh');cta.textContent=zh?slides[current].zh:slides[current].en;ranking.textContent=zh?'GG 排名':'GG RANKINGS';pause.textContent=manualPause?'▶':'Ⅱ';pause.setAttribute('aria-label',manualPause?'自动播放 / Start slideshow':'暂停轮播 / Pause slideshow');pause.setAttribute('aria-pressed',String(manualPause));caption.textContent=`${current+1} / ${slides.length} · `+(zh?'左右滑动，探索更多':'Swipe to explore');}
 function show(index){current=(index+slides.length)%slides.length;panels.forEach((p,i)=>{p.hidden=i!==current;p.tabIndex=i===current?0:-1;dotButtons[i].setAttribute('aria-current',String(i===current));});cta.href=slides[current].href;region.dataset.activePromotion=slides[current].id;labels();schedule();}
 prev.addEventListener('click',()=>show(current-1));next.addEventListener('click',()=>show(current+1));pause.addEventListener('click',()=>{manualPause=!manualPause;labels();schedule();});
 stage.addEventListener('pointerdown',e=>{if(e.isPrimary&&e.button===0){start={x:e.clientX,y:e.clientY,id:e.pointerId};dragged=false;clearTimeout(timer);}});
 stage.addEventListener('pointermove',e=>{if(!start||e.pointerId!==start.id)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;if(Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy))dragged=true;});
 function finish(e){if(!start||e.pointerId!==start.id)return;const dx=e.clientX-start.x,dy=e.clientY-start.y;start=null;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)){dragged=true;show(current+(dx<0?1:-1));}else schedule();}
 window.addEventListener('pointerup',finish);stage.addEventListener('pointercancel',()=>{start=null;dragged=false;schedule();});
 stage.addEventListener('click',e=>{if(dragged){e.preventDefault();e.stopPropagation();dragged=false;}},true);stage.addEventListener('dragstart',e=>e.preventDefault());
 region.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();show(current+(e.key==='ArrowRight'?1:-1));}});
 region.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){hover=true;schedule();}});region.addEventListener('pointerleave',()=>{hover=false;schedule();});
 region.addEventListener('focusin',()=>{focused=true;schedule();});region.addEventListener('focusout',()=>queueMicrotask(()=>{focused=region.contains(document.activeElement);schedule();}));
 document.addEventListener('visibilitychange',schedule);reduced.addEventListener('change',schedule);window.addEventListener('gg-language-change',labels);
 controls.append(prev,dots,next,pause);region.append(heading,stage,controls,caption,actions);host.replaceChildren(region);show(0);
}
if(typeof document!=='undefined')initHomePromotions();
