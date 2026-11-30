export function campaignFor(catalog,date){const p=catalog?.promotion;return p&&date>=p.start&&date<=p.end?p:null;}
export function promoOffer(catalog,state,minutes=state.minutes,start=state.start){
 const p=campaignFor(catalog,state.date);
 if(!p||minutes!==p.paid_minutes||!Number.isInteger(start)||!(state.type in p.prices))return null;
 if(new Date(state.date+'T12:00:00+08:00').getUTCDay()===2&&start+minutes+p.gift_minutes>p.tuesday_end)return null;
 return{cents:p.prices[state.type],minutes:minutes+p.gift_minutes};
}
export function bookedMinutes(catalog,state,minutes=state.minutes,start=state.start){return promoOffer(catalog,state,minutes,start)?.minutes??minutes;}
export function timeLabel(minutes){const hour=Math.floor(minutes/60)%24;return (hour%12||12)+':'+String(minutes%60).padStart(2,'0')+' '+(hour>=12?'PM':'AM');}
export function orderMinutes(catalog,order){const offer=promoOffer(catalog,{type:order.pool,date:order.business_date,start:order.start_minute,minutes:order.minutes});return offer?.cents===order.total?offer.minutes:order.minutes;}
export function sessionStarts(catalog,state,now=Date.now()){
 const day=new Date(state.date+'T12:00:00+08:00').getUTCDay(),open=day===0||day===6?660:780,close=day===0||day===6?1500:1440,zero=Date.parse(state.date+'T00:00:00+08:00'),out=[];
 for(let m=open;m<close;m+=15){const offer=promoOffer(catalog,state,state.minutes,m);if(state.type==='SimulatorDuo'&&!offer)continue;if(m+bookedMinutes(catalog,state,state.minutes,m)<=close&&zero+m*60000>=now+15*60000)out.push(m);}
 return out;
}
