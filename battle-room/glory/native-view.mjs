// Glory Go owns every match view. This module only projects engine-returned data.
// No remote tournament HTML, iframe, pairing, ranking or advancement algorithm.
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
  if(!groups.has(group))groups.set(group,{id:group,label:stage==='swiss'?(group==='unknown'?'引擎暂未返回组别':'Group '+(labels.get(group)||group)):'淘汰赛 / 排位赛',rounds:[]});
  const entry=groups.get(group);let round=entry.rounds.find(r=>r.number===m.round);
  if(!round){round={number:m.round,matches:[]};entry.rounds.push(round);}round.matches.push({...m});
 }
 for(const g of groups.values())g.rounds.sort((a,b)=>a.number-b.number);
 return [...groups.values()];
}
export function nativeTournamentViews(panels,t,{renderMatch}={}){
 const node=(tag,text,className)=>{const el=document.createElement(tag);if(text!=null)el.textContent=text;if(className)el.className=className;return el;};
 for(const [key,stage]of[['groups','swiss'],['finals','elimination']]){
  const panel=panels[key];if(!panel)continue;panel.replaceChildren();
  panel.append(node('h2',key==='groups'?'Glory Go · 小组赛':'Glory Go · 淘汰赛'));
  if(key==='groups'&&t.remote?.state==='pending'&&t.nativePrepared){
   panel.append(node('p','原引擎返回的开赛前对手预览 · 尚未开赛','badge'));
   for(const g of t.nativePrepared.previewGroups||[]){
    const section=node('section',null,'card');section.append(node('h3','Group '+(g.groupIndex<26?String.fromCharCode(65+g.groupIndex):g.groupIndex+1)));
    const board=node('div',null,'round-board'),round=node('section',null,'round-column');round.append(node('h4','Swiss 1 · 预览'));
    for(const m of g.matches){const card=node('article',null,'match preview-match');for(const [i,p]of m.players.entries())card.append(node('p',(i?'VS · ':'')+(p.name||'BYE')));round.append(card);}
    board.append(round);section.append(board);panel.append(section);
   }
   const start=node('button','确认预览 · 开始比赛');start.type='button';start.dataset.source='native_start';panel.append(start);continue;
  }
  const groups=stageGroups(t,stage);
  if(!groups.length){panel.append(node('p',key==='groups'?'还没有引擎对阵。请在「参赛名单」保存真实分组并预览对手；验证未完成时不会显示假对阵。':'等待原引擎返回晋级选手和淘汰赛对阵。','empty-stage'));continue;}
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
