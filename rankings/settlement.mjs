// Public season data only. All dates are local calendar days in Malaysia.
export const malaysiaDay=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'
}).format(now);

export function seasonReview(season, list, today=malaysiaDay()) {
  const pending=[], partial=[], counts=new Map();
  for (const r of season.results) {
    const cfg=season.events[r.event_id];
    const group=counts.get(r.event_id) || {size:r.participants,count:0};
    group.count++;
    counts.set(r.event_id,group);
    if (!cfg || group.size!==r.participants || (cfg.participants??r.participants)!==r.participants) {
      throw Error('Inconsistent event size: '+r.event_id);
    }
  }
  // The 12 November card and its ledger entry refer to the same S01 event.
  const legacy='g3-battle-night-20261113-recorded';
  const sameEvent=season.id==='season-01' && counts.has(legacy);
  for (const [key,cfg] of Object.entries(season.events)) {
    if (!cfg.eligible || cfg.discipline!=='beyblade') continue;
    if (key==='weekly-1112' && sameEvent) {
      if(counts.has(key)) partial.push(key);
      continue;
    }
    const group=counts.get(key);
    if (!group) pending.push(key);
    else if (group.size!==group.count) partial.push(key);
  }
  const validDates=Boolean(season.startDate && season.endDate && season.startDate<=season.endDate);
  const ended=validDates && today>season.endDate;
  const tie=Boolean(list[8] && list[7].total===list[8].total);
  const pendingCorrections=season.pendingResults?.length||0;
  const ready=Boolean(ended && list.length && !pending.length && !partial.length && !pendingCorrections);
  return {pending,partial,pendingCorrections,ended,tie,ready,recorded:counts.size,
    final:ready && season.status==='completed'};
}

// The roster contains confirmed totals, not a round-by-round slot breakdown.
// Show the residual only when the recorded place establishes the best award.
export function awardParts(row,cfg,points) {
  if (row.final_points==null || !(cfg.slots>cfg.participants)) return null;
  const award=({1:points.champion,2:points.runnerUp,3:points.third})[row.placement]
    ?? (row.top_cut===true && row.placement>3 ? points.topCut : null);
  if (award==null) return null;
  const best=award*cfg.multiplier;
  if (best>=row.final_points) return null;
  return {best,remaining:row.final_points-best};
}

export function requireSettlement(season, standings, reviewed=false, today=malaysiaDay()) {
  const status=seasonReview(season,standings,today);
  if (!status.ended)throw Error('须等马来西亚时间赛季结束日过后才可结算。');
  if (!status.ready)throw Error('仍有未录入、未完整或待复核成绩，不能结算。');
  if (!reviewed)throw Error('请核实全部赛果、前八名及同分处理，再勾选结算确认。');
}
