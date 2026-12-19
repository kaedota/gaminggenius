export const SIZES=Object.freeze(['XS','S','M','L','XL','XXL','XXXL']);
export const PRODUCTS=Object.freeze({ux14:Object.freeze({"name":"UX-14 ScorpioSpear 0-70Z","cents":8590,"max":6}),cx11:Object.freeze({"name":"CX-11 EmperorMight Deck Set","cents":12990,"max":6}),cx10:Object.freeze({"name":"CX-10 Booster WolfHunt F 0-60DB","cents":5290,"max":3}),bx29:Object.freeze({"name":"BX-29 Custom Grip White Ver.","cents":4490,"max":3}),bx11:Object.freeze({"name":"BX-11 Launcher Grip","cents":2990,"max":2}),bx42:Object.freeze({"name":"BX-42 Rubber Custom Grip Blue Ver.","cents":4490,"max":13}),cx20:Object.freeze({"name":"CX-20 Customize Set C","cents":17490,"max":24}),bx44:Object.freeze({"name":"BX-44 TriceraPress M-85BS","cents":5490,"max":6}),bx41:Object.freeze({"name":"BX-41 Rubber Custom Grip · Red / Gunmetal","cents":4490,"max":20}),bx54:Object.freeze({"name":"BX-54 Sieg Superion 0-70LP","cents":5290,"max":7}),bx34:Object.freeze({name:"BX-34 Cobalt Dragoon 2-60C",cents:8990,max:13}),ux11:Object.freeze({name:"UX-11 Impact Drake 9-60LR",cents:9490,max:1}),bx23:Object.freeze({name:"BX-23 Phoenix Wing 9-60GF",cents:8990,max:1}),bx49:Object.freeze({name:"BX-49 Dran Strike 4-50FF",cents:7990,max:1}),cx07:Object.freeze({name:"CX-07 Pegasus Blast ATr",cents:8990,max:1}),ux10:Object.freeze({name:"UX-10 Customize Set U",cents:17490,max:1}),bx52:Object.freeze({name:'BX-52 LusterDragoon 6-60LC',cents:7590,max:1}),
 deck:Object.freeze({name:'GG Battle Deck Box',cents:3900,max:9}),jersey:Object.freeze({name:'GG Official Jersey',cents:6500,max:20})});
export const money=cents=>'RM'+(cents/100).toFixed(2);
export function normaliseCart(value){
 if(!Array.isArray(value))return[];
 const rows=new Map();
 for(const item of value.slice(0,100)){
  if(!item||!Object.hasOwn(PRODUCTS,item.product))continue;
  const size=item.product==='jersey'?item.size:'';
  if(item.product==='jersey'&&!SIZES.includes(size))continue;
  if(!Number.isInteger(item.quantity)||item.quantity<1)continue;
  const key=item.product+':'+size,old=rows.get(key);
  rows.set(key,{product:item.product,size,quantity:Math.min(PRODUCTS[item.product].max,(old?.quantity||0)+item.quantity)});
 }
 return [...rows.values()];
}
export const subtotal=cart=>normaliseCart(cart).reduce((sum,item)=>sum+PRODUCTS[item.product].cents*item.quantity,0);
