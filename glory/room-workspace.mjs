// A single Glory Go surface for a room's competition, Judge tools and chat.
// The existing room owns authentication, scoring and Stadium state; this shell
// never mirrors its tournament or acquires staff permissions.
export function mountRoomWorkspace(roomId){
 const main=document.querySelector('main');
 if(!main)return null;
 document.body.classList.add('room-workspace');
 const refresh=document.querySelector('#refresh');
 if(typeof roomId!=='string'||!(/^[a-zA-Z0-9_-]{1,100}$/).test(roomId)){
  const message=document.createElement('p');message.id='workspace-error';message.setAttribute('role','alert');message.textContent='赛事入口无效，请使用正确的 Glory Go 比赛链接。';
  main.replaceChildren(message);if(refresh)refresh.hidden=true;return null;
 }
 if(main.querySelector('#glory-room-workspace'))return main.querySelector('#glory-room-frame');
 document.title='Glory Go · 比赛与聊天室';
 const aside=document.createElement('aside');aside.textContent='Glory Go 赛事工作台 · 比赛、聊天室、Judge 计分和 Stadium 使用同一场赛事。';
 const heading=document.createElement('h1');heading.id='workspace-room-title';heading.textContent='比赛工作台';
 const workspace=document.createElement('section');workspace.id='glory-room-workspace';
 const nav=document.createElement('nav');nav.className='workspace-tabs';nav.setAttribute('role','tablist');nav.setAttribute('aria-label','Glory Go 赛事视图');
 const panel=document.createElement('section');panel.id='workspace-room-panel';panel.setAttribute('role','tabpanel');
 const frame=document.createElement('iframe');frame.id='glory-room-frame';frame.title='Glory Go 比赛、Judge 计分与聊天室';frame.dataset.tournament=roomId;
 const requestedMatch=new URLSearchParams(location.search).get('match');
 const deepLinkMatch=typeof requestedMatch==='string'&&/^[a-zA-Z0-9_:-]{1,200}$/.test(requestedMatch)?requestedMatch:null;
 let deepLinkOpened=false;
 let selected=!deepLinkMatch&&new URLSearchParams(location.search).get('view')==='chat'?'chat':'competition';
 const tabs=new Map();
 const sendView=()=>frame.contentWindow?.postMessage({type:'gg-battle-view',roomId,view:selected},location.origin);
 function activate(view,{notify=true}={}){
  if(!tabs.has(view))return;
  selected=view;
  for(const [id,button]of tabs){const active=id===view;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;}
  panel.setAttribute('aria-labelledby','workspace-tab-'+view);
  if(notify)sendView();
 }
 for(const [view,label]of [['competition','比赛'],['chat','聊天室']]){
  const button=document.createElement('button');button.id='workspace-tab-'+view;button.type='button';button.textContent=label;button.setAttribute('role','tab');button.setAttribute('aria-controls',panel.id);
  button.onclick=()=>activate(view);
  button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?'competition':event.key==='End'?'chat':selected==='competition'?'chat':'competition';activate(next);tabs.get(next).focus();};
  tabs.set(view,button);nav.append(button);
 }
 const handleMessage=event=>{
  const data=event.data;
  if(event.origin!==location.origin||event.source!==frame.contentWindow||data?.roomId!==roomId)return;
  if(data.type==='gg-battle-ready'){sendView();if(deepLinkMatch&&!deepLinkOpened){deepLinkOpened=true;frame.contentWindow.postMessage({type:'gg-battle-open-match',roomId,matchId:deepLinkMatch},location.origin);}}
  if(data.type==='gg-battle-view-changed'&&['competition','chat'].includes(data.view))activate(data.view,{notify:false});
  if(data.type==='gg-battle-room-state'&&typeof data.title==='string'&&data.title.length<=300){heading.textContent=data.title;document.title=data.title+' · Glory Go';}
 };
 window.addEventListener('message',handleMessage);
 frame.addEventListener('load',sendView);
 frame.src='/battle-room/?tournament='+encodeURIComponent(roomId)+'&embed=1&workspace=1&v=20261214-judge-roster';
 panel.append(frame);workspace.append(nav,panel);main.replaceChildren(aside,heading,workspace);
 activate(selected,{notify:false});
 if(refresh){refresh.textContent='回到比赛';refresh.onclick=()=>activate('competition');}
 return frame;
}
