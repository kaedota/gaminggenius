// Auth has already verified the GG access token. Only opted-in ordinary judges
// can use email-only login. Never change the session's actual assurance level.
export function judgeStaff(actor){
 return actor?.aal==='aal2'||(actor?.role==='judge'&&ordinaryLogin(actor));
}
function ordinaryLogin(actor){
 return actor?.preview===false&&actor.aal==='aal1'&&actor.emailVerified===true&&actor.judgeLoginVerified===true;
}
export function judgeCompletion(actor,input){
 return ordinaryLogin(actor)&&['player','judge'].includes(actor.role)&&input?.operation==='api_score'&&input.completeBattle===true;
}
// Bind a reservation once to a verified account ID. Only the service sees
// the digest. Re-read Auth and factor state even on cached room sessions.
export async function resolveJudgeLogin(repo,actor){
 if(!actor?.id||actor.preview!==false||actor.role!=='player'||actor.emailVerified!==true||!actor.verifiedEmailHash)return actor;
 const verified=await repo.transaction(async tx=>{
  const {rows}=await tx.query(`SELECT d.account_id,d.profile,
    EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id=u.id AND f.status='verified') AS enrolled
   FROM br_judge_directory d JOIN auth.users u ON u.id=$1::uuid
   WHERE u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL
    AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND encode(sha256(convert_to(lower(btrim(u.email)),'UTF8')),'hex')=$2
    AND (d.account_id=u.id::text OR (d.profile->>'pending'='true' AND d.profile->>'pendingEmailHash'=$2))
    AND d.profile @> '{"active":true,"synthetic":false,"headJudge":false,"ggEmailLogin":true}'::jsonb`,
    [actor.id,actor.verifiedEmailHash]);
  // A verified account may bind its reservation before step-up, but an
  // enrolled account cannot use any judge controls until MFA succeeds.
  if(rows.length!==1)return false;
  const entry=rows[0];
  if(entry.profile.pending===true){
   // Stabilize all preassignments, including concurrently edited rooms. Other
   // logins do not lock rooms or rewrite any configuration.
   const locked=await tx.query('SELECT account_id,profile FROM br_judge_directory WHERE account_id=$1 FOR UPDATE',[entry.account_id]);
   const p=locked.rows[0]?.profile;
   if(!p?.pending||p.pendingEmailHash!==actor.verifiedEmailHash||p.active!==true||p.synthetic!==false||p.headJudge!==false||p.ggEmailLogin!==true)return false;
   if((await tx.query('SELECT 1 FROM br_judge_directory WHERE account_id=$1',[actor.id])).rows.length)return false;
   const rooms=await tx.query('SELECT id,config FROM br_rooms ORDER BY id FOR UPDATE');
   await tx.query("UPDATE br_judge_directory SET account_id=$1,profile=profile-'pending'-'pendingEmailHash' WHERE account_id=$2",[actor.id,entry.account_id]);
   for(const {id,config} of rooms.rows){
    let changed=false;
    for(const s of config.stadiums||[])for(const field of ['assignedJudge','backupJudge']){
     if(s[field]===entry.account_id){s[field]=actor.id;changed=true;}
    }
    if(!changed)continue;
    config.judges=(config.judges||[]).map(j=>j.id===entry.account_id?{id:actor.id,active:true,headJudge:false,displayName:p.displayName}:j);
    await tx.query('UPDATE br_rooms SET config=$1,revision=revision+1 WHERE id=$2',[JSON.stringify(config),id]);
   }
  }
  return entry.enrolled===false;
 });
 return {...actor,judgeLoginVerified:verified};
}
