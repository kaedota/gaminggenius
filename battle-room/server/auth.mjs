// Existing GG Auth only. Never accepts a role/name/age flag supplied by the browser.
const base='https://fpogdariltzvqzbhrhnl.supabase.co',publicKey='sb_publishable_GVtoTEZ2FvqIm2wHBhUObQ_X6VGkBJe';
export async function authenticateGG(header){
 if(!header)return null;if(!/^Bearer [A-Za-z0-9_.-]+$/.test(header)||header.length>12000)throw Error('AUTH_REQUIRED');
 const headers={Authorization:header,apikey:publicKey};
 const response=await fetch(base+'/auth/v1/user',{headers,redirect:'error',signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error('AUTH_REQUIRED');
 const user=await response.json();if(!user.id||!user.email_confirmed_at)throw Error('VERIFIED_ACCOUNT_REQUIRED');
 // /user validation above is authoritative; JWT decoding below only extracts this token's AAL.
 let aal='aal1';try{aal=JSON.parse(Buffer.from(header.slice(7).split('.')[1],'base64url').toString()).aal||'aal1';}catch{}
 let role='player';try{const r=await fetch(base+'/rest/v1/rpc/gg_session',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});if(r.ok){const account=await r.json();if(account.user_id===user.id&&['owner','admin'].includes(account.role))role=account.role;}}catch{}
 let players=[];try{const r=await fetch(base+'/rest/v1/rpc/gg_dashboard',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(8000)});if(r.ok){const data=await r.json();players=Array.isArray(data.players)?data.players:[];}}catch{}
 return{id:user.id,role,aal,emailVerified:true,displayName:players[0]?.display_name||'GG Member',playerIds:players.map(p=>p.player_id).filter(Boolean),preview:false};
}
