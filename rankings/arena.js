/* Player Arena. All selected players are indices into the same standings snapshot.
   Forecasts and selectors are transient and never update the event ledger. */
(() => {
  'use strict';
  const host = document.getElementById('arena');
  if (!host || players.length < 2) return;
  const data = window.GGData;
  const byId = (n,fallback) => {
    const index = players.findIndex(p=>p[1]===n);
    return index < 0 ? fallback : index;
  };
  const kimmy = byId(32,0), orange = byId(52,1);
  const colors=['#ff5369','#62baff','#f7c368','#5be1b7'];
  const display = i => esc(players[i][0]);
  const code = i => id(players[i][1]);
  const pts = i => players[i][3];
  const preset = [['Champion',20],['Runner-up',15],['Third place',10],['Other Top Cut',7],['Participant',5],['No points',0],['Custom total',null]];
  const modes = {compare:'Compare',evolution:'Evolution',simulator:'Simulator'};
  const defaultPair = [kimmy,orange===kimmy ? (kimmy+1)%players.length : orange];
  const rosters = {compare:[0,1],evolution:[...defaultPair],simulator:[kimmy]};
  let mode='compare', measure='points', multiplier=1, pickAt=0, opener;
  let awards=[{choice:0,custom:20}];
  const roster = () => rosters[mode];
  const query = s => host.querySelector(s);
  const tabs = Object.entries(modes).map(([m,label])=> `<button data-mode="${m}">${label}</button>`).join('');
  host.innerHTML=`<div class="ar-head"><h2>Player <em>Arena</em></h2><div class="ar-group" role="group" aria-label="Player tools">${tabs}</div></div>
    <div class="ar-body"></div>
    <dialog class="ar-chooser" aria-labelledby="ar-ct"><div class="top flex"><span id="ar-ct">Choose player</span>
      <button data-dismiss aria-label="Close player search">×</button></div>
      <div class="ar-search"><input type="search" placeholder="Search name or GG ID" aria-label="Find an arena player" autocomplete="off"></div>
      <div class="ar-list"></div>
    </dialog>`;
  const body=query('.ar-body'),chooser=query('.ar-chooser'),search=query('.ar-search input'),results=query('.ar-list');
  function searchRoster(){
    const q=search.value.trim().toLowerCase(),tag=q.replace(/^gg[ -]?/,'gg-');
    const pool=players.map((_,i)=>i).filter(i=>!roster().includes(i)&&(!q||players[i][0].toLowerCase().includes(q)||code(i).toLowerCase().includes(tag)));
    results.innerHTML=pool.map(i=>`<button data-pick="${i}"><span>#${players[i][6]}</span><strong>${display(i)}</strong><span>${code(i)}</span></button>`).join('') ||
      '<p>No other player matches. Players already selected are hidden.</p>';
    results.scrollTop=0;
  }
  search.addEventListener('input',searchRoster);
  search.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==='Enter'||event.key==='ArrowDown'){
      event.preventDefault();
      const first=results.querySelector('button');
      if(first)event.key==='Enter'?first.click():first.focus();
    }
  });
  results.addEventListener('keydown',event=>{
    if(['ArrowDown','ArrowUp'].includes(event.key)){
      event.preventDefault();
      const adjacent=event.key==='ArrowDown'?event.target.nextElementSibling:event.target.previousElementSibling;
      (adjacent || (event.key==='ArrowUp'?search:null))?.focus();
    }
  });
  function picker(k){
    const i=roster()[k];
    return `<button class="ar-pick" style="--tone:${colors[k]}" data-change="${k}" aria-label="Change player ${k+1}, ${display(i).replaceAll('"','&quot;')}">
      <span><small>${code(i)}</small>${display(i)}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>`;
  }
  function remove(k,min){
    return roster().length>min?`<button class="ar-remove" data-remove="${k}" aria-label="Remove player ${k+1}">×</button>`:'';
  }
  function add(){
    return roster().length<Math.min(4,players.length)?'<button class="ar-add" data-change="-1">+ Add player</button>':'';
  }
  function compare(){
    const [a,b]=roster(),gap=pts(a)-pts(b);
    const meeting=data.h2h(a,b)||[];
    const headline=gap ? `${display(gap>0?a:b)} leads by <b>${Math.abs(gap)} point${Math.abs(gap)===1?'':'s'}</b>` : `Level on <b>${pts(a)} points</b>`;
    const metrics=[
      ['Rank',i=>'#'+players[i][6]],['Season points',pts],['Events',i=>players[i][2]],
      ['Points per event',i=>players[i][2] ? (pts(i)/players[i][2]).toFixed(2) : '—'],
      ['Verified titles',i=>data.titles(i)??'—']
    ];
    const wins=i=>meeting.filter(m=>m.winner===i).length;
    if(meeting.length)metrics.push(['Head-to-head wins',wins]);
    body.innerHTML=`<div class="ar-vs">${picker(0)}<strong>VS</strong>${picker(1)}</div>
      <div class="ar-summary">${headline}</div>
      <div class="ar-stats">${metrics.map(([label,get])=>`<div><b>${get(a)}</b><span>${label}</span><b>${get(b)}</b></div>`).join('')}</div>
      <div class="ar-tail"><p>${meeting.length ? `${meeting.length} verified meeting${meeting.length===1?'':'s'} · ${wins(null)} drawn`:'No verified meetings on file.'} A dash means no confirmed record.</p>
      <button class="textbtn" data-trend>View both trends</button></div>
      ${meeting.length?`<details><summary>Match history</summary>${meeting.map(m=>`<p>${esc(m.date)} · ${esc(m.event)} · ${m.winner===null?'Draw':display(m.winner)+' won'}</p>`).join('')}</details>`:''}`;
  }

  // Missing observations break lines. An unavailable rank must not be inferred from a score.
  function timeline(){
    const sets = roster().map(i=>data.history(i)||[]);
    const labels = [...new Set([...sets].sort((a,b)=>b.length-a.length).flatMap(x=>x.map(r=>r.label)))];
    return {labels, series:sets.map(set=>labels.map(label=>set.find(r=>r.label===label)?.[measure]??null))};
  }
  function evolution(){
    const {labels,series}=timeline();
    const fmt=n=>Number.isFinite(n)?(measure==='rank'?'#':'')+n:'—';
    const partial=series.some(vals=>vals.some(n=>!Number.isFinite(n)));
    body.innerHTML=`<div class="ar-picks">${roster().map((v,k)=>`<div>${picker(k)}${remove(k,2)}</div>`).join('')}${add()}</div>
      <div class="ar-chart-head"><h3>${measure==='rank'?'Rank by checkpoint':'Season points'}</h3>
      <div class="ar-group" role="group" aria-label="Evolution metric">${['points','rank'].map(m=>`<button data-measure="${m}" aria-pressed="${measure===m}">${m}</button>`).join('')}</div></div>
      <div class="ar-plot"></div>
      <div class="ar-legend"><label>Checkpoint <select aria-label="Inspect checkpoint" data-when>${labels.map((l,j)=>`<option value="${j}" ${j===labels.length-1?'selected':''}>${esc(l)}</option>`).join('')}</select></label>${roster().map((i,k)=>`<span style="--tone:${colors[k]}">${display(i)} <b>${fmt(series[k].at(-1))}</b></span>`).join('')}</div>
      <p class="ar-note">${!series.some(row=>row.filter(Number.isFinite).length>=2)?'A trend needs at least two recorded checkpoints. ':''}${partial?'Missing records appear as gaps. ':''}${measure==='rank'?'Rank 1 is highest. Each checkpoint uses its published data and GG’s display order. Alias corrections can affect earlier ranks.':'Reconstructed from GG’s published result versions. G3 uses the entry order because its date is unconfirmed. Alias corrections can affect earlier totals.'}</p>
      <details><summary>View checkpoint values</summary><div class="ar-table"><table><thead><tr><th>Checkpoint</th>${roster().map(i=>`<th>${display(i)}</th>`).join('')}</tr></thead>
      <tbody>${labels.map((l,j)=>`<tr><th>${esc(l)}</th>${series.map(vals=>`<td>${fmt(vals[j])}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
    const choose=query('[data-when]');
    function inspect(j) {
      choose.value=String(j);
      query('.ar-legend').querySelectorAll('b').forEach((node,k)=>{node.textContent=fmt(series[k][j]);});
      const cursor=query('.ar-cursor');
      if(cursor){cursor.setAttribute('x1',cursor.dataset['x'+j]);cursor.setAttribute('x2',cursor.dataset['x'+j]);}
    }
    choose.onchange=()=>inspect(+choose.value);
    query('.ar-plot').onclick=e=>{
      const box=e.currentTarget.getBoundingClientRect();
      const ratio=((e.clientX-box.left)/box.width*Math.max(255,Math.floor(box.width))-46)/(Math.max(255,Math.floor(box.width))-102);
      inspect(Math.max(0,Math.min(labels.length-1,Math.round((labels.length-1)*ratio))));
    };
    draw();
  }
  function draw(){
    const plot=query('.ar-plot');
    if(!plot)return;
    const {labels,series}=timeline(),values=series.flat().filter(Number.isFinite);
    if(!values.length){plot.innerHTML='<p>No confirmed checkpoints yet.</p>';return;}
    const W=Math.max(255,Math.floor(plot.clientWidth)),H=W<500?220:240;
    const rank=measure==='rank',min=Math.min(...values),max=Math.max(...values);
    const step=Math.max(1,Math.ceil((max-min)/4)),lo=Math.max(rank?1:0,min-Math.floor((4*step-max+min)/2));
    const x=j=>labels.length===1?W/2:46+(W-102)*j/(labels.length-1);
    const y=v=>20+(H-60)*(rank?(v-lo)/(4*step):1-(v-lo)/(4*step));
    const grid=Array.from({length:5},(_,i)=>lo+step*i).map(v=>`<path class="ar-grid" d="M40 ${y(v)}H${W-12}"/><text x="32" y="${y(v)+4}" text-anchor="end">${rank?'#':''}${v}</text>`).join('');
    const stride=Math.ceil(100*(labels.length-1)/(W-102))||1;
    const ticks=labels.map((l,j)=> j!==0&&j!==labels.length-1&&(j%stride||labels.length-1-j<stride)?'':`<text x="${x(j)}" y="${H-9}" text-anchor="middle">${esc(l.length>13?l.slice(0,12)+'…':l)}</text>`).join('');
    const curves=series.map((row,k)=>row.map((v,j)=>{
      if(!Number.isFinite(v))return '';
      const last=row[j-1],r=4+series.slice(k+1).filter(s=>s[j]===v).length*2.5;
      return `${Number.isFinite(last)?`<path stroke="${colors[k]}" stroke-width="3" d="M${x(j-1)} ${y(last)}L${x(j)} ${y(v)}"/>`:''}
        <circle cx="${x(j)}" cy="${y(v)}" r="${r}" fill="${colors[k]}"><title>${display(roster()[k])} · ${esc(labels[j])} · ${v}</title></circle>`;
    }).join('')).join('');
    const selected=x(+query('[data-when]').value);
    const cursor=`<line class="ar-cursor" x1="${selected}" y1="12" x2="${selected}" y2="${H-33}" ${labels.map((l,j)=>`data-x${j}="${x(j)}"`).join(' ')}/>`;
    plot.innerHTML=`<svg role="img" aria-label="Season ${measure} by checkpoint. See checkpoint values below." viewBox="0 0 ${W} ${H}">${grid}${ticks}${cursor}${curves}</svg>`;
  }
  if(window.ResizeObserver)new ResizeObserver(draw).observe(host);
  else window.addEventListener('resize',draw);

  function simulator(){
    body.innerHTML=`<div class="ar-chart-head"><h3>What if they score?</h3><div class="ar-group" role="group" aria-label="Event multiplier">
      ${[1,2].map(m=>`<button data-mult="${m}" aria-pressed="${multiplier===m}">${m===1?'Regular':'Double'} ×${m}</button>`).join('')}</div></div>
      <p class="ar-note">Try a hypothetical event. Only selected players gain points. Presets use one result each. For any other award, enter a custom total including bonuses and multipliers.</p>
      ${roster().map((_,k)=>`<div class="ar-inputs"><div>${picker(k)}${remove(k,1)}</div><label>Result<select data-award="${k}" aria-label="Player ${k+1} result">
      ${preset.map(([label,p],n)=>`<option value="${n}" ${n===awards[k].choice?'selected':''}>${label}${p===null?'':' +'+p*multiplier}</option>`).join('')}</select></label>
      <label>Added points<input type="number" aria-label="Player ${k+1} added points" data-value="${k}" min="0" step="1" max="9999" inputmode="numeric" value="${bonus(k)??''}"></label></div>`).join('')}
      <div class="ar-sim-actions">${add()}<button class="textbtn" data-reset>Reset scenario</button></div>
      <div class="ar-results" aria-live="polite"></div>
      <p class="ar-note">Projections change no official scores. Tied totals show possible positions before any tiebreaks.</p>`;
    project();
  }
  const bonus=k=>awards[k].choice===6 ? awards[k].custom : preset[awards[k].choice][1]*multiplier;
  function project(){
    const outlet=query('.ar-results'),bonusList=awards.map((_,k)=>bonus(k));
    if(bonusList.some(v=>!Number.isInteger(v)||v<0||v>9999)){
      outlet.innerHTML='<p>Enter a whole number from 0 to 9,999 for each player.</p>';return;
    }
    const podium=awards.filter(a=>a.choice<3);
    if(new Set(podium.map(a=>a.choice)).size!==podium.length){
      outlet.innerHTML='<p>Choose a different podium place for each player, or enter a custom total.</p>';return;
    }
    const projected=players.map((_,i)=>pts(i)+(bonusList[roster().indexOf(i)]??0));
    outlet.innerHTML=roster().map(i=>{
      const sum=projected[i],first=1+projected.filter(p=>p>sum).length,last=projected.filter(p=>p>=sum).length;
      const pos=first!==last?'#'+first+'–#'+last:'#'+first;
      return `<div class="ar-result"><strong>${display(i)}</strong><span>${pts(i)} + ${sum-pts(i)} = <b>${sum} pts</b></span><span>Projected <b>${pos}</b></span></div>`;
    }).join('');
  }

  function render(focus){
    host.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));
    ({compare,evolution,simulator})[mode]();
    if(focus)query(focus)?.focus({preventScroll:true});
  }
  function show(tab,i){
    if(!Object.hasOwn(modes,tab))return;
    mode=tab;
    if(Number.isInteger(i)&&players[i]){
      if(mode==='simulator'){
        rosters.simulator=[i];awards=[{choice:0,custom:20}];multiplier=1;
      }else{
        const existing=roster().indexOf(i);
        if(existing>0)[roster()[0],roster()[existing]]=[i,roster()[0]];
        else roster()[0]=i;
        if(mode==='evolution')measure='points';
      }
    }
    render();
    query('[data-mode="'+mode+'"]').focus({preventScroll:true});
    host.scrollIntoView({block:'start'});
  }
  function reset(){
    rosters.simulator=[kimmy];awards=[{choice:0,custom:20}];multiplier=1;
    render('[data-reset]');
  }
  host.addEventListener('click',e=>{
    if(e.target===chooser){chooser.close();return;}
    const b=e.target.closest('button');if(!b)return;
    const d=b.dataset;
    if('mode' in d){mode=d.mode;render();return;}
    if('trend' in d){rosters.evolution=[...rosters.compare];show('evolution',rosters.compare[0]);return;}
    if('change' in d){
      opener=b;pickAt=+d.change;search.value='';searchRoster();chooser.showModal();search.focus();return;
    }
    if('dismiss' in d){chooser.close();opener?.focus();return;}
    if('pick' in d){
      const k=pickAt<0 ? roster().length : pickAt;
      roster()[k]=+d.pick;
      if(mode==='simulator'&&pickAt<0)awards.push({choice:4,custom:5});
      chooser.close();
      render('[data-change="'+k+'"]');return;
    }
    if('remove' in d){
      roster().splice(+d.remove,1);
      if(mode==='simulator')awards.splice(+d.remove,1);
      render('[data-change="-1"]');return;
    }
    if('measure' in d){measure=d.measure;render('[data-measure="'+measure+'"]');return;}
    if('mult' in d){multiplier=+d.mult;render('[data-mult="'+multiplier+'"]');return;}
    if('reset' in d)reset();
  });
  host.addEventListener('change',e=>{
    const k=e.target.dataset.award;
    if(k===undefined)return;
    const before=bonus(+k);
    awards[k].choice=+e.target.value;
    if(awards[k].choice===6)awards[k].custom=before;
    query('[data-value="'+k+'"]').value=bonus(+k)??'';
    project();
  });
  host.addEventListener('input',e=>{
    const k=e.target.dataset.value;
    if(k===undefined)return;
    awards[k]={choice:6,custom:e.target.value===''?null:e.target.valueAsNumber};
    query('[data-award="'+k+'"]').value='6';
    project();
  });
  render();
  window.GGArena={show};
})();
