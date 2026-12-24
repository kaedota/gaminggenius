import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderFloor } from '../glory/qx-floor.mjs';

// Minimal DOM for offline rendering. No navigation, provider calls or polling.
class Element {
  constructor(tag) { this.tag = tag; }
  children = [];
  classList = {add() {}};
  dataset = {};
  append(...items) { this.children.push(...items); }
  prepend(...items) { this.children.unshift(...items); }
  replaceChildren(...items) { this.children = items; }
  setAttribute(key, value) { this[key] = value; }
  all() { return [this, ...this.children.flatMap(child => child.all())]; }
}

test('Glory Go and GG Live use public pre-start event links only', async t => {
  globalThis.document = {documentElement:{lang:'en'}, createElement:tag => new Element(tag),
    addEventListener() {}, querySelector:() => null};
  globalThis.window = {addEventListener() {}};
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  t.mock.method(globalThis, 'setTimeout', () => 0);
  const { mountBoard } = await import('../queuex-board.mjs');
  const board = new Element('section'), floor = new Element('section');
  let model = null;
  const update = mountBoard(board, async () => model);
  await new Promise(resolve => setImmediate(resolve));
  const url = 'https://qxc.app/t/example';
  async function check(event, verify, test = false) {
    model = {test,event:{status:'upcoming',url,name:'Example',...event},floor:{waiting:[],stadiums:[]},table:{rows:[]}};
    renderFloor(floor, model);
    await update();
    for (const root of [floor,board]) {
      const nodes = root.all();
      verify(nodes.filter(n => n.className?.endsWith('-register')), nodes.filter(n => n.href), nodes);
    }
  }
  for (const [lang, label, details, closed, pending, full] of [
    ['en','Register on QueueX','View event on QueueX','Registration closed','Registration hasn’t opened yet','Full'],
    ['zh-CN','去 QueueX 报名','在 QueueX 查看赛事','报名已截止','报名尚未开放','名额已满']
  ]) {
    document.documentElement.lang = lang;
    await check({url:url+'?private=omit#token',registration:'open',entries:15,capacity:16}, (cta, links) => {
      assert.equal(cta.length, 1);
      assert.equal(cta[0].textContent, label);
      assert.equal(cta[0].tag, 'a');
      assert.ok(links.some(n => n.textContent === 'Powered by QueueX'));
      for (const link of links) {
        assert.equal(link.href, url);
        assert.equal(link.target, '_blank');
        assert.equal(link.rel, 'noopener noreferrer');
      }
    });
    await check({registration:'open'}, (cta, links, nodes) => {
      assert.equal(links.length, 0);
      assert.equal(cta[0].tag, 'summary');
      assert.equal(cta[0].textContent, label);
      assert.ok(nodes.some(n => n.textContent === 'Powered by QueueX'));
    }, true);
    for (const [registration, status] of [['closed',closed],['not_open',pending]]) {
      for (const demo of [true,false]) await check({registration}, (cta, links, nodes) => {
        assert.equal(cta.length, 0);
        assert.ok(nodes.some(n => n.textContent === status));
        assert.ok(nodes.some(n => n.textContent === 'Powered by QueueX'));
        assert.deepEqual(links.map(n => n.textContent), demo ? [] : ['Powered by QueueX']);
      }, demo);
    }
    for (const event of [{}, {registration:'unknown'}, {registration:'open',entries:16,capacity:16},
      {registration:'open',entries:17,capacity:16}]) await check(event, (cta, links, nodes) => {
      assert.equal(cta.length, 0);
      assert.deepEqual(links.map(n => n.textContent), [details,'Powered by QueueX']);
      assert.equal(links[0].href, url);
      assert.equal(nodes.some(n => n.textContent === full), Boolean(event.capacity));
    });
    await check({}, (cta, links, nodes) => {
      assert.equal(cta.length, 0);
      assert.equal(links.length, 0);
      assert.ok(nodes.some(n => n.tag === 'summary' && n.textContent === details));
    }, true);
  }
  for (const status of ['live','completed']) await check({status, registration:'open'}, (cta, links) => {
    assert.equal(cta.length, 0);
    assert.deepEqual(links.map(n => n.textContent), ['Powered by QueueX']);
  });
  for (const event of [{visibility:'private'}, {url:'https://queuex.co/'}, {url:'javascript:alert(1)'},
    {url:'https://user@queuex.co/t/demo'}, {url:'https://qxc.app.invalid/t/demo'}, {url:'http://qxc.app/t/demo'}]) {
    await check({registration:'open',...event}, (cta, links) => {
      assert.equal(cta.length, 0);
      assert.equal(links.length, 0);
    });
  }
});

test('kickoff shows only announced stadiums and hides the cached signup link',t=>{
  globalThis.document={documentElement:{lang:'zh-CN'},createElement:tag=>new Element(tag)};
  t.after(()=>{delete globalThis.document;});
  const root=new Element('section');
  const model={test:false,event:{status:'upcoming',id:'evt_demo',name:'Test',registration:'open',
    url:'https://queuex.co/demo'},floor:{stadiums:[{name:'A',state:'open'},
      {name:'B',state:'called',sides:[{name:'Private'}]}]}};
  renderFloor(root,model);
  const nodes=cls=>root.all().filter(n=>n.className==='qxf-'+cls);
  assert.equal(nodes('register').length,1);
  assert.equal(nodes('player').length,0);
  const notices=[{name:'A',state:'called',sides:[{id:'ply_a',name:'Orbit'},{name:'Nova'}]}];
  renderFloor(root,{...model,notices},['ply_a']);
  assert.equal(nodes('register').length,0);
  assert.deepEqual(nodes('player').map(n=>n.textContent),['Orbit','Nova']);
  assert.equal(nodes('personal')[0].hidden,false);
  assert.equal(nodes('tools')[0].hidden,true);
  const complete={...model,event:{...model.event,status:'completed'},table:null};
  renderFloor(root,{...complete,awaitingFinal:true});
  assert.match(nodes('empty')[0].textContent,/等待 QueueX/);
  renderFloor(root,complete);
  assert.match(nodes('empty')[0].textContent,/无法更新/);
  renderFloor(root,null);
  assert.equal(nodes('player').length,0);
  assert.equal(nodes('personal')[0].hidden,true);
});

test('past calls and final scores stay separate from active notices, even during search',t=>{
  globalThis.document={documentElement:{lang:'zh-CN'},createElement:tag=>new Element(tag)};
  t.after(()=>{delete globalThis.document;});
  const root=new Element('section');
  const nodes=cls=>root.all().filter(n=>n.className==='qxf-'+cls);
  const at=Date.parse('2026-12-24T05:00:00Z');
  const item={at,state:'called',matchId:'mat_one',stadium:'3',sides:[{name:'Orbit'},{name:'Nova'}]};
  const model={test:true,event:{id:'evt_demo',status:'live',name:'Demo'},
    floor:{stadiums:[{name:'3',state:'open',sides:[]}],waiting:[],count:0},
    history:[{...item,state:'open',at:at+1000,sides:[{name:'Orbit',score:0},{name:'Nova',score:4}]},item]};
  renderFloor(root,model,['ply_one']);
  assert.deepEqual(nodes('when').map(n=>n.textContent),['13:00:01','13:00:00']);
  assert.deepEqual(nodes('what').map(n=>n.textContent),['终场比分','叫号记录']);
  assert.match(nodes('pair')[0].textContent,/Orbit\s+0 – 4\s+Nova/);
  assert.equal(nodes('station').length,1);
  assert.equal(nodes('personal')[0].hidden,true);
  assert.equal(nodes('player').length,0);
  const search=nodes('search')[0];
  search.value='Orbit';
  search.oninput();
  assert.equal(nodes('station').length,0);
  assert.equal(nodes('record').length,2);
  search.value='other';
  search.oninput();
  assert.equal(nodes('history').length,0);
  search.value='';
  nodes('tab')[1].onclick();
  assert.equal(nodes('record').length,0);
  nodes('tab')[0].onclick();
  assert.equal(nodes('record').length,2);
  renderFloor(root,{event:null});
  assert.equal(nodes('record').length,0);
});

test('recovered results use round numbers, never fake timestamps or duplicate a signed final',t=>{
  globalThis.document={documentElement:{lang:'en'},createElement:tag=>new Element(tag)};
  t.after(()=>{delete globalThis.document;});
  const root=new Element('section');
  const nodes=cls=>root.all().filter(n=>n.className==='qxf-'+cls);
  const result={round:2,matchId:'mat_one',stadium:null,sides:[{name:'Orbit',score:0},{name:'Nova',score:4}]};
  const model={test:true,event:{id:'evt_demo',status:'live',name:'Demo'},
    floor:{stadiums:[{name:'3',state:'open',sides:[]}],waiting:[],count:0},results:[result]};
  renderFloor(root,model);
  assert.equal(nodes('what')[0].textContent,'Final score');
  assert.equal(nodes('when')[0].textContent,'R2');
  assert.equal(nodes('when')[0].dateTime,undefined);
  assert.equal(nodes('personal')[0].hidden,true);
  assert.equal(nodes('score').length,0);
  renderFloor(root,{...model,history:[{...result,at:Date.parse('2026-12-24T05:01:00Z'),state:'open'}]});
  assert.equal(nodes('record').length,1);
  assert.equal(nodes('when')[0].textContent,'13:01:00');
  renderFloor(root,{...model,event:{...model.event,status:'upcoming'}});
  assert.equal(nodes('record').length,0);
});
