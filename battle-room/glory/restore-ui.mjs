// Restore only a pending, source-verified test backup. Never import credentials or scores.
export function restoreUI(api,onRestored){
 const button=document.createElement('button');button.type='button';button.textContent='恢复测试备份';
 const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
 document.querySelector('nav').append(button,file);button.onclick=()=>file.click();
 file.onchange=async()=>{const chosen=file.files[0];if(!chosen)return;button.disabled=true;
 try{if(chosen.size>524288)throw Error('备份太大');const backup=JSON.parse(await chosen.text());const result=await api('restore',{backup});await onRestored(result);}
 catch(error){document.querySelector('#message').textContent=error.message;}finally{file.value='';button.disabled=false;}};
}
