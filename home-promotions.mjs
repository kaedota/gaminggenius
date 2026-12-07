// Homepage-only campaign selection. No booking, membership or Camp data is changed.
export function promotionSlides(today) {
 const slides=[];
 if(today<='2026-12-12')slides.push({id:'pebs',title:'GG × PeBS · 12 DEC 2026 · 2× RANKING POINTS',image:'assets/pebs-home-20261206.png',href:'#event/g3-pebs-20261205',zh:'查看赛事及报名',en:'VIEW EVENT & REGISTER'});
 slides.push({id:'gta',title:'GTA VI PLAY PASS · RM350 · 30 × 2 HOURS',image:'assets/gta-play-pass-home-20261128.png',href:'member-test/play-passes.html',zh:'查看 GTA 配套',en:'VIEW PLAY PASS'});
 slides.push({id:'camp',title:'WEEKEND CAMP · FIRST SESSION COMING SOON',image:'assets/weekend-camp-banner-frames-20261206.jpg',href:'weekend-camp.html',zh:'了解周末营 · 即将开放',en:'EXPLORE CAMP · COMING SOON'});
 return slides;
}
const malaysiaToday=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const make=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;};
export function initHomePromotions(today=malaysiaToday()) {
 const host=document.querySelector('#home .hero-copy');if(!host||host.dataset.carouselReady)return;
 host.dataset.carouselReady='true';host.setAttribute('data-no-translate','');
 const slides=promotionSlides(today),reduced=matchMedia('(prefers-reduced-motion: reduce)');
 let current=0,timer,hover=false,focused=false,manualPause=false,start=null,dragged=false;
 const region=make('section','promo-carousel');region.setAttribute('aria-roledescription','carousel');region.setAttribute('aria-label','最新活动 / Latest promotions');
 const stage=make('div','promo-stage');stage.style.touchAction='pan-y';
 const heading=make('h1','visually-hidden','Gaming Genius · 最新活动 / Latest promotions');
 const panels=slides.map((s,i)=>{const a=make('a','promo-slide');a.href=s.href;a.dataset.promotion=s.id;a.setAttribute('aria-label',s.title);const img=make('img');img.src=s.image;img.alt=s.title;img.width=1920;img.height=1080;img.decoding='async';if(i===0)img.fetchPriority='high';a.append(img);stage.append(a);return a;});
 const controls=make('div','promo-controls'),prev=make('button','promo-arrow','‹'),next=make('button','promo-arrow','›'),dots=make('div','promo-dots'),pause=make('button','promo-pause');
 prev.type=next.type=pause.type='button';prev.setAttribute('aria-label','上一张 / Previous promotion');next.setAttribute('aria-label','下一张 / Next promotion');
 const dotButtons=slides.map((s,i)=>{const b=make('button','promo-dot');b.type='button';b.setAttribute('aria-label',s.title);b.addEventListener('click',()=>show(i));dots.append(b);return b;});
 const actions=make('div','hero-actions'),cta=make('a','button red'),ranking=make('a','button outline');ranking.href='#ranking';actions.append(cta,ranking);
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
