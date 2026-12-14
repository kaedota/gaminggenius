export const DEFAULT_TIE_BREAKS=Object.freeze(['wins_vs_tied','median_buchholz','points_difference','manual']);
const criteria=[['wins_vs_tied','Wins vs Tied Participants · 同分选手间胜场'],['median_buchholz','Median-Buchholz system · 中位布赫兹'],['points_difference','Points Difference · 得分差']];
const providerNames={'match wins vs tied':'wins_vs_tied','median buchholz':'median_buchholz','points difference':'points_difference'};
const standingsNames={match_wins_vs_tied:'wins_vs_tied',median_buchholz:'median_buchholz',points_difference:'points_difference'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=value=>criteria.find(([id])=>id===value)?.[1]||(value==='manual'?'Manual Tie Break · 主办方在 Glory Go 裁定':String(value));
export function validTieBreaks(value){return Array.isArray(value)&&value.length===4&&value[3]==='manual'&&new Set(value.slice(0,3)).size===3&&value.slice(0,3).every(id=>criteria.some(([key])=>key===id));}
export function tieBreaksFromForm(data){const result=[data.tieBreak1,data.tieBreak2,data.tieBreak3,'manual'];if(!validTieBreaks(result))throw Error('INVALID_TIE_BREAKS');return result;}
export function tieBreakStatus(t={}){
 if(t.format==='elimination')return null;
 const configured=validTieBreaks(t.tieBreaks),readback=t.remote?.settings?.swissTieBreaks;
 const dirty=t.apiGroups?.dirty===true,verified=configured&&!dirty&&readback?.verified===true&&JSON.stringify(readback.order)===JSON.stringify(t.tieBreaks);
 const sourceStatus=(source)=>{const raw=source.remote?.settings?.tieBreaks;if(Array.isArray(raw)&&raw.length)return{label:source.label||'Swiss',order:raw,origin:'原引擎回读'};const standings=source.remote?.standings,columns=standings?.available===true&&!standings.stale?standings.stages?.find(stage=>stage.stage==='final')?.columns:[],order=columns?.map(column=>standingsNames[column.key]).filter(Boolean)||[];return{label:source.label||'Swiss',order,origin:order.length?'原引擎排名列回读':'原引擎回读'};};
 const sources=(t.apiGroups?.sources||[]).filter(source=>source.kind!=='elimination').map(sourceStatus);
 if(!sources.length&&t.remote)sources.push(sourceStatus({remote:t.remote}));
 return{verified,message:!t.id?'生成对手预览时会提交原引擎；尚待实际回读核对。':!configured?'本场未保存新的同分设置，沿用原引擎现有规则。':dirty?'同分设置或分组已更改，须重新生成并核对预览。':verified?'原引擎已核对前三项 Swiss 同分顺序；第4项由主办方在 Glory Go 裁定。':'已保存的同分顺序尚待原引擎回读核对。',sources};
}
export function renderTieBreakStatus(t={}){
 const status=tieBreakStatus(t);if(!status)return'';
 return `<div data-tie-break-status><p class="muted" data-tie-break-message>${esc(status.message)}</p>${status.sources.map(source=>`<p class="muted">${esc(source.label)} ${esc(source.origin)}：${Array.isArray(source.order)&&source.order.length?source.order.map(value=>esc(label(providerNames[value]||value))).join(' → '):'暂未返回同分顺序。'}</p>`).join('')}</div>`;
}
export function renderTieBreakFields(t={}){
 const order=validTieBreaks(t.tieBreaks)?t.tieBreaks:DEFAULT_TIE_BREAKS;
 return `<details data-tie-breaks-editor ${t.format==='elimination'?'hidden':''}><summary>Advanced Options · Tie Breaks / 同分排序</summary><label>Rank by · 排名依据<input value="Swiss system points · Swiss 系统积分" readonly aria-label="Rank by"></label><div class="grid three">${order.slice(0,3).map((value,index)=>`<label>#${index+1}<select name="tieBreak${index+1}" aria-label="Tie Break ${index+1}" ${t.format==='elimination'?'disabled':''}>${criteria.map(([id,text])=>`<option value="${id}" ${value===id?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`).join('')}</div><label>#4<input value="Manual Tie Break · 主办方在 Glory Go 裁定" readonly aria-label="Tie Break 4"></label><p class="muted">依次使用前三项；仍同分时由主办方裁定。更改顺序后，须重新生成并核对预览。</p>${renderTieBreakStatus(t)}</details>`;
}
export function initializeTieBreakFields(form){
 const editor=form?.querySelector('[data-tie-breaks-editor]');if(!editor)return;
 const inputs=[...editor.querySelectorAll('select')];
 for(const input of inputs){if(input.dataset.tieBreakBound)continue;input.dataset.tieBreakBound='true';input.dataset.previous=input.value;input.addEventListener('change',()=>{const old=input.dataset.previous,duplicate=inputs.find(other=>other!==input&&other.value===input.value);if(duplicate)duplicate.value=old;inputs.forEach(other=>other.dataset.previous=other.value);const note=editor.querySelector('[data-tie-break-message]');if(note)note.textContent='同分顺序已调整；保存后须重新生成并核对预览。';});}
 const hidden=form.elements.format?.value==='elimination';editor.hidden=hidden;inputs.forEach(input=>input.disabled=hidden);
}
