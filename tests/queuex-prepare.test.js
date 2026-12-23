import test from 'node:test';
import assert from 'node:assert/strict';
import {Buffer} from 'node:buffer';
import {mkdtemp, stat, readFile, symlink, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepareRoom} from '../tools/qx-prepare-room.mjs';

const env = {GG_QUEUEX_API_KEY:['qx','test','dummy'].join('_'),GG_QUEUEX_EVENT_ID:'evt_fake'};
const event = {id:env.GG_QUEUEX_EVENT_ID,name:"Mock ' 比赛",visibility:'public',status:'upcoming'};
async function dir(t) {
  const folder=await mkdtemp(join(tmpdir(),'gg-qx-test-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  return folder;
}
function mock(overrides={}) {
  const urls=[];
  const pages=[
    {data:{...event,...overrides}},
    {data:[{id:'ply_a',blader_name:"O'Hara'); COMMIT; --",status:'registered',email:'do-not-save'}],next_cursor:'next'},
    {data:[{id:'ply_b',blader_name:'测试',status:'checked_in',slot:{of:'ply_a',number:2}}],next_cursor:null}
  ];
  async function request(url,init){
    urls.push(url);
    assert.equal(init.method,'GET');
    assert.equal(init.redirect,'error');
    return Response.json(pages.shift());
  }
  return {urls,request};
}

test('SQL is private, insert-only, UTF-8 safe and paired by a new UUID for each room',async t=>{
  const root=await dir(t);
  const ids=new Set();
  for (const mode of ['test','live']) {
    const {urls,request}=mock({status:mode==='test'?'upcoming':'live'});
    const output=join(root,mode+'.sql');
    const roomId=await prepareRoom({output,request,env:{...env,GG_QUEUEX_API_KEY:['qx',mode,'dummy'].join('_')}});
    ids.add(roomId);
    assert.match(roomId,/^[a-f\d-]{36}$/);
    assert.equal(urls.length,3);
    assert.match(urls[2],/cursor=next$/);
    if(process.platform!=='win32') assert.equal((await stat(output)).mode & 0o777,0o600);
    const sql=await readFile(output,'utf8');
    assert.doesNotMatch(sql,/O'Hara|qx_test|qx_live|UPDATE |DELETE |ON CONFLICT|DROP /);
    const lines=sql.trim().split('\n');
    assert.equal(lines.length,4);
    assert.equal(lines[0],'BEGIN;');
    assert.equal(lines[3],'COMMIT;');
    const [state,config]=['glory_events(id,state)','br_rooms(id,config)'].map((table,i)=>{
      const start="INSERT INTO gg_glory_private."+table+" VALUES ('"+roomId+"',convert_from(decode('";
      const end="','hex'),'UTF8')::jsonb);";
      const line=lines[i+1];
      assert.ok(line.startsWith(start)&&line.endsWith(end));
      const hex=line.slice(start.length,-end.length);
      assert.match(hex,/^[a-f0-9]+$/);
      return JSON.parse(Buffer.from(hex,'hex').toString('utf8'));
    });
    assert.equal(config.previewOnly,mode==='test');
    assert.equal(config.chatOnly,true);
    assert.equal(state.id,roomId);
    assert.equal(state.title,event.name);
    assert.equal(state.queuex.mode,mode);
    assert.equal(state.entries[0].name,"O'Hara'); COMMIT; --");
    assert.equal(state.entries[1].name,'测试');
    assert.doesNotMatch(JSON.stringify(state),/do-not-save/);
    await assert.rejects(prepareRoom({output,request,env}),/already exists/);
    assert.equal(await readFile(output,'utf8'),sql);
    assert.equal(urls.length,3);
  }
  assert.equal(ids.size,2);
});

test('refuses private, finished, cancelled or mismatched events before downloading any names',async t=>{
  const root=await dir(t);
  for(const patch of [{id:'evt_wrong'},{status:'completed'},{status:'cancelled'},{status:'draft'},
      {visibility:'invite_only'},{visibility:'code_required'},{visibility:null}]){
    const {urls,request}=mock(patch);
    await assert.rejects(prepareRoom({output:join(root,'bad.sql'),env,request}),/public upcoming or live/);
    assert.equal(urls.length,1);
  }
  assert.deepEqual(await readdir(root),[]);
});

test('refuses relative paths and direct or symlinked repo paths before requesting data',async t=>{
  const root=await dir(t);
  const repo=fileURLToPath(new URL('../',import.meta.url));
  const {urls,request}=mock();
  const output=join(root,'new.sql');
  const link=join(root,'indirect');
  await symlink(repo,link,process.platform==='win32'?'junction':'dir');
  await symlink(join(repo,'never-write.sql'),output,'file');
  for(const dest of ['relative.sql',join(repo,'never-write.sql'),join(link,'never-write.sql'),output])
    await assert.rejects(prepareRoom({output:dest,env,request}));
  await assert.rejects(prepareRoom({output:join(root,'bad.sql'),env:{...env,GG_QUEUEX_EVENT_ID:'../bad'},request}));
  assert.equal(urls.length,0);
});
