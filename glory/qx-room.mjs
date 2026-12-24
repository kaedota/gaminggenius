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
  document.querySelector('#controls-toggle').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls h2').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls > p:not([id])').textContent = '场地、叫号和比分由 QueueX 控制。绑定只影响 GG 个人提醒。';
  let room, shareId, ids = [], model = null;
  function draw() {
    allEvents.hidden = room?.auto !== true;
    const current = room ? withCalls(model,room) : null;
    renderFloor(board,current,ids);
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
