import fs from 'node:fs/promises';import {randomUUID} from 'node:crypto';import {performance} from 'node:perf_hooks';
import {database} from './db.mjs';import {seed} from './seed.mjs';import {roomService} from './service.mjs';import {roomId} from './fixture.mjs';
const repo=await database();await seed(repo,500);const service=roomService(repo),report={environment:'Isolated PGlite / synthetic service requests; NOT production HTTP, phones or Supabase load',registeredSlots:500,streamViewersMeasured:false,scenarios:[]};
try{for(const count of [50,100,200,500]){
 await repo.db.exec('DELETE FROM br_presence');const times=[],cpu=process.cpuUsage(),start=performance.now();
 await Promise.all(Array.from({length:count},(_,i)=>(async()=>{const actor={id:'load-'+i,displayName:'LOAD TEST '+i,emailVerified:true,role:'player',playerIds:[]},t=performance.now();await service.heartbeat(roomId,actor,randomUUID());await service.read(roomId,actor);times.push(performance.now()-t);})()));
 times.sort((a,b)=>a-b);const duration=performance.now()-start,usage=process.cpuUsage(cpu);report.scenarios.push({concurrentSyntheticUsers:count,operationsPerUser:2,totalRequests:count*2,durationMs:Math.round(duration),userPairLatencyP50Ms:Math.round(times[Math.floor(count*.5)]),userPairLatencyP95Ms:Math.round(times[Math.floor(count*.95)]),processCpuMs:Math.round((usage.user+usage.system)/1000),rssMiB:Math.round(process.memoryUsage().rss/1048576),onlineIdentities:(await service.read(roomId,null)).online});
}
 await fs.mkdir('battle-room-results',{recursive:true});await fs.writeFile('battle-room-results/load.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await repo.close();}
