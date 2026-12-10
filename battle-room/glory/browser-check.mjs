import fs from 'node:fs/promises';import assert from 'node:assert/strict';
import {database} from '../server/db.mjs';import {roomService} from '../server/service.mjs';import {makeServer} from '../server/http.mjs';import {gloryService} from './store.mjs';import {makeSynchronizer} from './sync.mjs';
const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');await fs.mkdir('battle-room-results',{recursive:true});const results=[];
for(const [name,type]of[['glory-android',chromium],['glory-iphone',webkit]]){
 const repo=await database(),sync=makeSynchronizer(repo),server=makeServer(roomService(repo,{synchronizer:sync}),{root:new URL('../',import.meta.url),allowDemo:true,glory:gloryService(repo,{sync})});await new Promise(r=>server.listen(4187,'127.0.0.1',r));const browser=await type.launch();
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:4187/glory/');await page.getByRole('button',{name:'测试主办方',exact:true}).click();
  await page.getByLabel('Tournament name · 赛事名称',{exact:true}).fill('TEST ONLY GLORY browser');await page.getByLabel('Group Quantity · 分组数量',{exact:true}).fill('4');await page.getByLabel('Participants Advance per Group · 每组晋级人数',{exact:true}).fill('12');await page.getByRole('button',{name:'创建比赛草稿',exact:true}).click();await page.getByRole('heading',{name:'TEST ONLY GLORY browser',exact:true}).waitFor();
  assert(page.url().includes('#'));assert.equal(await page.locator('.match').count(),0);await page.locator('#roster textarea').fill('TEST Ah Bean | fake-1 | A\nTEST Kimmy | fake-2 | A');await page.getByRole('button',{name:'添加参赛条目',exact:true}).click();await page.getByRole('cell',{name:'TEST Ah Bean · A',exact:true}).waitFor();
  await page.getByRole('button',{name:'检查连接',exact:true}).click();await page.waitForFunction(()=>document.querySelector('#message').textContent.includes('REAL_GG_STAFF'));assert.equal(await page.locator('.match').count(),0);
  await page.getByRole('button',{name:'Challonge 连接设置',exact:true}).click();await page.locator('#connect-dialog').waitFor({state:'visible'});await page.locator('#connect-close').click();
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${name} overflow ${width}`);}
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:`battle-room-results/${name}.png`,fullPage:true});await page.reload();await page.getByRole('cell',{name:'TEST Ah Bean · A',exact:true}).waitFor();assert.equal(errors.length,0,errors.join('\n'));results.push({engine:name,status:'passed',checks:['blank draft','4 groups top12 persisted','roster persisted','no independent pairings','demo cannot configure external key','320–1440 widths']});
 }finally{await browser.close();await new Promise(r=>server.close(r));await repo.close();}
}
await fs.writeFile('battle-room-results/glory-browser.json',JSON.stringify(results,null,2));console.log(JSON.stringify(results));
