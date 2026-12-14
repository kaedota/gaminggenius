import {judgeCompletion} from '../server/judge-login.mjs';
import {makeChallonge} from './challonge.mjs';
import {gloryState} from './store.mjs';
import {makeAPIGroupsService} from './api-groups-service.mjs';
import {hasAdministrativeResult} from '../battle-scoring.mjs';
const fail=code=>{throw Error(code);};
export function makeSynchronizer(repo,{key='',allowed=[],providerFactory=options=>makeChallonge(options),nativeOrganizerFactory=null,nativeAuth=null,apiGroupsEnabled=false}={}){
 let provider=providerFactory({key,allowed});const inFlight=new Set();
 function realStaff(actor,input){if(!actor?.id||actor.preview===true||actor.emailVerified!==true||actor.aal!=='aal2'&&!judgeCompletion(actor,input))fail('REAL_GG_STAFF_MFA_REQUIRED');}
 async function inspect(id,actor,input,{judge=false,allowReplay=false}={}){return repo.transaction(async tx=>{
  const r=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0],t=await gloryState(tx,id);if(!r?.config.enabled||!t)fail('EVENT_NOT_FOUND');
  const directory=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows[0]?.profile;const admin=['owner','admin'].includes(actor.role)||directory?.active===true&&directory.synthetic!==true&&directory.headJudge===true,assigned=directory?.active===true&&directory.synthetic!==true;if(directory?.pending===true||actor.aal!=='aal2'&&(!judge||admin||!assigned||directory.ggEmailLogin!==true||!judgeCompletion(actor,input)))fail('JUDGE_NOT_ASSIGNED');if(!admin&&!(judge&&assigned))fail('JUDGE_NOT_ASSIGNED');
  if(judge&&!admin&&hasAdministrativeResult({battle:t.liveMatches?.[input.matchId]?.battle||t.battleHistory?.[input.matchId]}))fail('HEAD_JUDGE_REQUIRED');
  if(input.expected!=null&&String(input.expected)!==String(r.revision))fail('REVISION_CONFLICT');
  if(!admin){
   const live=t.liveMatches?.[input.matchId];
   let stadiumId=live?.status==='in_progress'?live.stadiumId:null;
   // Completed matches release their Stadium. Replaying a verified receipt
   // still requires the current directory role and same Stadium assignment.
   if(!stadiumId&&allowReplay&&/^[0-9a-f-]{36}$/i.test(input.requestId||'')){
    const receipt=(await tx.query('SELECT actor_id,stage,result FROM glory_sync_ops WHERE event_id=$1 AND request_id=$2',[id,input.requestId])).rows[0],authorization=receipt?.result?.authorization;
    if(receipt?.actor_id===actor.id&&receipt.stage==='verified'&&authorization?.matchId===input.matchId)stadiumId=authorization.stadiumId;
   }
   const s=r.config.stadiums.find(s=>s.id===stadiumId);if(!s?.active||!s.available||![s.assignedJudge,s.backupJudge].includes(actor.id))fail('JUDGE_NOT_ASSIGNED');
  }
  return t;
 });}

 const apiGroups=makeAPIGroupsService(repo,{getProvider:()=>provider,authorize:inspect});
 return async function sync(action,id,actor,input={}){
  realStaff(actor,action==='remote'?input:null);
  if(action==='connection')return {configured:provider.configured,engine:'Challonge v2.1',engineMode:'api-groups',testOnly:false,nativeOrganizerAvailable:false,serverKeyPersistent:true,canConfirmSourceContext:actor.role==='owner'&&actor.aal==='aal2'};
  if(['score','refresh'].includes(input.operation))input={...input,operation:input.operation==='score'?'api_score':'api_refresh'};
  if(action!=='remote'||!apiGroupsEnabled||!/^api_/.test(input.operation||''))fail('INVALID_CHALLONGE_OPERATION');
  if(!/^[0-9a-f-]{36}$/i.test(id||''))fail('INVALID_EVENT_ID');
  if(!provider.configured)fail('CHALLONGE_SERVER_KEY_REQUIRED');
  return apiGroups(id,actor,input);
 };
}
