import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {database} from '../server/db.mjs';import {restorePending} from '../glory/restore.mjs';import {gloryService} from '../glory/store.mjs';
const actor={id:randomUUID(),role:'owner',emailVerified:true,aal:'aal2',preview:false};
test('restore verifies same pending source, preserves 27/23 grouping, discards cached scores and secrets, and never overwrites',async()=>{
 const repo=await database(),id=randomUUID(),sourceSlug='ggtest_'+id.replaceAll('-','');
 const entries=Array.from({length:50},(_,i)=>({id:String(i+1),name:'TEST '+i,playerId:null}));
 const state={id,sourceSlug,status:'draft',title:'RESTORE TEST',format:'swiss_cut',groupCount:2,groupCapacity:40,cut:4,swissRounds:4,targetScore:4,finalTargetScore:7,placementThrough:8,points:{win:4,tie:0,gameWin:0,gameTie:0,bye:4},entries,remote:{state:'pending'},organizerPlan:entries.map((e,i)=>({id:e.id,group:i<27?'A':'B'})),organizerOrder:entries.map(e=>e.id).reverse(),nativePrepared:{fake:'DO_NOT_IMPORT'},apiKey:'DO_NOT_IMPORT'};
 const remote={slug:sourceSlug,title:state.title,state:'pending',format:'swiss_cut',settings:{},entries:entries.map((e,i)=>({id:e.id,displayName:e.name,seed:i+1})),matches:[]};
 const provider={configured:true,read:async()=>structuredClone(remote)};
 try{
  const result=await restorePending(repo,provider,actor,{backup:{state}});assert.equal(result.id,id);const restored=(await gloryService(repo)('read',id,actor,{})).state;
  assert.equal(restored.organizerPlan.filter(e=>e.group==='A').length,27);assert.equal(restored.organizerPlan.filter(e=>e.group==='B').length,23);assert.equal(restored.organizerOrder[0],'50');assert.equal(restored.rounds.length,0);assert(!JSON.stringify(restored).includes('DO_NOT_IMPORT'));
  await assert.rejects(restorePending(repo,provider,actor,{backup:{state}}),/ALREADY_EXISTS/);
  remote.state='group_stages_underway';await assert.rejects(restorePending(repo,provider,actor,{backup:{state}}),/DRAFT_ONLY/);
 }finally{await repo.close();}
});
