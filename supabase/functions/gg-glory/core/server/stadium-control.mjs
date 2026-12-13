const fail=code=>{throw Error(code);};
const judgesStadium=(stadium,actor)=>[stadium.assignedJudge,stadium.backupJudge].includes(actor.id);

// Opening a match is one atomic local operation; it never changes provider pairings.
export function resolveOpenStadium(source,config,actor,match,requestedId){
 const admin=['owner','admin','head_judge'].includes(actor.role);
 if(actor.aal!=='aal2'||!admin&&actor.role!=='judge')fail('JUDGE_NOT_ASSIGNED');
 if(actor.role==='judge'&&!config.judges.some(j=>j.id===actor.id&&j.active))fail('JUDGE_NOT_ASSIGNED');
 const existing=match.stadiumId;
 if(existing&&requestedId&&requestedId!==existing)fail('STADIUM_BUSY');
 let stadium=config.stadiums.find(s=>s.id===(requestedId||existing));
 if(!stadium&&!requestedId&&!existing&&!admin){const own=config.stadiums.filter(s=>s.active&&s.available&&judgesStadium(s,actor));if(own.length!==1)fail(own.length?'STADIUM_SELECTION_REQUIRED':'JUDGE_NOT_ASSIGNED');stadium=own[0];}
 if(!stadium?.active||!stadium.available)fail(admin&&!requestedId&&!existing?'STADIUM_SELECTION_REQUIRED':'STADIUM_UNAVAILABLE');
 if(!admin&&!judgesStadium(stadium,actor))fail('JUDGE_NOT_ASSIGNED');
 if(source.matches.some(other=>other.id!==match.id&&other.stadiumId===stadium.id&&!['complete','cancelled','bye'].includes(other.status)))fail('STADIUM_BUSY');
 const identities=[match.a,match.b].map(id=>source.entries.find(e=>e.id===id)?.playerId).filter(Boolean);
 if(match.a===match.b||identities.length===2&&identities[0]===identities[1])fail('SELF_SLOT_RULING_REQUIRED');
 if(source.matches.some(other=>other.id!==match.id&&other.stadiumId&&!['complete','cancelled','bye'].includes(other.status)&&[other.a,other.b].some(id=>identities.includes(source.entries.find(e=>e.id===id)?.playerId))))fail('PLAYER_BUSY');
 return stadium;
}

export function requireBattleJudge(config,actor,stadiumId){
 const stadium=config.stadiums.find(s=>s.id===stadiumId);
 if(!stadium?.active||!stadium.available)fail('STADIUM_UNAVAILABLE');
 if(actor.aal!=='aal2'||!['owner','admin','head_judge'].includes(actor.role)&&!(actor.role==='judge'&&config.judges.some(j=>j.id===actor.id&&j.active)&&judgesStadium(stadium,actor)))fail('JUDGE_NOT_ASSIGNED');
 return stadium;
}
