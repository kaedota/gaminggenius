import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRoster} from '../glory/roster.mjs';
import {planGroups} from '../glory/group-plan.mjs';
test('plain A/B roster lines retain separate slots and a shared player identity',()=>{
  let n=0;const uuid=()=>String(++n);
  const entries=parseRoster('AH BEAN A\nAH BEAN B\nLENGZAIBOSS A\nLENGZAIBOSS B',[],uuid);
  assert.deepEqual(entries.map(e=>[e.name,e.slot]),[['AH BEAN','A'],['AH BEAN','B'],['LENGZAIBOSS','A'],['LENGZAIBOSS','B']]);
  assert.equal(new Set(entries.map(e=>e.id)).size,4);
  assert.equal(entries[0].playerId,entries[1].playerId);assert.notEqual(entries[0].playerId,entries[2].playerId);
  const later=parseRoster('ah bean B',entries,uuid);assert.equal(later[0].playerId,entries[0].playerId);
  const ordinary=parseRoster('KAKA\nKAKA',[],uuid);assert(ordinary.every(e=>!e.slot&&!e.playerId));
});
test('bulk selection moves checked-in slots atomically without changing their check-in or identity',()=>{
  const entries=Array.from({length:50},(_,i)=>({id:String(i),checkedIn:true,group:'',playerId:'person-'+Math.floor(i/2)}));
  const t={status:'draft',groupCount:2,entries};
  planGroups(t,{ids:entries.slice(0,26).map(e=>e.id),group:'A'});
  planGroups(t,{ids:entries.slice(26).map(e=>e.id),group:'B'});
  assert.equal(entries.filter(e=>e.group==='A').length,26);assert.equal(entries.filter(e=>e.group==='B').length,24);assert(entries.every(e=>e.checkedIn));
  const before=JSON.stringify(t);assert.throws(()=>planGroups(t,{ids:['0','missing'],group:'B'}),/ENTRY_NOT_FOUND/);assert.equal(JSON.stringify(t),before);
  t.sourceSlug='ggtest_bound';assert.throws(()=>planGroups(t,{ids:['0'],group:'B'}),/DRAFT_ONLY/);
});
