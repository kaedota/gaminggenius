export const DEFAULT_TIE_BREAKS=Object.freeze(['wins_vs_tied','median_buchholz','points_difference','manual']);
const criteria=[['wins_vs_tied','Wins vs Tied Participants · 同分选手间胜场'],['median_buchholz','Median-Buchholz system · 中位布赫兹'],['points_difference','Points Difference · 得分差'],['points_scored','Points Scored · 总得分']];
const providerNames={'match wins vs tied':'wins_vs_tied','median buchholz':'median_buchholz','points difference':'points_difference','points scored':'points_scored'};
const standingsNames={match_wins_vs_tied:'wins_vs_tied',median_buchholz:'median_buchholz',points_difference:'points_difference',points_scored:'points_scored'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=value=>criteria.find(([id])=>id===value)?.[1]||(value==='manual'?'Manual Tie Break · 主办方在 Glory Go 裁定':String(value));
const tieFields=['tieBreak1','tieBreak2','tieBreak3','tieBreak4'];
const metricIds=criteria.map(([id])=>id);
export function validTieBreaks(value){
 return Array.isArray(value)&&value.length===4&&new Set(value).size===4&&
  tieFields.every((_,i)=>metricIds.includes(value[i])||(i===3&&value[i]==='manual'));
}
export function tieBreaksFromForm(data){
 const result=tieFields.map(key=>data[key]);
 if(!validTieBreaks(result))throw Error('INVALID_TIE_BREAKS');
 return result;
}
// The draft is saved independently of any later readback from Challonge.
export function swissSaveNotice(config,saved){
 if(!config||config.format==='elimination')return '';
 if(config.format!==saved?.format||config.swissRounds!==saved?.swissRounds)
  return 'Swiss 轮数未通过保存核对。提交了 '+config.swissRounds+' 轮，读回 '+(saved?.swissRounds??'未知')+' 轮。请检查赛事设置后再生成对手。';
 if(JSON.stringify(config.tieBreaks)!==JSON.stringify(saved.tieBreaks))
  return '读回的同分顺序与提交值不同。请检查赛事设置后再生成对手。';
 return '已保存 Swiss '+saved.swissRounds+' 轮及同分顺序。生成预览时会核对 Challonge 设置。';
}
const swissSignature=form=>JSON.stringify(['format','swissRounds',...tieFields].map(name=>form.elements[name]?.value));
export const hasSwissChanges=form=>Boolean(form?.dataset?.initialSwiss&&form.dataset.initialSwiss!==swissSignature(form));
export function swissRoundSummary(t){
 if(t.format==='elimination'||!Number.isInteger(t.swissRounds))return '';
 const sources=(t.apiGroups?.sources||[]).filter(s=>s.kind==='swiss');
 const prefix='Swiss '+t.swissRounds+' 轮';
 if(t.apiGroups?.dirty)return prefix+' · 待重新预览';
 if(!sources.length)return prefix;
 const rounds=sources.map(s=>s.remote?.settings?.swiss?.rounds);
 if(rounds.some(n=>n==null||n===''))return prefix+' · 等待引擎确认轮数';
 const mismatch=rounds.some(n=>Number(n)!==t.swissRounds);
 if(mismatch)return prefix+' · 引擎轮数不符，请核对设置';
 if(sources.some(s=>s.remote?.matches?.some(m=>m.round>t.swissRounds)))return prefix+' · 引擎出现额外轮次，请核对赛程';
 return prefix;
}
export function tieBreakStatus(t={}){
 if(t.format==='elimination')return null;
 const configured=validTieBreaks(t.tieBreaks),readback=t.remote?.settings?.swissTieBreaks;
 const dirty=t.apiGroups?.dirty===true,verified=configured&&!dirty&&readback?.verified===true&&JSON.stringify(readback.order)===JSON.stringify(t.tieBreaks);
 const sourceStatus=(source)=>{const raw=source.remote?.settings?.tieBreaks;if(Array.isArray(raw)&&raw.length)return{label:source.label||'Swiss',order:raw,origin:'原引擎回读'};const standings=source.remote?.standings,columns=standings?.available===true&&!standings.stale?standings.stages?.find(stage=>stage.stage==='final')?.columns:[],order=columns?.map(column=>standingsNames[column.key]).filter(Boolean)||[];return{label:source.label||'Swiss',order,origin:order.length?'原引擎排名列回读':'原引擎回读'};};
 const sources=(t.apiGroups?.sources||[]).filter(source=>source.kind!=='elimination').map(sourceStatus);
 if(!sources.length&&t.remote)sources.push(sourceStatus({remote:t.remote}));
 const confirmed=t.tieBreaks?.[3]==='manual'
  ?'原引擎已核对前三项 Swiss 同分顺序。第 4 项由主办方在 Glory Go 裁定。'
  :'原引擎已核对全部四项 Swiss 同分顺序。四项仍相同时，按 Challonge 官方名次排序。';
 return{verified,message:!t.id?'生成对手预览时会提交原引擎，尚待实际回读核对。':!configured?'本场未保存新的同分设置，沿用原引擎现有规则。':dirty?'同分设置或分组已更改，须重新生成并核对预览。':verified?confirmed:'已保存的同分顺序尚待原引擎回读核对。',sources};
}
export function renderTieBreakStatus(t={}){
 const status=tieBreakStatus(t);if(!status)return'';
 return `<div data-tie-break-status><p class="muted" data-tie-break-message>${esc(status.message)}</p>${status.sources.map(source=>`<p class="muted">${esc(source.label)} ${esc(source.origin)}：${Array.isArray(source.order)&&source.order.length?source.order.map(value=>esc(label(providerNames[value]||value))).join(' → '):'暂未返回同分顺序。'}</p>`).join('')}</div>`;
}
export function renderTieBreakFields(t={}){
 const order=validTieBreaks(t.tieBreaks)?t.tieBreaks:DEFAULT_TIE_BREAKS;
 const fields=order.map((value,index)=>{
  const choices=index===3?[...metricIds,'manual']:metricIds;
  const options=choices.map(id=>`<option value="${id}" ${value===id?'selected':''}>${esc(label(id))}</option>`).join('');
  return `<label>#${index+1}<select name="${tieFields[index]}" aria-label="Tie Break ${index+1}" ${t.format==='elimination'?'disabled':''}>${options}</select></label>`;
 }).join('');
 return `<details data-tie-breaks-editor ${t.format==='elimination'?'hidden':''}><summary>Advanced Options · Tie Breaks / 同分排序</summary><label>Rank by · 排名依据<input value="Swiss system points · Swiss 系统积分" readonly aria-label="Rank by"></label><div class="grid">${fields}</div><p class="muted">依次比较第 1 至 4 项。选择重复指标时会自动调整顺序。</p><p class="muted">第 4 项可选人工裁定或自动指标。四项自动指标仍相同时，按 Challonge 官方名次排序。</p>${renderTieBreakStatus(t)}</details>`;
}
export function initializeTieBreakFields(form){
 const editor=form?.querySelector('[data-tie-breaks-editor]');if(!editor)return;
 if(!form.dataset.initialSwiss){
  form.dataset.initialSwiss=swissSignature(form);
  const hint=form.querySelector('[data-swiss-unsaved]');
  if(hint){
   const update=()=>{hint.hidden=!hasSwissChanges(form);};
   form.addEventListener('input',update);
   form.addEventListener('change',update);
  }
 }
 const inputs=[...editor.querySelectorAll('select')];
 const note=editor.querySelector('[data-tie-break-message]'),initialMessage=note?.textContent;
 const initialOrder=inputs.map(input=>input.value);
 for(const input of inputs){
  if(input.dataset.tieBreakBound)continue;
  input.dataset.tieBreakBound='true';
  input.dataset.previous=input.value;
  input.addEventListener('change',()=>{
   const old=input.dataset.previous,duplicate=inputs.find(other=>other!==input&&other.value===input.value);
   // Manual may only be last. When replacing it with an existing metric,
   // use the previously unused metric for the vacated priority.
   if(duplicate)duplicate.value=old==='manual'?metricIds.find(id=>!inputs.some(other=>other.value===id)):old;
   inputs.forEach(other=>other.dataset.previous=other.value);
   if(note)note.textContent=inputs.every((other,i)=>other.value===initialOrder[i])?initialMessage:'同分顺序已调整。保存后须重新生成并核对预览。';
  });
 }
 const hidden=form.elements.format?.value==='elimination';editor.hidden=hidden;inputs.forEach(input=>input.disabled=hidden);
}
