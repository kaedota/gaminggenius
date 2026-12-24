// Explicit public projection only. Stage names and round labels are hints,
// never copied from the host payload to a spectator's browser.
const words = s => typeof s === 'string' ? s.slice(0,160).toLowerCase().replace(/[_-]+/g,' ').trim() : '';
const num = (n,max=64) => Number.isInteger(n) && n > 0 && n <= max ? n : null;
const clean = s => typeof s === 'string' && s.length <= 160 &&
  !/[\p{Cc}\p{Cf}]|@|https?:|www\.|qx_(test|live|app)_|(?:\d[\s().+-]*){7,}/iu.test(s) ? s.trim() : '';
const valid = (id,prefix) => typeof id === 'string' && id.startsWith(prefix) &&
  /^[\w-]{5,184}$/.test(id) && !/qx_(test|live|app)_/i.test(id);
const stageWords = s => [s,s?.type,s?.format,s?.name,s?.label,s?.key,s?.slug].map(words).filter(Boolean).join(' ');
const swiss = /\b(swiss|qualifiers?|qualifying|prelims?|group stage)\b/;
const cut = /\b(top\s*cut|cut|top\s*\d+|bracket|playoffs?|knockout|elimination|finals?|quarterfinals?|semifinals?)\b/;
const other = /\b(double elimination|round robin|losers?|consolation|placements?)\b/;

export function progressFormat(e) {
  const f=e?.format, format=stageWords(f);
  const swissRounds=num(e?.swiss_rounds ?? f?.swiss_rounds ?? f?.swiss?.rounds);
  const cutSize=num(e?.top_cut_size ?? f?.top_cut_size ?? e?.top_cut?.size ?? f?.top_cut?.size,1024);
  const onlyCut=!swissRounds && !swiss.test(format) && !other.test(format) &&
    (cut.test(format) || (!format && /\btop\s*(cut|\d+)\b/.test(words(e?.name)) && !/swiss/.test(words(e?.name))));
  return {swissRounds,cutSize,onlyCut,bracket:!!(f?.type || f?.label),other:other.test(format) && !swiss.test(format),
    afterSwiss:!!(swissRounds && (cutSize || cut.test(format)) && !other.test(format))};
}

function player(p) {
  return {id:valid(p?.id,'ply_') ? p.id : null,name:p ? clean(p.blader_name) || 'GG Player' : '',
    score:Number.isSafeInteger(p?.score) && p.score>=0 ? p.score : null};
}

export function progressMatch(m,eventId) {
  if (!valid(m?.id,'mat_') || (m.event_id!=null && m.event_id!==eventId)) return null;
  const sides=[player(m.player1),player(m.player2)];
  const winnerId=sides.filter(s=>s.id && s.id===m.winner_id).length===1 ? m.winner_id : null;
  const state=m.status==='completed' ? m.bye ? 'bye' : 'completed' :
    m.status==='called' ? 'called' : m.status==='in_progress' ? 'playing' :
    ['pending','waiting','scheduled','open','ready'].includes(m.status) ? 'pending' : null;
  if (!state) return null;
  const label=words(m.round?.label), stage=stageWords(m.stage);
  const info=stage+' '+label;
  const third=/\b(3rd|third|bronze)\b(?!\s+round)/.test(info);
  const field=info.match(/\b(?:round of|top)\s*(\d+)\b/);
  const size=third ? null : /\b(quarter ?finals?|qf)\b/.test(info) ? 8 :
    /\b(semi ?finals?|sf)\b/.test(info) ? 4 :
    /(?:^|\s)(?:grand )?finals?$/.test(label) || /^grand finals?$/.test(stage) ? 2 : num(Number(field?.[1]),1024);
  const stageType=third ? 'third' : other.test(info) ? 'unknown' :
    swiss.test(label) ? 'swiss' : size || cut.test(label) ? 'cut' :
    swiss.test(stage) ? 'swiss' : cut.test(stage) ? 'cut' : 'regular';
  const round=num(m.round?.number ?? m.round) ?? num(Number(label.match(/\b(?:round|r)\s*(\d+)\b/)?.[1]));
  return {matchId:m.id,stage:stageType,round,size,state,stadium:clean(m.stadium)||null,sides,
    winnerId:state==='completed'||state==='bye' ? winnerId : null};
}

export function progressBoard(format,rows,queueRows,floor,partial) {
  const fixtures=new Map(rows.map(m=>[m.matchId,m]));
  const seats=new Map((floor?.stadiums || []).filter(s=>s.matchId && ['called','playing'].includes(s.state))
    .map(s=>[s.matchId,s]));
  for (const q of queueRows) {
    if (!fixtures.has(q.matchId) && (partial || seats.has(q.matchId))) fixtures.set(q.matchId,q);
  }
  const all=[...fixtures.values()];
  const cutSize=format.cutSize || Math.max(0,...all.filter(m=>m.stage==='cut').map(m=>m.size||0)) || null;
  const limit=format.swissRounds || 4;
  const matches=all.map(m=>{
    let {stage,round,state,stadium,sides}=m;
    if (stage==='regular') {
      stage=format.onlyCut || (format.afterSwiss && round>limit) ? 'cut' :
        format.other || !round || round>limit ? 'unknown' : 'swiss';
    }
    if (!round && stage==='cut' && cutSize && m.size) round=num(Math.log2(cutSize/m.size)+1);
    if (!round && stage!=='third') stage='unknown';
    const seat=seats.get(m.matchId);
    if (seat && state!=='completed' && state!=='bye' && sides.every((p,i)=>p.id && p.id===seat.sides?.[i]?.id)) {
      if (seat.state==='playing' || state!=='playing') {
        state=seat.state;
        stadium=clean(seat.name)||stadium;
        sides=sides.map((p,i)=>({...p,score:player(seat.sides[i]).score ?? p.score}));
      }
    }
    return {matchId:m.matchId,stage,round,state,stadium,sides,winnerId:m.winnerId,...(m.size ? {size:m.size} : {})};
  });
  return {swissRounds:format.swissRounds || (format.onlyCut ? 0 : 4),cutSize,currentRound:num(format.currentRound),matches,partial:!!partial};
}
