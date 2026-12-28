import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateRankings,upsertResults } from '../ranking.js';
import { seasonReview,malaysiaDay,awardParts } from '../rankings/settlement.mjs';
const data=JSON.parse(readFileSync(new URL('../data/season.json',import.meta.url)));
const event={eligible:true,discipline:'beyblade',multiplier:1,participants:1};
const fixture={id:'season-01',status:'active',startDate:'2026-10-30',endDate:'2026-12-31',
  events:{one:event},results:[{event_id:'one',participants:1}]};
const list=Array.from({length:9},(_,i)=>({total:11-i}));
test('last KL day remains open, then review until explicit completion',()=>{
 const day=ts=>malaysiaDay(new Date(ts));
 assert.equal(seasonReview(fixture,list,day('2026-12-31T15:59:59Z')).ready,false);
 const next=day('2026-12-31T16:00:00Z');
 assert.equal(seasonReview(fixture,list,next).ready,true);
 assert.equal(seasonReview(fixture,list,next).final,false);
 assert.equal(seasonReview({...fixture,status:'completed'},list,next).final,true);
 assert.equal(seasonReview({...fixture,status:'completed'},list,'2026-12-31').final,false);
});
test('missing, incomplete, duplicate alias and corrections prevent settlement, ties are flagged',()=>{
 const check=patch=>seasonReview({...fixture,...patch},list,'2027-01-01');
 assert.equal(check({results:[]}).ready,false);
 assert.equal(check({pendingResults:[{}]}).ready,false);
 assert.equal(check({events:{one:{...event,participants:2}},results:[{event_id:'one',participants:2}]}).ready,false);
 assert.equal(seasonReview(fixture,[...list.slice(0,8),list[7]],'2027-01-01').tie,true);
 const old='g3-battle-night-20261113-recorded',id='weekly-1112';
 const events={[old]:event,[id]:event};
 const results=[{event_id:old,participants:1}];
 assert.equal(check({events,results}).ready,true);
 assert.equal(check({events,results:[...results,{event_id:id,participants:1}]}).ready,false);
});
test('only show amount attributable to a recorded best placement and a residual',()=>{
 const cfg={slots:86,participants:47,multiplier:2},row={final_points:54,placement:1};
 assert.deepEqual(awardParts(row,cfg,data.points),{best:40,remaining:14});
 assert.equal(awardParts({...row,placement:null},cfg,data.points),null);
 assert.equal(awardParts(row,{...cfg,slots:47},data.points),null);
});
test('current standings survive a review and an approved double entry reimport on a copy',()=>{
 const c=structuredClone(data),before=JSON.stringify(c),list=calculateRankings(c.results,c);
 seasonReview(c,list);
 assert.equal(JSON.stringify(c),before);
 c.status='active'; c.events.demo={...event,allowFinalPoints:true,scoringMode:'final-event'};
 const combined={date:c.endDate,player_id:'demo',display_name:'Test',event_id:'demo',participants:1,placement:null,final_points:12};
 const first=upsertResults(c.results,[combined],c);
 assert.deepEqual(upsertResults(first,[combined],c),first);
 assert.equal(calculateRankings(first,c).find(p=>p.id==='demo').total,12);
});
test('completion guard rejects early, pending and unchecked season close',async()=>{
 const {requireSettlement}=await import('../rankings/settlement.mjs');
 const c={...fixture,status:'completed'};
 assert.throws(()=>requireSettlement(c,list,true,'2026-12-31'),/过后/);
 assert.throws(()=>requireSettlement({...c,results:[]},list,true,'2027-01-01'),/不能结算/);
 assert.throws(()=>requireSettlement(c,list,false,'2027-01-01'),/勾选/);
 assert.doesNotThrow(()=>requireSettlement(c,list,true,'2027-01-01'));
});
