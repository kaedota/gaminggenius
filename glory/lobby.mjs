import {createAPI} from './transport.mjs';
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
export async function mountLobby(){
 document.title='Glory Go · Gaming Genius';
 const main=document.querySelector('main'),api=createAPI(),heading=node('h1','YOUR BATTLE. YOUR GLORY.');
 const intro=node('p','查看比赛、接收叫号、与选手交流。Judge 登录对应赛事后，按后台安排的 Stadium 直接 Play。','muted');
 const actions=node('div',undefined,'actions'),manage=node('a','主办方管理'),account=node('a','GG 账号');manage.href='/glory/?manage=1';account.href='/member-test/';actions.append(manage,account);
 const status=node('p','正在读取赛事…');status.setAttribute('role','status');
 const list=node('section',undefined,'public-event-list');list.setAttribute('aria-label','Glory Go 赛事列表');
 main.replaceChildren(heading,intro,actions,status,list);
 async function refresh(){
  status.textContent='正在读取赛事…';
  try{const result=await api('public_list');list.replaceChildren();
   const events=Array.isArray(result.events)?result.events:[];
   for(const item of events){if(typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(item.id)||typeof item.title!=='string')continue;
    const card=node('article',undefined,'card'),title=node('h2',item.title),state=node('p',['complete','ended'].includes(item.status)?'已结束 · 查看赛果与记录':'比赛进行中','muted'),link=node('a','进入比赛 / 聊天室');link.href='/glory/?room='+encodeURIComponent(item.id);card.append(title,state,link);list.append(card);
   }
   status.textContent=list.children.length?'选择赛事进入 Glory Go。':'目前没有公开赛事。已发布的赛事会显示在这里。';
  }catch{status.textContent='赛事列表暂时未能读取，请稍后刷新。';}
 }
 const refreshButton=document.querySelector('#refresh');if(refreshButton)refreshButton.onclick=refresh;
 await refresh();
}
