const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const cash=c=>'RM '+(c/100).toFixed(2);
export function mountRecharge(root,{call,t,getVerification,userId}){
 let disposed=false,busy=false,enabled=false,orders=[],error='',currentRequest=null;const storageKey='gg-recharge-request-v1:'+userId;
 try{currentRequest=JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{error=t('充值恢复记录无法读取，请联系店员。','Cannot read recharge recovery record. Contact staff.');}
 const messages={TAC_EXPIRED:t('请先在上方重新验证会员手机号。','Verify the member phone above first.'),PENDING_TOPUP:t('请核对已有充值单，不要重复付款。','Check your existing recharge before paying again.'),TOPUP_NOT_OPEN:t('线上充值正在验收，请先到店充值。','Online recharge is being verified. Please top up in store.'),AUTH_REQUIRED:t('请重新登录。','Sign in again.'),TOPUP_CREATION_REVIEW:t('账单需要核对，请勿重复建立或付款。','The bill needs review. Do not create or pay again.')};
 function fail(e){error=messages[e?.message]||t('操作结果需核对，请刷新原单或联系店员，不要重复付款。','Check the original order or contact staff. Do not pay twice.');}
 async function load(){try{const d=await call('recharge_account');if(disposed)return;if(typeof d.enabled!=='boolean'||!Array.isArray(d.orders))throw Error('INVALID_RESPONSE');enabled=d.enabled;orders=d.orders;error='';}catch(e){fail(e);}render();}
 function button(label,fn){const b=el('button',label);b.type='button';b.disabled=busy;b.onclick=fn;return b;}
 async function check(id){if(busy)return;busy=true;render();try{await call('refresh_recharge',{id});await load();}catch(e){fail(e);}finally{busy=false;render();}}
 async function create(){if(busy)return;const v=getVerification();if(v?.phase!=='lookup'||!v.challengeId||v.expiresAt<=Date.now()){error=messages.TAC_EXPIRED;render();return;}
  busy=true;error='';try{
   if(!currentRequest){currentRequest={request_id:crypto.randomUUID(),challenge_id:v.challengeId};sessionStorage.setItem(storageKey,JSON.stringify(currentRequest));}
   const x=await call('create_recharge',currentRequest);if(disposed)return;currentRequest=null;sessionStorage.removeItem(storageKey);await load();
   if(x.state==='due'&&/^https:\/\/www\.billplz\.com\/bills\/[A-Za-z0-9_-]+$/.test(x.bill_url||''))location.assign(x.bill_url);
  }catch(e){fail(e);}finally{busy=false;render();}
 }
 function render(){if(disposed)return;root.replaceChildren(el('h2',t('线上充值：RM100送RM20','Online recharge: RM100 + RM20 bonus')),
 el('p',t('实付RM100，付款确认后向本次已验证的PosPal会员加入RM100本金＋RM20赠送余额，共RM120。无需永久绑定。','Pay RM100 by FPX. After confirmed payment, the verified PosPal member receives RM100 principal + RM20 bonus, RM120 total. No permanent link.')));
 if(enabled){const v=getVerification();if(v?.review?.member)root.append(el('p',t('充值会员：','Recharge member: ')+v.review.member.name+' · '+v.review.member.number));
 root.append(button(currentRequest?t('恢复原充值请求','Recover original recharge request'):t('确认会员并前往FPX · RM100','Confirm member and continue to FPX · RM100'),create));
 root.append(el('p',t('请先在上方完成手机号TAC验证，并核对会员姓名与编号。余额不会用于支付本次充值。','Complete the phone TAC above and check the member name and number. Existing balance cannot pay for this recharge.')));
 }else root.append(el('p',messages.TOPUP_NOT_OPEN));
 if(error)root.append(el('p',error));
 root.append(button(t('刷新充值记录','Refresh recharge records'),load));
 for(const x of orders){const card=el('article');const status={prepared:t('账单建立待核对','Bill preparation needs review'),due:t('待付款','Awaiting payment'),processing:t('已付款，正在入账，请勿重复付款','Paid; credit processing. Do not pay again.'),review:t('已付款，入账需核对，请勿重复付款','Paid; credit needs review. Do not pay again.'),settled:t('本金及赠额已入账','Principal and bonus credited')}[x.state]||x.state;
 card.append(el('h3',status),el('p',cash(x.cents)+' + '+cash(x.bonus_cents)+' = '+cash(x.total_cents)),el('p',t('会员编号：','Member number: ')+x.number),el('p',t('充值单：','Recharge order: ')+x.id));
 if(x.state==='due'&&/^https:\/\/www\.billplz\.com\/bills\/[A-Za-z0-9_-]+$/.test(x.bill_url||'')){const a=el('a',t('继续FPX付款','Continue FPX payment'));a.href=x.bill_url;card.append(a);}
 if(x.state!=='settled')card.append(button(t('核对原单付款及入账','Check original payment and credit'),()=>check(x.id)));root.append(card);}
 }
 void load();return{refresh:load,render,dispose(){disposed=true;root.replaceChildren();}};
}

