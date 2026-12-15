import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';
// Existing GG Auth only. Never accepts a role/name/age flag supplied by the browser.
const base='https://fpogdariltzvqzbhrhnl.supabase.co',publicKey='sb_publishable_GVtoTEZ2FvqIm2wHBhUObQ_X6VGkBJe';
export async function authenticateGG(header,{fetchImpl=fetch,skipDashboard=false}={}){
 if(!header)return null;if(!/^Bearer [A-Za-z0-9_.-]+$/.test(header)||header.length>12000)throw Error('AUTH_REQUIRED');
 const headers={Authorization:header,apikey:publicKey};
 const checkRole=async()=>{
  try{
   const r=await fetchImpl(base+'/rest/v1/rpc/gg_session',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(r.ok)return await r.json();
  }catch{}
  return null;
 };
 // Source writes still validate both results on every request. The role RPC
 // receives the same bearer, cannot authorize a caller on its own and never
 // supplies the verified identity or MFA level.
 const userRead=fetchImpl(base+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(8000)});
 const roleRead=skipDashboard?checkRole():null;
 const response=await userRead;if(!response.ok)throw Error('AUTH_REQUIRED');
 const user=await response.json();if(!user.id||!user.email_confirmed_at)throw Error('VERIFIED_ACCOUNT_REQUIRED');
 // /user validation above is authoritative; JWT decoding below only extracts this token's AAL.
 let aal='aal1';try{aal=JSON.parse(Buffer.from(header.slice(7).split('.')[1],'base64url').toString()).aal||'aal1';}catch{}
 const account=await (roleRead??checkRole());
 const role=account?.user_id===user.id&&['owner','admin'].includes(account.role)?account.role:'player';
 // Score commands need the verified account, session role and MFA only.
 let players=[],playersVerified=false;if(!skipDashboard)try{const r=await fetchImpl(base+'/rest/v1/rpc/gg_dashboard',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});if(r.ok){const data=await r.json();if(Array.isArray(data.players)){players=data.players.slice(0,128).filter(p=>typeof p?.player_id==='string'&&p.player_id.length>0&&p.player_id.length<=100&&!/[\u0000-\u001f\u007f]/.test(p.player_id));playersVerified=true;}}}catch{}
 const playerProfiles=players.map(p=>({playerId:p.player_id,displayName:typeof p.display_name==='string'?p.display_name.slice(0,100):'GG Player'}));
 return{id:user.id,role,aal,emailVerified:true,verifiedEmailHash:typeof user.email==='string'?createHash('sha256').update(user.email.trim().toLowerCase()).digest('hex'):null,displayName:playerProfiles[0]?.displayName||'GG Member',playerIds:playerProfiles.map(p=>p.playerId),playerProfiles,playersVerified,preview:false};
}
