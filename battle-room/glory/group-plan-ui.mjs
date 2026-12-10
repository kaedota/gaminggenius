import {groupLabels} from './group-plan.mjs';
import {organizerDraft} from './organizer-plan.mjs';
const selections=new Map();
export function decorateGroupPlanner(root, tournament) {
  const native=!!tournament.sourceSlug&&tournament.remote?.state==='pending';
  if(native)tournament=organizerDraft(tournament);
  if (tournament.status !== 'draft' || tournament.sourceSlug || tournament.format !== 'swiss_cut') return;
  const table = [...root.querySelectorAll('table')].find(table => table.querySelector('th')?.textContent === '名字 / Slot');
  if (!table) return;
  table.classList.add('group-plan-table');
  const publish = root.querySelector('[data-source="publish"]');
  if (publish && tournament.manualGroupPlan) publish.title = '只上传名单；请在同一场 Challonge 确认分组后开赛';
  const labels = groupLabels(tournament.groupCount);
  const rows = new Map();
  const order = tournament.seedOrder?.length ? tournament.seedOrder : tournament.entries.map(e => e.id);
  const send = command => root.dispatchEvent(new CustomEvent('glory-group-command', {detail:native?{type:'organizer_plan',command}:command}));
  const selected=selections.get(tournament.id)||new Set();selections.set(tournament.id,selected);
  for(const id of selected)if(!tournament.entries.some(e=>e.id===id))selected.delete(id);
  const selectionCount=document.createElement('span'),apply=document.createElement('button');
  const updateSelection=()=>{selectionCount.textContent='已选 '+selected.size+' Slots';apply.disabled=!selected.size;};
  table.querySelectorAll('tbody tr').forEach(row => {
    const id = row.cells[3].textContent;
    const entry = tournament.entries.find(e => e.id === id);
    if (!entry) return;
    rows.set(id, row);
    const checkbox=document.createElement('input');checkbox.type='checkbox';checkbox.className='slot-checkbox';checkbox.dataset.slotId=id;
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
    select.onchange = () => send({type: 'group', id, group: select.value});
    cell.append(select);
    if (entry.group) {
      const peers = order.filter(id => tournament.entries.find(e => e.id === id)?.group === entry.group);
      for (const [direction, label] of [[-1, '↑'], [1, '↓']]) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'group-position';
        button.textContent = label;
        button.setAttribute('aria-label', entry.name + ' 在 Group ' + entry.group + (direction < 0 ? ' 上移' : ' 下移'));
        button.disabled = direction < 0 ? peers[0] === id : peers.at(-1) === id;
        button.onclick = () => send({type: 'group_position', id, direction});
        cell.append(button);
      }
    }
  });
  for (const id of order) if (rows.has(id)) table.tBodies[0].append(rows.get(id));
  const bulk=document.createElement('div');bulk.className='bulk-groupbar';
  const selectMatching=predicate=>{selected.clear();for(const entry of tournament.entries)if(predicate(entry))selected.add(entry.id);for(const input of table.querySelectorAll('.slot-checkbox'))input.checked=selected.has(input.dataset.slotId);updateSelection();};
  for(const [text,predicate] of [['全选',()=>true],['清空选择',()=>false],['选中所有 A Slot',e=>(e.slot||/\s([AB])$/i.exec(e.name)?.[1]||'').toUpperCase()==='A'],['选中所有 B Slot',e=>(e.slot||/\s([AB])$/i.exec(e.name)?.[1]||'').toUpperCase()==='B']]){
    const button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=()=>selectMatching(predicate);bulk.append(button);
  }
  const destination=document.createElement('select');destination.setAttribute('aria-label','批量分组目标');
  for(const group of labels){const option=document.createElement('option');option.value=group;option.textContent='Group '+group;destination.append(option);}
  apply.type='button';apply.textContent='批量设置组别';apply.onclick=()=>send({type:'group_batch',ids:[...selected],group:destination.value});
  bulk.append(selectionCount,destination,apply);updateSelection();table.closest('.scroll').before(bulk);
  const info = document.createElement('div');
  info.className = 'group-plan-summary';
  for (const group of labels) {
    const entries = tournament.entries.filter(e => e.group === group && !e.withdrawn);
    const span = document.createElement('span');
    span.textContent = 'Group ' + group + ' · ' + entries.length + ' Slots · 已签到 ' + entries.filter(e => e.checkedIn).length;
    info.append(span);
  }
  const unassigned = document.createElement('span');
  unassigned.textContent = '待分组 · ' + tournament.entries.filter(e => !e.group && !e.withdrawn).length;
  info.append(unassigned);
  table.closest('.scroll').before(info);
  table.querySelectorAll('th')[1].textContent = 'Group · 分组草稿 / 位置';
  const footer = document.createElement('div');
  const start = document.createElement('button');
  start.type = 'button'; start.dataset.source = native?'native_prepare':'publish'; start.textContent = native?'保存真实分组并预览对手':'下一步：上传名单（不开赛）';
  const message = document.createElement('p');
  message.className = 'muted';
  message.textContent = native?'修改先保存为草稿；点击「保存真实分组并预览对手」后，由已连接的主办方浏览器写入 Challonge 并核对。没有主办方浏览器连接时不会提交或开赛。':'签到不会锁住分组。先批量分组、调整位置，再上传名单；真实分组及预览需要连接主办方浏览器。';
  footer.append(message, start);if(native){const review=document.createElement('button');review.type='button';review.dataset.source='native_review';review.textContent='核对并恢复上次中断';footer.append(review);} table.closest('.card').append(footer);
}
