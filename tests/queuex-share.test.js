import {test} from 'node:test';
import assert from 'node:assert/strict';
import {attachRoomShare} from '../glory/qx-room.mjs';

const id = 'da2ca449-b9b8-4fea-8157-8408204235cb';
const room = {mode:'live',eventId:'evt_public'};
const event = {id:room.eventId,status:'live',url:'https://queuex.co/private?key=omit'};
const board = {test:false,event};
const expected = 'https://gaminggenius.my/glorygo';

class Node {
  children = [];
  append(...items) { this.children.push(...items); }
  setAttribute(key,value) { this[key]=value; }
  focus() { this.focused=true; }
  select() { this.selected=true; }
}

function mount(t,device) {
  globalThis.location = new URL('https://gaminggenius.my/battle-room/?tournament='+id+'&embed=1&workspace=1&token=omit#access_token=omit');
  globalThis.document = {createElement:()=>new Node(),documentElement:{lang:'zh-Hans'}};
  t.after(()=>{delete globalThis.location;delete globalThis.document;});
  const actions=new Node();
  let feedback;
  const update=attachRoomShare({querySelector:()=>actions,after:item=>{feedback=item;}},device);
  const [note,link]=feedback.children;
  t.after(()=>update(null));
  return {update,button:actions.children[0],note,link};
}

test('native sharing waits for a tap and shares only the single Glory Go URL', async t=>{
  const calls=[];
  const {button,update}=mount(t,{share:async data=>calls.push(data)});
  assert.equal(button.hidden,true);
  update(id,room,board);
  assert.equal(button.hidden,false);
  assert.equal(button.type,'button');
  assert.deepEqual(calls,[]);
  await button.onclick();
  assert.deepEqual(calls,[{url:expected}]);
});

test('an isolated, private, stale or disconnected room cannot be shared', async t=>{
  const calls=[];
  const {button,update}=mount(t,{share:async data=>calls.push(data)});
  for (const args of [
    [null], [id,null,board], [id,room,null], [id,room,{event:null}],
    [id,{...room,mode:'test'},{test:true,event}], [id,room,{test:true,event}],
    [id,{...room,mode:'test'},board], [id,{...room,eventId:'evt_other'},board],
    [id,room,{test:false,event:{...event,visibility:'private'}}],
    [id,room,{test:false,event:{...event,status:'cancelled'}}],
    ['evt_public',room,board], [id+'&token=omit',room,board], [id+'#omit',room,board]
  ]) {
    update(id,room,board);
    update(...args);
    assert.equal(button.hidden,true);
    await button.onclick();
  }
  assert.deepEqual(calls,[]);
});

test('cancel never copies, unavailable native share falls back to the clipboard', async t=>{
  const copies=[];
  const device={clipboard:{writeText:async text=>copies.push(text)}};
  const {button,update,note}=mount(t,device);
  update(id,room,board);
  await button.onclick();
  assert.deepEqual(copies,[expected]);
  assert.match(note.textContent,/已复制/);
  update(null);
  assert.equal(note.textContent,'');
  const native=mount(t,{...device,share:async()=>{throw new DOMException('Cancelled','AbortError');}});
  native.update(id,room,board);
  await native.button.onclick();
  assert.deepEqual(copies,[expected]);
});

test('a blocked share and clipboard show a selectable URL until the room disconnects', async t=>{
  const {button,update,note,link}=mount(t,{share:async()=>{throw Error('denied');}});
  update(id,room,board);
  await button.onclick();
  assert.equal(link.readOnly,true);
  assert.equal(link.value,expected);
  assert.ok(link.focused && link.selected && !link.hidden);
  assert.match(note.textContent,/选择/);
  update(null);
  assert.equal(link.value,'');
  assert.equal(link.hidden,true);
});

test('a late share failure cannot copy the next room’s link', async t=>{
  const copies=[];
  let fail;
  const {button,update,link}=mount(t,{
    share:()=>new Promise((_,reject)=>{fail=reject;}),
    clipboard:{writeText:async text=>copies.push(text)}
  });
  update(id,room,board);
  const pending=button.onclick();
  update('0a2ca449-b9b8-4fea-8157-8408204235cb',room,board);
  fail(Error('denied'));
  await pending;
  assert.deepEqual(copies,[]);
  assert.equal(link.hidden,true);
});
