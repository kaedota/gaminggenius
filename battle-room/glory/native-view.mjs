// Official Challonge display module. It does not grant organizer permissions.
export function nativeModuleURL(slug, tab) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(slug || '') || !['groups','final','standings'].includes(tab)) throw Error('INVALID_NATIVE_VIEW');
  const url = new URL('https://challonge.com/' + slug + '/module');
  url.search = new URLSearchParams({tab, show_standings:'1', show_live_status:'1', show_final_results:'1', scale_to_fit:'0'}).toString();
  return url.href;
}
export function nativeTournamentViews(panels, tournament) {
  if (!tournament.sourceSlug) return;
  for (const [id, tab, label] of [['groups','groups','Challonge 原版小组赛'],['finals','final','Challonge 原版淘汰赛'],['standings','standings','Challonge 原版排名']]) {
    const panel = panels[id];
    if (!panel) continue;
    const controls = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'Glory Go 录分与同步资料';
    controls.append(summary, ...panel.childNodes);
    const tools = document.createElement('div');
    tools.className = 'native-tools';
    const link = document.createElement('a');
    link.href = 'https://challonge.com/' + encodeURIComponent(tournament.sourceSlug);
    link.target = '_blank'; link.rel = 'noopener noreferrer';
    link.textContent = '同一场赛事：管理分组／开始比赛 ↗';
    const reload = document.createElement('button');
    reload.type = 'button'; reload.textContent = '刷新原版赛表';
    const frame = document.createElement('iframe');
    frame.className = 'native-bracket'; frame.title = label;
    frame.loading = 'eager'; frame.referrerPolicy = 'no-referrer';
    frame.dataset.src = nativeModuleURL(tournament.sourceSlug, tab);
    reload.onclick = () => {frame.src = nativeModuleURL(tournament.sourceSlug, tab);};
    tools.append(link, reload);
    const note = document.createElement('p');
    note.className = 'muted';
    note.textContent = '这是同一场 Challonge 的官方赛表。手动换组与开赛请使用上方原站管理入口；原站操作后再刷新 Glory Go。若原站限制嵌入或需要登录，请直接打开该入口。';
    panel.append(tools, note, frame, controls);
    if (tournament.groupPlanReference?.length) {
      const reference = document.createElement('details');
      const heading = document.createElement('summary');
      heading.textContent = '上传前的分组草稿（需在 Challonge 确认，尚未同步）';
      const list = document.createElement('ol');
      for (const entry of tournament.groupPlanReference) {
        const item = document.createElement('li');
        item.textContent = entry.name + (entry.slot ? ' · ' + entry.slot : '') + ' — ' + (entry.group ? 'Group ' + entry.group : '待分组');
        list.append(item);
      }
      reference.append(heading, list); panel.prepend(reference);
    }
  }
}

