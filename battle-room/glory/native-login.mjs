export function nativeLoginUI(api){
  const button=document.createElement('button');button.textContent='连接主办方浏览器';button.type='button';
  document.querySelector('nav').append(button);
  const dialog=document.createElement('dialog');dialog.className='native-login';
  const title=document.createElement('h2');title.textContent='Challonge 主办账号连接';
  const note=document.createElement('p');note.textContent='这是独立的主办方浏览器，仅 Owner／Admin 双重验证后可操作。请登录 GamingGenius；登录内容经本测试服务器传给 Challonge，不写入日志。会话仅保留至本次服务器结束。连接后关闭此窗口，分组、预览及开赛在 Glory Go 完成。';
  const image=document.createElement('img');image.alt='Challonge 主办方浏览器';image.tabIndex=0;
  const message=document.createElement('p');message.setAttribute('role','status');
  const input=document.createElement('input');input.type='password';input.autocomplete='off';input.placeholder='点击图片内的输入框后，在这里输入内容';input.setAttribute('aria-label','发送到主办方浏览器的内容');
  const tools=document.createElement('div');tools.className='actions';let busy=false,poll=null,pollUntil=0;
  async function send(data){if(busy)return;busy=true;message.textContent='正在连接主办方浏览器…';try{const result=await api('native_auth',data);image.src=result.image;message.textContent=result.phase==='verification_required'?'原站安全验证尚未放行；画面会自动刷新。即使已经打勾，也要等原站跳转后才能继续。':result.phase==='login_required'?'请登录主办账号 '+result.expectedOwner+'；不是 GG 网站账号。':result.url;}catch(error){message.textContent=error.message;}finally{busy=false;}}
  image.onclick=e=>{const rect=image.getBoundingClientRect();send({operation:'click',x:(e.clientX-rect.left)*1100/rect.width,y:(e.clientY-rect.top)*760/rect.height});};
  for(const [label,key] of [['全选当前输入框','ControlOrMeta+A'],['Tab','Tab'],['Enter','Enter'],['退格','Backspace'],['刷新画面',null]]){
    const control=document.createElement('button');control.type='button';control.textContent=label;control.onclick=()=>send(key?{operation:'key',key}:{operation:'view'});tools.append(control);
  }
  const type=document.createElement('button');type.type='button';type.textContent='输入到已选中的栏位';type.onclick=()=>{const text=input.value;input.value='';return send({operation:'type',text});};
  const close=document.createElement('button');close.type='button';close.textContent='关闭连接窗口';close.onclick=()=>{input.value='';image.removeAttribute('src');clearInterval(poll);poll=null;dialog.close();};
  dialog.append(title,note,image,message,input,type,tools,close);document.body.append(dialog);
  button.onclick=()=>{dialog.showModal();pollUntil=Date.now()+300000;send({operation:'open'});clearInterval(poll);poll=setInterval(()=>{if(!dialog.open||Date.now()>pollUntil){clearInterval(poll);poll=null;}else if(document.visibilityState==='visible'&&!busy)send({operation:'view'});},2500);};
}
