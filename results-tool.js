import {prepareRegular,prepareSlots,slotHeader} from './rankings/slot-import.mjs?v=20261228';
import {seasonReview,requireSettlement} from './rankings/settlement.mjs?v=20261228';
import {calculateRankings,validateResults,eventSettings,pointsFor,startNextSeason,multiplierLabel,resultKey} from './ranking.js?v=20261031-final-points';
const $=id=>document.getElementById(id);let config=null,rows=[],pending=null;
function message(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
function cell(text){const td=document.createElement('td');td.textContent=text;return td;}
function current(){if(!config)throw Error('赛季未载入，禁止导入或导出。');const start=$('start').value,end=$('end').value;if(start&&end&&start>end)throw Error('日期顺序无效。');if(!$('season-name').value.trim())throw Error('请输入赛季名称。');return {...config,name:$('season-name').value.trim(),startDate:start||null,endDate:end||null,status:$('status').value,results:rows};}
function showSettlement(c,ranking){
 const check=seasonReview(c,ranking);
 const report=['已录入 '+check.recorded+' 场 · '+ranking.length+' 位有积分选手'];
 if(ranking[8])report.push('第 8 位 '+ranking[7].total+' 分 · 第 9 位 '+ranking[8].total+' 分'+(check.tie?' · 同分，请人工复核名次及奖励。':''));
 if(!check.ended)report.push('赛季尚未结束，保留启用状态即可导出工作副本。');
 if(check.pending.length)report.push('待录入：'+check.pending.join('、'));
 if(check.partial.length)report.push('名单不完整或重复场次：'+check.partial.join('、'));
 if(check.pendingCorrections)report.push('待核实记录：'+check.pendingCorrections);
 if(check.ready)report.push('请人工核对名次、同分及更正。勾选仅用于本次导出或归档，不会自动发布。');
 $('settlement-report').textContent=report.join('\n');
 $('settlement-confirm').disabled=c.status!=='completed'||!check.ready;
}
function confirmSettlement(c) {
 const final=calculateRankings(c.results,c);
 requireSettlement(c,final,$('settlement-confirm').checked);
 return final;
}
function render(){
 $('settlement-confirm').checked=false;$('settlement-confirm').disabled=true;
 $('settlement-report').textContent='赛季设置或赛果仍待检查。';
 try{const c=current();const ranking=calculateRankings(rows,c);showSettlement(c,ranking);$('preview').replaceChildren(...ranking.map(p=>{const tr=document.createElement('tr');tr.append(cell(p.rank),cell(p.name+' ('+p.id+')'),cell(p.results.length),cell(p.total));return tr;}));$('result-records').replaceChildren(...rows.map(r=>{const tr=document.createElement('tr'),e=eventSettings(c,r.event_id);tr.append(cell(e.title+' ('+r.event_id+')'),cell(multiplierLabel(e.multiplier)),cell(r.display_name+' ('+r.player_id+')'),cell(r.placement??'—'),cell(r.attendance||'attended'),cell(pointsFor(r,c)));return tr;}));$('export').disabled=false;message(rows.length+' 条成绩记录；'+ranking.length+' 位有积分选手。当前赛季 '+c.id+'；历史赛季 '+(c.archives||[]).length+'。仅存于本页内存，请导出保存。');}catch(e){$('export').disabled=true;message(e.message,true);}}
function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function loadFields(){rows=config.results;$('season-id').textContent=config.id;$('season-name').value=config.name;$('start').value=config.startDate||'';$('end').value=config.endDate||'';$('status').value=config.status;pending=null;$('apply').disabled=true;render();}
function preview(candidate,candidateConfig,reason,onlyEvent=null){validateResults(candidate,candidateConfig);pending={rows:candidate,config:candidateConfig};const old=new Map(rows.map(r=>[resultKey(r,config),r]));$('change-preview').replaceChildren(...candidate.filter(r=>!onlyEvent || r.event_id===onlyEvent).map(r=>{const prior=old.get(resultKey(r,candidateConfig)),tr=document.createElement('tr');tr.append(cell(r.event_id),cell(r.player_id),cell(prior?pointsFor(prior,config):'新增'),cell(r.slot_awards?r.slot_awards.join(' + ')+' = '+pointsFor(r,candidateConfig):pointsFor(r,candidateConfig)),cell(prior?'替换原记录':'新增记录'));return tr;}));$('apply').disabled=false;message(reason+'：请检查变更预览，再点击「应用预览」。当前数据尚未改变。');}
$('slot-template').addEventListener('click',()=>download('gg-slot-results.csv',slotHeader+'\n','text/csv;charset=utf-8'));
function clearProposal(){
 pending=null;$('apply').disabled=true;$('change-preview').replaceChildren();
}
let generation=0;
for(const id of ['slot-players','slot-count']){
 $(id).addEventListener('input',()=>{generation++;if(pending?.slotImport)clearProposal()});
}
for(const input of ['csv','slot-csv']){
 $(input).addEventListener('change',async e=>{
  const file=e.target.files[0];if(!file)return;
  const request=++generation;
  clearProposal();
  try{
   if(file.size>5*1024*1024)throw Error('文件超过 5 MB。');
   const c=current(),text=await file.text();
   if(request!==generation)return;
   if(input==='slot-csv'){
    const players=$('slot-players').valueAsNumber,slots=$('slot-count').valueAsNumber;
    const response=await fetch('data/events.json',{cache:'no-cache'});
    if(!response.ok)throw Error('无法核实赛事日期。');
    const calendar=await response.json();
    if(request!==generation)return;
    const batch=prepareSlots(text,c,{players,slots,calendar});
    preview(batch.rows,batch.config,batch.key+' · '+players+' 人 / '+slots+' 个名额',batch.key);
    pending.slotImport=true;
   }else preview(prepareRegular(text,c),c,'CSV 合并');
  }catch(error){
   if(request!==generation)return;
   clearProposal();message('导入失败，原数据未改变：'+error.message,true);
  }finally{e.target.value=''}
 });
}
$('apply').addEventListener('click',()=>{if(!pending)return;rows=pending.rows;config={...pending.config,results:rows};pending=null;$('apply').disabled=true;$('change-preview').replaceChildren();render();});
for(const id of ['season-name','start','end','status'])$(id).addEventListener('change',()=>{generation++;clearProposal();render();});
$('template').addEventListener('click',()=>download('gg-results-template.csv','season_id,event_id,date,player_id,display_name,placement,participants,top_cut,attendance,final_points\n','text/csv;charset=utf-8'));
$('load-event').addEventListener('click',()=>{try{const c=current(),e=eventSettings(c,$('event-id').value.trim());$('event-title').value=e.title;$('multiplier').value=e.multiplier;$('top-cut-size').value=e.topCutSize??'';$('scoring-mode').value=e.scoringMode;$('eligible').value=String(e.eligible===true);$('discipline').value=e.discipline||'beyblade';message('已读取赛事设置；修改后先预览再应用。');}catch(e){message(e.message,true);}});
$('save-event').addEventListener('click',()=>{generation++;try{const c=current();if(c.status==='completed')throw Error('已完结赛季不可直接修改。');const id=$('event-id').value.trim();if(!id)throw Error('填写赛事 ID。');const top=$('top-cut-size').value;const e={...eventSettings(c,id),eligible:$('eligible').value==='true',discipline:$('discipline').value,title:$('event-title').value.trim()||id,multiplier:Number($('multiplier').value),topCutSize:top===''?null:Number(top),scoringMode:$('scoring-mode').value};if(e.eligible&&e.discipline!=='beyblade')throw Error('只有 GG Beyblade 赛事可以设为排名赛。');if(e.topCutSize!==null&&(!Number.isInteger(e.topCutSize)||e.topCutSize<0))throw Error('Top Cut 人数无效。');const candidate={...c,events:{...c.events,[id]:e}};preview(rows,candidate,'赛事设置变更（已有成绩将按新设置重算）');}catch(e){message(e.message,true);}});
$('export').addEventListener('click',()=>{try{if(pending)throw Error('先应用或重新载入，不能遗漏待确认的变更。');const c=current();validateResults(rows,c);if(c.status!=='draft'&&(!c.startDate||!c.endDate))throw Error('启用或完结前必须填写赛季起止日期。');if(c.status==='completed')c.finalRankings=confirmSettlement(c);else delete c.finalRankings;download('season.json',JSON.stringify(c,null,2)+'\n','application/json');message('已生成 season.json，包含全部历史赛季；尚未发布。请替换 GitHub 的 data/season.json 并提交。');}catch(e){message(e.message,true);}});
$('new-season').addEventListener('click',()=>{generation++;try{if(pending)throw Error('请先处理待确认变更。');const c=current();if(c.status==='completed')confirmSettlement(c);config=startNextSeason(c,$('new-id').value.trim(),$('new-name').value);loadFields();message('上一赛季最终排名及完整成绩已归档；新赛季为零分草案。请下载 season.json 保存全部历史，尚未发布。');}catch(e){message(e.message,true);}});
fetch('data/season.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('load');return r.json();}).then(c=>{validateResults(c.results,c);config=c;loadFields();}).catch(()=>{config=null;message('赛季载入失败，已禁止导入和导出，避免覆盖已有数据。',true);});
