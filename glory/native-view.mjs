import {renderStandings} from './standings.mjs?v=20261214-score-sync';
import {inspectNativePreview} from './preview-check.mjs';
// Glory Go owns every match view. This module only projects engine-returned data.
// No remote tournament HTML, iframe, pairing, ranking or advancement algorithm.
const groupLabel=value=>'Group '+String(value).replace(/^Group\s+/i,'');
export function apiGroupsMode(t){return t.engineMode==='api-groups'||t.apiGroups?.mode==='challonge-api-groups';}
export function stageGroups(t,stage){
 const remote=t.remote;if(!remote||!Array.isArray(remote.matches))return [];
 const membership=new Map(),labels=new Map();
 for(const [index,g]of(t.nativePrepared?.groups||t.nativeObserved?.groups||[]).entries()){
  const label=g.label||String.fromCharCode(65+index);labels.set(String(g.id),label);
  for(const e of g.entries||[])membership.set(String(e.id),String(g.id));
 }
 for(const e of remote.entries||[])if(e.groupId!=null&&!membership.has(e.id))membership.set(e.id,String(e.groupId));
 const groups=new Map();
 for(const m of remote.matches.filter(m=>m.stage===stage)){
  const inferred=membership.get(m.a),group=stage==='swiss'?String(m.groupId??(inferred&&(!m.b||membership.get(m.b)===inferred)?inferred:'unknown')):'final';
  if(!groups.has(group))groups.set(group,{id:group,label:stage==='swiss'?(group==='unknown'?'引擎暂未返回组别':groupLabel(labels.get(group)||group)):'淘汰赛 / 排位赛',rounds:[]});
  const entry=groups.get(group);let round=entry.rounds.find(r=>r.number===m.round);
  if(!round){round={number:m.round,matches:[]};entry.rounds.push(round);}round.matches.push({...m});
 }
 for(const g of groups.values())g.rounds.sort((a,b)=>a.number-b.number);
 return [...groups.values()];
}
export function apiPreviewGroups(t,stage){
 return stageGroups(t,stage).map(g=>({...g,rounds:g.rounds.filter(r=>r.number===1)})).filter(g=>g.rounds.some(r=>r.matches.length));
}
export function apiPreviewConflicts(t){
 const entries=new Map((t.entries||[]).map(e=>[String(e.id),e]));
 const pairs=new Map(),conflicts=[];
 for(const m of t.remote?.matches||[]){
  if(m.stage!==(t.format==='elimination'?'elimination':'swiss')||m.round!==1||!m.b)continue;
  const a=entries.get(String(m.a)),b=entries.get(String(m.b));
  if(!a?.playerId||!b?.playerId)continue;
  const description={group:m.groupId,matchId:m.id,players:[a,b].map(e=>e.name+(e.slot?' · '+e.slot:''))};
  if(a.playerId===b.playerId){conflicts.push({type:'SELF_MATCH',matches:[description]});continue;}
  const key=JSON.stringify([a.playerId,b.playerId].sort()),prior=pairs.get(key);
  if(prior)conflicts.push({type:'REPEATED_OPPONENT',matches:[prior,description]});else pairs.set(key,description);
 }
 return conflicts;
}
export function nativeTournamentViews(panels,t,{renderMatch}={}){
 renderStandings(panels.standings,t);
 const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(className)el.className=className;return el;};
 for(const [key,stage]of[['groups','swiss'],['finals','elimination']]){
  const panel=panels[key];if(!panel)continue;panel.replaceChildren();
  panel.append(node('h2',key==='groups'?'Glory Go · 小组赛':'Glory Go · 淘汰赛'));
  const api=apiGroupsMode(t),apiStatus=t.apiGroups?.status,direct=t.format==='elimination';
  const preparing=api&&(key===(direct?'finals':'groups')&&apiStatus==='prepared'||key==='finals'&&apiStatus==='final_prepared');
  if(preparing){
   const edit=node('button',direct?'返回名单 · 调整签位':key==='groups'?'返回名单 · 调整分组／位置':'查看晋级名单');edit.type='button';edit.onclick=()=>document.querySelector(direct||key==='groups'?'#tab-participants':'#tab-standings')?.click();panel.append(edit);
   if(t.apiGroups.pendingSources?.length){panel.append(node('p','上次创建结果尚待核对，暂未取得完整的真实对阵。请先只读核对上次结果。','preview-warning'));continue;}
   if(t.apiGroups.dirty){
    const warning=node('p','分组、顺序或赛事设置已变更，旧预览已失效。请返回名单重新生成对手，再确认开赛。','preview-warning');warning.setAttribute('role','status');panel.append(warning);continue;
   }
   const groups=apiPreviewGroups(t,stage),hasSource=direct||key==='groups'?t.apiGroups.sources?.length:t.apiGroups.finalSource?.slug;
   if(!hasSource||!t.apiGroups.previewFingerprint||!groups.length){panel.append(node('p','尚未取得完整的真实首轮对阵，请先完成生成并核对结果。','empty-stage'));continue;}
   panel.append(node('p','Challonge 已生成实际对阵，Glory Go 尚未开赛；确认后才开放录分。','badge'));
   const conflicts=direct||key==='groups'?apiPreviewConflicts(t):[];
   for(const conflict of conflicts){
    const warning=node('p',(conflict.type==='SELF_MATCH'?'同一选手的两个 Slot 遇到自己：':'两个 Slot 遇到相同对手：')+conflict.matches.map(m=>groupLabel(m.group)+' · '+m.players.join(' VS ')).join(' / ')+'。可返回名单调整后重新生成预览。','preview-warning');warning.setAttribute('role','status');panel.append(warning);
   }
   const entries=new Map(t.entries.map(e=>[String(e.id),e]));
   const display=id=>{const e=entries.get(String(id));return e?e.name+(e.slot?' · '+e.slot:''):String(id);};
   for(const g of groups){
    const section=node('section',null,'engine-group');section.append(node('h3',g.label));
    const board=node('div',null,'round-board'),column=node('section',null,'card round-column');column.append(node('h4',key==='groups'?'Swiss 1 · 预览':'Round 1 · 预览'));
    for(const m of g.rounds.flatMap(r=>r.matches)){
     const card=node('article',null,'match preview-match');card.dataset.matchId=m.id;
     card.append(node('p',display(m.a)),node('p',m.b?'VS · '+display(m.b):'BYE · 原引擎轮空'));
     column.append(card);
    }
    board.append(column);section.append(board);panel.append(section);
   }
   if(!groups.length)panel.append(node('p','原引擎尚未返回可确认的首轮对阵，请重新读取。','empty-stage'));
   const start=node('button',key==='groups'?'确认预览 · 开始比赛':'确认预览 · 开始淘汰赛');start.type='button';start.dataset.source=direct||key==='groups'?'api_start':'api_final_start';start.dataset.previewFingerprint=t.apiGroups.previewFingerprint;start.disabled=!groups.length||conflicts.some(c=>c.type==='SELF_MATCH');panel.append(start);continue;
  }
  if(key==='groups'&&t.remote?.state==='pending'&&t.nativePrepared){
   panel.append(node('p','原引擎返回的开赛前对手预览 · 尚未开赛','badge'));
   const conflicts=inspectNativePreview(t);
   for(const conflict of conflicts){
    const warning=node('p',(conflict.type==='SELF_MATCH'?'同一选手的两个 Slot 遇到自己：':'两个 Slot 遇到相同对手：')+conflict.matches.map(m=>'Group '+String.fromCharCode(65+m.group)+' · '+m.players.join(' VS ')).join(' / ')+'。可返回参赛名单调整组别或位置，再重新预览。','preview-warning');
    warning.setAttribute('role','status');panel.append(warning);
   }
   const edit=node('button','返回名单 · 调整分组／位置');edit.type='button';edit.onclick=()=>document.querySelector('#tab-participants')?.click();panel.append(edit);
   for(const g of t.nativePrepared.previewGroups||[]){
    const section=node('section',null,'card');section.append(node('h3','Group '+(g.groupIndex<26?String.fromCharCode(65+g.groupIndex):g.groupIndex+1)));
    const board=node('div',null,'round-board'),round=node('section',null,'round-column');round.append(node('h4','Swiss 1 · 预览'));
    for(const m of g.matches){const card=node('article',null,'match preview-match');for(const [i,p]of m.players.entries())card.append(node('p',(i?'VS · ':'')+(p.name||'BYE')));round.append(card);}
    board.append(round);section.append(board);panel.append(section);
   }
   const start=node('button','确认预览 · 开始比赛');start.type='button';start.dataset.source='native_start';start.disabled=conflicts.some(c=>c.type==='SELF_MATCH');panel.append(start);continue;
  }
  const groups=stageGroups(t,stage);
  if(!groups.length){panel.append(node('p',direct?(key==='groups'?'本赛事采用单阶段淘汰赛，请查看「淘汰赛」。':'请在「参赛名单」核对签到与签位，然后生成真实淘汰赛预览。'):key==='groups'?(api?'还没有引擎对阵。请在「参赛名单」分组后生成真实对手预览。':'还没有引擎对阵。请在「参赛名单」保存真实分组并预览对手；验证未完成时不会显示假对阵。'):'等待原引擎返回晋级选手和淘汰赛对阵。','empty-stage'));continue;}
  for(const g of groups){
   const section=node('section',null,'engine-group');section.append(node('h3',g.label));const board=node('div',null,'round-board');
   const columns=stage==='swiss'?Array.from({length:Math.max(t.swissRounds||0,...g.rounds.map(r=>r.number))},(_,i)=>g.rounds.find(r=>r.number===i+1)||{number:i+1,matches:[]}):g.rounds;
   for(const r of columns){
    const column=node('section',null,'card round-column');column.append(node('h4',(stage==='swiss'?'Swiss ':'Round ')+r.number));
    if(!r.matches.length)column.append(node('p','原引擎尚未生成此轮对阵','muted'));
    for(const m of r.matches){
     if(renderMatch){const template=document.createElement('template');template.innerHTML=renderMatch(m);column.append(template.content);}
     else{const card=node('article',null,'match');card.append(node('p',[m.a,m.b||'BYE'].join(' VS ')));column.append(card);}
    }
    board.append(column);
   }
   section.append(board);panel.append(section);
  }
 }
}
