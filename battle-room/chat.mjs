const fail=code=>{throw Error(code);};
export const OFFICIAL_EMOTES=Object.freeze([{id:'gg-fire',name:'On Fire',shortcode:':ggfire:',category:'GG',glyph:'🔥',obsSafe:true},{id:'gg-rip',name:'Let It Rip',shortcode:':letrip:',category:'Battle',glyph:'⚔️',obsSafe:true},{id:'gg-wow',name:'Walao',shortcode:':walao:',category:'GG',glyph:'😲',obsSafe:true}]);
export function safeText(value){if(typeof value!=='string')fail('TEXT_REQUIRED');const text=value.normalize('NFC').trim(),scan=text.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'');if(!text||[...text].length>500)fail('MESSAGE_1_TO_500');if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))fail('INVALID_CONTROL_CHARACTER');
 // Plain text rendering is still mandatory. These checks reduce abuse, not a substitute for moderation.
 if(/(?:https?:|www\.|[a-z0-9-]+\s*(?:\.|\[dot\])\s*(?:com|net|org|my|io|gg|xyz)\b|(?:mailto|javascript|data):)/i.test(scan))fail('EXTERNAL_LINK_BLOCKED');
 if(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i.test(scan)||/(?:\+?60|0)\d[\d -]{7,12}\d/.test(scan))fail('PRIVATE_CONTACT_BLOCKED');
 if(/\b(?:fuck|nigger|porn|casino)\b/i.test(scan))fail('MODERATION_REVIEW_REQUIRED');return text;
}
export function requireChat(actor,member,now){if(!actor?.id)fail('AUTH_REQUIRED');if(!actor.emailVerified)fail('VERIFIED_ACCOUNT_REQUIRED');
 if(!member?.canChat||!['adult_verified','guardian_approved'].includes(member.ageApproval))fail('CHAT_APPROVAL_REQUIRED');
 if(member.bannedUntil==='permanent'||Date.parse(member.bannedUntil||0)>now)fail('USER_BANNED');if(Date.parse(member.mutedUntil||0)>now)fail('USER_MUTED');}
export function validateMessage(input,emotes=OFFICIAL_EMOTES){
 if(input.kind==='emote'){const e=emotes.find(e=>e.id===input.emoteId&&e.disabled!==true);if(!e)fail('EMOTE_UNAVAILABLE');return{kind:'emote',emoteId:e.id,text:''};}
 if(input.kind!=='text')fail('INVALID_MESSAGE_KIND');return{kind:'text',text:safeText(input.text),emoteId:null};
}
export function publicMessage(row){return{id:String(row.id),kind:row.kind,text:row.deleted?'[Message removed]':row.text,emoteId:row.deleted?null:row.emoteId,
  displayName:row.displayName,badges:row.badges||[],createdAt:row.createdAt,replyTo:row.replyTo||null,deleted:!!row.deleted,systemKey:row.systemKey||null};}
