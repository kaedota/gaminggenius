import {attachCallNotices} from './qx-calls.mjs';
// Synthetic fixture only. No remote requests, scoring endpoint or credentials.
import {projectDelivery} from '../supabase/functions/gg-queuex/bridge.mjs';
import {renderFloor} from './qx-floor.mjs';
import {withCalls} from './qx-project.mjs';

const pick = selector => document.querySelector(selector);
const log = pick('.log'), board = pick('#board');
const notices = attachCallNotices(pick('.chat'));
const person = (name,score = null) => ({id:'ply_'+name.toLowerCase(),name,score});
const entries = [person('Orbit'),person('Nova')];
const room = {eventId:'evt_demo',mode:'test'};
let phase, place, model, snapshot, seq=0, mine=true;
function chat(author,text) {
  const line = document.createElement('p');
  const label = document.createElement('strong');
  label.textContent = author || 'GG SYSTEM   /   QX';
  if (!author) line.className='system';
  line.append(label,document.createTextNode(text));
  log.append(line);
  log.scrollTop=log.scrollHeight;
}
function draw() {
  notices(model);
  renderFloor(board,model,mine ? ['ply_orbit'] : []);
  pick('#switch').textContent = mine ? '切换到观众视角' : '切换到选手视角';
  const note = ['Orbit 和 Nova 正在等候叫号。','请 Orbit 和 Nova 到 '+place+' 号台。',
    place+' 号台对战中。裁判只在 QX 录分。','Orbit 以 4 比 2 获胜。点「本场排名」查看变化。'][phase];
  pick('#step').textContent = (mine?'选手视角 · ':'观众视角 · ') + note;
  pick('#next').textContent = ['叫到 3 号台','开始对战','完赛 4 – 2','再来一次'][phase];
  pick('#move').hidden = phase !== 1 || place !== '3';
}
function send(type) {
  const done = type === 'match.completed';
  const score = n => done ? n : type === 'match.started' ? 0 : null;
  const out = projectDelivery(snapshot,{...room,id:'whk_'+(++seq),type,
    createdAt:new Date(Date.now()+seq).toISOString(),stadium:place,matchId:'mat_demo',
    player1:{...entries[0],score:score(4)},player2:{...entries[1],score:score(2)},
    winnerId:done ? entries[0].id : null});
  snapshot=out.snapshot;
  model=withCalls(model,{...room,changes:out.changes});
  if (done) {
    model.table.rows[0].wins++;
    model.table.rows[0].diff+=2;
    model.table.rows[1].losses++;
    model.table.rows[1].diff-=2;
    model.table.rows.sort((a,b)=>b.wins-a.wins || b.diff-a.diff);
    model.table.rows.forEach((r,i)=>{r.rank=i+1;});
  }
  if (out.message && type !== 'match.called') chat(null,out.message);
  draw();
}
function reset() {
  phase=0; place='3'; snapshot={};
  notices(null);
  log.replaceChildren();
  pick('form input').value='';
  const station = (name,state='open',sides=[]) => ({name,state,sides,matchId:sides.length?'mat_'+name:null});
  const rows = [['Orbit',2,0,5],['Nova',2,0,4],['Storm',2,0,3],['Rex',1,1,1],['Eko',1,1,0],['Jade',1,1,-1],['Sky',0,2,-5],['Taro',0,2,-7]]
    .map(([player,wins,losses,diff],i)=>({rank:i+1,player,wins,losses,diff,ties:0}));
  model={test:true,event:{id:room.eventId,status:'live',name:'GG Night Battle'},table:{final:false,rows},floor:{
    stadiums:[station('1','playing',[person('Storm',3),person('Rex',2)]),
      station('2','called',[person('Eko'),person('Jade')]),station('3'),station('4'),station('5'),station('6')],
    waiting:[{matchId:'mat_demo',position:1,sides:entries},{matchId:'mat_sky',position:2,sides:[person('Sky'),person('Taro')]}],count:2
  }};
  chat('GG Crew','欢迎来到 GG Night Battle！点「等候叫号」可以看下一场。');
  chat('Sky','Orbit 加油！🔥');
  draw();
  pick('.qxf-search').value='';
  pick('.qxf-tab').click();
}
pick('#switch').onclick=()=>{mine=!mine;draw();};
pick('#reset').onclick=reset;
pick('#move').onclick=()=>{if(phase===1){place='5';send('match.called');}};
function nextStep() {
  if (phase===3) return reset();
  send(['match.called','match.started','match.completed'][phase++]);
}
pick('#next').onclick=nextStep;
pick('form').onsubmit=e=>{
  e.preventDefault();
  const input=pick('form input');
  if(input.value.trim()) chat(mine?'Orbit · 你':'观众 · 你',input.value.trim());
  input.value='';
};
pick('#emoji').onclick=()=>chat(mine?'Orbit · 你':'观众 · 你','🔥');
reset();
nextStep();
