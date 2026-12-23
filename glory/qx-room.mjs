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
  let room, ids = [], model = null, busy = false, lastRead = -Infinity, normal = false;
  function draw() {
    const current = room ? withCalls(model,room) : null;
    renderFloor(board,current,ids);
    document.querySelector('#round').textContent = room?.mode === 'test' ? 'QX · 测试赛事' : 'QX · 正式计分';
    document.querySelector('#live').textContent = current?.event?.status?.toUpperCase() || 'OFFLINE';
  }
  async function update(data) {
    if (!data) {
      ids = []; model = null; room = null; normal = false; lastRead = -Infinity;
      draw(); return;
    }
    room = data.queuex;
    ids = data.viewer?.entryIds || [];
    draw();
    if (document.hidden || busy || performance.now()-lastRead < (normal?15000:5000)) return;
    busy = true;
    lastRead = performance.now();
    try {
      const response = await fetch(config.supabaseUrl+'/functions/v1/gg-queuex', {
        credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(9000)
      });
      if (!response.ok) throw Error();
      model = await response.json();
      normal = true;
    } catch { model = null; normal = false; }
    finally { busy = false; draw(); }
  }
  document.addEventListener('visibilitychange', () => { if(document.hidden) void update(null); });
  return update;
}
