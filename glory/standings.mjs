// Projection of the official standings response. Never sort, score or break ties here.
const fail=()=>{throw Error('CHALLONGE_INVALID_STANDINGS');};
const stageKey=(stage,groupId)=>stage+':'+(groupId??'');
export function normalizeStandings(response,entries,{now=()=>new Date().toISOString()}={}){
  if(!Array.isArray(response?.data)||response.data.length>50000||!Array.isArray(response.meta?.stages)||response.meta.stages.length>129||typeof response.meta.final_stage_ready!=='boolean')fail();
  const known=new Set(entries.map(e=>String(e.id))),keys=new Set();
  const stages=response.meta.stages.map(s=>{
    if(!['group','final'].includes(s.stage)||s.stage==='group'&&!/^\d+$/.test(String(s.group_id))||s.stage==='final'&&s.group_id!=null||typeof s.name!=='string'||s.name.length>160||!Array.isArray(s.columns)||s.columns.length>64)fail();
    const groupId=s.group_id==null?null:String(s.group_id),key=stageKey(s.stage,groupId),columns=new Set();
    if(keys.has(key))fail();keys.add(key);
    return{stage:s.stage,groupId,name:s.name,columns:s.columns.map(c=>{
      if(typeof c.key!=='string'||!c.key.length||c.key.length>100||typeof c.label!=='string'||c.label.length>160||columns.has(c.key))fail();columns.add(c.key);
      return{key:c.key,label:c.label};
    })};
  });
  const seen=new Set();
  const rows=response.data.map(item=>{
    const a=item?.attributes,id=String(item?.relationships?.participant?.data?.id??'');
    if(item?.type!=='standing'||!a||!known.has(id)||!['group','final'].includes(a.stage)||a.stage==='final'&&a.group_id!=null||a.stage==='group'&&!/^\d+$/.test(String(a.group_id))||a.rank!=null&&(!Number.isInteger(a.rank)||a.rank<1)||!a.stats||typeof a.stats!=='object'||Array.isArray(a.stats))fail();
    const groupId=a.group_id==null?null:String(a.group_id),key=stageKey(a.stage,groupId),unique=key+':'+id,stage=stages.find(s=>stageKey(s.stage,s.groupId)===key);
    if(!stage||seen.has(unique)||a.stage==='final'&&!response.meta.final_stage_ready)fail();seen.add(unique);
    const stats=Object.fromEntries(Object.entries(a.stats).map(([key,value])=>{if(typeof value!=='number'||!Number.isFinite(value))fail();return[key,value];}));
    if(stage.columns.some(c=>!Object.hasOwn(stats,c.key)))fail();
    return{participantId:id,stage:a.stage,groupId,rank:a.rank??null,stats};
  });
  return{available:true,source:'challonge-v2.1',fetchedAt:now(),finalStageReady:response.meta.final_stage_ready,stages,rows,stale:false};
}

export function standingsTables(standings,entries){
  if(!standings?.available)return [];
  const names=new Map(entries.map(e=>[String(e.id),e.displayName??e.name]));
  return standings.stages.map(stage=>({...stage,rows:standings.rows.filter(r=>r.stage===stage.stage&&r.groupId===stage.groupId).map(r=>({...r,name:names.get(r.participantId)??r.participantId}))}));
}

export function renderStandings(panel,t){
  if(!panel)return;
  const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!=null)el.textContent=String(text);if(className)el.className=className;return el;};
  const standings=t.remote?.standings;
  panel.replaceChildren(node('h2','Glory Go · 排名'));
  panel.append(node('p','名次、积分及同分排序均直接读取 Challonge；页面不自行计算排名。','muted'));
  if(!standings?.available){panel.append(node('p','排名暂未同步。可继续查看比分，或由主办方点击「刷新比赛及排名」重新核对。','empty-stage'));return;}
  const pending=standings.pendingRoundSync===true;
  if(pending||standings.stale){
    const warning=node('p',pending
      ?'比分逐场更新。标有「待本轮结束」的排名沿用上次 Challonge 同步结果，本轮结束后再更新。'
      :'本次排名读取未完成，以下保留上次成功同步的排名，可能已过时。请主办方核对后再确认晋级。','warning preview-warning');
    warning.setAttribute('role','status');panel.append(warning);
  }
  if(standings.fetchedAt)panel.append(node('p',(standings.stages.length>1?'各阶段最早排名同步时间：':'排名同步时间：')+standings.fetchedAt,'muted'));
  for(const stage of standingsTables(standings,t.remote.entries)){
    const section=node('section',null,'card');section.append(node('h3',stage.name+(stage.pendingRoundSync?' · 待本轮结束':'')));
    const scroll=node('div',null,'scroll'),table=node('table'),head=node('thead'),heading=node('tr');
    for(const label of ['Rank','Player',...stage.columns.map(c=>c.label)])heading.append(node('th',label));
    head.append(heading);table.append(head);const body=node('tbody');
    for(const row of stage.rows){const tr=node('tr');tr.append(node('td',row.rank??'—'),node('td',row.name));for(const c of stage.columns)tr.append(node('td',row.stats[c.key]??'—'));body.append(tr);}
    table.append(body);scroll.append(table);section.append(scroll);if(!stage.rows.length)section.append(node('p','原引擎尚未返回此阶段排名。','muted'));panel.append(section);
  }
  if(!standings.stages.length)panel.append(node('p','原引擎尚未返回排名。','empty-stage'));
}
