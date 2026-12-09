import {configFixture,sourceFixture,roomId} from './fixture.mjs';
export async function seed(repo,count=8){
 await repo.db.query('INSERT INTO br_rooms(id,config) VALUES($1,$2) ON CONFLICT DO NOTHING',[roomId,JSON.stringify(configFixture())]);
 await repo.db.query('INSERT INTO br_preview_source VALUES($1,$2) ON CONFLICT DO NOTHING',[roomId,JSON.stringify(sourceFixture(count))]);
 for(const [id,name,entryIds,badge]of[['demo-player-1','DEMO BLADER 1',['slot-1','slot-'+count],null],['demo-player-2','DEMO BLADER 2',['slot-2'],null],['demo-admin','DEMO ADMIN',[],'STAFF'],['demo-mc','DEMO MC',[],'MC'],['demo-judge-1','DEMO JUDGE 1',[],'JUDGE']]){
  await repo.db.query('INSERT INTO br_members VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[roomId,id,JSON.stringify({displayName:name,entryIds,canChat:true,ageApproval:'adult_verified',staffBadge:badge})]);
 }
}
