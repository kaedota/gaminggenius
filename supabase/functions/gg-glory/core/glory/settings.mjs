const fail=c=>{throw Error(c);};
export function validateSettings(c){
 if(!c||typeof c.title!=='string'||!c.title.trim()||c.title.length>120)fail('赛事名称须为1–120字');
 if(!['swiss_cut','swiss','elimination'].includes(c.format))fail('无效赛制');
 for(const [key,min,max]of [['groupCount',1,128],['groupCapacity',2,4096],['cut',1,4095],['swissRounds',1,20],['targetScore',1,100],['finalTargetScore',1,100],['placementThrough',0,16]])if(!Number.isInteger(c[key])||c[key]<min||c[key]>max)fail(key+' 设置不合法');
 if(c.format==='swiss_cut'&&c.cut>=c.groupCapacity)fail('晋级人数须小于每组人数');
 if(c.format==='elimination'&&c.groupCount!==1)fail('单阶段淘汰赛不设Swiss分组');
 if(Object.keys(c.groupCuts||{}).length||Object.keys(c.groupCapacities||{}).length)fail('Challonge统一设定每组人数和晋级数，不支持每组不同设置');
 for(const k of ['win','tie','gameWin','gameTie','bye'])if(!Number.isFinite(c.points?.[k])||c.points[k]<0||c.points[k]>10000)fail('积分设置不合法');
 if(c.slug&&!/^[A-Za-z0-9_-]{1,80}$/.test(c.slug))fail('URL标识只允许英文、数字、下划线及短横线');
 return structuredClone(c);
}
export function providerSettings(c,count){
 validateSettings(c);const two=c.format==='swiss_cut',size=count?Math.ceil(count/c.groupCount):c.groupCapacity;
 if(count&&two&&(size>c.groupCapacity||Math.floor(count/c.groupCount)<=c.cut||Math.floor(count/c.groupCount)<c.swissRounds+1))fail('实际签到人数与分组、晋级数或轮数不符');
 const p=c.points,points={pts_for_match_win:p.win,pts_for_match_tie:p.tie,pts_for_game_win:p.gameWin,pts_for_game_tie:p.gameTie,pts_for_bye:p.bye};
 return{name:c.title,url:c.slug,description:c.description||'',game_name:c.game||'Beyblade X',tournament_type:c.format==='swiss'?'swiss':'single elimination',private:true,notifications:{upon_matches_open:false,upon_tournament_ends:false},registration_options:{open_signup:false},...(c.placementThrough?{match_options:{consolation_matches_target_rank:c.placementThrough}}:{}),group_stage_enabled:two,...(two?{group_stage_options:{stage_type:'swiss',group_size:size,participant_count_to_advance_per_group:c.cut,swiss_rounds:c.swissRounds,...points}}:c.format==='swiss'?{swiss_options:{rounds:c.swissRounds,...points}}:{})};
}
