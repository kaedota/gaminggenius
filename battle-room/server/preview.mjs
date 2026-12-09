import {database} from './db.mjs';import {seed} from './seed.mjs';import {roomService} from './service.mjs';import {makeServer} from './http.mjs';import {fileURLToPath} from 'node:url';
const repo=await database(fileURLToPath(new URL('../.preview-db/',import.meta.url)));await seed(repo);
const server=makeServer(roomService(repo),{root:new URL('../',import.meta.url),allowDemo:true});
server.listen(4187,'127.0.0.1',()=>console.log('Isolated demo only: http://127.0.0.1:4187/battle-room/'));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(async()=>{await repo.close();process.exit();}));
