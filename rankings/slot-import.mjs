// This optional path takes one complete, independently counted event roster.
// Regular / correction CSVs continue to use the original single-row importer.
import {parseCSV,upsertResults,pointsFor} from '../ranking.js?v=20261031-final-points';

export const slotHeader='season_id,event_id,date,player_id,display_name,slot,placement,participants,top_cut,attendance';

function validGGCode(code) {
  const n=Number(code?.slice(3));
  return Number.isSafeInteger(n) && n>0 && code==='GG-'+String(n).padStart(4,'0');
}

export function prepareSlots(text,season,{players,slots,calendar}) {
  if (!Number.isSafeInteger(players)||players<1||!Number.isSafeInteger(slots)||slots<players)
    throw Error('请先按主办方原始名单填写去重人数和总名额数。');
  const header=text.replace(/^\uFEFF/,'').split(/[\r\n]/,1)[0];
  if(header!==slotHeader)throw Error('请使用逐名额模板，不得包含预填总分或额外字段。');
  // The general CSV parser defaults empty attendance to attended. A complete
  // slot roster must state it explicitly even for a non-scoring entry.
  if(text.split(/[\r\n]/).some(line=>/,\s*(?:"\s*")?\s*$/.test(line)))
    throw Error('每个名额都必须明确填写出席状态。');
  const input=parseCSV(text);
  if(input.length!==slots)throw Error('逐名额行数不符，请导入整场名单。');
  const {event_id:key,date}=input[0], cfg=season.events[key];
  if (cfg?.perSlotAwards!==true || cfg.allowFinalPoints!==true ||
      cfg.eligible!==true || cfg.discipline!=='beyblade'||cfg.scoringMode!=='final-event'||![1,2].includes(cfg.multiplier))
    throw Error('该场尚未获准逐名额合计。');
  const event=calendar.find(e=>e.id===key);
  if(!event?.startDate || date<event.startDate || date>(event.endDate||event.startDate))
    throw Error('请核对官网场次和比赛日期。');
  if((cfg.participants??players)!==players || (cfg.slots??slots)!==slots)
    throw Error('人数或名额数与已核准的赛事设置不符。');
  const groups=new Map(),medals=new Set();
  for(const [i,row] of input.entries()) {
    const fail=reason=>{throw Error('第 '+(i+2)+' 行：'+reason);};
    if(row.season_id!==season.id||row.event_id!==key||row.date!==date||row.participants!==players)
      fail('赛季、场次、日期和去重人数必须一致。');
    if(!validGGCode(row.player_id)||!row.display_name || /[\r\n@]/.test(row.display_name))
      fail('请使用 GG ID 和公开昵称。');
    if(!/^[1-9]\d*$/.test(row.slot)||Number(row.slot)>slots)fail('使用从 1 开始的名额序号。');
    const entries=groups.get(row.player_id)||[];
    if(entries.some(e=>e.slot===row.slot))fail('同一选手的名额序号重复。');
    if(entries.length && entries[0].display_name!==row.display_name)fail('昵称不同，请核对 GG ID。');
    if(!['attended','registered','no_show','disqualified'].includes(row.attendance))fail('出席状态不能为空。');
    if(row.attendance!=='attended'){
      if(row.placement!==null || row.top_cut)fail('未参赛或取消资格的名额不能有名次或晋级标记。');
    }else{
      if(typeof row.top_cut!=='boolean')fail('请明确填写 true 或 false，不推测晋级。');
      if(row.placement!==null){
        if(!Number.isSafeInteger(row.placement)||row.placement<1||row.placement>players)fail('名次超出范围，非决赛名次可留空。');
        if(row.placement<=3){
          if(!row.top_cut||medals.has(row.placement))fail('请核对前三名是否重复或未标晋级。');
          medals.add(row.placement);
        }
        if(Number.isInteger(cfg.topCutSize) && row.top_cut!==(row.placement<=cfg.topCutSize))fail('晋级标记与确认的 Top Cut 不符。');
      }
    }
    entries.push(row);groups.set(row.player_id,entries);
  }
  if(groups.size!==players)throw Error('名单去重人数不足或过多。');
  for (const prior of season.results) {
    if(prior.event_id===key && !groups.has(prior.player_id))throw Error('本批名单遗漏已录入选手，无法自动移除旧记录。');
  }
  const combined=[];
  for(const [player_id,entries] of groups){
    entries.sort((a,b)=>Number(a.slot)-Number(b.slot));
    if(entries.some((r,i)=>Number(r.slot)!==i+1))throw Error('同一选手的名额序号必须从 1 连续排列。');
    const attended=entries.filter(r=>r.attendance==='attended');
    const awards=entries.map(r=>pointsFor(r,season));
    const places=attended.map(r=>r.placement).filter(Number.isInteger);
    combined.push({season_id:season.id,event_id:key,date,player_id,display_name:entries[0].display_name,
      participants:players,attendance:attended.length?'attended':entries[0].attendance,
      placement:places.length?Math.min(...places):null,top_cut:attended.some(r=>r.top_cut),
      slot_awards:awards,final_points:awards.reduce((sum,n)=>sum+n,0)});
  }
  const config={...season,events:{...season.events,[key]:{...cfg,participants:players,slots}}};
  const rows=upsertResults(season.results,combined,config);
  return {key,config:{...config,results:rows},rows,combined};
}

// Keep manual summary imports available until the first complete slot ledger.
// Once a breakdown exists, corrections must preserve that event's whole ledger.
export function prepareRegular(text,season) {
  const incoming=parseCSV(text);
  const locked=new Set(season.results.filter(r=>Array.isArray(r.slot_awards)).map(r=>r.event_id));
  for(const r of incoming){
    if(season.id==='season-01' && !validGGCode(r.player_id))throw Error('请使用有效 GG ID，避免同一选手重复计分。');
    if(locked.has(r.event_id))throw Error('该场已含逐名额得分，须用完整逐名额模板更正。');
    if(season.events[r.event_id]?.perSlotAwards===true && !Number.isSafeInteger(r.final_points))
      throw Error('该场请使用完整逐名额模板，或填入已核实的 final_points。');
  }
  return upsertResults(season.results,incoming,season);
}
