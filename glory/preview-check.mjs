// Inspect provider data only. Never generate groups, pairings or a start decision.
export function inspectNativePreview(t) {
  const entries=new Map((t.entries||[]).map(e=>[String(e.id),e]));
  const pairs=new Map(),conflicts=[];
  for(const group of t.nativePrepared?.previewGroups||[]){
    for(const match of group.matches||[]){
      const people=(match.players||[]).filter(p=>p.id!=null&&p.id!=='');
      if(people.length!==2)continue;
      const [a,b]=people.map(p=>entries.get(String(p.id))?.playerId);
      if(!a||!b)continue;
      const label={group:group.groupIndex,match:match.identifier,players:people.map(p=>p.name)};
      if(a===b){conflicts.push({type:'SELF_MATCH',matches:[label]});continue;}
      const key=JSON.stringify([a,b].sort());
      if(pairs.has(key))conflicts.push({type:'REPEATED_OPPONENT',matches:[pairs.get(key),label]});
      else pairs.set(key,label);
    }
  }
  return conflicts;
}
export function inspectPreview(t) {
  const remote=t.remote;
  if(!remote||!Array.isArray(remote.entries)||!Array.isArray(remote.matches))return {groupsVerified:false,reason:'NO_SOURCE',conflicts:[]};
  const entries=new Map(remote.entries.map(e=>[e.id,e]));
  const local=new Map(t.entries.map(e=>[e.id,e]));
  const plan=t.groupPlanReference||[];
  let reason=plan.length?'':'NO_GROUP_PLAN';
  const labels=new Map(),reverse=new Map(),seen=new Set();
  for(const expected of plan){
    const actual=remote.entries.find(e=>e.externalId===expected.id);
    if(!actual||seen.has(actual.id)){reason='ROSTER_MISMATCH';break;}
    seen.add(actual.id);
    if(!expected.group||actual.groupId==null){reason='GROUPS_NOT_AVAILABLE';break;}
    const group=String(actual.groupId);
    if(labels.has(expected.group)&&labels.get(expected.group)!==group||reverse.has(group)&&reverse.get(group)!==expected.group){reason='GROUP_PARTITION_MISMATCH';break;}
    labels.set(expected.group,group);reverse.set(group,expected.group);
  }
  if(!reason&&seen.size!==entries.size)reason='ROSTER_MISMATCH';
  const conflicts=[],pairs=new Map();
  for(const m of remote.matches){
    if(m.stage!=='swiss'||!m.b||!entries.has(m.a)||!entries.has(m.b))continue;
    const a=local.get(m.a)?.playerId,b=local.get(m.b)?.playerId;
    if(!a||!b)continue; // Similar display names are not proof of the same person.
    if(a===b){conflicts.push({type:'SELF_MATCH',matchIds:[m.id],round:m.round});continue;}
    const key=JSON.stringify([m.round,...[a,b].sort()]);
    const prior=pairs.get(key);
    if(prior)conflicts.push({type:'REPEATED_OPPONENT',matchIds:[prior,m.id],round:m.round});
    else pairs.set(key,m.id);
  }
  return {groupsVerified:!reason,reason:reason||null,conflicts};
}
