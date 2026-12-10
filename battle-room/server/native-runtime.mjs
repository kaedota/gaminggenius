import {createNativeSession} from './native-session.mjs';
export function nativeRuntime(){
 const enabled=process.env.GG_NATIVE_ORGANIZER==='1';
 const session=createNativeSession({enabled,expectedOwner:process.env.GG_NATIVE_OWNER||'GamingGenius',launch:async()=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');return chromium.launch({headless:process.env.GG_NATIVE_HEADLESS!=='0'});
 }});
 return {session,options:enabled?{nativeOrganizerFactory:session.organizer,nativeAuth:session.auth}:{}};
}
