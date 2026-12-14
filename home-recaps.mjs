import {malaysiaDate} from './event-utils.js';
export function selectHomeFilms(events,today=malaysiaDate()){
 for(const event of [...events].filter(event=>event.public!==false&&(!event.status||event.status==='confirmed')&&event.startDate&&(event.endDate||event.startDate)>=today&&Array.isArray(event.homepageFilms)).sort((a,b)=>a.startDate.localeCompare(b.startDate))){
  const films=event.homepageFilms.map(src=>event.videos?.find(film=>film.src===src)).filter(Boolean);if(films.length)return{event,films};
 }
 return null;
}
export function renderHomeRecaps(events,dialog){
 const host=document.getElementById('home-recaps'),selected=selectHomeFilms(events);if(!host)return;if(!selected){host.hidden=true;host.replaceChildren();return;}if(host.dataset.filmReady)return;host.dataset.filmReady='true';
 const{event,films}=selected;host.hidden=false;host.dataset.noTranslate='';
 const make=(tag,cls)=>{const node=document.createElement(tag);if(cls)node.className=cls;return node;},top=make('div','recap-heading'),eyebrow=make('p','eyebrow'),heading=make('h2'),counter=make('span','recap-counter'),frame=make('div','recap-stage'),video=make('video'),bar=make('div','recap-toolbar'),play=make('button','button outline'),sound=make('button','button outline'),details=make('a','button red'),note=make('p','recap-note');
 details.href='#event/'+encodeURIComponent(event.id);play.type=sound.type='button';note.setAttribute('role','status');video.controls=true;video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;video.preload='none';video.setAttribute('muted','');video.setAttribute('playsinline','');frame.append(video);top.append(eyebrow,heading,counter);bar.append(play,sound,details);host.replaceChildren(top,frame,bar,note);
 let index=0,visible=false,userPaused=false,automaticPause=0,failed=false,loadedIndex=-1;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)'),text=(en,zh)=>document.documentElement.lang.startsWith('zh')?zh:en,label=film=>document.documentElement.lang.startsWith('zh')?(film.titleZh||film.title):film.title,eligible=()=>visible&&!document.hidden&&!dialog?.open;
 function load(){if(loadedIndex===index)return;loadedIndex=index;video.src=films[index].src;video.load();}
 function pause(){if(!video.paused){automaticPause++;video.pause();}}
 function attempt(){load();video.play().catch(()=>{note.textContent=text('Press play to watch. Sound is optional.','点击播放观看，可自行开启声音。');});}
 function sync(){if(!eligible())pause();else if(!userPaused&&!reduced.matches&&!failed&&video.muted)attempt();}
 function translate(){eyebrow.textContent=text('GAMING GENIUS / NEXT BATTLE','GAMING GENIUS / 下一场对战');heading.textContent=label(films[index]);counter.textContent=films.length>1?(index+1)+' / '+films.length:'';counter.hidden=films.length<2;video.setAttribute('aria-label',label(films[index]));play.textContent=video.paused?text('Play video','播放视频'):text('Pause video','暂停视频');sound.textContent=video.muted?text('Sound on','开启声音'):text('Mute','静音');details.textContent=text('Event details & prizes ↗','赛事详情与奖品 ↗');note.textContent=failed?text('Video unavailable. Open event details for the video link.','视频暂时无法播放，请打开赛事详情查看视频链接。'):text('Muted preview · Sound is optional.','默认静音预览，可自行开启声音。');}
 function select(next){pause();index=(next+films.length)%films.length;loadedIndex=-1;video.removeAttribute('src');video.poster=films[index].poster;userPaused=false;failed=false;translate();sync();}
 if(films.length>1){const prev=make('button','button outline'),next=make('button','button outline');prev.type=next.type='button';prev.textContent='←';next.textContent='→';prev.setAttribute('aria-label','Previous video / 上一支视频');next.setAttribute('aria-label','Next video / 下一支视频');prev.onclick=()=>select(index-1);next.onclick=()=>select(index+1);bar.prepend(prev);bar.append(next);}
 play.onclick=()=>{if(video.paused){userPaused=false;if(eligible())attempt();}else{userPaused=true;video.pause();}};sound.onclick=()=>{video.muted=!video.muted;if(video.paused&&eligible()){userPaused=false;attempt();}};
 video.addEventListener('pause',()=>{if(automaticPause)automaticPause--;else if(eligible())userPaused=true;translate();});video.addEventListener('play',()=>{userPaused=false;if(!eligible())pause();translate();});video.addEventListener('volumechange',translate);video.addEventListener('error',()=>{failed=true;translate();});
 new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;sync();},{threshold:0.2}).observe(frame);if(dialog)new MutationObserver(sync).observe(dialog,{attributes:true,attributeFilter:['open']});document.addEventListener('visibilitychange',sync);window.addEventListener('pagehide',pause);window.addEventListener('gg-language-change',translate);window.addEventListener('storage',event=>{if(event.key==='gg-language')translate();});reduced.addEventListener('change',()=>{if(reduced.matches)pause();else sync();});select(0);
}
