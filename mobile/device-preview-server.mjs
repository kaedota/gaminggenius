import http from 'node:http';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
const root=process.cwd();
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.mp4':'video/mp4','.woff2':'font/woff2','.woff':'font/woff','.ico':'image/x-icon','.apk':'application/vnd.android.package-archive'};
http.createServer(async(req,res)=>{
 try{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  let name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(name==='/robots.txt'){res.writeHead(200,{'Content-Type':'text/plain','X-Robots-Tag':'noindex, nofollow'});res.end('User-agent: *\nDisallow: /\n');return;}
  if(name==='/'||name.endsWith('/'))name+='index.html';
  const file=path.resolve(root,'.'+name),ext=path.extname(file);
  if(!file.startsWith(root+path.sep)||!mime[ext]||name.split('/').some(p=>p.startsWith('.')||['android','supabase','tests','node_modules','source-assets','mobile-artifacts'].includes(p)))throw Error('not found');
  if(name.startsWith('/mobile/')&&!/^\/mobile\/(?:pwa\.(?:mjs|css)|offline\.html|app-version\.json|icons\/[a-z0-9-]+\.png|builds\/Gaming-Genius-0\.1\.0-internal-debug\.apk)$/.test(name))throw Error('not found');
  const stat=await fs.stat(file);if(!stat.isFile())throw Error('not found');
  const headers={'Content-Type':mime[ext],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow, noarchive'};
  if(ext==='.apk')headers['Content-Disposition']='attachment; filename="Gaming-Genius-0.1.0-internal-debug.apk"';
  if(name==='/sw.js')headers['Service-Worker-Allowed']='/';
  const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'');
  let start=0,end=stat.size-1,status=200;
  if(match){start=Number(match[1]);end=match[2]?Math.min(Number(match[2]),end):end;if(start>end||start>=stat.size){res.writeHead(416,{'Content-Range':'bytes */'+stat.size});res.end();return;}status=206;headers['Content-Range']='bytes '+start+'-'+end+'/'+stat.size;}
  headers['Content-Length']=end-start+1;headers['Accept-Ranges']='bytes';res.writeHead(status,headers);
  if(req.method==='HEAD'){res.end();return;}createReadStream(file,{start,end}).pipe(res);
 }catch{res.writeHead(404,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('Not found');}
}).listen(4174,'127.0.0.1',()=>console.log('Isolated static preview on 127.0.0.1:4174'));
