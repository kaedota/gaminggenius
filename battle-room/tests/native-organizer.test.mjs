import test from 'node:test';import assert from 'node:assert/strict';
import {validateNativePlan,makeNativeOrganizer,previewHash} from '../glory/native-organizer.mjs';
import {editOrganizerPlan,nativePlanPayload} from '../glory/organizer-plan.mjs';
test('uneven 26/24 plan maps exact provider IDs; duplicate and incomplete plans are rejected',()=>{
  const entries=Array.from({length:50},(_,i)=>({id:String(i+1),seed:i+1,displayName:'Player '+i})),plan=entries.map((e,i)=>({id:e.id,groupIndex:i<26?0:1}));
  const out=validateNativePlan(plan,entries,2);assert.equal(out.filter(e=>e.groupIndex===0).length,26);assert.equal(out.filter(e=>e.groupIndex===1).length,24);
  assert.throws(()=>validateNativePlan(plan.slice(1),entries,2));assert.throws(()=>validateNativePlan([plan[0],...plan.slice(0,49)],entries,2));
  assert.throws(()=>validateNativePlan(plan.map(e=>({...e,groupIndex:0})),entries,2),/EMPTY_GROUP/);
  assert.throws(()=>validateNativePlan(plan,entries.map(e=>({...e,displayName:'Duplicate'})),2),/AMBIGUOUS/);
});
test('source-bound draft edits remain separate from source data and invalidate the old preview',()=>{
  const t={sourceSlug:'ggtest_x',groupCount:2,status:'draft',entries:[{id:'1',name:'A'},{id:'2',name:'B'}],remote:{state:'pending',entries:[{id:'1',externalId:'old1'},{id:'2',externalId:'old2'}],matches:[]},groupPlanReference:[{id:'old1',group:'A'},{id:'old2',group:'B'}],nativePrepared:{fingerprint:'old'}};
  const remote=JSON.stringify(t.remote);editOrganizerPlan(t,{type:'group_batch',ids:['1','2'],group:'B'});
  assert.equal(t.nativePrepared,undefined);assert.equal(JSON.stringify(t.remote),remote);assert.deepEqual(nativePlanPayload(t).plan.map(e=>e.groupIndex),[1,1]);
  t.remote.state='group_stages_underway';assert.throws(()=>editOrganizerPlan(t,{type:'group',id:'1',group:'A'}),/DRAFT_ONLY/);
});
test('browser bridge rejects unapproved URLs and missing provider-state guard before browser writes',async()=>{
  let navigations=0;const page={goto(){navigations++;throw Error('must not navigate');}},bridge=makeNativeOrganizer({page,expectedOwner:'GamingGenius'});
  await assert.rejects(bridge.preview('../x'),/NOT_ALLOWED/);await assert.rejects(bridge.preview('real_tournament'),/NOT_ALLOWED/);await assert.rejects(bridge.preview('ggtest_safe'),/STATE_GUARD_REQUIRED/);assert.equal(navigations,0);
  assert.notEqual(previewHash([{players:['1','2']}]),previewHash([{players:['1','3']}]));
});
