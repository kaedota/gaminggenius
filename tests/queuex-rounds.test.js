import test from 'node:test';
import assert from 'node:assert/strict';
import {bracketLanes} from '../glory/qx-rounds.mjs';
import {progressBoard,progressMatch,progressFormat} from '../supabase/functions/gg-queuex/progress.mjs';

const eventId='evt_demo';
const player=(n,score)=>({id:'ply_'+n,blader_name:'Blader',score,email:'PRIVATE'});
const game=(id,a,b,number,label,stage='top_cut')=>({
  id:'mat_'+id,event_id:eventId,status:'completed',stage,round:{number,label},
  player1:player(a,4),player2:player(b,1),winner_id:'ply_'+a
});
const project=m=>progressMatch(m,eventId);
function board(games,event={},partial=false) {
  return progressBoard(progressFormat(event),games.map(project),[],null,partial);
}
test('Swiss and Top Cut can restart at round one or continue with round five',()=>{
  const event={format:{type:'swiss',label:'Swiss + Top Cut'},swiss_rounds:4};
  const games=[game('r',1,2,1,'Swiss Round 1','Swiss + Top Cut'),
    game('q',2,3,1,'Quarter-finals'),game('s',2,5,2,'Semi-final'),
    game('f',2,4,3,'Top Cut - Grand Final'),game('b',5,7,3,'3rd place')];
  const p=board(games,event);
  assert.equal(p.cutSize,8);
  assert.deepEqual(p.matches.map(m=>[m.round,m.stage,m.size]),[
    [1,'swiss',undefined],[1,'cut',8],[2,'cut',4],[3,'cut',2],[3,'third',undefined]
  ]);
  const next=game('5',1,3,5,'Round 5',null);
  assert.equal(board([next],event).matches[0].stage,'cut');
  assert.equal(board([next]).matches[0].stage,'unknown');
  assert.equal(board([next],{swiss_rounds:5}).matches[0].stage,'swiss');
  assert.equal(board([game('s',1,2,1,'Round 1',null)],{format:{type:'single_elimination'}}).matches[0].stage,'cut');
});
test('a real final and third place have separate cards and no bronze winner feeds the title',()=>{
  const games=[game('x',1,4,2,'Semi-final'),game('y',2,3,2,'Semi-final'),
    game('z',2,1,3,'Final'),game('bronze',4,3,3,'Third place')];
  const lanes=()=>bracketLanes(board(games).matches,8);
  assert.equal(lanes().length,2);
  const [final,third]=lanes()[1].rows;
  assert.deepEqual(final.parents.map(p=>p.m.matchId),['mat_y','mat_x']);
  assert.deepEqual(third.parents,[]);
  assert.ok(third.y>final.y);
  games[0].winner_id='ply_4';
  assert.deepEqual(lanes()[1].rows[0].parents.map(p=>p.m.matchId),['mat_y']);
  games[1].status='in_progress';
  assert.deepEqual(lanes()[1].rows[0].parents,[]);
});
test('advancement requires unique IDs, adjacent rounds and an official winner',()=>{
  const a=game('a',1,2,1,'Round 1'), b=game('b',1,4,1,'Round 1');
  const c=game('c',1,5,2,'Round 2'), d=game('d',1,6,2,'Round 2');
  const edges=games=>bracketLanes(board(games).matches,8).flatMap(l=>l.rows.flatMap(r=>r.parents));
  assert.equal(edges([a,b,c]).length,0);
  assert.equal(edges([a,c,d]).length,0);
  assert.equal(edges([a,{...c,round:{number:3}}]).length,0);
  assert.equal(edges([{...a,winner_id:'ply_wrong'},c]).length,0);
  assert.equal(edges([{...a,bye:true,player2:null},c]).length,1);
});
test('bad identifiers and private information never become match cards',()=>{
  const m=game(1,1,2,1,'R1','Swiss');
  assert.equal(project({...m,id:'!'}),null);
  assert.equal(project({...m,event_id:'evt_elsewhere'}),null);
  assert.equal(project({...m,status:'cancelled'}),null);
  m.stadium='PRIVATE@example.org';
  m.player1.blader_name='PRIVATE@example.org';
  m.player2.score=-1;
  const p=board([m],{},true);
  assert.equal(p.partial,true);
  assert.doesNotMatch(JSON.stringify(p),/PRIVATE/);
  assert.equal(p.matches[0].sides[1].score,null);
});
test('a Top Cut with every player returning is a round grid, not a knockout tree',()=>{
  const games=[game('a',1,2,5,'Round 5'),game('b',3,4,5,'Round 5'),
    game('c',1,3,6,'Round 6'),game('d',2,4,6,'Round 6')];
  const lanes=bracketLanes(board(games).matches,null);
  assert.ok(lanes.every(l=>l.sameField && l.rows.every(r=>!r.parents.length)));
  assert.deepEqual(lanes[1].rows.map(r=>r.y),[0,1]);
});
