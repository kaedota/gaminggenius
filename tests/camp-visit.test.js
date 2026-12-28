import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import { campCapacity, campInquiry, campMap, activityMedia, discoverAlbums } from '../camp-visit.mjs';

const media={kind:'activity',mime:'image/jpeg',url:'https://fpogdariltzvqzbhrhnl.supabase.co/storage/v1/object/sign/gg-camp/photo.jpg'};
const event={status:'completed',published:true,id:'event-a',date:'2026-11-15'};

test('Camp enquiries have a count, source and date in both languages; an unknown date stays unknown',()=>{
  const when='Sunday 3 Jan · 12:00 PM – 3:00 PM MYT';
  for (const lang of ['zh','en']){
    const url=new URL(campInquiry(lang,when,2));
    assert.equal(url.origin+url.pathname,'https://wa.me/60123515699');
    assert.deepEqual([...url.searchParams.keys()],['text']);
    const q=url.searchParams.get('text');
    assert.ok(q.includes(when));
    assert.match(q,/2 children|2 个名额/);
    assert.match(q,/GG 官网|GG website/);
    assert.doesNotMatch(decodeURIComponent(campInquiry(lang,'',1)),/\b2027\b|MYT|undefined/);
  }
  assert.equal(campCapacity({capacity:6}),6);
  for(const capacity of [undefined,0,-1,1.5,20])assert.equal(campCapacity({capacity}),12);
  assert.equal(new URL(campMap).hostname,'maps.google.com');
});

test('Public albums exclude attendance images, blocked media and untrusted URLs',()=>{
  const video={...media,mime:'video/mp4'};
  const mixed=[{kind:'checkin'},{kind:'checkout'},{kind:null},{public:false},{consent_confirmed:false},
    {mime:'text/html'},{url:'https://invalid.example/storage/v1/object/sign/a'},{url:'broken'}];
  assert.deepEqual(activityMedia({media:[media,null,...mixed.map(bad=>({...media,...bad})),video]}),[media,video]);
  assert.deepEqual(activityMedia({}),[]);
});

test('Published active and completed sessions only, no empty albums or historical request flood',async()=>{
  const called=[];
  const call=async(action,{event_id})=>{
    assert.equal(action,'event_album');
    called.push(event_id);
    return {media:event_id==='event-a'?[media]:[]};
  };
  const hidden=[{status:'draft'},{status:'cancelled'},{published:false},{status:'upcoming'},{public_media_count:0}];
  const list=[...hidden.map((v,i)=>({...event,id:'hidden'+i,...v})),event,
    {...event,status:'active',id:'check',public_media_count:2,date:'2026-11-29'},
    ...Array.from({length:7},(_,i)=>({...event,id:'empty'+i,date:'2026-11-08'}))];
  const albums=await discoverAlbums(list,call);
  assert.deepEqual(albums.map(e=>e.id),['check','event-a']);
  assert.deepEqual(called,['event-a','empty0','empty1']);
  assert.deepEqual(await discoverAlbums([event],async()=>{throw Error('offline');}),[]);
});

test('Camp page retains account access, registration CTA and conditional gallery',()=>{
  const source=readFileSync(new URL('../weekend-camp.mjs',import.meta.url),'utf8');
  assert.match(source,/if\(albumEvents.length\)actions.append/);
  assert.match(source,/camp_account_children/);
  assert.match(source,/camp_email_view/);
  assert.match(source,/inquiry.dataset.campInquiry/);
  assert.match(source,/publicCamp\(events\)/);
});
