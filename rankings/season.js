'use strict';
const snapshot=window.GGState;
const who=i=>esc(players[i][0]),person=(i,txt=who(i))=>'<button class="inlineName" data-id="'+i+'">'+txt+'</button>';
const snapDate=gg.date(gg.asOf)+' '+gg.asOf.slice(0,4);
// GG confirmed the 12 Nov event was recorded on the 13th under a separate ledger key.
const novemberG3='g3-battle-night-20261113-recorded';
const eventDate=v=>v.key===novemberG3?'2026-11-12':v.date;
const face=i=>{
  const n=players[i][1],key=[52,32].indexOf(n);
  return '<span aria-hidden="true" class="face '+(key>=0?'sprite face'+key:'')+'">'+(key>=0?'':esc(Array.from(players[i][0]).slice(0,2).join('').toUpperCase()))+'</span>';
};
const linkTools=(i)=>['compare','evolution','simulator'].map(k=>'<button class="textbtn" data-ar="'+k+'" data-i="'+i+'">'+k+'</button>').join('');
function recordedAward(v,code) {
 const award=snapshot.ledger[v.key]?.awards?.[code];
 if(!award)return '';
 if(award.slots)return '<small class="award-parts">Slots / 各名额 '+award.slots.join(' + ')+' = '+v.points+'</small>';
 const parts=award.parts;
 if(!parts)return '<small>Confirmed event total · 已核定总分</small>';
 return '<small class="award-parts">Best place / 最佳名次 '+parts.best+' + Other entries / 其余名额 '+parts.remaining+' = '+v.points+'</small>';
}
function scoreLedger(i,log) {
 const code=gg.playerId(i), adjustment=snapshot.adjustments?.get(code)||0;
 const sum=log.reduce((total,r)=>total+r.points,0);
 const complete=snapshot.mode==='official' && sum+adjustment===players[i][3];
 const total=complete?'<p class="points-sum">Events / 赛事 '+sum+(adjustment?' + Corrections / 更正 '+adjustment:'')+' = '+players[i][3]+' pts</p>':'<p class="note">Partial history · 明细待核实</p>';
 const rows=log.slice().reverse().map(v=>'<div class="fact"><div>'+esc(v.name)+'<small>'+gg.date(eventDate(v))+' · ×'+v.multiplier+(v.place?' · #'+v.place:v.cut?' · Top Cut':'')+'</small>'+recordedAward(v,code)+'</div><b>+'+v.points+'</b></div>').join('');
 return '<details class="points-ledger"><summary>Points / 积分明细 · '+log.length+'</summary>'+total+rows+'<p class="note">Multipliers included. Other entries show the remaining total. · 已含倍率，其他名额只显示合计。</p><a href="mailto:gaminggeniusmy@gmail.com?subject=GG%20S01%20'+encodeURIComponent(code)+'">Request a correction / 申请更正</a></details>';
}
function profile(i){
 if(!players[i])return;
 const [name,n,e,p,,,rank]=players[i],st=gg.stats(i),gap=p-gg.cutoff,log=gg.ledger(i),badges=gg.badges(i),earned=badges.filter(a=>a[2]);
 const rivals=st.battles;
 const results=scoreLedger(i,log);
 const badgesView=badges.slice().sort((a,b)=>Number(b[2])-Number(a[2])).map(([label,desc,got])=>'<div class="badge '+(got?'earned':'')+'"><span>'+ (got?'✓':'◇')+'</span><div><strong>'+label+'</strong><small>'+desc+'</small></div></div>').join('');
 const latest=rivals.last;
 const duels=latest?'<p>Last meeting · '+gg.date(latest.date)+' vs '+person(latest.opp)+' · '+(latest.winner==null?'Draw':latest.winner===id(n)?'Win':'Loss')+'</p>'+stat('Most played',person(rivals.frequent.i)+' · '+rivals.frequent.count)+stat('Most losses to',rivals.nemesis?person(rivals.nemesis.i)+' · '+rivals.nemesis.losses:'—')+stat('Best win streak',rivals.longest):'<p>No verified match results for this player yet. Tournament points alone cannot establish a head-to-head record.</p>';
 openPanel('Player ID / '+id(n),'<div class="profileCols"><div id="cardMount"></div><div class="playerStats"><div class="eyebrow">'+esc(gg.title(i))+' &nbsp; / &nbsp; '+snapDate+'</div><h2>'+esc(name)+'</h2><div class="four"><span><b>#'+rank+'</b>Rank</span><span><b>'+p+'</b>Points</span><span><b>'+e+'</b>Events</span><span><b>'+st.avg+'</b>Pts / event</span></div><p>'+(gap===0?(tied?'Level on points at the Top 8 cutline. Final place subject to review.':'At the current Top 8 cutline.'):Math.abs(gap)+' points '+(gap>0?'above':'below')+' the Top 8 cutline.')+'</p><div class="actions">'+linkTools(i)+'<button id="copyPlayer" class="textbtn">Copy link</button></div><div class="profilefacts">'+stat('Best checkpoint rank','#'+st.best)+stat('Best event score',st.single||'—')+stat('Verified titles',st.wins??'—')+'</div>'+results+'<details><summary>Achievements · '+earned.length+' earned</summary><div class="badges">'+badgesView+'</div><p class="note">A hollow diamond means unconfirmed or not yet earned. Only recorded results count.</p></details><details><summary>Rivals &amp; match history</summary>'+duels+'</details></div></div>');
 modal.classList.add('profile');
 GGCard.mount($('#cardMount'),i);
 const copy=$('#copyPlayer');
 copy.onclick=async()=>{
   const link=new URL(location.href);link.hash='player-'+id(n);
   try{await navigator.clipboard.writeText(link.href);copy.textContent='Copied'}
   catch{const t=document.createElement('input');t.readOnly=true;t.value=link.href;t.setAttribute('aria-label','Player link');copy.replaceWith(t);t.select()}
 };
}
function directory(){
 openPanel('Player ID cards','<h2>Find your card</h2><label class="field"><input type="search" id="playerLookup" aria-label="Find your ID card" placeholder="Name or GG ID" autocomplete="off"></label><div id="found"></div>');
 modal.classList.add('directory');
 const box=$('#playerLookup'),found=$('#found');
 // Fetch small portraits for visible rows only. Reopen the directory for a fresh set.
 const portraits=new Map();
 let pending;
 async function showFaces(){
   if(!found.isConnected||!modal.open||!GGCard.thumbnails)return;
   const bounds=found.getBoundingClientRect();
   const faces=[];
   for(const el of found.querySelectorAll('button[data-id]')){
     const r=el.getBoundingClientRect();
     if(r.bottom<bounds.top)continue;
     if(r.top>bounds.bottom)break;
     faces.push([id(players[Number(el.dataset.id)][1]),el.querySelector('.face')]);
   }
   const missing=faces.map(([key])=>key).filter(key=>!portraits.has(key));
   if(missing.length){
     try{
       const images=await GGCard.thumbnails(missing);
       for(const key of missing)portraits.set(key,images[key]||null);
     }catch{return}
   }
   for(const [key,face] of faces){
     if(!face?.isConnected||!portraits.get(key)||face.querySelector('img'))continue;
     const img=new Image();img.alt='';img.onload=()=>{
       if(face.isConnected){face.className='face';face.replaceChildren(img)}
     };img.src=portraits.get(key);
   }
 }
 function queueFaces(){clearTimeout(pending);pending=setTimeout(showFaces,100)}
 found.addEventListener('scroll',queueFaces,{passive:true});
 function lookup(){
  const q=box.value.trim().toLowerCase(),k=q.replace(/^gg[ -]?/,'gg-');
  $('#found').innerHTML=players.map(([name,n,e,p,g,w,r],i)=>!q||name.toLowerCase().includes(q)||id(n).toLowerCase().includes(k)?'<button data-id="'+i+'">'+face(i)+'<span>'+who(i)+'<small>'+id(n)+'</small></span><b>#'+r+'</b></button>':'').join('')||'<p class="no">No matching player.</p>';
  $('#found').scrollTop=0;
  queueFaces();
 }
 box.oninput=lookup;
 box.onkeydown=e=>{
  if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return;
  // Opening a profile moves focus to Close. Consume this key before that
  // button can receive the same activation.
  e.preventDefault();
  $('#found button')?.click();
 };
 lookup();box.focus();
}
const versionName=gg.versions.at(-2)?.label;
$('.band span').textContent=snapDate+' · '+(snapshot.mode==='official'?'GG standings':snapshot.fallback?'Offline snapshot':'Snapshot');
$('#board .labels').title='Rank movement since '+versionName;
$('.rules').insertAdjacentHTML('afterend','<p class="info">Move since '+esc(versionName)+'. Select a player to open their ID card and event history.</p>');
const trophy='<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M10 5h20v8q0 10-10 14-10-4-10-14zM10 9H4q0 10 9 11M30 9h6q0 10-9 11M20 27v6M13 35h14"/></svg>';
$('#podium').innerHTML=players.slice(0,3).map(([name,n,e,p,g,w,r],i)=>'<button class="spotcard place'+i+'" data-id="'+i+'"><div class="metal">'+trophy+'<span>0'+r+'</span></div><div><small>'+['Season leader','Second place','Third place'][i]+'</small><strong>'+who(i)+'</strong></div><div class="sum">'+p+' <small>PTS</small></div></button>').join('');
const gains=players.map((row,i)=>[i,row[3]-(gg.history(i).at(-2)?.points??0)]).sort((a,b)=>b[1]-a[1]);
const [burst,delta]=gains[0];
const features=[
 ['Leader',0,players[0][3],'Ahead of '+who(1)+' by '+(players[0][3]-players[1][3])+' points.'],
 ['Chasing',3,players[2][3]-players[3][3],'Gap to '+who(2)+' in third.'],
 ['Breakout',burst,(delta>0?'+':'')+delta,'Points gained since '+esc(versionName)+'.']
];
$('#features').innerHTML=features.map(([tag,i,pts,copy])=>'<button class="story" data-id="'+i+'"><span>'+tag+'</span><div><h3>'+who(i)+'</h3><p>'+copy+'</p></div><b>'+pts+' <small>PTS</small></b></button>').join('');
$('#mag').onclick=()=>{
 const issues=gg.versions.map((v,k)=>{
  const table=Object.entries(v.values).filter(([code])=>gg.index.has(code)).sort((a,b)=>a[1][1]-b[1][1]);
  const top=table.filter(([key,val])=>val[1]===1);
  const last=gg.versions[k-1];
  const scores=table.map(([key,[p]])=>[gg.index.get(key),p-(last?.values[key]?.[0]||0)]).sort((a,b)=>b[1]-a[1]);
  const high=scores.filter(a=>a[1]===scores[0]?.[1]);
  return '<details '+(k===gg.versions.length-1?'open':'')+'><summary>'+esc(v.label)+' · '+Object.keys(v.values).length+' players</summary><p>'+(top.length?'Leading on '+top[0][1][0]+' pts · '+top.map(([n])=>person(gg.index.get(n))).join(', '):'Leader unavailable after roster changes.')+'</p>'+(high.length&&high[0][1]>0?'<p>Largest points gain · '+high.map(([i])=>person(i)).join(', ')+' (+'+high[0][1]+')</p>':'')+'</details>';
 }).reverse().join('');
 openPanel('Weekly archive','<h2>Season 01</h2><a class="issue" style="margin-bottom:10px" href="ep04/"><img src="ep04/page-1.jpg" style="aspect-ratio:2.77;object-fit:cover;object-position:top" alt=""><span>GG Comics · EP. 04<br>One More Launch</span></a><a class="issue" style="margin-bottom:10px" href="ep03/"><img src="ep03/page-1.jpg" style="aspect-ratio:2.77;object-fit:cover;object-position:50% 32%" alt=""><span>GG Comics · EP. 03<br>Orange Cat’s Revenge!</span></a><a class="issue ep02" href="ep02/"><img src="ep02/page-3.webp" alt=""><span>GG Comics · EP. 02<br>No More Sharing!</span></a><button class="issue" data-comic><img src="duel.png" alt=""><span>GG Comics · EP. 01<br>Is 8th place safe?</span></button><p class="note">Snapshots follow the publication order. A name correction or merged record can affect gains. G3 has no confirmed event date.</p>'+issues)
};
const tied=players[7][3]===players[8][3];
const settled=snapshot.status==='completed';
function showScoreGuide(){
 const panel=$('#score-guide'),review=snapshot.review;
 if(!review){
  panel.querySelector('summary').textContent='Offline snapshot · 非实时榜单';
  panel.querySelector('div').textContent='Reload for official event totals and settlement status. 请重新载入以核对正式积分和结算状态。';
  panel.hidden=false;return;
 }
 const p=snapshot.points;
 const phase=settled?'Final · 已结算':review.ended?'Under review · 结算复核中':'Provisional · 暂定';
 const pending=review.pending.length+review.pendingCorrections;
 panel.querySelector('summary').textContent=phase+'  /  Points & rules · 积分规则';
 panel.querySelector('div').innerHTML=
  '<p>'+esc(snapshot.startDate)+' – '+esc(snapshot.endDate)+' MYT · '+review.recorded+' recorded / 已计赛事'+
   (pending?' · '+pending+' pending / 待核实':'')+'</p>'+
  '<p>Top 8 · '+gg.cutoff+' pts · '+(settled?'Final standings / 最终排名':tied?'Tie requires review / 同分待复核':'Gap to ninth / 领先第九名 '+(gg.cutoff-players[8][3])+' pts')+'</p>'+
  '<p>1st / 2nd / 3rd / other Top Cut / participation<br>冠军 / 亚军 / 季军 / 其余晋级 / 其他参赛<br><strong>×1　'+[p.champion,p.runnerUp,p.third,p.topCut,p.participation].join(' / ')+'<br>×2　'+[p.champion,p.runnerUp,p.third,p.topCut,p.participation].map(n=>n*2).join(' / ')+'</strong></p>'+
  '<p>For approved multi-entry events, count the highest award per attended slot and add the slots once. A Top Cut and a separate participation at ×1 earn '+p.topCut+' + '+p.participation+' = '+(p.topCut+p.participation)+'.</p>'+
  '<p lang="zh-Hans">允许多名额累计的比赛，每个实到名额只取最高档，再按选手合计一次。普通赛一个名额晋级，另一个仅参赛，共 '+p.topCut+' + '+p.participation+' = '+(p.topCut+p.participation)+' 分。点击选手查看积分明细。</p>'+
  '<a href="/index.html#rules">Season rules / 完整规则</a> · <a href="mailto:gaminggeniusmy@gmail.com?subject=GG%20S01%20points">Corrections / 更正（请附 GG ID 及场次）</a>';
 panel.hidden=false;
}
showScoreGuide();
$('#finish').innerHTML='<div class="track">'+players.slice(5,12).map(([name,n,e,p,g,w,r],k)=>{
 const gap=p-gg.cutoff;
 return '<button class="runner '+(gap===0?'edge':'')+'" data-id="'+(k+5)+'"><small>#'+r+'</small><strong>'+esc(name)+'</strong><b>'+p+' pts</b><span class="'+(gap>0?'above':gap<0?'below':'')+'">'+(gap>0?'+':'')+(gap===0?(tied?'Tied':'Cutline'):gap)+'</span></button>';
}).join('')+'</div><div class="foot flex"><span>Gap to eighth · '+gg.cutoff+' pts. '+(settled?'Final standings.':tied?'Tied positions need review before awards.':'Standings are provisional until GG completes its review.')+'</span><button class="textbtn" data-rules>Tie rules</button></div>';
function record(label,score,fmt){
 let max=0,best=[];
 players.forEach((p,i)=>{let v=score(i);if(v>max){max=v;best=[i]}else if(v&&v===max)best.push(i)});
 const names=best.slice(0,2).map(who).join(' · ')+(best.length>2?' +'+(best.length-2):'');
 const b=document.createElement('button');b.className='record';b.innerHTML='<span>'+label+'</span><b>'+(max?max+' '+fmt:'—')+'</b><small>'+(names||'Awaiting verified results')+'</small>';b.disabled=!best.length;
 b.onclick=()=>best.length===1?profile(best[0]):openPanel(label,'<h2>'+max+' '+fmt+'</h2>'+best.map(i=>stat(person(i),gg.playerId(i))).join(''));
 $('#milestones').append(b);
}
record('Highest total',i=>players[i][3],'pts');record('Most active',i=>players[i][2],'events');record('Top Cut entries',i=>gg.stats(i).cuts,'cuts');record('Biggest climb',i=>gg.stats(i).climb,'places');
record('Longest reign',i=>gg.stats(i).lead,'updates');record('Best event score',i=>gg.stats(i).single,'pts');record('Most titles',i=>gg.titles(i)||0,'wins');record('Match win streak',i=>gg.stats(i).battles.longest,'wins');
$('#milestones').insertAdjacentHTML('afterend','<p class="info">Based on recorded entries and '+gg.versions.length+' published checkpoints. Top Cut flags and placements are incomplete for some events. A dash means no verified result.</p>');
// Fetch the same catalog as Events without delaying the standings or podiums.
async function hallCatalog(){
 if(!location.pathname.startsWith('/rankings/')||!/^https?:$/.test(location.protocol))return new Map();
 try{
  const response=await fetch('../data/events.json',{cache:'no-cache',signal:AbortSignal.timeout(5500)});
  if(response.ok){
   const events=await response.json();
   return new Map(events.filter(e=>e?.category==='beyblade').map(e=>[e.id,e]));
  }
 }catch{ /* Keep the result cards usable if event artwork is offline. */ }
 return new Map();
}
function hallArtwork(c,events){
 const event=events.get(c.key===novemberG3?'weekly-1112':c.key);
 const day=eventDate(c);
 if(!event?.startDate||!day||day<event.startDate||day>(event.endDate||event.startDate))return null;
 // The primary artwork for the postponed 3 Dec battle still advertises 1 Dec.
 const upgrade=c.key==='weekly-1201'&&Array.isArray(event.photos)&&event.photos.find(p=>p?.src==='assets/posters/weekly-20261201-prize-upgrade.jpg');
 const path=src=>typeof src==='string'&&/^assets\/posters\/(?:[\w-]+\/)*[\w.-]+\.(?:jpe?g|png|webp|avif)$/i.test(src)?'../'+src:null;
 const poster=path(upgrade?.src||event.poster);
 if(!poster)return null;
 return {poster,thumb:path(upgrade?.src||event.thumbnail)||poster,time:event.time||'',rescheduled:!!upgrade};
}
const posters=hallCatalog();
function champCard(c){
 const i=gg.index.get(c.id),v=snapshot.ledger[c.key];
 const card=document.createElement('button');card.className='winner';
 const date=gg.date(eventDate(c));
 card.innerHTML='<div class="hall-art" aria-hidden="true">'+trophy+'</div><div><small>'+date+' &nbsp; '+(v?'×'+v.multiplier:'')+'</small><h3>'+esc(players[i]?.[0]||c.id)+'</h3><span>'+esc(c.event)+'</span></div>';
 const art=posters.then(events=>hallArtwork(c,events));
 art.then(info=>{
  if(!info)return;
  const frame=card.querySelector('.hall-art'),img=new Image();
  img.alt='';img.loading='lazy';img.decoding='async';
  img.onerror=()=>{
   if(info.thumb!==info.poster&&img.getAttribute('src')===info.thumb)img.src=info.poster;
   else frame.innerHTML=trophy;
  };
  img.src=info.thumb;
  frame.replaceChildren(img);
 });
 card.onclick=()=>{
  const places=Object.entries(v?.entries||{}).filter(([n,x])=>x[1]&&x[1]<=3).sort((a,b)=>a[1][1]-b[1][1]);
  const podium=places.length?places.map(([key,[p,r]])=>stat('#'+r+' &nbsp; '+(gg.index.has(key)?person(gg.index.get(key)):esc(key)),'+'+p+' pts')).join(''):person(i);
  openPanel('Event results · '+date,'<div class="hall-result"><div><h2>'+esc(c.event)+'</h2>'+podium+'<p class="note">Only confirmed podium placements are shown. Select a player for their points breakdown. 点击选手查看积分明细。</p></div></div>');
  const result=$('.hall-result');
  art.then(info=>{
   if(!info||!result.isConnected)return;
   const link=document.createElement('a'),img=new Image();
   link.href=info.poster;link.target='_blank';link.rel='noopener';
   img.alt=c.event+' poster';img.onerror=()=>link.remove();img.src=info.poster;
   link.append(img,'Open full poster ↗');
   result.append(link);
   const when=document.createElement('p');when.className='eyebrow';
   when.textContent=date+' '+eventDate(c).slice(0,4)+(info.time?' · '+info.time+' MYT':'')+(info.rescheduled?' · Moved from 1 Dec':'');
   result.querySelector('h2').after(when);
  });
 };
 return card;
}
$('#champions').innerHTML='<div class="seasonCap">'+trophy+'<div><small>Season 01 Champion</small><h3>'+(snapshot.status==='completed'?who(0):'Title still open')+'</h3></div><span>30 Oct – 31 Dec 2026</span></div><div id="hallgrid"></div>';
for(const w of gg.winners)$('#hallgrid').append(champCard(w));
const samples=$('#samples');
async function fillSample(b,i){
 const seq=b.dataset.rev=String(Number(b.dataset.rev||0)+1);
 try{
   const canvas=await (GGCard.renderPublic||GGCard.render)(i);
   if(b.dataset.rev===seq)b.replaceChildren(canvas);
 }catch{if(b.dataset.rev===seq)b.textContent=players[i][0]}
}
document.addEventListener('gg-photo-changed',e=>{
 for(const b of samples.querySelectorAll('button[data-id]')){
   const i=Number(b.dataset.id);
   if(id(players[i][1])===e.detail?.playerId){b.replaceChildren();void fillSample(b,i)}
 }
});
const sampleCards=()=>[52,3,32].forEach(n=>{
 const i=byCode(n);if(i==null)return;
 const b=document.createElement('button');b.dataset.id=i;b.setAttribute('aria-label','Open '+players[i][0]+' card');samples.append(b);
 void fillSample(b,i);
});
if(window.IntersectionObserver){let io=new IntersectionObserver(es=>{if(es.some(e=>e.isIntersecting)){io.disconnect();sampleCards()}},{rootMargin:'400px'});io.observe(samples)}else sampleCards();
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-directory],[data-ar]');if(!b)return;
 if(b.hasAttribute('data-directory'))directory();
 if(b.dataset.ar){modal.close();window.GGArena.show(b.dataset.ar,b.dataset.i==null?undefined:Number(b.dataset.i))}
});
// Use the public event catalogue instead of keeping a second, dated list.
posters.then(events=>{
 if(!snapshot.review || snapshot.review.ended)return;
 const next=Array.from(events.values()).filter(e=>e.public!==false && (!e.status||e.status==='confirmed')
   && e.startDate && (e.endDate||e.startDate)>=snapshot.date && snapshot.review.pending.includes(e.id))
   .sort((a,b)=>a.startDate.localeCompare(b.startDate))[0];
 if(!next)return;
 const link=document.createElement('a');
 link.href='/index.html#event/'+encodeURIComponent(next.id);
 link.className='next-points-event';
 link.textContent='Next / 近期赛事 · '+gg.date(next.startDate)+' · '+next.title+' ↗';
 $('#score-guide').after(link);
});
for(const p of window.GGPartners||[]){
 if(!p.name||!/^https:\/\//i.test(p.url))continue;
 const a=document.createElement('a');a.textContent=p.name;a.href=p.url;a.rel='noopener sponsored';$('#brands').append(a);$('#partners').hidden=false;
}

function followPlayerLink(){
 let code=location.hash.match(/^#player-(GG-\d+)$/i)?.[1].toUpperCase();
 if(code==='GG-0144')code='GG-0365';
 if(code==='GG-0146')code='GG-0364';
 if(code && gg.index.has(code))profile(gg.index.get(code));
 else if(modal.open)modal.close();
}
window.addEventListener('hashchange',followPlayerLink);
followPlayerLink();
// The initial fragment jump precedes the dynamically loaded ranking sections.
if(location.hash==='#hall'||location.hash==='#comic')$(location.hash).scrollIntoView({behavior:'instant'});
