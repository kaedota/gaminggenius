// Store plain short tags. Use this same format for the admin preview, judges,
// player calls and results. The stage occupies one of the selected places.
export const STAGE_TITLE='👑 STAGE STADIUM（舞台）';
export function defaultStadiumLabel(position){
 if(!Number.isSafeInteger(position)||position<1)throw Error('INVALID_STADIUM_POSITION');
 if(position===1)return 'STAGE';
 let n=position-1,letters='';
 while(n>0){n--;letters=String.fromCharCode(65+n%26)+letters;n=Math.floor(n/26);}
 return letters;
}
export function stadiumTitle(stadium,pad=false){
 if(stadium?.label==='STAGE')return STAGE_TITLE;
 const fallback=String(stadium?.number??'—');
 return 'STADIUM '+(stadium?.label||(pad?fallback.padStart(2,'0'):fallback));
}
export function stadiumDestination(stadium){
 return stadium.label==='STAGE'?STAGE_TITLE:'Stadium '+(stadium.label||stadium.number);
}
