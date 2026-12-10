import test from 'node:test';
import assert from 'node:assert/strict';
import {planGroup, moveGroupPosition, groupLabels} from '../glory/group-plan.mjs';
test('50 checked-in slots can be planned 26/24, including separate slots for one player', () => {
  const t = {status:'draft',groupCount:2,entries:Array.from({length:50},(_,i)=>({id:String(i),playerId:i<2?'same-player':String(i),checkedIn:true,group:i<25?'A':'B'}))};
  planGroup(t,{id:'25',group:'A'});
  assert.equal(t.entries.filter(e=>e.group==='A').length,26);
  assert.equal(t.entries.filter(e=>e.group==='B').length,24);
  planGroup(t,{id:'1',group:'B'});
  assert.equal(t.entries[0].group,'A'); assert.equal(t.entries[1].group,'B');
  assert(t.entries.every(e=>e.checkedIn));
  moveGroupPosition(t,{id:'25',direction:-1});
  assert.equal(t.seedOrder.indexOf('25')+1,t.seedOrder.indexOf('24'));
  assert.equal(new Set(t.seedOrder).size,50);
});
test('invalid, started or source-bound draft changes never pretend to update Challonge', () => {
  const t={status:'draft',groupCount:2,entries:[{id:'a',group:'A'}]};
  assert.throws(()=>planGroup(t,{id:'a',group:'C'}),/INVALID_GROUP/);
  t.sourceSlug='ggtest_example';
  assert.throws(()=>planGroup(t,{id:'a',group:'B'}),/GROUP_PLAN_DRAFT_ONLY/);
  assert.equal(t.entries[0].group,'A');
  assert.equal(groupLabels(28)[27],'G28');
});

test('official bracket URLs allow only safe tournament slugs and documented tabs',async()=>{
 const {nativeModuleURL}=await import('../glory/native-view.mjs');
 assert.equal(new URL(nativeModuleURL('ggtest_example','groups')).pathname,'/ggtest_example/module');
 assert.equal(new URL(nativeModuleURL('ggtest_example','groups')).searchParams.get('tab'),'groups');
 assert.throws(()=>nativeModuleURL('evil.example/x','groups'),/INVALID_NATIVE_VIEW/);
 assert.throws(()=>nativeModuleURL('ggtest_example','admin'),/INVALID_NATIVE_VIEW/);
});
