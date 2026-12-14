import {nativeTournamentViews} from './native-view.mjs?v=20261214-score-sync';
// Presentation only: Challonge remains authoritative for tournament data.
let selected = 'participants';
let chatContainer, chatFrame;
export function organizeTournament(root, tournament, options={}) {
  const children = [...root.children];
  const tabs = [
    ['participants', '参赛名单', 'PARTICIPANTS'],
    ['groups', '小组赛', 'GROUP STAGE'],
    ['finals', '淘汰赛', 'FINAL STAGE'],
    ['standings', '排名', 'STANDINGS'],
    ['chat', '比赛现场 / 聊天室', 'BATTLE ROOM'],
    ['settings', '赛事设置', 'SETTINGS'],
  ];
  const nav = document.createElement('nav');
  nav.className = 'tournament-tabs';
  nav.setAttribute('aria-label', '赛事视图');
  nav.setAttribute('role', 'tablist');
  const panels = Object.fromEntries(tabs.map(([id]) => {
    const panel = document.createElement('section');
    panel.className = 'tournament-panel';
    panel.id = 'view-' + id;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', 'tab-' + id);
    return [id, panel];
  }));
  // Keep the same room mounted across score refreshes and tab changes, so a
  // partially typed message and the room's scroll position are not discarded.
  if (!chatContainer) {
    chatContainer = document.createElement('section');
    chatContainer.className = 'embedded-chat';
    chatFrame = document.createElement('iframe');
    chatFrame.title = 'Glory Go 比赛聊天室与叫号';
    chatContainer.append(chatFrame);
    root.after(chatContainer);
    new MutationObserver(() => {
      if (!root.querySelector('.tournament-tabs')) chatContainer.hidden = true;
    }).observe(root, {childList: true});
  }
  if (chatFrame.dataset.tournament !== tournament.id) {
    chatFrame.dataset.tournament = tournament.id;
    chatFrame.src = '/battle-room/?tournament=' + encodeURIComponent(tournament.id) + '&embed=1&v=20261214-player-sides';
  }
  chatContainer.id = 'view-chat';
  chatContainer.setAttribute('role', 'tabpanel');
  chatContainer.setAttribute('aria-labelledby', 'tab-chat');
  delete panels.chat;
  const groupBoard = document.createElement('div');
  groupBoard.className = 'round-board';
  const finalBoard = groupBoard.cloneNode();
  for (const child of children) {
    const title = child.querySelector('h2')?.textContent || '';
    if (child.matches('details')) panels.settings.append(child);
    else if (title === 'Challonge 原引擎连接') panels.settings.append(child);
    else if (title === '参赛名单' || title === '名单与签到') panels.participants.append(child);
    else if (title === '原引擎名次') panels.standings.append(child);
    else if (title.startsWith('Swiss Round')) groupBoard.append(child);
    else if (title.startsWith('淘汰／排位赛 Round')) finalBoard.append(child);
  }
  for (const [id, board] of [['groups', groupBoard], ['finals', finalBoard]]) {
    if (!board.children.length) {
      const empty = document.createElement('p');
      empty.className = 'empty-stage';
      empty.textContent = id === 'groups'
        ? '小组赛对阵将在 Challonge 生成后显示。'
        : '晋级选手与淘汰赛对阵将在 Challonge 生成后显示。';
      panels[id].append(empty);
    } else panels[id].append(board);
  }
  nativeTournamentViews(panels, tournament, options);
  const summary = document.createElement('div');
  summary.className = 'tournament-summary';
  const items = [tournament.game || 'Beyblade X', tournament.entries.length + ' Slots',
    tournament.format === 'swiss_cut' ? 'Swiss → Single Elimination' : tournament.format === 'swiss' ? 'Swiss' : 'Single Elimination'];
  for (const text of items) {
    const span = document.createElement('span');
    span.textContent = text;
    summary.append(span);
  }
  const actions = root.querySelector('.actions');
  actions?.before(summary);
  root.append(nav);
  function activate(id) {
    selected = id;
    for (const button of nav.children) {
      const active = button.dataset.tab === id;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
    }
    for (const [key, panel] of Object.entries(panels)) panel.hidden = key !== id;
    chatContainer.hidden = id !== 'chat';
    root.dispatchEvent(new CustomEvent('glory-view-change',{detail:{view:id}}));
  }
  tabs.forEach(([id, label, english], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = 'tab-' + id;
    button.dataset.tab = id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', id === 'chat' ? chatContainer.id : panels[id].id);
    const small = document.createElement('small');
    small.textContent = english;
    button.append(document.createTextNode(label), small);
    button.onclick = () => activate(id);
    button.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      activate(tabs[next][0]);
      nav.children[next].focus();
    };
    nav.append(button);
  });
  root.append(...Object.values(panels));
  activate(selected);
}
