import {gloryService} from '../glory/store.mjs';
import http from 'node:http';import fs from 'node:fs/promises';import {randomUUID} from 'node:crypto';
import {demoActor,roomId} from './fixture.mjs';import {authenticateGG} from './auth.mjs';
export function makeServer(service,{root,publicOrigin,allowDemo=false,port=4187,glory=null}){
 const sessions=new Map(),origin=()=>publicOrigin?.()||'http://127.0.0.1:'+port;
 const files={'/glory/':['glory/index.html','text/html; charset=utf-8'],'/glory/app.mjs':['glory/app.mjs','text/javascript'],'/glory/layout.mjs':['glory/layout.mjs','text/javascript'],'/glory/native-view.mjs':['glory/native-view.mjs','text/javascript'],'/glory/transport.mjs':['glory/transport.mjs','text/javascript'],'/glory/restore-ui.mjs':['glory/restore-ui.mjs','text/javascript'],'/glory/native-login.mjs':['glory/native-login.mjs','text/javascript'],'/glory/organizer-plan.mjs':['glory/organizer-plan.mjs','text/javascript'],'/glory/preview-check.mjs':['glory/preview-check.mjs','text/javascript'],'/glory/roster.mjs':['glory/roster.mjs','text/javascript'],'/glory/group-plan.mjs':['glory/group-plan.mjs','text/javascript'],'/glory/group-plan-ui.mjs':['glory/group-plan-ui.mjs','text/javascript'],'/glory/style.css':['glory/style.css','text/css'],'/battle-room/':['index.html','text/html; charset=utf-8'],'/battle-room/index.html':['index.html','text/html; charset=utf-8'],'/battle-room/app.mjs':['app.mjs','text/javascript'],'/battle-room/style.css':['style.css','text/css'],'/battle-room/stadiums.mjs':['stadiums.mjs','text/javascript']};
 return http.createServer(async(req,res)=>{
  const json=(status,data,extra={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...extra});res.end(JSON.stringify(data));};
  try{
   const url=new URL(req.url,'http://localhost');
   if(req.method==='POST'&&(url.pathname.startsWith('/battle-room/api/')||url.pathname.startsWith('/glory/api/'))){
    if(req.headers.origin&&req.headers.origin!==origin())return json(403,{error:'ORIGIN_NOT_ALLOWED'});
    if(!String(req.headers['content-type']||'').startsWith('application/json'))return json(415,{error:'JSON_REQUIRED'});
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>(url.pathname==='/glory/api/restore'?524288:16000))return json(413,{error:'REQUEST_TOO_LARGE'});}const input=JSON.parse(raw||'{}');
    const action=url.pathname.split('/').at(-1),id=input.roomId||roomId;
    if(action==='demo'){
     if(!allowDemo)return json(404,{error:'NOT_FOUND'});const actor=demoActor(input.role);if(!actor&&input.role!=='spectator')throw Error('INVALID_DEMO_ROLE');
     const token=randomUUID();sessions.set(token,actor);return json(200,{ok:true},{'Set-Cookie':`gg_battle_preview=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200${origin().startsWith('https:')?'; Secure':''}`});
    }
    const cookie=/(?:^|;\s*)gg_battle_preview=([a-f0-9-]+)/.exec(req.headers.cookie||'')?.[1];
    const actor=req.headers.authorization?await authenticateGG(req.headers.authorization):allowDemo&&cookie?sessions.get(cookie):null;
    if(url.pathname.startsWith('/glory/api/')){if(!allowDemo||!glory)return json(404,{error:'NOT_FOUND'});return json(200,await glory(action,input.id,actor,input));}
    if(action==='judge_claim'){if(!glory)return json(404,{error:'NOT_FOUND'});return json(200,await glory('claim',id,actor,input));}
    if(action==='state')return json(200,await service.read(id,actor,input));
    if(action==='heartbeat')return json(200,await service.heartbeat(id,actor,input.sessionId));
    if(action==='command')return json(200,await service.mutate(id,actor,input));
    if(action==='identity')return json(200,{viewer:actor?{displayName:actor.displayName,role:actor.role,preview:actor.preview}:null});
    return json(404,{error:'NOT_FOUND'});
   }
   let entry=files[url.pathname];if(url.pathname==='/')entry=['index.html','text/html; charset=utf-8'];
   if(/^\/battle-room\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname))entry=['index.html','text/html; charset=utf-8'];
   if(['/member-test/vendor/supabase.js','/member-test/auth-storage.js','/member-test/config.js','/member-test/api.js'].includes(url.pathname))entry=['..'+url.pathname,'text/javascript'];
   if(!entry||!['GET','HEAD'].includes(req.method)){res.writeHead(404);return res.end('Not found');}
   res.writeHead(200,{'Content-Type':entry[1],'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' https://fpogdariltzvqzbhrhnl.supabase.co; img-src 'self' data:; frame-src 'self' https://challonge.com; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"});res.end(req.method==='HEAD'?'':await fs.readFile(new URL(entry[0],root)));
  }catch(error){const message=/^[A-Z_]+$/.test(error.message||'')||(/[\u3400-\u9fff]/.test(error.message||'')&&error.message.length<180)?error.message:'REQUEST_FAILED';json(message==='AUTH_REQUIRED'?401:/REQUIRED|APPROVAL|MUTED|BANNED|NOT_ASSIGNED/.test(message)?403:/CONFLICT|BUSY|REUSED/.test(message)?409:/SLOW_MODE/.test(message)?429:400,{error:message});}
 });
}
