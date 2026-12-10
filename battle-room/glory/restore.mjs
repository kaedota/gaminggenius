import {validateSettings} from './settings.mjs';
import {groupLabels} from './group-plan.mjs';
import {configFixture} from '../server/fixture.mjs';
import {applyRemote,save} from './store.mjs';
const fail=code=>{throw Error(code);};
export async function restorePending(repo,provider,actor,input){
  if(!actor?.id||actor.preview||actor.emailVerified!==true||actor.aal!=='aal2'||!['owner','admin'].includes(actor.role))fail('REAL_GG_STAFF_MFA_REQUIRED');
  if(!provider.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  const old=input.backup?.state;
  if(!old||!/^[a-f0-9-]{36}$/i.test(old.id||'')||old.sourceSlug!=='ggtest_'+old.id.replaceAll('-','')||old.status!=='draft'||old.remote?.state!=='pending'||!Array.isArray(old.entries)||old.entries.length>4096)fail('INVALID_PENDING_BACKUP');
  const keys=['title','slug','game','description','format','groupCount','groupCapacity','cut','swissRounds','targetScore','finalTargetScore','placementThrough','points','allowDraws'];
  const config=validateSettings(Object.fromEntries(keys.map(k=>[k,old[k]])));
  if(String(config.description||'').length>5000||String(config.game||'').length>100)fail('INVALID_PENDING_BACKUP');
  const remote=await provider.read(old.sourceSlug);
  if(remote.state!=='pending'||remote.matches.some(m=>m.status==='complete'))fail('NATIVE_DRAFT_ONLY');
  const ids=new Set(old.entries.map(e=>e.id));
  if(ids.size!==old.entries.length||remote.entries.length!==ids.size||remote.entries.some(e=>!ids.has(e.id)))fail('NATIVE_ROSTER_MISMATCH');
  const references=new Map((old.groupPlanReference||[]).map(e=>[e.id,e]));
  const drafts=new Map((old.organizerPlan||[]).map(e=>[e.id,e]));const labels=groupLabels(config.groupCount);
  const organizerPlan=remote.entries.map(e=>{const group=drafts.get(e.id)?.group??references.get(e.externalId)?.group??'';if(group&&!labels.includes(group))fail('INVALID_GROUP');return{id:e.id,group};});
  const order=old.organizerOrder?.length===ids.size&&new Set(old.organizerOrder).size===ids.size&&old.organizerOrder.every(id=>ids.has(id))?old.organizerOrder:remote.entries.map(e=>e.id);
  const prior=old.entries.map(e=>({id:e.id,playerId:typeof e.playerId==='string'&&e.playerId.length<=100?e.playerId:null}));
  const state=applyRemote({...config,id:old.id,status:'draft',entries:prior,rounds:[],seedOrder:[],liveMatches:{},warnings:[],engine:'challonge-v2.1',organizerPlan,organizerOrder:order},remote);
  const quantity=Number.isInteger(old.stadiumQuantity)&&old.stadiumQuantity>=1&&old.stadiumQuantity<=12?old.stadiumQuantity:6;
  return repo.transaction(async tx=>{
    if((await tx.query('SELECT 1 FROM glory_events WHERE id=$1',[old.id])).rows.length)fail('EVENT_ALREADY_EXISTS');
    const cfg=configFixture(quantity);cfg.judges=[];cfg.previewOnly=false;
    await tx.query('INSERT INTO glory_events VALUES($1,$2)',[old.id,JSON.stringify(state)]);await tx.query('INSERT INTO br_rooms(id,config) VALUES($1,$2)',[old.id,JSON.stringify(cfg)]);
    await save(tx,state,actor,{type:'restore_pending_backup',sourceSlug:remote.slug},{});
    return{ok:true,id:old.id,message:'已回读核对同一场 Challonge，恢复名单、分组草稿和顺序；没有新建外部赛事，也没有开赛。'};
  });
}
