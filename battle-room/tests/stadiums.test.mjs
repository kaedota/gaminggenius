import test from 'node:test';import assert from 'node:assert/strict';
import {configureStadiums,projectStadiums,personalCall,gridColumns} from '../stadiums.mjs';import {configFixture,sourceFixture} from '../server/fixture.mjs';
test('each tournament supports 1–12 and future 16/20/40 Stadiums without an architectural cap',()=>{
 for(const quantity of [...Array.from({length:12},(_,i)=>i+1),16,20,40]){const c=configureStadiums(configFixture(),{type:'quantity',quantity},sourceFixture(),[]);assert.equal(c.stadiums.length,quantity);assert.equal(new Set(c.stadiums.map(s=>s.id)).size,quantity);assert.equal(new Set(c.stadiums.map(s=>s.number)).size,quantity);}
});
test('grey assigned, red called, personalised gold by entry ID and blue for all',()=>{
 const c=configFixture(),s=sourceFixture(),m=s.matches[0];m.stadiumId=c.stadiums[0].id;m.status='assigned';assert.equal(projectStadiums(c,s,['slot-1'])[0].colour,'grey');
 m.status='called';assert.equal(projectStadiums(c,s)[0].colour,'red');assert.equal(projectStadiums(c,s,['slot-1'])[0].colour,'gold');assert.equal(projectStadiums(c,s,['slot-8'])[0].colour,'red');
 assert.equal(personalCall(c,s,['slot-1'])[0].stadiumNumber,1);m.status='in_progress';assert.equal(projectStadiums(c,s,['slot-1'])[0].colour,'blue');assert.equal(personalCall(c,s,['slot-1']).length,0);
 m.status='complete';const p=projectStadiums(c,s)[0];assert.equal(p.colour,'grey');assert.equal(p.playerA,'—');assert.equal(p.matchId,null);
});
test('occupied Stadium cannot deactivate, become unavailable, be removed, or disappear in quantity reduction',()=>{
 const c=configFixture(),s=sourceFixture();s.matches[0].stadiumId=c.stadiums[5].id;s.matches[0].status='in_progress';
 for(const patch of [{active:false},{available:false}])assert.throws(()=>configureStadiums(c,{type:'stadium_update',stadiumId:c.stadiums[5].id,patch},s,[]),/STADIUM_BUSY/);
 assert.throws(()=>configureStadiums(c,{type:'quantity',quantity:5},s,[]),/STADIUM_BUSY/);
 assert.throws(()=>configureStadiums(c,{type:'stadium_remove',stadiumId:c.stadiums[5].id},s,[]),/STADIUM_BUSY/);
});
test('judges are independently rostered; primary/backup, renumber and live handover validated',()=>{
 const c=configFixture(12),s=sourceFixture();assert.equal(c.judges.length,4);
 const operation={type:'stadium_update',stadiumId:c.stadiums[0].id,patch:{assignedJudge:c.judges[0].id,backupJudge:c.judges[1].id}};
 const updated=configureStadiums(c,operation,s,c.judges);assert.equal(updated.stadiums[0].backupJudge,'demo-judge-2');
 assert.throws(()=>configureStadiums(c,{...operation,patch:{assignedJudge:'unknown'}},s,c.judges),/JUDGE_NOT_IN_ROSTER/);
 assert.throws(()=>configureStadiums(c,{...operation,patch:{number:2}},s,c.judges),/DUPLICATE_STADIUM_NUMBER/);
 s.matches[0].stadiumId=c.stadiums[0].id;s.matches[0].status='in_progress';assert.throws(()=>configureStadiums(c,operation,s,c.judges),/JUDGE_HANDOVER_REQUIRED/);
 assert.equal(configureStadiums(c,{...operation,handoverConfirmed:true},s,c.judges).stadiums[0].assignedJudge,'demo-judge-1');
});
test('grid adapts to quantity and width',()=>{assert.equal(gridColumns(1,390),1);for(const n of [2,3,4])assert.equal(gridColumns(n,390),2);for(const n of [5,6])assert.equal(gridColumns(n,390),3);assert.equal(gridColumns(12,390),3);assert.equal(gridColumns(12,1000),4);});
