import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chatBlock,requireChat,validateMessage} from '../supabase/functions/gg-glory/core/chat.mjs';

const player={id:'gg-member',emailVerified:true};
const now=Date.parse('2026-12-25T08:00:00Z');
const legacy={displayName:'Member',canChat:false,ageApproval:'unknown',entryIds:[]};

function check(actor,member,expected,archived=false){
  assert.equal(chatBlock(actor,member,now,archived),expected);
  const send=()=>requireChat(actor,member,now,archived);
  if(expected===null)assert.doesNotThrow(send);
  else assert.throws(send,{message:expected});
}

test('GG sign-in allows chat with no event approval or QX slot, including older unapproved memberships',()=>{
  check(player,{displayName:'Member',entryIds:[]},null);
  check(player,legacy,null);
  check({...player,role:'owner',aal:'aal1'},legacy,null);
  check(null,legacy,'AUTH_REQUIRED');
  check({...player,emailVerified:false},{canChat:true},'VERIFIED_ACCOUNT_REQUIRED');
  check(player,null,'MEMBER_NOT_FOUND');
  check(player,legacy,'ROOM_ARCHIVED',true);
});

test('staff restrictions apply to both composer visibility and sending, including legacy accounts',()=>{
  const expires=new Date(now+1000).toISOString();
  for(const row of [legacy,{canChat:true,ageApproval:'adult_verified'}]){
    check(player,{...row,mutedUntil:expires},'USER_MUTED');
    check(player,{...row,bannedUntil:expires},'USER_BANNED');
    check(player,{...row,bannedUntil:'permanent',mutedUntil:expires},'USER_BANNED');
    check(player,{...row,mutedUntil:null,bannedUntil:null},null);
    check(player,{...row,mutedUntil:new Date(now).toISOString(),bannedUntil:new Date(now-1000).toISOString()},null);
  }
});

test('chat filters still reject private contact details and external links',()=>{
  assert.throws(()=>validateMessage({kind:'text',text:'Call 0123456789'}),/PRIVATE_CONTACT_BLOCKED/);
  assert.throws(()=>validateMessage({kind:'text',text:'https:\/\/example.org'}),/EXTERNAL_LINK_BLOCKED/);
  assert.equal(validateMessage({kind:'text',text:'Go GG!'}).text,'Go GG!');
});
