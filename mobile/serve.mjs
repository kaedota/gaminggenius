import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.mp4':'video/mp4'};
let disconnected=false;
http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://127.0.0.1');if(req.method==='POST'&&url.pathname==='/__gg_test/disconnect'){disconnected=true;res.end('Test server disconnected');return;}if(disconnected){req.socket.destroy();return;}let name=decodeURIComponent(url.pathname);if(name==='/'||name.endsWith('/'))name+='index.html';const file=path.resolve(root,'.'+name);if(!file.startsWith(root+path.sep)||name.split('/').some(x=>x.startsWith('.')||['supabase','android','tests'].includes(x)))throw Error('not found');const bytes=await fs.readFile(file);res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);}catch{res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');}}).listen(4173,'127.0.0.1',()=>console.log('Internal PWA preview: http://127.0.0.1:4173/download/'));
