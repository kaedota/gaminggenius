import {groupLabels} from './group-plan.mjs';
export function decorateGroupPlanner(root, tournament) {
  if (tournament.status !== 'draft' || tournament.sourceSlug || tournament.format !== 'swiss_cut') return;
  const table = [...root.querySelectorAll('table')].find(table => table.querySelector('th')?.textContent === '名字 / Slot');
  if (!table) return;
  table.classList.add('group-plan-table');
  const publish = root.querySelector('[data-source="publish"]');
  if (publish && tournament.manualGroupPlan) publish.title = '只上传名单；请在同一场 Challonge 确认分组后开赛';
  const labels = groupLabels(tournament.groupCount);
  const rows = new Map();
  const order = tournament.seedOrder?.length ? tournament.seedOrder : tournament.entries.map(e => e.id);
  const send = detail => root.dispatchEvent(new CustomEvent('glory-group-command', {detail}));
  table.querySelectorAll('tbody tr').forEach(row => {
    const id = row.cells[3].textContent;
    const entry = tournament.entries.find(e => e.id === id);
    if (!entry) return;
    rows.set(id, row);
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
  start.type = 'button'; start.dataset.source = 'publish'; start.textContent = '下一步：上传名单到 Challonge（不开赛）';
  const message = document.createElement('p');
  message.className = 'muted';
  message.textContent = '签到不会锁住分组。这里保存组别与位置草稿，不会生成或修改对阵。Challonge 公开 API 尚不支持写入手动分组；上传名单后，请在同一场 Challonge 管理分组并开始比赛。';
  footer.append(message, start); table.closest('.card').append(footer);
}
