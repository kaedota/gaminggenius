import {gloryState,snapshot} from './store.mjs';
const fail=c=>{throw Error(c);};
export async function hydrateJudges(tx,config){
 const rows=(await tx.query("SELECT account_id,profile FROM br_judge_directory WHERE profile->>'active'='true'")).rows;
 const judges=[...(config.judges||[]).filter(j=>j.id.startsWith('demo-')), ...rows.filter(r=>config.previewOnly===true||!r.profile.synthetic).map(r=>({id:r.account_id,displayName:r.profile.displayName,active:true,headJudge:r.profile.headJudge===true,...(r.profile.pending===true?{pending:true}:{}),...(r.profile.ggEmailLogin===true?{ggEmailLogin:true}:{})}))];
 return {...config,judges};
}
async function source(tx,id){const t=await gloryState(tx,id);if(t)return snapshot(t);return null;}
export function judgeDirectory(repo){return async(action,id,actor,input={})=>{
 if(!actor?.id||!actor.emailVerified)fail('AUTH_REQUIRED');
 return repo.transaction(async tx=>{
  const admin=['owner','admin'].includes(actor.role)&&actor.aal==='aal2',entry=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows[0]?.profile;
  if(action==='directory'){
   if(admin){return{canManage:true,judges:(await tx.query("SELECT account_id,profile-'pendingEmailHash'-'ggEmailLogin' AS profile FROM br_judge_directory ORDER BY account_id")).rows,candidates:(await tx.query('SELECT DISTINCT ON(account_id) account_id,profile FROM br_members ORDER BY account_id')).rows};}
   if(!entry?.active||entry.pending)fail('JUDGE_NOT_IN_DIRECTORY');return{canManage:false,judges:[{account_id:actor.id,profile:entry}]};
  }
  if(action==='directory_update'){
   if(!admin)fail('OWNER_REQUIRED');const accountId=input.accountId;if(!/^[0-9a-f-]{36}$/i.test(accountId||''))fail('INVALID_ACCOUNT_ID');
   const existing=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE',[accountId])).rows[0]?.profile;
   if(actor.preview===true&&existing&&!existing.synthetic)fail('DEMO_CANNOT_CHANGE_REAL_DIRECTORY');let profile=existing;
   if(existing?.pending&& !['activate','deactivate'].includes(input.operation))fail('JUDGE_VERIFICATION_REQUIRED');
   if(input.operation==='add'){
    const member=(await tx.query('SELECT profile FROM br_members WHERE account_id=$1 LIMIT 1',[accountId])).rows[0]?.profile;if(!member)fail('ACCOUNT_MUST_LOGIN_FIRST');
    if(typeof input.displayName!=='string'||!input.displayName.trim()||input.displayName.length>80)fail('INVALID_DISPLAY_NAME');profile={...(existing?.ggEmailLogin===true?{ggEmailLogin:true}:{}),displayName:input.displayName.trim(),active:true,headJudge:input.headJudge===true,synthetic:actor.preview===true};
   }else if(['activate','deactivate','head','judge'].includes(input.operation)){
    if(!profile)fail('JUDGE_NOT_IN_DIRECTORY');profile={...profile};if(input.operation==='deactivate'){
     for(const r of (await tx.query('SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE')).rows){const snap=await source(tx,r.id);if(r.config.stadiums.some(s=>[s.assignedJudge,s.backupJudge].includes(accountId)&&snap?.matches.some(m=>m.stadiumId===s.id&&!['complete','cancelled'].includes(m.status))))fail('JUDGE_HANDOVER_REQUIRED');}
     profile.active=false;
    }else if(input.operation==='activate')profile.active=true;else profile.headJudge=input.operation==='head';
   }else fail('INVALID_DIRECTORY_COMMAND');
   await tx.query('INSERT INTO br_judge_directory VALUES($1,$2) ON CONFLICT(account_id) DO UPDATE SET profile=excluded.profile',[accountId,JSON.stringify(profile)]);return{ok:true};
  }
  if(action==='claim'){
   if(entry?.pending||actor.aal!=='aal2'||entry?.active!==true||actor.preview!==true&&entry.synthetic===true)fail('JUDGE_DIRECTORY_AND_MFA_REQUIRED');if(entry.headJudge===true)fail('HEAD_JUDGE_CAN_CONTROL_ALL');
   const row=(await tx.query('SELECT config,revision FROM br_rooms WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row?.config.enabled)fail('ROOM_DISABLED');if(String(row.revision)!==String(input.expected))fail('REVISION_CONFLICT');
   if(actor.preview===true&&row.config.previewOnly!==true)fail('DEMO_CANNOT_CHANGE_REAL_ROOM');const config=row.config,snap=await source(tx,id),busy=s=>snap?.matches.some(m=>m.stadiumId===s.id&&!['complete','cancelled'].includes(m.status));
   const target=input.stadiumId==null?null:config.stadiums.find(s=>s.id===input.stadiumId);if(input.stadiumId!=null&&(!target?.active||!target.available))fail('STADIUM_UNAVAILABLE');
   if(target?.assignedJudge&&target.assignedJudge!==actor.id){
    const current=(await tx.query('SELECT profile FROM br_judge_directory WHERE account_id=$1',[target.assignedJudge])).rows[0]?.profile;
    const active=current?.active===true&&(row.config.previewOnly===true||current.synthetic!==true)||(config.judges||[]).some(j=>j.id===target.assignedJudge&&j.id.startsWith('demo-')&&j.active&&row.config.previewOnly===true);
    if(active)fail('STADIUM_JUDGE_ALREADY_CLAIMED');
   }
   const old=config.stadiums.filter(s=>[s.assignedJudge,s.backupJudge].includes(actor.id));if(old.length===1&&old[0]===target&&target.assignedJudge===actor.id)return{ok:true};
   if(old.some(busy)||target&&busy(target))fail('JUDGE_HANDOVER_REQUIRED');
   for(const s of old){if(s.assignedJudge===actor.id)s.assignedJudge=null;if(s.backupJudge===actor.id)s.backupJudge=null;}
   if(target)target.assignedJudge=actor.id;
   await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(config),id]);await tx.query('INSERT INTO br_moderation(room_id,actor_id,action,target) VALUES($1,$2,$3,$4)',[id,actor.id,'judge_self_claim',target?.id||null]);return{ok:true};
  }
  fail('INVALID_JUDGE_ACTION');
 });
};}
