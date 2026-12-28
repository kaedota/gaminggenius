import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {entryFor,entryElement,appendEntrySummary} from '../event-entry.mjs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const schedule=JSON.parse(read('data/events.json'));
const g3=schedule.find(e=>e.id==='weekly-1229');
const home=read('index.html'),app=read('app.js');
const now=Date.parse('2026-12-29T19:00:00+08:00');
test('same public group as the GG community, clear instructions, correct times',()=>{
  const action=entryFor(g3,'2026-12-29',now);
  assert.equal(action.href,home.match(/data-link="community" href="([^"]+)"/)[1]);
  assert.equal(new URL(action.href).hostname,'chat.whatsapp.com');
  assert.match(action.zh,/群报名/);assert.equal(action.kind,'register');
  assert.match(g3.entrySummary.zh,/群内报名/);
  assert.match(g3.description,/7 \+ 5 = 12/);
  assert.equal(entryFor(g3,'2026-12-29',now+90*60000).kind,'started');
  assert.equal(entryFor(g3,'2026-12-30',now),null);
});
test('no stale form, unsafe protocol, private or cancelled event can be offered',()=>{
  const check=options=>entryFor({...g3,...options},'2026-12-28',now);
  for(const opt of [{public:false},{status:'cancelled'},{status:'draft'}])assert.equal(check(opt),null);
  for(const registrationUrl of [null,'javascript:alert(1)','https://id:password@example.com','invalid'])assert.equal(check({registrationUrl}).kind,'inquiry');
  assert.equal(check({registrationEndDate:'2026-12-27'}).kind,'closed');
  assert.equal(check({registrationStatus:'full'}).href,undefined);
  assert.equal(check({registrationUrl:'https://forms.gle/Abc'}).href,'https://forms.gle/Abc');
});
test('entry renderer creates a usable bilingual link and keeps tracked actions separate from details',t=>{
  const doc={createElement:tag=>({tag,children:[],append(v){this.children.push(v)},setAttribute(){},addEventListener(evt,f){this[evt]=f}})};
  global.document=doc;global.location={origin:'https://gaminggenius.my'};
  t.after(()=>{delete global.document;delete global.location});
  const e={...g3,startDate:'2099-01-01',endDate:'2099-01-01',battleStartsAt:null};
  const clicks=[],card=doc.createElement('div');
  const link=entryElement(e,(...args)=>clicks.push(args),()=>{});
  card.append(link);appendEntrySummary(card,e,link);
  assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener noreferrer');
  assert.equal(link.children.length,2);assert.match(card.children[1].children[1].textContent,/RM18/);
  link.click();assert.deepEqual(clicks,[[g3.id,'register']]);
  let blocked=false;e.registrationStatus='full';link.click({preventDefault(){blocked=true}});
  assert.ok(blocked);assert.equal(clicks.length,1);
});
test('primary navigation opens upcoming, archive remains explicitly accessible, video follows CTA',()=>{
  assert.match(home,/class="button red" href="#upcoming"/);
  assert.ok(home.indexOf('id="dialog-entry"')<home.indexOf('id="dialog-art"'));
  assert.match(read('site-shell.mjs'),/'EVENTS', 'index.html#upcoming'/);
  assert.match(read('site-shell.mjs'),/'EVENT ARCHIVE', 'index.html#events'/);
  assert.match(app,/mountEntry\(copy,event\)/);assert.match(app,/mountEntry\(\$\('dialog-entry'\),event\)/);
  assert.match(read('public-calendar.js'),/entryElement\(event/);
  assert.match(home,/40 \+ 14 = 54/);
  assert.equal(JSON.parse(read('data/season.json')).events[g3.id].perSlotAwards,true);
});

test('retired Mega link and its event page never offer the old payment form',()=>{
  const short=read('mega/index.html'),archive=read('year-end-mega-battle.html');
  for(const page of [short,archive]){
    assert.match(page,/Registration closed/i);
    assert.match(page,/href="(?:\.\.\/)?index\.html#upcoming"/);
    assert.doesNotMatch(page,/http-equiv=["']refresh|docs\.google\.com\/forms|forms\.gle|Register now|Prepay by QR|Upload your receipt/i);
  }
  assert.match(short,/href="\.\.\/year-end-mega-battle\.html"/);
  assert.match(short,/href="\.\.\/rankings\/"/);
  assert.doesNotMatch(read('mega-battle.mjs'),/docs\.google\.com|forms\.gle|AVAILABILITY_URL|FORM_URL/);
  const event=schedule.find(e=>e.id==='year-end-mega-battle-20261226');
  assert.equal(entryFor(event,'2026-12-28',now),null);
});
