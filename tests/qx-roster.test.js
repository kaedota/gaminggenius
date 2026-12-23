import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRoster, fetchRoster, readRoster, formatCheck} from '../tools/qx-roster-check.mjs';

const eventId = 'evt_demo';
const key = ['qx','test','dummy'].join('_');
const event = {id:eventId,status:'upcoming',counts_for_rankings:true};
const roster = (n, linked) => Array.from({length:n},(_,i)=>({
  id:'ply_'+i,blader_name:'P'+i,linked:i<linked,status:i<3?'checked_in':'registered',slot:null
}));
const extra = {id:'ply_extra',blader_name:'P0 (2)',status:'registered',linked:false,slot:{of:'ply_0',number:2}};
function mock(pages) {
  const urls = [];
  async function request(url,opts){
    urls.push(url);
    assert.equal(opts.method,'GET');
    assert.equal(opts.headers.Authorization, 'Bearer '+key);
    assert.equal(opts.redirect,'error');
    return Response.json(pages.shift());
  }
  return {request,urls};
}

test('minimum number of distinct players and integer account threshold',()=>{
  assert.equal(assessRoster(roster(15,15)).qualifiesEstimate,false);
  const below=assessRoster(roster(16,11));
  assert.equal(below.need,12);
  assert.equal(below.qualifiesEstimate,false);
  assert.equal(assessRoster(roster(16,12)).qualifiesEstimate,true);
  assert.equal(assessRoster(roster(20,14)).qualifiesEstimate,true);
  assert.equal(assessRoster([]).qualifiesEstimate,false);
});

test('the 50% rule is explicitly enabled for an official B4 event',()=>{
  const rows=roster(16,8);
  assert.equal(assessRoster(rows).qualifiesEstimate,false);
  assert.equal(assessRoster(rows,{b4:'true'}).qualifiesEstimate,false);
  assert.equal(assessRoster(rows,{b4:true}).qualifiesEstimate,true);
  assert.equal(assessRoster(roster(16,7),{b4:true}).qualifiesEstimate,false);
});

test('secondary slots, repeated entries and inactive records cannot inflate attendance',()=>{
  const rows=roster(15,15);
  const result=assessRoster([extra,...rows,rows[0],{id:'ply_w',status:'waitlisted'},{id:'ply_x',status:'withdrawn'}]);
  assert.equal(result.total,15);
  assert.equal(result.linked,15);
  assert.equal(result.checkedIn,3);
  assert.equal(result.extras,1);
  assert.equal(result.excluded,2);
  assert.equal(result.entries,16);
  assert.equal(result.qualifiesEstimate,false);
  assert.equal(result.issues[0].kind,'extra');
});

test('missing primary slot, unknown statuses and unconfirmed account links are not assumed valid',()=>{
  const rows = roster(17,16).slice(1);
  rows[15].linked=null;
  const report = assessRoster([extra,...rows,{id:'ply_y',status:'other'}]);
  assert.equal(report.unknown,3);
  assert.equal(report.total,17);
  assert.equal(report.qualifiesEstimate,false);
  assert.equal(report.linked,15);
  assert.equal(report.unlinked,0);
});

test('reads every page from the same event, returns raw rows to local consumers only',async()=>{
  const rows=roster(2,1);
  const {request,urls}=mock([{data:event},{data:rows,next_cursor:'x&y=?'},{data:[extra],next_cursor:null}]);
  const r=await fetchRoster({key,eventId,request});
  assert.deepEqual(r,{players:[...rows,extra],event});
  const base='https://api.queuex.co/v1/events/'+eventId;
  assert.deepEqual(urls,[base,base+'/players?limit=100',base+'/players?limit=100&cursor=x%26y%3D%3F']);
});

test('reports only actionable nicknames, entry IDs and summary, never contacts or credentials',async()=>{
  const rows=roster(4,1);
  rows[0].email='private@example.org';
  rows[1].blader_name='012-345 6789';
  rows[2].blader_name='x@example.org';
  rows[3].blader_name=key;
  const {request}=mock([{data:event},{data:[...rows,extra],next_cursor:null}]);
  const report=await readRoster({key,eventId,request});
  const output=formatCheck(report);
  assert.equal(report.test,true);
  assert.equal(report.unlinked,3);
  assert.match(output,/ply_1/);
  assert.match(output,/P0 \(2\)/);
  assert.match(output,/测试模式/);
  assert.doesNotMatch(output+' '+JSON.stringify(report), /@|6789|qx_test|private/);
  assert.equal('players' in report,false);
});

test('a positive API flag never turns a test event into a ranked result',async()=>{
  for (const status of ['upcoming','completed']) {
    const {request}=mock([{data:{...event,status}},{data:[...roster(16,16),extra]}]);
    const output=formatCheck(await readRoster({key,eventId,request}));
    assert.match(output,/不计个人胜负和榜分/);
    assert.match(output,/请勿据此确认/);
    assert.doesNotMatch(output,/标记为计入排名|各名额的有效战绩/);
  }
});

test('multiple slots count once for attendance and retain separate profile records',()=>{
  const r={...assessRoster([...roster(16,16),extra]),test:false,eventStatus:'upcoming',countsForRankings:true};
  const output=formatCheck(r);
  assert.equal(r.total,16);
  assert.match(output,/各名额的有效战绩都计入个人档案/);
  assert.match(output,/只取表现最好的一个名额/);
  assert.doesNotMatch(output,/标记为计入排名|不单独累积/);
  assert.match(formatCheck({...r,eventStatus:'completed'}),/标记为计入排名/);
});

test('invalid credentials, cross-event responses, repeated cursors and HTTP errors fail closed',async()=>{
  const invalid=mock([]);
  await assert.rejects(readRoster({key,eventId:'../bad',request:invalid.request}));
  assert.equal(invalid.urls.length,0);
  const other=mock([{data:{id:'evt_other'}}]);
  await assert.rejects(readRoster({key,eventId,request:other.request}),/ID/);
  const repeating = mock([{data:event},{data:[],next_cursor:'a'},{data:[],next_cursor:'a'}]);
  await assert.rejects(readRoster({key,eventId,request:repeating.request}),/分页/);
  await assert.rejects(readRoster({key,eventId,request:async()=>new Response(key,{status:429})}),/限流/);
  await assert.rejects(readRoster({key,eventId,request:async()=>{throw Error(key)}}),e=>!String(e).includes(key));
});
