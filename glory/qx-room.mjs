import { renderFloor } from './qx-floor.mjs';
import { withCalls } from './qx-project.mjs';
import config from '../member-test/config.js';

// Only the authenticated room response can opt this specific Battle Room into QX mode.
export function attachQX() {
  const parent = document.querySelector('.lobby');
  const chat = document.querySelector('#chat-view');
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
  document.querySelector('#controls-toggle').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls h2').textContent = '选手绑定与聊天管理';
  document.querySelector('#controls > p:not([id])').textContent = '场地、叫号和比分由 QueueX 控制。绑定只影响 GG 个人提醒。';
  let room, ids = [], model = null, timer, request = null, lastRoom = -Infinity;
  function draw() {
    const current = room ? withCalls(model,room) : null;
    renderFloor(board,current,ids);
    document.querySelector('#round').textContent = !room ? 'QX' : room.mode === 'test' ? 'QX · 测试赛事' : 'QX · 正式赛事';
    document.querySelector('#live').textContent = current?.notices?.length ? 'QX' : current?.event?.status?.toUpperCase() || 'OFFLINE';
  }
  function update(data) {
    if (!data?.queuex || document.hidden || (room && (room.eventId !== data.queuex.eventId || room.mode !== data.queuex.mode))) {
      clearTimeout(timer);
      timer = undefined;
      request?.abort();
      request = null;
      ids = []; model = null; room = null;
    }
    if (!data?.queuex || document.hidden) {
      draw(); return;
    }
    room = data.queuex;
    ids = data.viewer?.entryIds || [];
    lastRoom = performance.now();
    draw();
    if (timer === undefined && !request) void readBoard();
  }
  // Use the edge cache's expiry instead of rounding up to a later room poll.
  async function readBoard() {
    timer = undefined;
    if (!room || document.hidden || performance.now()-lastRoom > 10000) return;
    const ctrl = new AbortController();
    request = ctrl;
    const timeout = setTimeout(() => ctrl.abort(),9000);
    let delay = 5000;
    try {
      const response = await fetch(config.supabaseUrl+'/functions/v1/gg-queuex', {
        credentials:'omit',cache:'no-store',signal:ctrl.signal
      });
      if (!response.ok) throw Error();
      const body = await response.json();
      if (request !== ctrl) return;
      model = body;
      delay = Number.isFinite(body?.refreshAfterMs)
        ? Math.max(1000, Math.min(15000,body.refreshAfterMs)) + 100 : 15000;
    } catch { if (request === ctrl) model = null; }
    finally {
      clearTimeout(timeout);
      if (request === ctrl) {
        request = null;
        draw();
        timer = setTimeout(readBoard,delay);
      }
    }
  }
  document.addEventListener('visibilitychange', () => { if(document.hidden) void update(null); });
  return update;
}
