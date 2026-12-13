import {groupLabels,planGroup,planGroups,moveGroupPosition,completeSeedOrder} from './group-plan.mjs';
export function organizerDraft(t){
  const reference=new Map((t.groupPlanReference||[]).map(e=>[e.id,e]));
  const stored=new Map((t.organizerPlan||[]).map(e=>[e.id,e]));
  const entries=t.entries.map(e=>({...e,group:stored.get(e.id)?.group??reference.get(t.remote?.entries.find(p=>p.id===e.id)?.externalId)?.group??'',slot:e.slot||''}));
  return {...t,sourceSlug:undefined,status:'draft',entries,seedOrder:completeSeedOrder(entries,t.organizerOrder)};
}
export function editOrganizerPlan(t,command){
  if(!t.sourceSlug||t.remote?.state!=='pending'||t.remote.matches.some(m=>m.status==='complete'))throw Error('NATIVE_DRAFT_ONLY');
  const draft=organizerDraft(t);
  if(command.type==='group')planGroup(draft,command);
  else if(command.type==='group_batch')planGroups(draft,command);
  else if(command.type==='group_position')moveGroupPosition(draft,command);
  else throw Error('INVALID_NATIVE_PLAN_COMMAND');
  t.organizerPlan=draft.entries.map(e=>({id:e.id,group:e.group}));t.organizerOrder=draft.seedOrder;
  delete t.nativePrepared;
}
export function nativePlanPayload(t){
  const draft=organizerDraft(t),labels=groupLabels(t.groupCount);
  const byID=new Map(draft.entries.map(e=>[e.id,e]));
  return {groupCount:t.groupCount,entries:t.remote.entries,plan:draft.seedOrder.map(id=>({id,groupIndex:labels.indexOf(byID.get(id)?.group)}))};
}
