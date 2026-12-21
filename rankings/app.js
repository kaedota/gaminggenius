const $=q=>document.querySelector(q),id=n=>'GG-'+String(n).padStart(4,'0'),find=$('#find'),modal=$('#modal'),rows=$('#rows'),menu=$('#menubtn');
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const gg=window.GGData, byCode=n=>gg.index.get(id(n));
document.querySelector('[data-range="342"]').dataset.range=players.length;
function move(i){
 const d=gg.change(i);
 return d==null?'<span class="movement debut">NEW</span>':'<span class="movement '+(d>0?'up':d<0?'down':'')+'" aria-label="Rank change '+d+'">'+(d===0?'—':(d>0?'▲ ':'▼ ')+Math.abs(d))+'</span>';
}
let page=0,range=players.length;
function render(){
 const q=find.value.trim().toLowerCase().replace(/^gg[ -]?/,'gg-');
 const list=players.map((p,i)=>i).filter(i=>{const [name,n,e,p,g,w,r]=players[i];return r<=range&&(!q||name.toLowerCase().includes(find.value.trim().toLowerCase())||id(n).toLowerCase().includes(q))});
 const np=Math.ceil(list.length/10);page=Math.max(0,Math.min(page,np-1));
 const shown=list.slice(page*10,page*10+10);
 rows.innerHTML=shown.map(i=>{
 const [name,n,e,p,g,w,r]=players[i];
 return '<button class="row r'+r+'" data-id="'+i+'"><span class="num">'+String(r).padStart(2,'0')+'</span><span class="name">'+esc(name)+'<small>'+id(n)+'</small></span>'+move(i)+'<span class="events">'+e+'</span><span class="pts">'+p+'</span></button>'+(!q&&i===7&&range>8?'<div class="line">Top 8 cutline</div>':'');
 }).join('')||'<div class="no">No matching player. <button id="reset" class="textbtn">Clear filters</button></div>';
 $('#total').textContent=list.length?(page*10+1)+'–'+(page*10+shown.length)+' of '+list.length+' players':'0 players';
 $('#prev').disabled=page===0;$('#next').disabled=page+1>=np;$('.paging').hidden=np<=1;
 $('#pages').textContent=(1+page)+' / '+np;
 document.querySelectorAll('[data-range]').forEach(el=>el.setAttribute('aria-pressed',String(+el.dataset.range===range)));
 if($('#reset'))$('#reset').onclick=()=>{range=players.length;find.value='';render();find.focus()};
}
find.oninput=()=>{page=0;if(find.value.trim())range=players.length;render()};
document.querySelectorAll('[data-range]').forEach(el=>el.onclick=()=>{page=0;range=+el.dataset.range;find.value='';render()});
function turn(d){page+=d;render();if($('#board').getBoundingClientRect().top<0)$('#board').scrollIntoView()}
$('#prev').onclick=()=>turn(-1);$('#next').onclick=()=>turn(1);
menu.onclick=()=>{menu.setAttribute('aria-expanded',String($('#mainnav').classList.toggle('open')))};
$('#mainnav').onclick=()=>{menu.setAttribute('aria-expanded','false');$('#mainnav').classList.remove('open')};
render();
const rule='<p>The published rules use best finish, then season wins, then a shared rank. The website also uses a preset display order. The two methods can disagree. Tied Top 8 places need GG confirmation before rewards are issued.</p><p class="note"><a href="/index.html#rules" target="_blank" rel="noopener">Read the season rules</a></p>';
modal.addEventListener('close',()=>{if(!modal.open)window.GGCard?.unmount()});
function openPanel(title,body,comic=false){window.GGCard?.unmount();modal.classList.remove('profile','directory');modal.classList.toggle('comic',comic);$('#dialogtitle').textContent=title;$('#content').innerHTML=comic?body:'<div class="inner">'+body+'</div>';if(!modal.open)modal.showModal();modal.scrollTop=0;$('#close').focus({preventScroll:true})}
function stat(a,b){return '<div class="stat flex"><span>'+a+'</span><b>'+b+'</b></div>'}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('[data-id],[data-comic],[data-duel],[data-rules],[data-final]');if(!b)return;ev.preventDefault();
 if(b.hasAttribute('data-id'))profile(Number(b.dataset.id));
 if(b.hasAttribute('data-comic'))openPanel('GG Comics / Episode 01','<img src="ep01.png" alt="Is 8th Place Safe? Orange Cat says, 13 points ahead. Safe lah! Kimmy scores 25 and asks, Mind if I sit? Orange Cat protests, Eh?! I got 12 points too! They squeeze into the same chair with 119 points each."><div class="inner"><p>Inspired by the 15 December results. The dialogue and mascots are fictional.</p><div class="actions"><button class="btn" data-duel>How they tied</button><a class="textbtn" href="ep01.png" download="GG-Ranking-S01-Ep01.png">Save comic</a></div></div>',true);
 if(b.hasAttribute('data-duel'))openPanel('Night Battle / 15 Dec 2026','<h2>13 points in one night</h2><p>Kimmy earned 13 more points than Orange Cat. That was exactly the gap between them.</p>'+stat('#8 · Orange Cat','107 + 12 = 119')+stat('#9 · Kimmy','94 + 25 = 119')+'<p style="margin:19px 0 10px">The 21 Dec snapshot showed Orange Cat eighth and Kimmy ninth, both on 119 points.</p>'+rule+'<div class="actions"><button class="btn" data-comic>Read comic</button></div>');
 if(b.hasAttribute('data-rules'))openPanel('GG Ranking / Season 01','<h2>Same points, what next?</h2>'+rule);
 if(b.hasAttribute('data-final'))openPanel('Event results / G3','<h2>GG × PeBS</h2><p>Double ranking points</p>'+stat('Champion · Hong','+50 pts')+stat('Runner-up · Jason Lee','+40 pts')+'<div class="actions"><button class="textbtn" data-id="'+byCode(3)+'">Hong’s record</button><button class="textbtn" data-id="'+byCode(8)+'">Jason Lee’s record</button></div>');
});
$('#close').onclick=()=>modal.close();modal.onclick=e=>{if(e.target===modal)modal.close()};
