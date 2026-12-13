// A saved organizer draft, never a substitute for Challonge group assignment.
export function completeSeedOrder(entries, preferred = []) {
  const remaining = new Set(entries.map(entry => entry.id));
  const ordered = [];
  for (const id of preferred) if (remaining.delete(id)) ordered.push(id);
  for (const entry of entries) if (remaining.delete(entry.id)) ordered.push(entry.id);
  return ordered;
}
export function groupLabels(count) {
  return Array.from({length: count}, (_, i) => i < 26 ? String.fromCharCode(65 + i) : 'G' + (i + 1));
}
export function planGroup(t, command) {
  return planGroups(t, {ids:[command.id],group:command.group});
}
export function planGroups(t, command) {
  if (t.status !== 'draft' || t.sourceSlug) throw Error('GROUP_PLAN_DRAFT_ONLY');
  if (!Array.isArray(command.ids) || !command.ids.length || command.ids.length>4096 || new Set(command.ids).size!==command.ids.length) throw Error('INVALID_GROUP_SELECTION');
  const ids=new Set(command.ids);
  if(t.entries.filter(e=>ids.has(e.id)).length!==ids.size) throw Error('ENTRY_NOT_FOUND');
  if (command.group !== '' && !groupLabels(t.groupCount).includes(command.group)) throw Error('INVALID_GROUP');
  for(const entry of t.entries)if(ids.has(entry.id))entry.group=command.group;
  t.manualGroupPlan = t.entries.some(e => !!e.group);
}
export function moveGroupPosition(t, command) {
  if (t.status !== 'draft' || t.sourceSlug) throw Error('GROUP_PLAN_DRAFT_ONLY');
  if (![-1, 1].includes(command.direction)) throw Error('INVALID_GROUP_POSITION');
  const ordered = completeSeedOrder(t.entries, t.seedOrder);
  const entry = t.entries.find(e => e.id === command.id);
  if (!entry) throw Error('ENTRY_NOT_FOUND');
  const peers = ordered.filter(id => t.entries.find(e => e.id === id)?.group === entry.group);
  const index = peers.indexOf(entry.id), target = peers[index + command.direction];
  if (!target) return;
  const a = ordered.indexOf(entry.id), b = ordered.indexOf(target);
  [ordered[a], ordered[b]] = [ordered[b], ordered[a]];
  t.seedOrder = ordered;
  t.manualGroupPlan = t.entries.some(e => !!e.group);
}
