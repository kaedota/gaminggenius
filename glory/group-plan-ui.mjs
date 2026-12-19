import {groupLabels,completeSeedOrder} from './group-plan.mjs';
import {organizerDraft} from './organizer-plan.mjs';
const selections=new Map();
// Index once per saved roster. Position arrows use the same order as the
// server, including entries added after the last explicit seed ordering.
function rosterIndex(tournament){
  const entries=new Map(tournament.entries.map(entry=>[entry.id,entry]));
  const order=completeSeedOrder(tournament.entries,tournament.seedOrder);
  const positions=new Map(),groups=new Map();
  order.forEach((id,index)=>{
    positions.set(id,index);
    const entry=entries.get(id),key=entry.group||'';
    if(!groups.has(key))groups.set(key,{first:id,last:id,count:0,checkedIn:0});
    const group=groups.get(key);
    group.last=id;
    if(!entry.withdrawn){
      group.count++;
      if(entry.checkedIn)group.checkedIn++;
    }
  });
  return {entries,order,positions,groups};
}
function applySeedOrder(table,rows,order){
  const body=table.tBodies[0];
  if(rows.size!==order.length||order.every((id,i)=>body.rows[i]===rows.get(id)))return;
  body.replaceChildren(...order.map(id=>rows.get(id)));
}
// One row per entry. Group membership comes from the saved draft, never from
// the A/B slot suffix. Filter the seed order the same way as moveGroupPosition.
export function rosterColumns(labels, order, entries){
  const byGroup=new Map(labels.map(label=>[label,[]]));
  const pending=[];
  for(const id of order){
    const group=byGroup.get(entries.get(id).group);
    (group || pending).push(id);
  }
  return pending.length ? [['',pending],...byGroup] : [...byGroup];
}

function showRosterColumns(table,labels,order,rows,entries){
  const container=table.closest('.scroll');
  const board=document.createElement('div');
  board.className='roster-columns';
  for(const [group,ids] of rosterColumns(labels,order,entries)){
    const column=document.createElement('section');
    column.className='roster-column';
    column.dataset.group=group;
    const title=group?'Group '+group:'待分组';
    const heading=document.createElement('h3'),name=document.createElement('strong'),totals=document.createElement('span');
    name.textContent=title;
    heading.append(name,totals);
    column.append(heading);
    let count=0,checked=0;
    if(ids.length){
      const list=table.cloneNode(false),head=table.tHead.cloneNode(true);
      list.setAttribute('aria-label',title+' 名单与签到');
      head.rows[0].cells[1].textContent='组别 / 位置';
      const body=document.createElement('tbody');
      for(const id of ids){
        const entry=entries.get(id),row=rows.get(id);
        if(!entry.withdrawn){
          count++;
          if(entry.checkedIn)checked++;
        }
        const identity=entry.name+(entry.slot?' · '+entry.slot:'');
        const checkin=row.cells[2].querySelector('button');
        if(checkin)checkin.setAttribute('aria-label',(entry.checkedIn?'取消签到 ':'签到 ')+identity);
        // Move the existing controls so check-in and selection keep their IDs and listeners.
        body.append(row);
      }
      list.append(head,body);
      column.append(list);
    }else{
      const empty=document.createElement('p');
      empty.className='muted';
      empty.textContent='暂未分配选手';
      column.append(empty);
    }
    totals.textContent=count+' Slots · 已签到 '+checked;
    board.append(column);
  }
  container.classList.add('roster-board');
  container.closest('.card').classList.add('roster-card');
  container.replaceChildren(board);
}
// Read-only prerequisites, never pairing or advancement. Only checked-in,
// non-withdrawn Slots enter the engine; unconfirmed roster rows remain optional.
export function previewReadiness(tournament){
  const listed=(tournament?.entries||[]).filter(entry=>!entry.withdrawn),active=listed.filter(entry=>entry.checkedIn),twoStage=tournament?.format==='swiss_cut',labels=twoStage?groupLabels(tournament.groupCount):['A'];
  const unassigned=twoStage?listed.filter(entry=>!labels.includes(entry.group)).length:0,activeUnassigned=twoStage?active.filter(entry=>!labels.includes(entry.group)).length:0;
  let summary='当前已签到 '+active.length+' / 名单 '+listed.length+' Slots（不含退出者）'+(twoStage?'；总名单待分组 '+unassigned+'，其中已签到待分组 '+activeUnassigned+'。仅已签到参赛者必须完成分组。':'。本赛制无需手动分组。');
  const issues=[],invalidSwiss=tournament?.format==='swiss'?active.filter(entry=>entry.group&&entry.group!=='A').length:0;
  if(active.length<2)issues.push('请先在「名单与签到」确认至少2个参赛 Slot 已签到，再生成对手预览。');
  else if(activeUnassigned)issues.push('还有 '+activeUnassigned+' 个已签到 Slot 未完成有效分组，请先选择 Group 后再预览。');
  else if(invalidSwiss)issues.push('单组 Swiss 有 '+invalidSwiss+' 个已签到 Slot 仍保存为其他组别，请改回 Group A 或留空；不需要为其余选手另行分组。');
  else for(const label of labels){
    const count=twoStage?active.filter(entry=>entry.group===label).length:active.length,capacity=Number(tournament.groupCapacity);
    if(Number.isFinite(capacity)&&count>capacity)issues.push((twoStage?'Group '+label:'本场')+' 已签到 '+count+' Slots，超过人数上限 '+capacity+'。请调整参赛名单或人数上限。');
    if(tournament.format!=='elimination'){
      const minimum=Math.max(Number(tournament.swissRounds||0)+1,twoStage?Number(tournament.cut||0)+1:2);
      if(count<minimum)issues.push((twoStage?'Group '+label:'本场 Swiss')+' 当前已签到 '+count+' Slots；按现有轮数'+(twoStage?'及晋级人数':'')+'至少需要 '+minimum+'。请补齐签到或调整赛事设置。');
    }
  }
  if(tournament?.apiGroups?.pendingSources?.length){
    if(!issues.length)summary+=' 名单条件已具备，但上次原引擎请求待核对，当前不能重新生成。';
    issues.unshift('名单已保留，上次原引擎请求待核对，暂不能重新生成；若上次提示 Challonge 额度限制，需恢复额度后再核对。无需重新签到或分组。');
  }
  return{checkedIn:active.length,total:listed.length,unassigned,activeUnassigned,summary,issues};
}
function previewGuide(tournament){const status=previewReadiness(tournament),node=document.createElement('p');node.className='muted';node.dataset.previewReadiness='true';node.setAttribute('role','status');node.textContent=status.summary+' '+(status.issues.join(' ')||'准备条件已具备，可点击生成真实对手预览。');return node;}
export function decorateGroupPlanner(root, tournament) {
  const apiGroups=tournament.engineMode==='api-groups'||tournament.apiGroups?.mode==='challonge-api-groups';
  if(apiGroups&&tournament.format==='elimination'&&tournament.status==='draft'&&!tournament.sourceSlug){
    const table=[...root.querySelectorAll('table')].find(table=>table.querySelector('th')?.textContent==='名字 / Slot');if(!table)return;
    const {order,entries,positions}=rosterIndex(tournament),rows=new Map();
    for(const row of table.querySelectorAll('tbody tr')){const id=row.cells[3].textContent,entry=entries.get(id);if(!entry)continue;rows.set(id,row);const index=positions.get(id),cell=row.cells[1];cell.replaceChildren(document.createTextNode('Seed '+(index+1)+' '));
      for(const[direction,label]of[[-1,'↑'],[1,'↓']]){const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-label',entry.name+' 签位'+(direction<0?'上移':'下移'));button.disabled=direction<0?index===0:index===order.length-1;button.onclick=()=>{const ids=[...order],[a,b]=[index,index+direction];[ids[a],ids[b]]=[ids[b],ids[a]];root.dispatchEvent(new CustomEvent('glory-group-command',{detail:{type:'seeds',ids}}));};cell.append(button);}
    }
    applySeedOrder(table,rows,order);table.querySelectorAll('th')[1].textContent='Seed · 签位顺序';
    const footer=document.createElement('div'),message=document.createElement('p'),prepare=document.createElement('button');message.className='muted';message.textContent='核对签到和签位顺序后，生成 Challonge 的真实淘汰赛对阵。可返回调整后重新预览，确认开赛前不能录分。';prepare.type='button';prepare.dataset.source='api_prepare';prepare.textContent=tournament.apiGroups?'调整签位 · 重新预览对手':'生成淘汰赛 · 预览对手';footer.append(message,previewGuide(tournament),prepare);table.closest('.card').append(footer);return;
  }
  const native=!apiGroups&&!!tournament.sourceSlug&&tournament.remote?.state==='pending';
  if(native)tournament=organizerDraft(tournament);
  if (tournament.status !== 'draft' || tournament.sourceSlug || tournament.format !== 'swiss_cut'&&!(apiGroups&&tournament.format==='swiss')) return;
  const table = [...root.querySelectorAll('table')].find(table => table.querySelector('th')?.textContent === '名字 / Slot');
  if (!table) return;
  table.classList.add('group-plan-table');
  const publish = root.querySelector('[data-source="publish"]');
  if (publish && tournament.manualGroupPlan) publish.title = apiGroups?'由官方 API 生成真实对手，确认预览后才开放录分':'只上传名单；请在同一场 Challonge 确认分组后开赛';
  const labels = groupLabels(apiGroups&&tournament.format==='swiss'?1:tournament.groupCount);
  const rows = new Map();
  const {order,entries,groups}=rosterIndex(tournament);
  const send = command => root.dispatchEvent(new CustomEvent('glory-group-command', {detail:native?{type:'organizer_plan',command}:command}));
  const selected=selections.get(tournament.id)||new Set();selections.set(tournament.id,selected);
  for(const id of selected)if(!entries.has(id))selected.delete(id);
  const checkboxes=[];
  const selectionCount=document.createElement('span'),apply=document.createElement('button');
  const updateSelection=()=>{selectionCount.textContent='已选 '+selected.size+' Slots';apply.disabled=!selected.size;};
  table.querySelectorAll('tbody tr').forEach(row => {
    const id = row.cells[3].textContent;
    const entry = entries.get(id);
    if (!entry) return;
    rows.set(id, row);
    const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.className='slot-checkbox';checkbox.dataset.slotId=id;
    checkboxes.push(checkbox);
    checkbox.setAttribute('aria-label','选择 '+entry.name+(entry.slot?' · '+entry.slot:''));checkbox.checked=selected.has(id);
    checkbox.onchange=()=>{if(checkbox.checked)selected.add(id);else selected.delete(id);updateSelection();};row.cells[0].prepend(checkbox);
    const cell = row.cells[1];
    cell.replaceChildren();
    const select = document.createElement('select');
    select.setAttribute('aria-label', entry.name + (entry.slot ? ' · ' + entry.slot : '') + ' 分组');
    const blank = document.createElement('option');
    blank.value = ''; blank.textContent = '选择组别'; blank.disabled = false;
    select.append(blank);
    for (const group of labels) {
      const option = document.createElement('option');
      option.value = group; option.textContent = 'Group ' + group;
      select.append(option);
    }
    select.value = entry.group || '';
    select.onchange = () => {
      const group=select.value;
      // Until the saved roster is read back, keep the select consistent with its column.
      select.value=entry.group||'';
      send({type:'group',id,group});
    };
    cell.append(select);
    if (entry.group) {
      const peers = groups.get(entry.group);
      for (const [direction, label] of [[-1, '↑'], [1, '↓']]) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'group-position';
        button.textContent = label;
        button.setAttribute('aria-label', entry.name + (entry.slot?' · '+entry.slot:'') + ' 在 Group ' + entry.group + (direction < 0 ? ' 上移' : ' 下移'));
        button.disabled = direction < 0 ? peers.first === id : peers.last === id;
        button.onclick = () => send({type: 'group_position', id, direction});
        cell.append(button);
      }
    }
  });
  const split=labels.length>1 && table.tHead && rows.size===order.length;
  if(!split)applySeedOrder(table,rows,order);
  const bulk=document.createElement('div');bulk.className='bulk-groupbar';
  const selectMatching=predicate=>{selected.clear();for(const entry of tournament.entries)if(predicate(entry))selected.add(entry.id);for(const input of checkboxes)input.checked=selected.has(input.dataset.slotId);updateSelection();};
  for(const [text,predicate] of [['全选',()=>true],['清空选择',()=>false],['选中未分组',e=>!e.group&&!e.withdrawn],['选中所有 A Slot',e=>(e.slot||/\s([AB])$/i.exec(e.name)?.[1]||'').toUpperCase()==='A'],['选中所有 B Slot',e=>(e.slot||/\s([AB])$/i.exec(e.name)?.[1]||'').toUpperCase()==='B']]){
    const button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=()=>selectMatching(predicate);bulk.append(button);
  }
  const destination=document.createElement('select');destination.setAttribute('aria-label','批量分组目标');
  for(const group of labels){const option=document.createElement('option');option.value=group;option.textContent='Group '+group;destination.append(option);}
  apply.type='button';apply.textContent='批量设置组别';apply.onclick=()=>send({type:'group_batch',ids:[...selected],group:destination.value});
  bulk.append(selectionCount,destination,apply);updateSelection();table.closest('.scroll').before(bulk);
  const card=table.closest('.card');
  if(split){
    showRosterColumns(table,labels,order,rows,entries);
  }else{
    const info = document.createElement('div');
    info.className = 'group-plan-summary';
    for (const group of labels) {
      const totals = groups.get(group);
      const span = document.createElement('span');
      span.textContent = 'Group ' + group + ' · ' + (totals?.count||0) + ' Slots · 已签到 ' + (totals?.checkedIn||0);
      info.append(span);
    }
    const unassigned = document.createElement('span');
    unassigned.textContent = '待分组 · ' + (groups.get('')?.count||0);
    info.append(unassigned);
    table.closest('.scroll').before(info);
    table.querySelectorAll('th')[1].textContent = 'Group · 分组草稿 / 位置';
  }
  const footer = document.createElement('div');
  const start = document.createElement('button');
  start.type = 'button'; start.dataset.source = apiGroups?'api_prepare':'prepare'; start.textContent = native||tournament.apiGroups?'更新分组 · 重新预览对手':'生成小组赛 · 预览对手';
  const message = document.createElement('p');
  message.className = 'muted';
  message.textContent = apiGroups?'批量分组、调整位置后，点击下方按钮。Challonge 会为各组生成真实对手；确认预览后，Glory Go 才开放叫号和录分。调整后需要重新生成预览，签到不会锁住组别。':'批量分组、调整位置后，点击下方按钮。系统检查连接、上传名单、保存真实分组并读回对手；确认预览后才开始比赛。签到不会锁住组别。';
  footer.append(message,previewGuide(tournament),start);if(native){const review=document.createElement('button');review.type='button';review.dataset.source='native_review';review.textContent='核对并恢复上次中断';footer.append(review);} card.append(footer);
}
