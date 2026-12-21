(()=>{
  const state=window.GGState,feed=window.GGFeed,code=n=>'GG-'+String(n).padStart(4,'0');
  const index=new Map(players.map((r,i)=>[code(r[1]),i]));
  const playerId=i=>code(players[i][1]);
  const events=Object.entries(state.ledger).map(([key,v])=>({...v,key})).sort((a,b)=>a.recorded.localeCompare(b.recorded));
  const date=s=>s?new Date(s+'T00:00:00+08:00').toLocaleDateString('en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short'}):'Date pending';
  const versions=window.GGArchive.slice();
  function add(label,rows){
    const values=Object.fromEntries(rows.map(r=>[code(r[1]),[r[3],r[6]]]));
    const previous=versions.at(-1).values;
    if(Object.keys(previous).length===rows.length&&Object.entries(values).every(([k,v])=>v.every((x,n)=>x===previous[k]?.[n])))return;
    let l=label,k=2;while(versions.some(v=>v.label===l))l=label+' ('+(k++)+')';
    versions.push({values,label:l});
  }
  if(feed.season==='s01')for(const s of feed.snapshots)if(s.date>='2026-12-21'&&s.date<=state.date)add(s.label,s.rows);
  add('Current',players);
  const histories=players.map((r,i)=>versions.map(s=>{
    const v=s.values[playerId(i)];return {label:s.label,rank:v?.[1]??null,points:v?.[0]??null};
  }));
  const change=i=>{const h=histories[i];return h.at(-2)?.rank==null?null:h.at(-2).rank-h.at(-1).rank};
  const ledger=players.map((r,i)=>events.filter(v=>v.entries[playerId(i)]).map(v=>{
    const [points,place,cut]=v.entries[playerId(i)];return {name:v.title,key:v.key,date:v.date,recorded:v.recorded,points,place,cut,multiplier:v.multiplier};
  }));
  const winners=events.flatMap(v=>Object.entries(v.entries).filter(([,r])=>r[1]===1).map(([k])=>({key:v.key,event:v.title,date:v.date,id:k,recorded:v.recorded})));
  const matches=feed.season==='s01'?feed.matches.filter(m=>m.verified&&m.status==='completed'&&m.date<=state.date&&index.has(m.a)&&index.has(m.b)&&[null,m.a,m.b].includes(m.winner)):[];
  if(feed.season==='s01')for(const c of feed.champions)if(index.has(c.id)&&c.date<=state.date&&c.confirmed&&!winners.some(v=>v.key===c.eventId&&v.id===c.id))winners.push({...c,key:c.eventId,recorded:c.date});
  winners.sort((a,b)=>b.recorded.localeCompare(a.recorded));
  const titles=i=>winners.filter(w=>w.id===playerId(i)).length||null;
  function h2h(i,j){
    const a=playerId(i),b=playerId(j);
    return matches.filter(m=>(m.a===a&&m.b===b)||(m.a===b&&m.b===a)).map(m=>({...m,winner:m.winner===null?null:index.get(m.winner)}));
  }
  const title=i=>{const r=players[i][6];return r===1?'Season Leader':r===2?'First Challenger':r===3?'Podium Contender':r<=8?'Top 8':r<=32?'Top 32':'Season Competitor'};
  function streak(a,test){let n=0,b=0;for(const v of a){n=test(v)?n+1:0;b=Math.max(b,n)}return b}
  function vs(i){
    const me=playerId(i),by=new Map();let wins=0,run=0,longest=0,last=null;
    for(const m of matches.filter(m=>m.a===me||m.b===me).sort((a,b)=>a.date.localeCompare(b.date))){
      const opp=m.a===me?m.b:m.a;
      const line=by.get(opp)||{i:index.get(opp),count:0,wins:0,losses:0};
      line.count++;if(m.winner===me){wins++;line.wins++;run++;longest=Math.max(longest,run)}else{run=0;if(m.winner!==null)line.losses++}
      by.set(opp,line);last={...m,opp:line.i};
    }
    const a=[...by.values()];return {wins,longest,last,frequent:a.sort((x,y)=>y.count-x.count)[0],nemesis:a.filter(l=>l.losses).sort((x,y)=>y.losses-x.losses)[0]};
  }
  function stats(i){
    const r=players[i],h=histories[i],records=ledger[i];
    const climbs=h.slice(1).map((v,j)=>h[j].rank&&v.rank?h[j].rank-v.rank:0);
    return {best:Math.min(...h.map(v=>v.rank??Infinity)),single:Math.max(0,...records.map(x=>x.points)),cuts:records.filter(x=>x.cut===true).length,
      climb:Math.max(0,...climbs),lead:streak(h,v=>v.rank===1),eighth:streak(h,v=>v.rank===8),wins:titles(i),battles:vs(i),
      cutRun:streak(records,v=>v.cut===true),winRun:streak(records,v=>v.place===1),avg:(r[3]/Math.max(1,r[2])).toFixed(2)};
  }
  const cache=players.map((r,i)=>stats(i));
  function badges(i){
    const p=players[i],s=cache[i],rec=ledger[i],n=playerId(i);
    return [
      ['Season competitor','Enter a ranking event',p[2]>0],
      ['Century club','Reach 100 season points',p[3]>=100],
      ['Top 8','Place in the Top 8 at a checkpoint',s.best<=8],
      ['Event champion','Win a recorded event',s.wins>=1],
      ['Dark horse','Climb 10 or more places between checkpoints',s.climb>=10],
      ['The gatekeeper','Hold eighth for three checkpoints',s.eighth>=3],
      ['Top Cut regular','Make five consecutive recorded Top Cuts',s.cutRun>=5],
      ['Unstoppable','Win three recorded events in a row',s.winRun>=3],
      ['Triple crown','Win three events this season',s.wins>=3],
      ['Rising star','Make the Top Cut on your recorded debut',rec[0]?.cut===true&&rec[0]?.date!=null&&!rec.some(v=>!v.date)],
      ['Giant slayer','Defeat the pre-event #1 in a verified match',matches.some(m=>m.winner===n&&(m.a===n?m.rankBAtStart:m.rankAAtStart)===1)],
      ['GG veteran','Reach 50 recorded events',p[2]>=50],
      ['The King','Finish the season at #1',state.status==='completed'&&p[6]===1]
    ];
  }
  window.GGData={asOf:state.date,season:'Season 01',title,h2h,titles,history:i=>histories[i],change,ledger:i=>ledger[i],winners,events,index,stats:i=>cache[i],badges,date,versions,
    cutoff:players[7]?.[3]??0,playerId};
})();
