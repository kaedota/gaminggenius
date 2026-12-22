import{connect}from'./api.js?v=20261116-notes';
import{memberCall}from'./gg-member.mjs?v=paid-only-v1';
const account=document.getElementById('account'),booking=document.getElementById('booking-member-banner');
let box,loaded=false,version=0,subscription;
const en=()=>document.documentElement.lang.toLowerCase().startsWith('en'),t=(zh,enText)=>en()?enText:zh;
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
let refreshBookingCopy;
if(booking)window.addEventListener('gg-language-change',()=>refreshBookingCopy?.());
function render(member,status){
 if(booking){
  refreshBookingCopy=()=>render(member,status);
  box.setAttribute('aria-label',t('会员余额及充值','Member balance and recharge'));
 }
 box.replaceChildren();const heading=node('div',undefined,'gg-wallet-heading');heading.append(node('h2',t('我的会员钱包','My member wallet')));
 if(member)heading.append(node('span',member.name||member.number));box.append(heading);
 const body=node('div',undefined,'gg-wallet-body'),stats=node('div',undefined,'gg-wallet-stats');
 if(member){for(const [label,value]of[[t('可用余额','Available balance'),'RM '+Number(member.balance||0).toFixed(2)],[t('会员积分','Member points'),String(Number(member.point||0))]]){const stat=node('div',undefined,'gg-wallet-stat');stat.append(node('span',label),node('strong',value));stats.append(stat);}}else stats.append(node('p',(typeof status==='function'?status():status)||t('验证手机号后即可查询余额、积分或开通会员。','Verify your phone to check balance and points or join GG.')));
 body.append(stats);const actions=node('div',undefined,'gg-wallet-actions');for(const[label,href,cls]of[[t('立即充值','TOP UP'),'join.html#topup','gg-wallet-primary'],[t('查看余额／积分','BALANCE & POINTS'),'join.html','gg-wallet-secondary']]){const a=node('a',label,cls);a.href=href;actions.append(a);}body.append(actions);box.append(body);
 if(booking)box.append(node('p',t('预约可直接使用 FPX 付款，无需充值。用会员余额付款时需验证手机 TAC。','You can book by FPX without a top-up. Paying from your wallet requires an SMS TAC.'),'gg-wallet-rule'));
}
async function refresh(){if((account?.hidden)||loaded)return;loaded=true;const v=++version;box=node('section',undefined,'gg-wallet-banner');box.dataset.noTranslate='';box.setAttribute('aria-label',t('会员余额及充值','Member balance and recharge'));if(booking)booking.append(box);else{const directory=document.getElementById('directory');account.closest('main').insertBefore(box,directory||account);}render(null,()=>t('正在读取会员钱包…','Loading your member wallet…'));
 try{const client=await connect({manualCallback:true});const{data}=await client.auth.getUser();if(v!==version)return;if(!data?.user){render(null,()=>t('无需GG网站账号也可开通会员及充值；新会员首次至少RM100。','Join and top up without a GG website account. First recharge: RM100 minimum.'));return;}const result=await memberCall(client)('member_summary');if(v!==version||account?.hidden)return;render(result.member);
 subscription=client.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){++version;render(null,()=>t('请验证手机号查看会员资料。','Verify your phone to view your membership.'));}})?.data?.subscription;
 }catch{if(v===version)render(null,()=>t('暂时无法读取余额，请点击「查看余额／积分」重试。','Balance is unavailable. Open BALANCE & POINTS to retry.'));}}
if(account){new MutationObserver(()=>{if(account.hidden){++version;box?.remove();loaded=false;subscription?.unsubscribe();}else void refresh();}).observe(account,{attributes:true,attributeFilter:['hidden']});void refresh();}else if(booking)void refresh();
window.addEventListener('pagehide',()=>{++version;subscription?.unsubscribe();});
