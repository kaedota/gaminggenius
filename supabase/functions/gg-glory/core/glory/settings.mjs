const fail=c=>{throw Error(c);};
export const DEFAULT_TIE_BREAKS=Object.freeze(['wins_vs_tied','median_buchholz','points_difference','manual']);
const fields={
 wins_vs_tied:['match wins vs tied','match_wins_vs_tied'],
 median_buchholz:['median buchholz','median_buchholz'],
 points_scored:['points scored','points_scored'],
 points_difference:['points difference','points_difference']
};
export function validTieBreaks(order){
 return Array.isArray(order)&&order.length===4&&new Set(order).size===4&&
    [0,1,2,3].every(i=>typeof order[i]==='string'&&
      (Object.hasOwn(fields,order[i])||(i===3&&order[i]==='manual')));
}
export function validateTieBreaks(order){
 if(!validTieBreaks(order))fail('INVALID_TIE_BREAKS');
 return [...order];
}
// Send and verify every selected statistic in priority order. Only the
// optional organizer ruling is local and has no provider statistic.
const criteria=(order,field)=>validateTieBreaks(order).filter(k=>k!=='manual').map(k=>fields[k][field]);
// Swiss Score (custom) is always first. Points Scored is a separate
// cumulative match statistic only when the tournament chooses it.
export const swissRankingKeys=order=>['custom',...criteria(order,1)];
export function checkTieBreaks(remote,order){
 const expected=criteria(order,0),ranking=swissRankingKeys(order);
 const raw=remote.settings?.tieBreaks;
 if(raw!=null&&!Array.isArray(raw))return 'mismatch';
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(raw?.length&&!same(raw,expected)&&!same(raw,ranking.slice(1)))return 'mismatch';
 const table=remote.standings;
 const cols=table?.available&&!table.stale?table.stages?.find(s=>s.stage==='final')?.columns?.map(c=>c.key):null;
 if(cols?.length){
  // On Swiss sources with an empty tie_breaks array the actual ranked
  // columns are the only evidence. Never treat a missing value as a match.
  const keys=cols[0]==='match_wins'?cols.slice(1):[...cols];
  if(keys.at(-1)==='tie_break_points')keys.pop();
  if(!same(keys,ranking))return 'mismatch';
  return 'verified';
 }
 return raw?.length?'verified':'unknown';
}
export function draftSettings(input){
 const c=validateSettings(input);
 // Only a draft form can set user-facing fields. Never accept an engine
 // snapshot or manual rulings that came in via config.
 const allowed=['title','slug','description','game','format','groupCount','groupCapacity','cut','swissRounds','targetScore','finalTargetScore','placementThrough','points','allowDraws','tieBreaks'];
 return {...Object.fromEntries(allowed.filter(k=>Object.hasOwn(c,k)).map(k=>[k,c[k]])),engineMode:'api-groups'};
}
export function validateSettings(c){
 if(!c||typeof c.title!=='string'||!c.title.trim()||c.title.length>120)fail('赛事名称须为1–120字');
 if(!['swiss_cut','swiss','elimination'].includes(c.format))fail('无效赛制');
 for(const [key,min,max]of [['groupCount',1,128],['groupCapacity',2,4096],['cut',1,4095],['swissRounds',1,20],['targetScore',1,100],['finalTargetScore',1,100],['placementThrough',0,16]])if(!Number.isInteger(c[key])||c[key]<min||c[key]>max)fail(key+' 设置不合法');
 if(c.format==='swiss_cut'&&c.cut>=c.groupCapacity)fail('晋级人数须小于每组人数');
 if(c.format==='elimination'&&c.groupCount!==1)fail('单阶段淘汰赛不设Swiss分组');
 if(Object.keys(c.groupCuts||{}).length||Object.keys(c.groupCapacities||{}).length)fail('Challonge统一设定每组人数和晋级数，不支持每组不同设置');
 for(const k of ['win','tie','gameWin','gameTie','bye'])if(!Number.isFinite(c.points?.[k])||c.points[k]<0||c.points[k]>10000)fail('积分设置不合法');
 if(c.slug&&!/^[A-Za-z0-9_-]{1,80}$/.test(c.slug))fail('URL标识只允许英文、数字、下划线及短横线');
 const clean=structuredClone(c);
 if(c.format==='elimination')delete clean.tieBreaks;
 else clean.tieBreaks=validateTieBreaks(c.tieBreaks===undefined?DEFAULT_TIE_BREAKS:c.tieBreaks);
 return clean;
}
export function providerSettings(c,count){
 c=validateSettings(c);const two=c.format==='swiss_cut',size=count?Math.ceil(count/c.groupCount):c.groupCapacity;
 if(count&&two&&(size>c.groupCapacity||Math.floor(count/c.groupCount)<=c.cut||Math.floor(count/c.groupCount)<c.swissRounds+1))fail('实际签到人数与分组、晋级数或轮数不符');
 const p=c.points,points={pts_for_match_win:p.win,pts_for_match_tie:p.tie,pts_for_game_win:p.gameWin,pts_for_game_tie:p.gameTie,pts_for_bye:p.bye};
 const tieBreaks=c.tieBreaks?criteria(c.tieBreaks,0):null;
 return{name:c.title,url:c.slug,description:c.description||'',game_name:c.game||'Beyblade X',tournament_type:c.format==='swiss'?'swiss':'single elimination',private:true,notifications:{upon_matches_open:false,upon_tournament_ends:false},registration_options:{open_signup:false},...(c.placementThrough?{match_options:{consolation_matches_target_rank:c.placementThrough}}:{}),group_stage_enabled:two,...(two?{group_stage_options:{stage_type:'swiss',group_size:size,participant_count_to_advance_per_group:c.cut,swiss_rounds:c.swissRounds,...points,tie_breaks:tieBreaks}}:c.format==='swiss'?{swiss_options:{rounds:c.swissRounds,...points},tie_breaks:tieBreaks}:{})};
}
