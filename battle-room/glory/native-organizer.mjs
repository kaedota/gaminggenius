// Product-side UI adapter for the documented organizer interface. No cookie export,
// private HTTP endpoints, local pairings, or password handling.
import {createHash} from 'node:crypto';
const fail=message=>{throw Error(message);};
export const previewHash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function validateNativePlan(plan,entries,groupCount){
  if(!Array.isArray(plan)||plan.length!==entries.length||!Number.isInteger(groupCount)||groupCount<1||groupCount>128)fail('NATIVE_INVALID_GROUP_PLAN');
  const ids=new Set(),known=new Map(entries.map(e=>[e.id,e])),names=new Set();
  for(const p of plan){
    const entry=known.get(p.id);
    if(!entry||ids.has(p.id)||!Number.isInteger(p.groupIndex)||p.groupIndex<0||p.groupIndex>=groupCount)fail('NATIVE_INVALID_GROUP_PLAN');
    ids.add(p.id);
    if(names.has(entry.displayName)||!Number.isInteger(entry.seed))fail('NATIVE_AMBIGUOUS_ROSTER');
    names.add(entry.displayName);
  }
  if(new Set(plan.map(p=>p.groupIndex)).size!==groupCount)fail('NATIVE_EMPTY_GROUP');
  return plan.map(p=>({...p,...known.get(p.id)}));
}
// This function reads only visible organizer DOM and is also used by fixture tests.
export function readGroupDOM(){
  return Array.from(document.querySelectorAll('[data-rbd-droppable-id^="group-participant-droppable-"]')).map(el=>({
    id:el.getAttribute('data-rbd-droppable-id').replace('group-participant-droppable-',''),
    label:el.closest('.default-panel')?.querySelector('h3 .title > div')?.textContent?.trim(),
    entries:Array.from(el.querySelectorAll('[data-rbd-draggable-id]')).map(row=>({
      id:/-participant-(\d+)$/.exec(row.getAttribute('data-rbd-draggable-id'))?.[1],
      name:row.querySelector('.text.-break')?.textContent?.trim(),
    })),
  }));
}
export function readPreviewDOM(){
  const panel=Array.from(document.querySelectorAll('[role="tabpanel"]')).find(el=>!el.hidden&&el.getAttribute('data-state')!=='inactive'&&el.querySelector('svg.bracket-svg'));
  if(!panel)return null;
  return Array.from(panel.querySelectorAll('svg.bracket-svg')).map((svg,groupIndex)=>({groupIndex,matches:Array.from(svg.querySelectorAll('g.match')).map(m=>({
    identifier:m.getAttribute('data-identifier'),players:Array.from(m.querySelectorAll('.match--player')).map(p=>({id:p.getAttribute('data-participant-id'),name:p.querySelector('title')?.textContent})),
  })).filter(m=>m.players.length)}));
}
export function makeNativeOrganizer({page,expectedOwner,allowed=[],assertPending,onWriteAttempt=()=>{}}){
  const allow=new Set(allowed);let active=false;
  const guard=slug=>{if(!/^[A-Za-z0-9_-]{1,100}$/.test(slug)||!allow.has(slug)&&!/^ggtest_[a-z0-9_]+$/.test(slug))fail('NATIVE_EVENT_NOT_ALLOWED');};
  const readGroups=()=>page.evaluate(readGroupDOM);
  async function waitGroups(predicate){
    // Poll only bounded DOM readbacks; writes are never retried.
    for(let i=0;i<80;i++){const result=await readGroups();if(predicate(result))return result;await page.waitForTimeout(250);}
    fail('NATIVE_WRITE_NOT_VERIFIED');
  }
  async function organizer(slug){
    guard(slug);await page.goto('https://challonge.com/'+slug+'/manage_groups');
    try{await page.getByRole('link',{name:'Manage Groups',exact:true}).waitFor({state:'visible',timeout:15000});}
    catch{
      const text=await page.locator('body').innerText().catch(()=>'');
      if(/Performing security verification|Verify you are human|verify that you are not a bot/i.test(text))fail('NATIVE_HUMAN_VERIFICATION_REQUIRED');
      if(/\/users\/sign_in|\/login/.test(page.url()))fail('NATIVE_OWNER_LOGIN_REQUIRED');
      fail('NATIVE_ORGANIZER_NOT_READY');
    }
    const owners=await page.getByRole('link',{name:expectedOwner,exact:true}).all();
    let ownerOK=false;
    for(const link of owners){const href=await link.getAttribute('href');if(href&&new URL(href,'https://challonge.com').pathname.toLowerCase()==='/users/'+expectedOwner.toLowerCase())ownerOK=true;}
    if(!ownerOK)fail('NATIVE_OWNER_LOGIN_REQUIRED');
    await page.getByRole('button',{name:'+ Add Group',exact:true}).waitFor({state:'visible',timeout:15000});
  }
  async function locked(fn){if(active)fail('NATIVE_BRIDGE_BUSY');active=true;try{return await fn();}finally{active=false;}}
  async function pending(slug){guard(slug);if(typeof assertPending!=='function')fail('NATIVE_STATE_GUARD_REQUIRED');await assertPending(slug);}
  function row(id){return page.locator('[data-rbd-draggable-id$="-participant-'+id+'"]');}
  async function move(slug,entry,targetIndex){
    const groups=await readGroups(),source=groups.findIndex(g=>g.entries.some(e=>e.id===entry.id));
    if(source===targetIndex)return;
    if(source<0)return false;
    await pending(slug);
    // Seed click exposes the same row's move action without changing its value.
    await row(entry.id).locator('.seed button').click();
    await row(entry.id).locator('[data-tooltip="Move to another group"] button').click();
    await page.getByRole('heading',{name:'Move Participant To Group',exact:true}).waitFor({state:'visible'});
    await page.getByRole('combobox').selectOption({index:targetIndex});
    onWriteAttempt();await page.getByRole('button',{name:'Save Changes',exact:true}).click();
    await waitGroups(gs=>gs[targetIndex]?.entries.some(e=>e.id===entry.id)&&!gs[source]?.entries.some(e=>e.id===entry.id));
    return true;
  }
  async function apply(slug,{plan,entries,groupCount}){
    return locked(async()=>{
      const desired=validateNativePlan(plan,entries,groupCount);await pending(slug);await organizer(slug);
      let groups=await readGroups();if(groups.length>groupCount)fail('NATIVE_EXTRA_GROUPS_REQUIRE_REVIEW');
      while(groups.length<groupCount){await pending(slug);const count=groups.length;onWriteAttempt();await page.getByRole('button',{name:'+ Add Group',exact:true}).click();groups=await waitGroups(gs=>gs.length===count+1);}
      // Existing members move by source participant ID; unknown members fail closed.
      const expectedIDs=new Set(entries.map(e=>e.id));
      if(groups.some(g=>g.entries.some(e=>!expectedIDs.has(e.id))))fail('NATIVE_ROSTER_MISMATCH');
      for(const e of desired)await move(slug,e,e.groupIndex);
      for(let index=0;index<groupCount;index++){
        const currentIDs=new Set((await readGroups()).flatMap(g=>g.entries.map(e=>e.id)));
        const unassigned=desired.filter(e=>e.groupIndex===index&&!currentIDs.has(e.id));
        if(!unassigned.length)continue;
        await pending(slug);await page.getByRole('button',{name:'Assign Participants',exact:true}).nth(index).click();
        const label=(await readGroups())[index]?.label;if(!label)fail('NATIVE_GROUP_LABEL_MISSING');
        await page.getByRole('heading',{name:'Group '+label,exact:true}).waitFor({state:'visible'});
        for(const e of unassigned){
          const choice=page.getByText(e.displayName,{exact:true});
          if(await choice.count()!==1)fail('NATIVE_AMBIGUOUS_ROSTER');
          await choice.click();
        }
        onWriteAttempt();await page.getByRole('button',{name:'Save Changes',exact:true}).click();
        await waitGroups(gs=>unassigned.every(e=>gs[index]?.entries.some(p=>p.id===e.id)));
      }
      // Positions within each group are also written through the original control.
      for(let index=0;index<groupCount;index++){
        const ordered=desired.filter(e=>e.groupIndex===index);
        for(let pos=0;pos<ordered.length;pos++){
          const id=ordered[pos].id,actual=(await readGroups())[index]?.entries;
          if(actual?.[pos]?.id===id)continue;
          await pending(slug);await row(id).locator('.seed button').click();
          await row(id).getByRole('textbox').fill(String(pos+1));onWriteAttempt();await row(id).getByRole('textbox').press('Enter');
          await waitGroups(gs=>gs[index]?.entries[pos]?.id===id);
        }
      }
      groups=await readGroups();
      if(groups.some((g,index)=>JSON.stringify(g.entries.map(e=>e.id))!==JSON.stringify(desired.filter(e=>e.groupIndex===index).map(e=>e.id))))fail('NATIVE_GROUP_READBACK_MISMATCH');
      return {groups,verified:true};
    });
  }
  async function previewUnlocked(slug){
    await pending(slug);await page.goto('https://challonge.com/'+slug);
    await page.getByRole('button',{name:'Start the Group Stage',exact:true}).waitFor({state:'visible',timeout:15000});
    await page.getByRole('tabpanel',{name:'Group Stage',exact:true}).locator('svg.bracket-svg').first().waitFor({state:'visible',timeout:15000});
    const groups=await page.evaluate(readPreviewDOM);
    if(!groups?.length||groups.some(g=>!g.matches.length))fail('NATIVE_PREVIEW_NOT_AVAILABLE');
    return {groups,fingerprint:previewHash(groups),source:'challonge-visible-preview'};
  }
  return {inspect:slug=>locked(async()=>{await pending(slug);await organizer(slug);return {groups:await readGroups()};}),apply,preview:slug=>locked(()=>previewUnlocked(slug)),start:(slug,fingerprint)=>locked(async()=>{
    const current=await previewUnlocked(slug);
    if(!fingerprint||current.fingerprint!==fingerprint)fail('NATIVE_PREVIEW_CHANGED');
    await pending(slug);onWriteAttempt();await page.getByRole('button',{name:'Start the Group Stage',exact:true}).click();
    // The API readback, not a toast/button disappearance, confirms success upstream.
    return {submitted:true,preview:current};
  })};
}
