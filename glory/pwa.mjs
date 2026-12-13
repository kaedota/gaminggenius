export async function registerGloryWorker(){
 if(!window.isSecureContext||!('serviceWorker'in navigator))return null;
 // The existing GG root worker and all payment/booking cache behavior stay intact.
 return navigator.serviceWorker.register('/glory/sw.js',{scope:'/glory/',updateViaCache:'none'});
}
if(typeof window!=='undefined'&&location.pathname.startsWith('/glory/')){
 registerGloryWorker().catch(()=>{});
 let installPrompt=null;
 const button=document.createElement('button');button.type='button';button.textContent='安装 Glory Go';button.className='install-glory';
 document.querySelector('header')?.append(button);
 const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 button.hidden=standalone();
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;button.hidden=false;});
 window.addEventListener('appinstalled',()=>{button.hidden=true;installPrompt=null;});
 button.onclick=async()=>{
  if(installPrompt){const current=installPrompt;installPrompt=null;await current.prompt();await current.userChoice;return;}
  const dialog=document.createElement('dialog'),title=document.createElement('h2'),copy=document.createElement('p'),close=document.createElement('button');title.textContent='安装 Glory Go';
  copy.textContent=/iPad|iPhone|iPod/.test(navigator.userAgent)?'iPhone / iPad：用 Safari 打开本页，点击「分享」，选择「添加到主屏幕」。Apple 目前需要这一步。':'Android：用 Chrome 打开本页，在浏览器菜单选择「安装应用」或「添加到主屏幕」。';
  close.textContent='明白';close.onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove());dialog.append(title,copy,close);document.body.append(dialog);dialog.showModal();
 };
}
