import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectPreview} from '../glory/preview-check.mjs';
const fixture=()=>({groupPlanReference:[{id:'a',group:'A'},{id:'b',group:'A'},{id:'c',group:'B'},{id:'d',group:'B'}],entries:[{id:'1',playerId:'ah'},{id:'2',playerId:'leng'},{id:'3',playerId:'ah'},{id:'4',playerId:'leng'}],remote:{entries:[{id:'1',externalId:'a',groupId:91},{id:'2',externalId:'b',groupId:91},{id:'3',externalId:'c',groupId:92},{id:'4',externalId:'d',groupId:92}],matches:[{id:'m1',a:'1',b:'2',round:1,stage:'swiss'},{id:'m2',a:'3',b:'4',round:1,stage:'swiss'}]}});
test('source groups must match the entire intended partition, not merely group sizes',()=>{
  const t=fixture();assert.equal(inspectPreview(t).groupsVerified,true);
  t.remote.entries[1].groupId=92;t.remote.entries[2].groupId=91;
  assert.equal(inspectPreview(t).reason,'GROUP_PARTITION_MISMATCH');
  t.remote.entries[1].groupId=null;assert.equal(inspectPreview(t).reason,'GROUPS_NOT_AVAILABLE');
  t.remote.entries.pop();assert.equal(inspectPreview(t).groupsVerified,false);
});
test('same-person slots meeting the same opponent are detected from actual matches only',()=>{
  const t=fixture();assert.deepEqual(inspectPreview(t).conflicts,[{type:'REPEATED_OPPONENT',matchIds:['m1','m2'],round:1}]);
  t.remote.matches[1].round=2;assert.equal(inspectPreview(t).conflicts.length,0);
  t.remote.matches[1].round=1;t.entries[3].playerId=null;assert.equal(inspectPreview(t).conflicts.length,0);
  t.entries[1].playerId='ah';assert.equal(inspectPreview(t).conflicts[0].type,'SELF_MATCH');
});
