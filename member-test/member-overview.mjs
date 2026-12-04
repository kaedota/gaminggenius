import{connect}from'./api.js?v=20261116-notes';
import{memberCall}from'./gg-member.mjs?v=paid-only-v1';
const account=document.getElementById('account');
let box,loaded=false,version=0;
const en=()=>document.documentElement.lang.toLowerCase().startsWith('en'),t=(zh,english)=>en()?english:zh;
function node(tag,text){const n=document.createElement(tag);n.textContent=text;return n;}
async function refresh(){if(!account||account.hidden||loaded)return;loaded=true;const v=++version;
 box=document.createElement('section');box.className='card';account.prepend(box);box.append(node('h2',t('会员余额／积分','Member balance / points')));
 const link=node('a',t('查看余额／充值 →','View balance / recharge →'));link.href='wallet.html';box.append(link);
 try{const client=await connect({manualCallback:true});const{data}=await client.auth.getUser();if(!data?.user)return;const result=await memberCall(client)('member_summary');if(v!==version||account.hidden)return;
 if(result.member){const m=result.member;box.prepend(node('p',(m.name||m.number)+' · '+t('余额 ','Balance ')+'RM '+Number(m.balance||0).toFixed(2)+' · '+t('积分 ','Points ')+Number(m.point||0)));}
 else box.append(node('p',t('首次验证会员手机号后，之后登录即可直接查看。无需员工批准。','Verify your member phone once to view it directly on later sign-ins. No staff approval.')));
 client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){++version;box?.remove();loaded=false;}});
 }catch{box.append(node('p',t('暂时无法读取最新余额，请进入会员页面刷新。','Could not load the latest balance. Open the member page to refresh.')));}}
if(account){new MutationObserver(()=>{if(account.hidden){++version;box?.remove();loaded=false;}else void refresh();}).observe(account,{attributes:true,attributeFilter:['hidden']});void refresh();}

