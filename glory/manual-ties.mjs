// Only the authenticated organizer read includes these closed Swiss cohorts.
export function renderTieRulings(panel, current, save){
 const t=current.state, ties=current.manualTies||[];
 if(!panel||!t.tieBreaks)return;
 const make=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
 };
 const hint=panel.querySelector('p.muted');
 if(hint)hint.textContent='Swiss 积分与前三项同分指标由 Challonge 提供。人工裁定只在 Glory Go 生效。';
 if(!ties.length)return;
 const canSet=t.status==='live'&&t.apiGroups?.status==='live'&&!t.apiGroups?.dirty&&!t.apiGroups?.pendingSources?.length;
 const names=new Map(t.entries.map(e=>[e.id,e.name+(e.slot?' · '+e.slot:'')]));
 const block=make('div');block.dataset.manualTies='';
 for(const tie of ties){
  const order=[...(tie.order||tie.ids)];
  const card=make('details',null,'card');
  card.open=canSet&&tie.required&&!tie.order;
  const group='Group '+tie.group;
  const summary=group+' · 第 '+tie.start+'–'+(tie.start+order.length-1)+' 名';
  card.append(make('summary',summary+' · '+(tie.order?'已裁定':tie.required?'待裁定':'同分，沿用原排名')));
  card.append(make('p','Swiss 积分、相互胜场、Median-Buchholz 和净胜分均相同。'+(canSet?'按现场裁定调整顺序，排在前面的选手优先。':''),'muted'));
  const list=make('div');card.append(list);
  const draw=()=>{
   list.replaceChildren();
   order.forEach((id,i)=>{
    const row=make('div',null,'actions');
    const label=make('strong','#'+(tie.start+i)+' '+names.get(id));
    label.style.cssText='flex:1 1 8rem;overflow-wrap:anywhere';
    row.append(label);
    if(t.format==='swiss_cut'&&tie.start+i<=t.cut)row.append(make('span','晋级位','badge'));
    if(canSet)for(const [step,symbol] of [[-1,'↑'],[1,'↓']]){
     const btn=make('button',symbol);btn.type='button';
     btn.setAttribute('aria-label',(step<0?'上移 ':'下移 ')+names.get(id));
     btn.disabled=!order[i+step];btn.onclick=()=>{
      [order[i],order[i+step]]=[order[i+step],order[i]];draw();
     };
     row.append(btn);
    }
    list.append(row);
   });
  };
  draw();
  if(canSet){
   const submit=make('button',tie.order?'更新裁定':'确认同分顺序');
   submit.type='button';
   submit.onclick=async()=>{
    if(!confirm('确认 '+summary+' 的顺序？\n'+order.map((id,i)=>(tie.start+i)+'. '+names.get(id)).join('\n')))return;
    submit.disabled=true;
    try{await save({type:'manual_tie',key:tie.key,order:[...order]});}finally{submit.disabled=false;}
   };
   card.append(submit);
  }
  block.append(card);
 }
 panel.querySelector('h2')?.after(block);
 if(canSet&&ties.some(c=>c.required&&!c.order)){
  const actions=document.querySelector('.api-workflow .actions');
  const btn=make('button','处理同分裁定');btn.type='button';
  btn.onclick=()=>{document.querySelector('#tab-standings')?.click();block.scrollIntoView({block:'center'});};
  actions?.prepend(btn);
  for(const el of actions?.querySelectorAll('[data-source="api_final_prepare"], [data-source="api_finalize"]')||[])el.disabled=true;
 }
}
