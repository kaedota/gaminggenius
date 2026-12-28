import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {calculateRankings,pointsFor} from '../ranking.js';
import {prepareSlots,prepareRegular,slotHeader} from '../rankings/slot-import.mjs';
const season=JSON.parse(readFileSync(new URL('../data/season.json',import.meta.url)));
const calendar=JSON.parse(readFileSync(new URL('../data/events.json',import.meta.url)));
const key='weekly-1229',params={players:3,slots:5,calendar};
const csv=[slotHeader,
 'GG-8101,Alpha,1,,true,attended',
 'GG-8101,Alpha,2,,false,attended',
 'GG-8102,Beta,1,1,true,attended',
 'GG-8102,Beta,2,,false,no_show',
 'GG-8103,Gamma,1,,false,disqualified'].map((s,i)=>{
  if(!i)return s;
  const x=s.split(',');x.splice(4,0,'3');return 'season-01,weekly-1229,2026-12-29,'+x.join(',');
 }).join('\n');
const regular='event_id,date,player_id,display_name,placement,participants,final_points\nweekly-1229,2026-12-29,GG-8101,Alpha,,3,12';
const fixture=()=>({...season,results:[],pointAdjustments:[],status:'active',events:{[key]:{...season.events[key],participants:3,slots:5}}});
test('one highest band per slot, no extra multiplier, merged once and idempotent',()=>{
 const c=fixture();
 const before=JSON.stringify(c);
 const result=prepareSlots(csv,c,params);
 assert.equal(JSON.stringify(c),before);
 assert.deepEqual(result.combined.map(r=>r.slot_awards),[[7,5],[20,0],[0]]);
 assert.deepEqual(result.rows.map(r=>pointsFor(r,c)),[12,20,0]);
 assert.equal(calculateRankings(result.rows,c).length,2);
 assert.deepEqual(prepareSlots(csv,result.config,params).rows,result.rows);
 c.events[key].multiplier=2;
 assert.deepEqual(prepareSlots(csv,c,params).rows.map(r=>pointsFor(r,c)),[24,40,0]);
});
test('incomplete or inconsistent events, non-approved scoring, repeated slots and extras rejected',()=>{
 const c=fixture();
 for(const text of [
    csv.slice(0,csv.lastIndexOf('\n')),csv.replace('Alpha,2','Alpha,1'),
    csv.replace('Alpha,2','Alpha,3'),csv.replace('Alpha,2','Other,2'),
    csv.replace('2026-12-29','2026-12-28'),csv.replace('GG-8103','GG-8102'),
    csv.replace('true,attended',',attended'),csv.replace('false,no_show','true,no_show'),
    csv.replace('attendance','final_points'),csv.replace('attendance','phone'),
    csv.replace('disqualified','invalid'),csv.replace('Alpha,1','Alpha,01'),
    csv.replace('GG-8103','GG-0000'),csv.replace('GG-8103','GG-08103'),
    csv.replace('attended',''),csv.replace('attended','""'),
    csv.replace('weekly-1229','other'),csv.replace('season-01','season-02')
 ])assert.throws(()=>prepareSlots(text,c,params));
 assert.throws(()=>prepareSlots(csv,c,{...params,players:4}));
 assert.throws(()=>prepareSlots(csv,c,{...params,slots:4}));
 c.events[key].perSlotAwards=false;
 assert.throws(()=>prepareSlots(csv,c,params));
});
test('verified slot ledger protected from partial regular corrections and roster omissions',()=>{
 const c=fixture();
 assert.equal(prepareRegular(regular,c)[0].final_points,12);
 const {config}=prepareSlots(csv,c,params);
 assert.throws(()=>prepareRegular(regular,config),/逐名额/);
 assert.throws(()=>prepareSlots(csv.replace('GG-8103','GG-8128'),config,params),/遗漏/);
 assert.throws(()=>prepareRegular(csv,c));
 assert.throws(()=>prepareRegular(regular.slice(0,-2),c));
});
