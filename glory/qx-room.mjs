import {attachCallNotices} from './qx-calls.mjs';
import { renderFloor } from './qx-floor.mjs?v=20261225-rounds2';
import { withCalls } from './qx-project.mjs';

// app.mjs has already checked the room response against the requested room.
// Never forward the workspace/embed URL, login fragments or QueueX links.
const roomUUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export function attachRoomShare(header, device = navigator) {
  const button = document.createElement('button');
  const feedback = document.createElement('div');
  const note = document.createElement('span');
  const link = document.createElement('input');
  const zh = document.documentElement.lang.startsWith('zh');
  const native = typeof device.share === 'function';
  button.type = 'button';
  button.className = 'qxs-button';
  button.hidden = true;
  button.textContent = native ? (zh ? '分享观赛链接' : 'Share room') : (zh ? '复制观赛链接' : 'Copy room link');
  feedback.className = 'qxs-feedback';
  note.setAttribute('role','status');
  link.readOnly = true;
  link.hidden = true;
  link.setAttribute('aria-label',zh ? '观赛链接' : 'Spectator link');
  link.onclick = () => link.select();
  feedback.append(note,link);
  header.querySelector('.header-right').append(button);
  header.after(feedback);
  let url = '', activeRoom, revision = 0, clearNote;
  function reset() {
    clearTimeout(clearNote);
    link.hidden = true;
    link.value = note.textContent = '';
    button.disabled = false;
  }
  button.onclick = async () => {
    if (!url || button.disabled || document.hidden) return;
    const request = revision;
    reset();
    button.disabled = true;
    try {
      if (native) {
        try {
          await device.share({url});
          return;
        } catch (error) {
          if (request !== revision || error?.name === 'AbortError' || document.hidden) return;
        }
      }
      await device.clipboard.writeText(url);
      if (request !== revision) return;
      note.textContent = zh ? '已复制观赛链接' : 'Room link copied';
      clearNote = setTimeout(reset,3000);
    } catch {
      if (request !== revision) return;
      note.textContent = zh ? '请选择下方链接并复制' : 'Select and copy the link below';
      link.value = url;
      link.hidden = false;
      link.focus();
      link.select();
    } finally {
      if (request === revision) button.disabled = false;
    }
  };
  return (id,room,board) => {
    const event = board?.event;
    const allowed = typeof id === 'string' && roomUUID.test(id) &&
      room?.mode === 'live' && board?.test === false && event?.id && room.eventId === event.id &&
      ['upcoming','live','completed'].includes(event.status) &&
      (event.visibility === undefined || event.visibility === 'public') &&
      /^https?:$/.test(location.protocol);
    const next = allowed ? 'https://gaminggenius.my/glorygo' : '';
    if (url === next && activeRoom === id) return;
    activeRoom = id;
    revision++;
    reset();
    url = next;
    button.hidden = !url;
  };
}

// A new call can shrink the log without any change to chat messages.
// Match the room's 60px follow threshold, leaving history readers alone.
export function watchChatLayout(chat) {
  const log = chat.querySelector('#messages');
  const unread = chat.querySelector('#new-messages');
  chat.querySelector('.qxc-feed')?.setAttribute('tabindex','0');
  if (!log || typeof ResizeObserver !== 'function') return;
  let height = log.clientHeight;
  const observer = new ResizeObserver(() => {
    const next = log.clientHeight;
    if (next > 0 && next < height && unread?.hidden &&
        log.scrollHeight - log.scrollTop - height < 60) {
      log.scrollTop = log.scrollHeight;
    }
    height = next;
  });
  observer.observe(log);
}

// Only the authenticated room response can opt this specific Battle Room into QX mode.
export function attachQX() {
  // During a rolling site update the previous HTML can load newer JS.
  if (!document.querySelector('link[rel="stylesheet"][href*="/glory/qx-rounds.css"]')) {
    const style=document.createElement('link');
    style.rel='stylesheet';
    style.href='/glory/qx-rounds.css';
    document.head.append(style);
  }
  const parent = document.querySelector('.lobby');
  const chat = document.querySelector('#chat-view');
  const notices = attachCallNotices(chat);
  const header = parent.querySelector('header');
  const share = header?.querySelector('.header-right') ? attachRoomShare(header) : null;
  const allEvents = document.createElement('a');
  allEvents.href = '/glorygo/?list=1';
  allEvents.className = 'qxs-list';
  allEvents.textContent = document.documentElement.lang.startsWith('zh') ? '‹ 所有赛事' : '‹ All events';
  header?.querySelector('.brand')?.after(allEvents);
  const shell = document.createElement('div');
  shell.className = 'qx-shell';
  const board = document.createElement('section');
  board.setAttribute('aria-label','QueueX 赛场');
  parent.classList.add('qx-room');
  chat.before(shell);
  shell.append(board,chat);
  chat.hidden = false;
  chat.removeAttribute('role');
  chat.removeAttribute('aria-labelledby');
  watchChatLayout(chat);
  const syncMobile = mobileRoom(shell,board,chat);
  document.querySelector('#controls-toggle').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls h2').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls > p:not([id])').textContent = '场地、叫号和比分由 QueueX 控制。绑定只影响 GG 个人提醒。';
  let room, shareId, ids = [], model = null;
  function draw() {
    allEvents.hidden = room?.auto !== true;
    const current = room ? withCalls(model,room) : null;
    renderFloor(board,current,ids);
    syncMobile(current);
    notices(current);
    share?.(shareId,room,current);
    document.querySelector('#round').textContent = !room ? 'QX' : room.mode === 'test' ? 'QX · 测试赛事' : 'QX · 正式赛事';
    document.querySelector('#live').textContent = current?.notices?.length ? 'QX' : current?.event?.status?.toUpperCase() || 'OFFLINE';
  }
  function update(data) {
    if (!data?.queuex || document.hidden || (room && (room.eventId !== data.queuex.eventId || room.mode !== data.queuex.mode))) {
      ids = []; model = null; room = null; shareId = null;
    }
    if (!data?.queuex || document.hidden) {
      draw(); return;
    }
    room = data.queuex;
    shareId = data.archived === false ? data.id : null;
    ids = data.viewer?.entryIds || [];
    // The authorized room and the board are one snapshot. Do not send a
    // second anonymous request or re-use a previous event on failed reads.
    model = data.queuexBoard ?? null;
    draw();
  }
  document.addEventListener('visibilitychange', () => { if(document.hidden) void update(null); });
  return update;
}


// Reuse the active room's renderer, including its visibility and search rules.
function mobileRoom(shell, board, chat) {
  const mq = matchMedia('(max-width: 760px)');
  const hero = document.createElement('div');
  hero.className = 'gg-hero';
  hero.innerHTML = `<svg viewBox="-100 -100 200 200"><defs><linearGradient id=g x2="1" y2=".8"><stop stop-color="#fff2b1"/><stop offset=".45" stop-color="#d78a18"/><stop offset="1" stop-color="#59370d"/></linearGradient></defs>${[0,60,120,180,240,300].map(a=>'<path transform="rotate('+a+')" fill="url(#g)" d="M-46 -78L16 -94 54 -61 24 -65 1 -34 -30 -28 -8 -57Z"/>').join('')}<circle r="32" fill="#171922" stroke="url(#g)" stroke-width="6"/><path fill="url(#g)" d="M-18 0L10 -23 4 -5H19L-12 23 -5 0Z"/></svg><small class=gold>TOURNAMENT HUB</small><h1>GLORY <em>GO</em></h1><p>Find your next match.<br>Follow live scores and standings.</p>`;
  const nav = document.createElement('nav');
  nav.className = 'gg-dock';
  nav.setAttribute('aria-label','Glory Go');
  const tools = document.createElement('div');
  tools.className = 'gg-jump';
  const select = document.createElement('select');
  select.setAttribute('aria-label','Stadium');
  const mine = document.createElement('button');
  mine.textContent = 'My match ↓';
  tools.append(select,mine);
  shell.prepend(hero);
  shell.after(nav);
  let chatting = false, signature = '', lastEvent;
  const paths = ['M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M11 12h2','M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z','M6 3h12v6a6 6 0 0 1-12 0zM6 5H2q0 7 5 7M18 5h4q0 7-5 7M12 15v6M7 21h10','M4 20V10h5v10M9 20V4h6v16M15 20V13h5v7M2 20h20','M3 4h18v13H9l-6 4zM8 9h8M8 13h5'];
  const tabs = () => [...board.querySelectorAll('.qxf-tab')];
  const cards = () => [...board.querySelectorAll('.qxf-station:not([data-status="waiting"])')];
  function jump(card) {
    if (!card) return;
    card.scrollIntoView({block:'center'});
    card.animate?.([{outline:'2px solid #ffcb57'},{outline:'2px solid transparent'}],1200);
  }
  select.onchange = () => { jump(cards()[select.selectedIndex - 1]); select.selectedIndex = 0; };
  mine.onclick = () => jump(cards().find(c => c.dataset.mine === 'true'));
  const buttons = ['Live','Swiss','Top Cut','Standings','Chat'].map((name,i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="'+paths[i]+'"/></svg>'+name;
    b.onclick = () => {
      chatting = i === 4;
      if (!chatting) tabs()[[0,2,3,4][i]].click();
      sync();
      window.scrollTo(0,0);
      if (chatting) {
        const log = chat.querySelector('#messages');
        if (log) log.scrollTop = log.scrollHeight;
      }
    };
    nav.append(b);
    return b;
  });
  function sync() {
    const list = tabs();
    if (!list.length) return;
    const active = list.findIndex(b => b.getAttribute('aria-pressed') === 'true');
    const locked = board.querySelector('.qxf-tools').hidden;
    shell.classList.toggle('gg-chat',chatting);
    hero.hidden = chatting || (!locked && active !== 0);
    buttons.forEach((b,i) => {
      const target = [0,2,3,4][i];
      b.disabled = i !== 4 && (locked ? i !== 0 : list[target].hidden);
      b.setAttribute('aria-pressed',String(chatting ? i === 4 : locked || active === 1 ? i === 0 : target === active));
    });
    const rows = cards();
    tools.hidden = active !== 0 || !rows.length || locked;
    mine.hidden = !rows.some(c => c.dataset.mine === 'true');
    const names = rows.map(c => c.querySelector('.qxf-line b').textContent);
    const next = JSON.stringify(names);
    if (signature !== next) {
      signature = next;
      select.replaceChildren(new Option('Stadiums · '+names.length+' ↓',''),...names.map(n => new Option(n)));
    }
    if (!tools.isConnected) board.querySelector('.qxf-content').before(tools);
  }
  board.addEventListener('click',e => { if (e.target.closest('.qxf-tab')) sync(); });
  board.addEventListener('input',sync);
  return model => {
    const key = model?.event?.id || model?.event?.name;
    if (key && key !== lastEvent) { chatting = false; lastEvent = key; }
    if (mq.matches || lastEvent) sync();
  };
}
