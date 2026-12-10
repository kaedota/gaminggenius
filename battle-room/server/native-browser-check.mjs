import assert from 'node:assert/strict';
import {makeNativeOrganizer} from '../glory/native-organizer.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch();
try{
 const page=await browser.newPage();
 const people=Array.from({length:8},(_,i)=>({id:String(i+1),seed:i+1,displayName:'Fixture Player '+(i+1)}));
 let state={groups:[],started:false,people};
 await page.exposeFunction('fixtureCommand',async c=>{
  if(c.type==='add')state.groups.push({id:String(state.groups.length+1),entries:[]});
  if(c.type==='assign')state.groups[c.group].entries.push(...c.ids);
  if(c.type==='move'){state.groups.forEach(g=>g.entries=g.entries.filter(id=>id!==c.id));state.groups[c.group].entries.push(c.id);}
  if(c.type==='order'){const g=state.groups[c.group];g.entries.splice(g.entries.indexOf(c.id),1);g.entries.splice(c.position-1,0,c.id);}
  if(c.type==='start')state.started=true;
  return state;
 });
 await page.route('https://challonge.com/**',async route=>{
  const groupsView=new URL(route.request().url()).pathname.endsWith('/manage_groups');
  await route.fulfill({contentType:'text/html',body:`<!doctype html><a href="/users/GamingGenius">GamingGenius</a><a href="/ggtest_fixture/manage_groups">Manage Groups</a><main></main><script>
  let s=${JSON.stringify(state)},modal=null;const main=document.querySelector('main'),person=id=>s.people.find(p=>p.id===id),labels=['A','B'];
  async function command(c){s=await window.fixtureCommand(c);modal=null;render();}
  function render(){
   main.replaceChildren();
   function button(text,fn,parent=main){const b=document.createElement('button');b.textContent=text;b.onclick=fn;parent.append(b);return b;}
   if(${groupsView}){
    button('+ Add Group',()=>command({type:'add'}));
    s.groups.forEach((g,index)=>{
     const panel=document.createElement('div');panel.className='default-panel';panel.innerHTML='<h3><span class="title"><div>'+labels[index]+'</div><p>'+g.entries.length+' Participants</p></span></h3>';main.append(panel);
     const list=document.createElement('div');list.setAttribute('data-rbd-droppable-id','group-participant-droppable-'+g.id);panel.append(list);
     button('Assign Participants',()=>{modal={type:'assign',group:index,ids:[]};render();},list);
     g.entries.forEach((id,pos)=>{
      const row=document.createElement('div');row.setAttribute('data-rbd-draggable-id','group-'+g.id+'-participant-'+id);row.setAttribute('role','button');list.append(row);
      const seed=document.createElement('div');seed.className='seed';row.append(seed);
      button(String(pos+1).padStart(2,'0'),()=>{seed.replaceChildren();const input=document.createElement('input');input.type='text';input.value=pos+1;input.onkeydown=e=>{if(e.key==='Enter')command({type:'order',id,group:index,position:Number(input.value)});};seed.append(input);input.focus();},seed);
      const name=document.createElement('span');name.className='text -break';name.textContent=person(id).displayName;row.append(name);
      const action=document.createElement('div');action.setAttribute('data-tooltip','Move to another group');row.append(action);button('Move',()=>{modal={type:'move',id,group:index};render();},action);
     });
    });
    if(modal){
     const section=document.createElement('section');main.append(section);const heading=document.createElement(modal.type==='move'?'h4':'h3');heading.textContent=modal.type==='move'?'Move Participant To Group':'Group '+labels[modal.group];section.append(heading);
     if(modal.type==='move'){const select=document.createElement('select');labels.forEach((name,i)=>{const option=document.createElement('option');option.textContent=name;option.value=i;select.append(option);});select.value=modal.group;select.onchange=()=>modal.group=Number(select.value);section.append(select);}
     else for(const p of s.people.filter(p=>!s.groups.some(g=>g.entries.includes(p.id)))){const name=document.createElement('span');name.textContent=p.displayName;name.onclick=()=>{if(modal.ids.includes(p.id))modal.ids=modal.ids.filter(id=>id!==p.id);else modal.ids.push(p.id);};section.append(name);}
     button('Save Changes',()=>command({...modal}),section);
    }
   }else{
    if(!s.started)button('Start the Group Stage',()=>command({type:'start'}));
    else{const status=document.createElement('p');status.textContent='Group stage, step 3 of 7';main.append(status);}
    const panel=document.createElement('section');panel.setAttribute('role','tabpanel');panel.setAttribute('aria-label','Group Stage');panel.setAttribute('data-state','active');main.append(panel);
    for(const g of s.groups){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class','bracket-svg');svg.setAttribute('width','300');svg.setAttribute('height','100');panel.append(svg);for(let i=0;i<g.entries.length;i+=2){const match=document.createElementNS(svg.namespaceURI,'g');match.setAttribute('class','match');match.setAttribute('data-identifier',String(i/2+1));svg.append(match);for(const id of g.entries.slice(i,i+2)){const player=document.createElementNS(svg.namespaceURI,'svg');player.setAttribute('class','match--player');player.setAttribute('data-participant-id',id);const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=person(id).displayName;player.append(title);match.append(player);}}}
   }
  }render();</script>`});
 });
 const driver=makeNativeOrganizer({page,expectedOwner:'GamingGenius',assertPending:async()=>{if(state.started)throw Error('NATIVE_DRAFT_ONLY');}});
 const plan=[7,1,3,5,2,4,6,8].map((id,i)=>({id:String(id),groupIndex:i<4?0:1}));
 const first=await driver.apply('ggtest_fixture',{plan,entries:people,groupCount:2});assert(first.verified);assert.deepEqual(first.groups[0].entries.map(e=>e.id),['7','1','3','5']);
 const preview=await driver.preview('ggtest_fixture');assert.equal(preview.groups.length,2);assert.equal(state.started,false);
 const adjusted=plan.map(p=>({...p,groupIndex:p.id==='2'?0:p.groupIndex}));
 await driver.apply('ggtest_fixture',{plan:adjusted,entries:people,groupCount:2});assert.equal(state.groups[0].entries.length,5);assert.equal(state.groups[1].entries.length,3);
 await assert.rejects(driver.start('ggtest_fixture',preview.fingerprint),/PREVIEW_CHANGED/);assert.equal(state.started,false);
 const latest=await driver.preview('ggtest_fixture');await driver.start('ggtest_fixture',latest.fingerprint);await page.getByText('Group stage, step 3 of 7',{exact:true}).waitFor();assert.equal(state.started,true);
 console.log('NATIVE_BROWSER_FIXTURE_PASS: original-control selectors, create/assign/reorder/move, uneven groups, stale preview rejected, explicit start. No external site was written.');
}finally{await browser.close();}
