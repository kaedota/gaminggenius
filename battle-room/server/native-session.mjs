// Dedicated volatile organizer browser. Opt-in only; never attaches to a user's
// existing browser or reads/exports its cookies, passwords or profile files.
import {makeNativeOrganizer} from '../glory/native-organizer.mjs';
const fail=code=>{throw Error(code);};
export function createNativeSession({launch,expectedOwner,enabled=false}){
  let browser,context,page,ownerID,busy=false,launching;
  const staff=actor=>{if(!actor?.id||actor.preview||actor.emailVerified!==true||actor.aal!=='aal2'||!['owner','admin'].includes(actor.role))fail('REAL_GG_STAFF_MFA_REQUIRED');};
  const sameOwner=actor=>{staff(actor);if(ownerID&&ownerID!==actor.id)fail('NATIVE_SESSION_OWNED_BY_OTHER_STAFF');};
  const permitted=url=>{try{const u=new URL(url);return u.protocol==='https:'&&(u.hostname==='challonge.com'||u.hostname.endsWith('.challonge.com'));}catch{return false;}};
  async function getPage(actor){
    sameOwner(actor);if(!enabled)fail('NATIVE_CONNECTION_APPROVAL_REQUIRED');
    if(page&&!page.isClosed())return page;
    if(!launching)launching=(async()=>{
      browser=await launch();context=await browser.newContext({viewport:{width:1100,height:760}});
      await context.route('**/*',route=>{const req=route.request();if(req.isNavigationRequest()&&req.frame()===page?.mainFrame()&&!permitted(req.url()))return route.abort();return route.continue();});
      page=await context.newPage();ownerID=actor.id;await page.goto('https://challonge.com/dashboard');return page;
    })().finally(()=>{launching=null;});
    return launching;
  }
  async function auth(actor,input={}){
    sameOwner(actor);if(!enabled)fail('NATIVE_CONNECTION_APPROVAL_REQUIRED');if(busy)fail('NATIVE_BRIDGE_BUSY');busy=true;
    try{
      const p=await getPage(actor);if(!permitted(p.url()))fail('NATIVE_AUTH_ORIGIN_BLOCKED');
      if(input.operation==='click'){
        if(!Number.isFinite(input.x)||!Number.isFinite(input.y)||input.x<0||input.y<0||input.x>1100||input.y>760)fail('NATIVE_INVALID_INPUT');
        await p.mouse.click(input.x,input.y);
      }else if(input.operation==='type'){
        if(typeof input.text!=='string'||input.text.length>4096)fail('NATIVE_INVALID_INPUT');
        await p.keyboard.insertText(input.text);
      }else if(input.operation==='key'){
        if(!['Enter','Tab','Backspace','Escape','ControlOrMeta+A','ArrowDown','ArrowUp'].includes(input.key))fail('NATIVE_INVALID_INPUT');
        await p.keyboard.press(input.key);
      }else if(input.operation&&!['view','open'].includes(input.operation))fail('NATIVE_INVALID_INPUT');
      if(!permitted(p.url()))fail('NATIVE_AUTH_ORIGIN_BLOCKED');
      const visibleText=await p.locator('body').innerText().catch(()=>'');
      const phase=/Performing security verification|Verify you are human|verify that you are not a bot/i.test(visibleText)?'verification_required':/\/users\/sign_in|\/login/.test(p.url())?'login_required':'waiting';
      const screenshot=await p.screenshot({type:'jpeg',quality:70});
      return {image:'data:image/jpeg;base64,'+screenshot.toString('base64'),url:p.url(),width:1100,height:760,expectedOwner,phase};
    }finally{busy=false;}
  }
  async function organizer({actor,assertPending,slug,onWriteAttempt}){
    sameOwner(actor);const p=await getPage(actor);
    // One global browser means all events/auth actions share this lock.
    const driver=makeNativeOrganizer({page:p,expectedOwner,allowed:[],assertPending,onWriteAttempt});
    const exclusive=fn=>async(...args)=>{if(busy)fail('NATIVE_BRIDGE_BUSY');busy=true;try{return await fn(...args);}finally{busy=false;}};
    return {inspect:exclusive(driver.inspect),apply:exclusive(driver.apply),preview:exclusive(driver.preview),start:exclusive(driver.start)};
  }
  return {enabled,auth,organizer,close:async()=>{if(browser)await browser.close();browser=context=page=ownerID=undefined;}};
}
