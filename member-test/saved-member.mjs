const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
export function mountSavedMember(root,{call,t,mountLookup,onChange=()=>{}}){
 let disposed=false,panel=null,saved=null,busy=false,epoch=0,remembering=null;
 const cash=n=>'RM '+Number(n||0).toFixed(2);
 function show(){if(disposed)return;root.replaceChildren(el('h2',t('我的会员','My membership')));const m=saved.member;
 root.append(el('h3',m.name||m.number),el('p',t('会员编号：','Member number: ')+m.number),el('p',t('余额：','Balance: ')+cash(m.balance)+' · '+t('积分：','Points: ')+Number(m.point||0)),el('p',t('会员等级：','Member level: ')+(m.categoryName||'—')),el('p',t('付款仍需独立短信TAC验证。查询身份记住90天，换手机号需重新验证。','Payments still require a separate SMS TAC. Viewing access is remembered for 90 days; verify again to change phone.')));
 for(const[label,fn]of[[t('刷新余额','Refresh balance'),load],[t('更换会员手机号','Change member phone'),forget]]){const b=el('button',label);b.type='button';b.disabled=busy;b.onclick=fn;root.append(b);}onChange();}
 async function forget(){if(busy)return;busy=true;show();try{await call('forget_member');if(disposed)return;saved=null;lookup();}catch{if(!disposed)root.append(el('p',t('暂时无法更换，请稍后重试。','Could not change membership. Try again.')));}finally{busy=false;if(saved)show();}}
 function lookup(){if(disposed)return;panel?.dispose();panel=mountLookup(root,{onChange:d=>{onChange();if(d.member&&panel?.status?.phase==='lookup'&&!remembering){const id=panel.status.challengeId;remembering=id;void call('remember_member',{challenge_id:id}).then(x=>{if(disposed||!x.member)return;panel?.dispose();panel=null;saved=x;show();}).catch(()=>{remembering=null;if(!disposed)root.append(el('p',t('身份暂未记住，可稍后重新验证。','Viewing access was not saved. Verify again later.')));});}}});}
 async function load(){const version=++epoch;try{const x=await call('member_summary');if(disposed||version!==epoch)return;if(x.member){panel?.dispose();panel=null;saved=x;show();}else{saved=null;lookup();}}catch{if(disposed||version!==epoch)return;saved=null;root.replaceChildren(el('p',t('会员资料暂时无法读取，请刷新；不会扣款或发短信。','Membership could not be loaded. Refresh to retry; no charge or SMS.')));const b=el('button',t('重新读取','Retry'));b.onclick=load;root.append(b);}}
 void load();return{get status(){return saved?{phase:'lookup',challengeId:saved.challenge_id,expiresAt:Date.parse(saved.expires_at),review:{member:saved.member},readOnly:true}:panel?.status;},refresh:load,dispose(){disposed=true;++epoch;panel?.dispose();root.replaceChildren();}};
}

