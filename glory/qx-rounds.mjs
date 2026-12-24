// Read-only QX spectator views. Positions are computed anew from each
// snapshot so a bracket change or a revoked result removes obsolete lines.
const copy = {
  en:{pending:'Waiting',called:'Called',playing:'Playing',completed:'Finished',bye:'Bye',
    tbd:'TBD',empty:'Awaiting pairings',round:n=>'Round '+n,cut:n=>'Top '+n,
    third:'Third place',final:'Final',finals:'Finals',semi:'Semi-finals',quarter:'Quarter-finals',
    upcoming:'Top Cut pairings will appear when QueueX publishes them.',
    missing:'Stage not specified by QueueX',unavailable:'Waiting for QueueX match data.',
    partial:'Partial data · Refreshing from QueueX',none:'No matches for this name.',
    winner:'Winner',done:'finished',pendingRound:'Awaiting round',jump:'Choose a round',
    progress:'Match progress',noSwiss:'No Swiss rounds for this event.'},
  zh:{pending:'待赛',called:'已叫号',playing:'对战中',completed:'已结束',bye:'轮空',
    tbd:'待定',empty:'等待配对',round:n=>'第 '+n+' 轮',cut:n=>n+' 强',
    third:'季军赛',final:'决赛',finals:'决赛及季军赛',semi:'半决赛',quarter:'八强赛',
    upcoming:'QX 公布 Top Cut 对阵后，晋级图会自动显示。',
    missing:'QX 暂未标明赛段',unavailable:'正在等待 QX 对阵数据。',
    partial:'赛程暂不完整，正在从 QX 更新',none:'找不到这名选手的对战。',
    winner:'胜者',done:'已完成',pendingRound:'等待轮次',jump:'选择轮次',
    progress:'对战进度',noSwiss:'这场比赛没有瑞士轮。'}
};
const el=(tag,cls,text)=>{
  const n=document.createElement(tag);
  n.className='qxr-'+cls;
  if (text!=null) n.textContent=text;
  return n;
};
const done=m=>m.state==='completed'||m.state==='bye';
const active=m=>m.state==='called'||m.state==='playing';
const order=(a,b)=>a.matchId.localeCompare(b.matchId);
const byRound=(list,r)=>list.filter(m=>m.round===r);
const has=(m,q)=>m.sides.some(p=>p.name?.toLowerCase().includes(q));
const slots=n=>Array.from({length:n},(_,i)=>i+1);
const rowsOf=ms=>ms.map((m,y)=>({m,y,parents:[]}));

// Draw edges only where the official winner and the next entry agree.
// Ambiguous IDs (including multi-slot duplicates) never create an edge.
export function bracketLanes(matches,cutSize) {
  const knockout=matches.filter(m=>m.stage==='cut'&&m.round>0);
  const numbers=[...new Set(knockout.map(m=>m.round))].sort((a,b)=>a-b);
  const first=numbers[0];
  const lanes=numbers.map(r=>{
    const list=byRound(knockout,r).sort(order);
    const size=list.find(m=>m.size)?.size || (cutSize && cutSize/2**(r-first));
    return {r,size,rows:rowsOf(list)};
  });
  for(let i=lanes.length-1;i>0;i--){
    const target=lanes[i], source=lanes[i-1];
    if (target.r!==source.r+1) continue;
    // QX can run another points phase inside Top Cut. When the same
    // entire field plays again, a win is not an elimination-tree edge.
    if (source.rows.length===target.rows.length) {
      const ids=lane=>lane.rows.flatMap(({m})=>m.sides.map(p=>p.id));
      const entries=new Set(ids(source));
      const next=new Set(ids(target));
      if (!entries.has(null) && entries.size===source.rows.length*2 &&
          next.size===entries.size && [...next].every(id=>entries.has(id))) {
        source.sameField=target.sameField=true;
        continue;
      }
    }
    const from=new Map(), seen=new Set(), used=new Set();
    for (const row of source.rows) {
      const id=row.m.winnerId;
      if (done(row.m) && id && row.m.sides.some(p=>p.id===id))
        from.set(id,from.has(id) ? null : row);
    }
    for (const {m} of target.rows) for (const {id} of m.sides) {
      if (seen.has(id)) from.delete(id);
      seen.add(id);
    }
    for (const row of target.rows) for (const {id} of row.m.sides) {
      const parent=from.get(id);
      if (parent) { row.parents.push(parent); used.add(parent); }
    }
    source.rows=[...used,...source.rows.filter(row=>!used.has(row))];
  }
  for (const lane of lanes) {
    let previous=-1;
    for (const [index,row] of lane.rows.entries()) {
      const a=row.parents;
      const position=a.length ? (a[0].y+a.at(-1).y)/2 : index;
      row.y=previous=Math.max(previous+1,position);
    }
  }
  const bronze=matches.filter(m=>m.stage==='third');
  if (bronze.length) {
    if (!lanes.length) lanes.push({third:true,rows:[]});
    const last=lanes.at(-1);
    for (const m of bronze) last.rows.push({m,parents:[],y:(last.rows.at(-1)?.y??-1)+1.15});
  }
  return lanes;
}

function swissLanes(data,query) {
  const all=data.matches.filter(m=>m.stage==='swiss');
  const count=Math.max(data.swissRounds??4,...all.map(m=>m.round));
  return slots(Math.min(64,count)).map(r=>{
    const games=byRound(all,r);
    return {r,games,rows:rowsOf(games.filter(m=>!query||has(m,query)))};
  });
}
function name(lane,t,cut) {
  if (lane.unknown) return lane.r ? 'QX · R'+lane.r : 'QX';
  if (lane.third) return t.third;
  if (!cut) return t.round(lane.r);
  if (lane.size===2) return lane.rows.some(row=>row.m.stage==='third') ? t.finals : t.final;
  if (lane.size===4) return t.semi;
  if (lane.size===8) return t.quarter;
  return lane.size>=2 && Number.isInteger(lane.size) ? t.cut(lane.size) : t.round(lane.r);
}

function matchCard(m,t,query) {
  const card=el('article','card');
  card.dataset.matchId=m.matchId;
  card.dataset.status=m.state;
  if (query) card.dataset.hit=String(has(m,query));
  const meta=el('div','meta');
  meta.append(el('span','place',m.stage==='third' ? t.third : m.stadium || ''),
    el('span','status',t[m.state]||t.pending));
  card.append(meta);
  for(const p of m.sides) {
    const winner=done(m) && !!p.id && p.id===m.winnerId;
    const line=el('div','side');
    const label=el('span','blader',p.name || (m.state==='bye' ? t.bye : t.tbd));
    if (winner) {
      line.dataset.winner='true';
      const mark=el('span','win','✓');
      mark.setAttribute('aria-label',t.winner);
      line.append(mark);
    }
    label.title=label.textContent;
    line.append(label,el('b','points',Number.isInteger(p.score) && (done(m)||m.state==='playing') ? p.score : '–'));
    card.append(line);
  }
  return card;
}

const stride=104;
function appendLane(track,lane,title,query,t,cut,partial) {
  const column=el('section','lane');
  const games=lane.games || lane.rows.map(row=>row.m);
  const finished=games.filter(done).length;
  const live=games.some(active);
  const header=el('div','heading');
  const label=el('strong','title',title);
  const count=el('span','count',games.length ? finished+' / '+games.length+(partial?'*':'') : '–');
  if (games.length) count.setAttribute('aria-label',finished+' / '+games.length+' '+t.done);
  const meter=el('div','bar');
  meter.style.setProperty('--fill',games.length ? 100*finished/games.length+'%' : '0%');
  column.dataset.phase=live ? 'live' : !partial && finished && finished===games.length ? 'done' : 'next';
  header.append(label,count,meter);
  column.append(header);
  const body=el('div','games');
  if (!lane.rows.length) body.append(el('p','waiting',games.length ? t.none : t.empty));
  for (const {m,y,parents} of lane.rows) {
    const card=matchCard(m,t,query);
    if (cut) {
      card.style.top=y*stride+'px';
      for (const parent of parents) {
        const link=el('div','link');
        link.setAttribute('aria-hidden','true');
        link.dataset.from=parent.m.matchId;
        link.dataset.to=m.matchId;
        link.dataset.dir=parent.y>y ? 'up' : 'down';
        link.style.top=(Math.min(y,parent.y)*stride+46)+'px';
        link.style.height=(Math.abs(y-parent.y)*stride+1)+'px';
        body.append(link);
      }
    }
    body.append(card);
  }
  if (cut && lane.rows.length) body.style.height=(lane.rows.at(-1).y*stride+92)+'px';
  column.append(body);
  track.append(column);
  return column;
}

const saved=new WeakMap();
export function drawRounds(area,data,view,query,zh,eventKey) {
  const t=copy[zh?'zh':'en'], cut=view==='cut';
  const old=saved.get(area);
  const same=old && old.host.parentNode===area && old.view===view && old.key===eventKey && old.query===query;
  const fingerprint=JSON.stringify([data,zh]);
  if (same && old.fingerprint===fingerprint) return;
  const host=el('div','host');
  const note=text=>host.append(el('p','info',text));
  const matches=Array.isArray(data?.matches) ? data.matches : [];
  if (data?.partial) note(t.partial);
  if (!data?.matches || (!matches.length && data.partial)) {
    if (!data?.partial) note(t.unavailable);
    area.replaceChildren(host);
    return;
  }
  const lanes=cut ? bracketLanes(matches,data.cutSize) : swissLanes(data,query);
  if (cut) {
    const unknown=matches.filter(m=>m.stage==='unknown');
    if (unknown.length) {
      note(t.missing);
      for (const r of [...new Set(unknown.map(m=>m.round))].sort((a,b)=>a-b))
        lanes.push({r,unknown:true,rows:rowsOf(byRound(unknown,r))});
    }
  }
  if (!lanes.length) {
    note(cut ? t.upcoming : t.noSwiss);
    area.replaceChildren(host);
    return;
  }
  const visible=lane=>lane.rows.filter(row=>!query||has(row.m,query));
  const live=lanes.findIndex(l=>visible(l).some(row=>active(row.m)));
  const pending=lanes.findIndex(l=>visible(l).some(row=>!done(row.m)));
  const current=lanes.findIndex(l=>l.r===data.currentRound && visible(l).some(row=>!done(row.m)));
  const focus=Math.max(0,live>=0 ? live : current>=0 ? current : pending>=0 ? pending :
    lanes.findLastIndex(l=>visible(l).length));
  if (query && !lanes.some(l=>visible(l).length)) {
    note(t.none);
    area.replaceChildren(host);
    return;
  }
  const nav=el('div','nav'), scroller=el('div','scroll'), track=el('div','track');
  scroller.tabIndex=0;
  scroller.setAttribute('role','region');
  scroller.setAttribute('aria-label',t.progress);
  nav.setAttribute('aria-label',t.jump);
  const grid=cut && lanes.every(l=>l.sameField && l.rows.every(row=>!row.parents.length && row.m.stage==='cut'));
  host.dataset.view=grid ? 'swiss' : view;
  scroller.append(track);
  host.append(nav,scroller);
  const titles=lanes.map(l=>name(l,t,cut && !grid));
  const columns=lanes.map((l,i)=>appendLane(track,l,titles[i],query,t,cut && !grid,data.partial));
  const buttons=[];
  let anchor;
  const atAnchor=(s,a)=>a && Math.abs(s.scrollTop-a.y)<3 && Math.abs(s.scrollLeft-a.x)<3;
  function indicate(i) {
    buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
    const b=buttons[i];
    if(b && nav.scrollWidth>nav.clientWidth) nav.scrollLeft=b.offsetLeft+(b.offsetWidth-nav.clientWidth)/2;
  }
  function jump(i) {
    const column=columns[i];
    const target=visible(lanes[i]);
    const row=target.find(row=>active(row.m)) || target[0];
    scroller.scrollLeft=column.offsetLeft;
    scroller.scrollTop=cut && !grid && row ? row.y*stride : 0;
    anchor={i,x:scroller.scrollLeft,y:scroller.scrollTop};
    indicate(i);
  }
  for (const [i,l] of lanes.entries()) {
    const button=el('button','jump',cut && !grid ? titles[i] : 'R'+l.r);
    button.type='button';
    button.dataset.phase=columns[i].dataset.phase;
    button.onclick=()=>jump(i);
    buttons.push(button);
    nav.append(button);
  }
  scroller.onscroll=()=>{
    const x=scroller.scrollLeft;
    if (scroller.scrollWidth<=scroller.clientWidth || (anchor && Math.abs(x-anchor.x)<3)) return;
    const i=x+scroller.clientWidth>=scroller.scrollWidth-2 ? columns.length-1 :
      Math.max(0,columns.findLastIndex(l=>l.offsetLeft<=x+l.clientWidth/2));
    indicate(i);
  };
  const x=same ? old.scroller.scrollLeft : 0, y=same ? old.scroller.scrollTop : 0;
  const userFocus=same && old.host.contains(document.activeElement);
  const focusedButton=userFocus ? old.buttons.indexOf(document.activeElement) : -1;
  const previous=old?.buttons.findIndex(b=>b.getAttribute('aria-pressed')==='true');
  const auto=same && old.anchor?.i===old.focus && atAnchor(old.scroller,old.anchor);
  const navX=same ? old.nav.scrollLeft : 0;
  area.replaceChildren(host);
  nav.hidden=lanes.length<2 || (scroller.scrollWidth<=scroller.clientWidth && scroller.scrollHeight<=scroller.clientHeight);
  if (!same || (auto && focus!==old.focus)) jump(focus);
  else {
    scroller.scrollLeft=x;
    scroller.scrollTop=y;
    if (auto) anchor={i:focus,x:scroller.scrollLeft,y:scroller.scrollTop};
    indicate(Math.min(Math.max(previous,0),buttons.length-1));
    nav.scrollLeft=navX;
  }
  if (userFocus) (buttons[focusedButton]||scroller).focus({preventScroll:true});
  saved.set(area,{host,view,query,key:eventKey,fingerprint,scroller,focus,buttons,nav,get anchor(){return anchor}});
}
