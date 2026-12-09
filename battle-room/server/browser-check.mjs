import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {database} from './db.mjs';import {seed} from './seed.mjs';import {roomService} from './service.mjs';import {makeServer} from './http.mjs';import {roomId} from './fixture.mjs';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');const base='http://127.0.0.1:4187',results=[];
await fs.mkdir('battle-room-results',{recursive:true});
for(const [engine,type]of[['android-chromium',chromium],['iphone-webkit',webkit]]){
 const repo=await database();await seed(repo);const server=makeServer(roomService(repo),{root:new URL('../',import.meta.url),allowDemo:true});await new Promise(r=>server.listen(4187,'127.0.0.1',r));const browser=await type.launch();
 try{
  const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),admin=await context.newPage();
  await context.request.post(base+'/battle-room/api/demo',{data:{role:'admin'}});await admin.goto(base+'/battle-room/');await admin.getByRole('button',{name:'控制台',exact:true}).waitFor();
  await admin.getByRole('button',{name:'控制台',exact:true}).click();await admin.getByLabel('Stadium Quantity',{exact:true}).fill('12');await admin.getByRole('button',{name:'设置数量',exact:true}).click();await admin.waitForFunction(()=>document.querySelectorAll('.stadium').length===12);await admin.locator('#controls-close').click();
  async function change(command){const state=await(await context.request.post(base+'/battle-room/api/state',{data:{roomId}})).json();const r=await context.request.post(base+'/battle-room/api/command',{data:{roomId,requestId:crypto.randomUUID(),expected:state.revision,command}});assert.equal(r.status(),200,await r.text());}
  await change({type:'stadium_update',stadiumId:'stadium-5',patch:{assignedJudge:'demo-judge-1',backupJudge:'demo-judge-2'}});
  await change({type:'source',operation:{type:'assign',matchId:'match-1',stadiumId:'stadium-5'}});await change({type:'source',operation:{type:'call',matchId:'match-1'}});
  const pc=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});await pc.request.post(base+'/battle-room/api/demo',{data:{role:'player'}});const player=await pc.newPage();await player.goto(base+'/battle-room/');await player.locator('#stadium-section.your-match').waitFor();assert.equal(await player.locator('#stadium-grid').isVisible(),false);assert.equal(await player.locator('#stadium-personal').isVisible(),true);assert((await player.locator('#stadium-personal').innerText()).includes('05'));
  assert(await player.locator('.chat-panel').evaluate(e=>e.getBoundingClientRect().height)>844*.60,'Collapsed grid should leave most of the mobile screen to chat');
  await player.locator('#stadium-section summary').click();await player.locator('.stadium.gold').waitFor();await player.locator('#stadium-section summary').click();await player.reload();await player.locator('#stadium-section.your-match').waitFor();assert.equal(await player.locator('#stadium-grid').isVisible(),false);assert.equal(await player.locator('#stadium-personal').isVisible(),true);
  const sc=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});const spectator=await sc.newPage();await spectator.goto(base+'/battle-room/');await spectator.locator('#stadium-section summary').click();await spectator.locator('.stadium.red').waitFor();
  await player.locator('#text').fill('Hello GG! 你好，let it rip lah!');await player.locator('#send').click();await spectator.getByText('Hello GG! 你好，let it rip lah!',{exact:true}).waitFor();
  await player.screenshot({path:'battle-room-results/'+engine+'-personal-call.png'});await spectator.screenshot({path:'battle-room-results/'+engine+'-stadiums.png'});
  await new Promise(r=>setTimeout(r,3200));await player.locator('#emote-toggle').click();await player.locator('#emotes button').first().click();await spectator.locator('.message .emote').waitFor();
  await change({type:'source',operation:{type:'start',matchId:'match-1',arrivalConfirmed:true}});await spectator.locator('.stadium.blue').waitFor();await player.waitForFunction(()=>document.querySelector('#stadium-personal').hidden&&!document.querySelector('#stadium-section').classList.contains('your-match'));
  await change({type:'source',operation:{type:'confirm_result',matchId:'match-1',a:4,b:0}});await spectator.waitForFunction(()=>document.querySelector('[data-stadium="stadium-5"]').classList.contains('grey'));await spectator.getByText(/WINS 4–0/).waitFor();
  for(const width of [320,390,768,1440]){await spectator.setViewportSize({width,height:900});await spectator.waitForTimeout(80);assert(await spectator.evaluate(()=>document.body.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);}
  await spectator.screenshot({path:'battle-room-results/'+engine+'-desktop.png'});
  results.push({engine,passed:true,verified:['Admin 12 Stadiums','red versus personal gold','grid collapsed by default; chat uses over 60% of mobile height','collapsed header stays gold with Stadium 05; preference survives reload','live text delivery','basic emote delivery','blue start clears personal gold summary','completion resets grey and publishes result','320/390/768/1440 no horizontal overflow'],notVerified:['real GG password or Google login','physical APK/PWA','background push']});
 }catch(error){results.push({engine,passed:false,error:String(error.message).slice(0,500)});process.exitCode=1;}
 finally{await browser.close();await new Promise(r=>server.close(r));await repo.close();}
}
await fs.writeFile('battle-room-results/browser.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
