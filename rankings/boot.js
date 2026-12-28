// The private preview works offline. Under /rankings/ in GG's own website,
// use the public season data and GG scoring engine.
(async()=>{
  const feed=window.GGFeed;
  const base='2026-12-21';
  const kl=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const valid=rows=>Array.isArray(rows)&&rows.length>=12&&new Set(rows.map(r=>r[1])).size===rows.length&&rows.every(([name,n,e,p,,,r],k)=>typeof name==='string'&&name.trim()&&Number.isSafeInteger(n)&&n>0&&Number.isSafeInteger(e)&&e>=0&&Number.isSafeInteger(p)&&p>=0&&Number.isInteger(r)&&r>0&&(r===k+1||(k>0&&r===rows[k-1][6]&&p===rows[k-1][3]))&&(!k||p<=rows[k-1][3]));
  let state={date:base,mode:'snapshot',status:'active',rows:players.slice(),ledger:window.GGLedger};
  const last=feed?.season==='s01'?feed.snapshots.at(-1):null;
  if(last&&last.date>=base&&valid(last.rows))state={...state,date:last.date,rows:last.rows,mode:'archive'};
  if(location.pathname.startsWith('/rankings/')&&/^https?:$/.test(location.protocol)){
    try{
      const [source,engine,reviewer]=await Promise.all([
        fetch('../data/season.json',{cache:'no-cache',signal:AbortSignal.timeout(5500)}).then(r=>{if(!r.ok)throw Error('Season unavailable');return r.json()}),
        import('../ranking.js'), import('./settlement.mjs?v=20261228')
      ]);
      const season=[source,...(source.archives||[])].find(s=>s.id==='season-01');
      if(!season||!['active','completed'].includes(season.status))throw Error('Unsupported season');
      // Check the raw population before zero-score rows are filtered by GG.
      // A partial import must not be presented as a current leaderboard.
      const counts=new Map();
      for(const r of season.results)counts.set(r.event_id,(counts.get(r.event_id)||0)+1);
      for(const r of season.results){
        const event=season.events[r.event_id];
        if(!event||counts.get(r.event_id)!==r.participants||
          (event.participants??r.participants)!==r.participants)throw Error('Incomplete results');
      }
      for(const [key,cfg] of Object.entries(season.events))
        if(cfg.resultsVerifiedAt&&cfg.participants&&!counts.has(key))throw Error('Missing event');
      const list=engine.calculateRankings(season.results,season);
      if(season.status==='completed' && season.finalRankings){
        const frozen=season.finalRankings;
        if(frozen.length!==list.length || list.some((p,i)=>p.id!==frozen[i]?.id ||
          p.total!==frozen[i].total || p.rank!==frozen[i].rank))throw Error('Final standings need review');
      }
      const review=reviewer.seasonReview(season,list,kl());
      if(review.partial.length)throw Error('Incomplete score ledger');
      const adjustments=new Map(list.map(p=>[p.id,(p.adjustments||[]).reduce((total,r)=>total+r.points,0)]));
      const rows=list.map(p=>[p.name,Number(p.id.replace(/^GG-/,'')),p.results.length,p.total,null,null,p.rank]);
      if(!valid(rows)||list.some((p,i)=>p.id!=='GG-'+String(rows[i][1]).padStart(4,'0')))throw Error('Invalid standings');
      const ledger={};
      for(const p of list)for(const r of p.results){
        const cfg=season.events[r.event_id];if(!cfg||!Number.isInteger(r.points)||!/[a-z0-9]/i.test(r.event_id)||r.player_id!==p.id)throw Error('Invalid result');
        if(!Object.hasOwn(ledger,r.event_id))Object.defineProperty(ledger,r.event_id,{enumerable:true,value:{title:cfg.title,date:cfg.dateUnconfirmed?null:r.date,multiplier:cfg.multiplier,recorded:cfg.recordedAt||r.date,entries:{},awards:{}}});
        if(Object.hasOwn(ledger[r.event_id].entries,p.id))throw Error('Duplicate result');
        if(r.final_points!==undefined){
          const slots=cfg.perSlotAwards===true && Array.isArray(r.slot_awards) && r.slot_awards.length &&
            r.slot_awards.every(n=>Number.isSafeInteger(n)&&n>=0) &&
            r.slot_awards.reduce((a,b)=>a+b,0)===r.points ? r.slot_awards : null;
          ledger[r.event_id].awards[p.id]={slots,parts:reviewer.awardParts(r,cfg,season.points)};
        }
        ledger[r.event_id].entries[p.id]=[r.points,r.placement,r.top_cut??null];
      }
      state={date:kl(),mode:'official',status:review.final?'completed':'active',rows,ledger,review,adjustments,
        startDate:season.startDate,endDate:season.endDate,points:season.points};
    }catch{state.fallback=true}
  }
  players.splice(0,players.length,...state.rows);
  window.GGState=state;
  for(const file of ['data.js','app.js','card.js?v=public-photo-1','arena.js','season.js?v=20261228-review']){
    await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=file;script.onload=resolve;script.onerror=reject;document.body.append(script)});
  }
})().catch(()=>{document.querySelector('#rows').innerHTML='<p class="no">Unable to open the season. <a href="/rankings/">Try again</a></p>'});
