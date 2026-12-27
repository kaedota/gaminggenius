import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {malaysiaDate,seasonState,rankingEventLabel,matchesPlayer} from '../event-utils.js';import {calculateRankings,validateResults} from '../ranking.js';
const c=JSON.parse(readFileSync(new URL('../data/season.json',import.meta.url)));const events=JSON.parse(readFileSync(new URL('../data/events.json',import.meta.url)));
test('season phase switches at Malaysia midnight and includes the full final day',()=>{assert.equal(c.timeZone,'Asia/Kuala_Lumpur');for(const [utc,label] of [['2026-10-29T15:59:59Z','Starts 30 October'],['2026-10-29T16:00:00Z','Season Live'],['2026-12-31T15:59:59Z','Season Live'],['2026-12-31T16:00:00Z','Season Ended']])assert.equal(seasonState(c,malaysiaDate(new Date(utc))).label,label);});
test('the archive keeps season badges for the designated events', () => {
 const tagged = events.filter(e => rankingEventLabel(e,c));
 const eligible = events.filter(e => c.events[e.id]?.eligible);
 assert.deepEqual(tagged.map(e=>e.id), eligible.map(e=>e.id));
 const badge = id => rankingEventLabel(tagged.find(e=>e.id===id),c);
 assert.equal(badge('halloween'),'FIRST GG RANKING EVENT\nSEASON 01 · REGULAR POINTS ×1');
 assert.equal(badge('elmina'),'SEASON 01 · DOUBLE POINTS ×2');
 assert.equal(badge('year-end-mega-battle-20261226'),'SEASON 01 · DOUBLE POINTS ×2');
 assert.equal(badge('weekly-1229'),'SEASON 01 · REGULAR POINTS ×1');
 assert.equal(rankingEventLabel({...tagged[0],category:'tcg'},c),'');
 assert.equal(rankingEventLabel({...tagged[0],startDate:'2026-10-01'},c),'');
});
test('published Tuesday Beyblade weeklies have an explicit GG Ranking decision', () => {
 for (const event of events) {
  if (event.kind !== 'weekly' || event.category !== 'beyblade' || event.public === false) continue;
  if (event.status && event.status !== 'confirmed') continue;
  if (!event.startDate || event.startDate < c.startDate || (event.endDate || event.startDate) > c.endDate) continue;
  if (new Date(event.startDate + 'T00:00:00Z').getUTCDay() !== 2) continue;
  const settings = c.events[event.id];
  assert.equal(typeof settings?.eligible, 'boolean', event.id + ' needs a GG Ranking decision in data/season.json');
  if (!settings.eligible) continue;
  assert.equal(settings.discipline, 'beyblade', event.id);
  assert.ok([1, 2].includes(settings.multiplier), event.id + ' needs a points multiplier');
  assert.ok(rankingEventLabel(event, c), event.id + ' is missing its ranking badge');
 }
});
test('home links to GG Rankings and leaves player search to the separate page', () => {
 const home = readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const board = readFileSync(new URL('../rankings/index.html',import.meta.url),'utf8');
 assert.match(home, /href="\/rankings\/"/);
 assert.doesNotMatch(home, /id="(?:ranking|season-select|player-search|ranking-body)"/);
 assert.match(home, /id="event-grid"/);
 assert.match(board, /id="board"/);
 assert.match(board, /input type="search"/);
 assert.doesNotMatch(board, /index\.html#ranking"/);
});
test('actual season accepts Halloween and rejects unspecified or non-Beyblade events',()=>{const r={event_id:'halloween',date:'2026-10-30',season_id:c.id,player_id:'TEST-ONLY',display_name:'Test Only',placement:1,participants:32};assert.equal(calculateRankings([r],c)[0].total,20);assert.equal(calculateRankings([{...r,event_id:'elmina',date:'2026-11-07'}],c)[0].total,40);assert.throws(()=>validateResults([{...r,event_id:'racers-1'}],c),/designated/);assert.throws(()=>validateResults([r],{...c,events:{halloween:{...c.events.halloween,discipline:'tcg'}}}),/designated/);});
test('ranking search matches player name or unique ID case-insensitively',()=>{const p={id:'GG-TEST-321',name:'Ranking Search Fixture'};assert.equal(matchesPlayer(p,' search '),true);assert.equal(matchesPlayer(p,'gg-test-321'),true);assert.equal(matchesPlayer(p,'unrelated'),false);assert.equal(matchesPlayer(p,''),true);});
test('public markup has final rules and no internal eligibility placeholders',()=>{for(const file of ['../index.html','../app.js']){const source=readFileSync(new URL(file,import.meta.url),'utf8');assert.doesNotMatch(source,/season eligibility TBA|slot\/session scoring pending|THE RULEBOOK \/ DRAFT/);}assert.match(readFileSync(new URL('../index.html',import.meta.url),'utf8'),/SEASON 01 RULES/);});
