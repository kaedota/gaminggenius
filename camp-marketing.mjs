// Public campaign measurement only. Never send parent identity, child data,
// authentication fragments, arbitrary queries or private attendance links.
import{safeReferrer}from'./analytics.js?v=20261228-gg';
import{permitted,source,attachConversions,trackFunnel}from'./attribution.mjs';
const id='G-CYS5Q3VHJT';
export function publicCampaign(search){const q=new URLSearchParams(search);const sources=['facebook','instagram','meta','whatsapp','bukit_raja_group','setia_alam_group','klang_parent_group','xiaohongshu'];const mediums=['paid_social','organic_social','community','status'];const source=sources.includes(q.get('utm_source'))?q.get('utm_source'):null;const medium=mediums.includes(q.get('utm_medium'))?q.get('utm_medium'):null;return{...(source?{campaign_source:source}:{}),...(medium?{campaign_medium:medium}:{}),...(q.get('utm_campaign')==='camp_launch_5days'?{campaign_name:'camp_launch_5days'}:{})};}
if(typeof window!=='undefined'&&permitted(window) && !/^#(?:camp-mail|parent)/.test(location.hash)){
 const campaign=publicCampaign(location.search),page={page_location:'https://gaminggenius.my/weekend-camp.html',page_title:'GG Weekend Camp',page_referrer:safeReferrer(document.referrer),gg_source:source,...campaign};
 window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments)}
 gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});gtag('js',new Date());gtag('config',id,{...page,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});gtag('event','page_view',{...page,send_to:id});
 document.addEventListener('click',e=>{if(e.target.closest?.('a[data-camp-inquiry]'))trackFunnel('camp','camp_whatsapp_click');});
 const script=document.createElement('script');script.async=true;script.referrerPolicy='no-referrer';script.onload=()=>attachConversions(gtag,page);script.src='https://www.googletagmanager.com/gtag/js?id='+id;document.head.append(script);
}