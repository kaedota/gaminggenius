import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachCallNotices} from '../glory/qx-calls.mjs';
import {withCalls} from '../glory/qx-project.mjs';
import {watchChatLayout} from '../glory/qx-room.mjs';

const base=Date.parse('2026-12-24T01:02:03.000Z');
const event={id:'evt_chat',status:'live'};
const room={eventId:event.id,mode:'test'};
const sides=[{name:'Orbit'},{name:'Nova'}];
const seat={name:'3',state:'called',sides,matchId:'mat_1'};
const signed={state:'called',stadium:'3',sides,matchId:'mat_1',at:base};
const board=(...stadiums)=>({event,test:true,floor:{stadiums,waiting:[],count:0}});

class Element {
  children=[];
  dataset={};
  append(...nodes){this.children.push(...nodes);}
  prepend(...nodes){this.children.unshift(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this[k]=v;}
  querySelector(){return this.log || null;}
}
function mount(t,native=true){
  const prior=globalThis.document;
  t.after(()=>{ if (!prior) delete globalThis.document; else globalThis.document=prior; });
  globalThis.document={documentElement:{lang:'zh-Hans'},createElement:()=>new Element()};
  const chat=new Element();
  if (native) {
    chat.log=new Element();
    chat.log.append('My original chat');
    chat.log.before=strip=>chat.prepend(strip);
    chat.append(chat.log);
  }
  let time=base,timer;
  const update=attachCallNotices(chat,{
    now:()=>time,later:(fn,ms)=>timer={fn,ms},cancel:()=>{timer=null;}
  });
  const tick=ms=>{time+=ms;timer?.fn();};
  return {chat,strip:chat.children[0],update,tick};
}

test('queue observations are timestamped, deduplicated, age visibly and never edit chat', t=>{
  const {strip,chat,update,tick}=mount(t);
  update(board(seat));
  const [row]=strip.children;
  assert.equal(row.dataset.state,'called');
  assert.equal(row.children[0].textContent,'QX 叫号 · 3 号台');
  assert.equal(row.children[1].textContent,'看到于 09:02:03 MYT');
  assert.equal(row.children[2].textContent,'Orbit  vs  Nova');
  tick(5000);
  update(board(seat,seat));
  assert.equal(strip.children.length,1);
  assert.equal(strip.children[0],row);
  tick(25000);
  assert.equal(strip.children[0].dataset.state,'past');
  update(board(seat));
  assert.equal(strip.children[0].dataset.state,'past');
  tick(90000);
  assert.equal(strip.hidden,true);
  update(board(seat));
  assert.equal(strip.hidden,true);
  assert.deepEqual(chat.children,[strip,chat.log]);
  assert.deepEqual(chat.log.children,['My original chat']);
});

test('signed and observed calls coalesce, transfers clear the old stadium, and a start preserves history',t=>{
  const {strip,update,tick}=mount(t,false);
  const source=board(seat,{name:'5',state:'open',sides:[]});
  update(source);
  tick(1000);
  const merged=withCalls(source,{...room,changes:[signed]},base+1000);
  update(merged);
  assert.equal(strip.children.length,1);
  assert.equal(strip.children[0].children[1].textContent,'09:02:03 MYT');
  const move=[{...signed,state:'open',sides:[],at:base+1000},{...signed,stadium:'5',at:base+1000}];
  const moved=withCalls(source,{...room,changes:[signed,...move]},base+1000);
  update(moved);
  assert.deepEqual(strip.children.map(c=>c.dataset.state),['called','past']);
  assert.equal(strip.children[0].children[0].textContent,'QX 叫号 · 5 号台');
  const play={...move[1],state:'playing',at:base+2000};
  tick(1000);
  update(withCalls(source,{...room,changes:[signed,...move,play]},base+2000));
  assert.deepEqual(strip.children.map(c=>c.dataset.state),['past','past']);
  update(null);
  assert.equal(strip.hidden,true);
});

test('only genuine calls are shown, including a call received together with a start',t=>{
  const {strip,update}=mount(t);
  const playing={...seat,state:'playing'};
  const source=board(playing);
  const start={...signed,state:'playing'};
  update(withCalls(source,{...room,changes:[start]},base));
  assert.equal(strip.hidden,true);
  update(withCalls(source,{...room,changes:[signed,start]},base));
  assert.equal(strip.children.length,1);
  assert.equal(strip.children[0].dataset.state,'past');
  update({...source,event:{...event,status:'completed'}});
  assert.equal(strip.hidden,true);
  update({...board(seat),event:{...event,status:'upcoming'}});
  assert.equal(strip.hidden,true);
  const pre={...board({...seat,state:'open',sides:[],matchId:null}),event:{...event,status:'upcoming'}};
  update(withCalls(pre,{...room,changes:[signed]},base));
  assert.equal(strip.children[0].dataset.state,'called');
  update({...board(seat),event:{...event,visibility:'private'}});
  assert.equal(strip.hidden,true);
});

test('private fields, stale or untrusted rows cannot generate an alert', t=>{
  const {strip,update}=mount(t);
  const bad=['test@example.invalid','qx_live_DUMMY','+60 123 456789','https://invalid.test/'];
  update({...board(...bad.map(name=>({...seat,sides:[{name},sides[1]]})),
    {...seat,matchId:'qx_live_DUMMY'},{...seat,sides:[]}),
    history:[{...signed,at:base-120000},{...signed,at:base+6000},{...signed,state:'open'}]});
  assert.equal(strip.hidden,true);
  update(board({...seat,sides:sides.map(p=>({...p,email:'never@example.invalid'}))}));
  assert.doesNotMatch(JSON.stringify(strip),/@|qx_live/);
  update(withCalls(board(seat),{...room,eventId:'other'},base));
  assert.equal(strip.hidden,true);
});

test('a growing call strip follows live chat but leaves history and unread messages alone',t=>{
  const prior=globalThis.ResizeObserver;
  t.after(()=>{if (prior) globalThis.ResizeObserver=prior;else delete globalThis.ResizeObserver;});
  const log={clientHeight:260,scrollHeight:800,scrollTop:540};
  const unread={hidden:true}, strip=new Element();
  let notify;
  globalThis.ResizeObserver=class {
    constructor(callback){notify=callback;}
    observe(target){assert.equal(target,log);}
  };
  const nodes={'#messages':log,'#new-messages':unread,'.qxc-feed':strip};
  watchChatLayout({querySelector:key=>nodes[key]});
  assert.equal(strip.tabindex,'0');
  log.clientHeight=145;
  notify();
  assert.equal(log.scrollTop,log.scrollHeight);
  log.scrollTop=300;
  log.clientHeight=115;
  notify();
  assert.equal(log.scrollTop,300);
  unread.hidden=false;
  log.scrollTop=670;
  log.clientHeight=92;
  notify();
  assert.equal(log.scrollTop,670);
});
