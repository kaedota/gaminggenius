// Official Challonge display module. It does not grant organizer permissions.
import {inspectPreview} from './preview-check.mjs';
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
    link.textContent = '查看同一场原引擎赛表 ↗';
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
    note.textContent = '这是同一场 Challonge 的官方赛表。开赛前请在 Glory Go「参赛名单」调整组别和位置，保存真实分组并预览；确认预览后再开赛。主办方浏览器连接须有效。';
    panel.append(tools, note, frame, controls);
    if(id==='groups'){
      if(tournament.nativePrepared&&tournament.remote?.state==='pending'){
        const preview=document.createElement('section');preview.className='card';
        const heading=document.createElement('h2');heading.textContent='Challonge 开赛前对阵预览';preview.append(heading);
        for(const group of tournament.nativePrepared.previewGroups||[]){
          const label=document.createElement('h3');label.textContent='Group '+(group.groupIndex<26?String.fromCharCode(65+group.groupIndex):group.groupIndex+1);preview.append(label);
          for(const match of group.matches){const line=document.createElement('p');line.textContent=match.players.map(p=>p.name||'BYE').join(' VS ');preview.append(line);}
        }
        const start=document.createElement('button');start.type='button';start.dataset.source='native_start';start.textContent='确认预览 · 开始比赛';preview.append(start);panel.prepend(preview);
      }
      const check=inspectPreview(tournament),status=document.createElement('p');
      status.textContent=tournament.nativePrepared?'原引擎网页回读：已核对分组与位置；下方为实际对阵预览。':check.groupsVerified?'原引擎回读：分组与草稿一致。':'原引擎回读：尚未核实分组与草稿一致；不能将草稿视为真实分组。';
      panel.prepend(status);
      for(const conflict of check.conflicts){
        const warning=document.createElement('p');
        warning.textContent='Swiss '+conflict.round+' · '+(conflict.type==='SELF_MATCH'?'同一选手的两个 Slot 相遇':'同一选手不同 Slot 遇到同一对手')+' · Match '+conflict.matchIds.join(' / ');
        status.after(warning);
      }
    }
    if (tournament.groupPlanReference?.length) {
      const reference = document.createElement('details');
      const heading = document.createElement('summary');
      heading.textContent = '上传时的分组草稿（历史参考，不代表当前原引擎组别）';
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
