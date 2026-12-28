// Read-only dry run. No names, IDs or contact details are printed.
import { readFile } from 'node:fs/promises';
import { calculateRankings } from '../ranking.js';
import { seasonReview,malaysiaDay } from '../rankings/settlement.mjs';
const data=JSON.parse(await readFile(new URL('../data/season.json',import.meta.url),'utf8'));
const table=calculateRankings(data.results,data);
const review=seasonReview(data,table);
console.log(JSON.stringify({season:data.id,asOf:malaysiaDay(),endDate:data.endDate,
  players:table.length,events:review.recorded,top8Points:table[7]?.total,
  ninthPoints:table[8]?.total,...review},null,2));
if(!review.ready || review.tie)console.log('Manual review required. No standings were changed.');
if(review.partial.length || (data.status==='completed'&&!review.final))process.exitCode=1;
