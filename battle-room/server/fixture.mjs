import {stadiumConfig} from '../stadiums.mjs';
export const roomId='weekly-preview';
export function sourceFixture(count=8){return{id:roomId,title:'GG WEEKLY NIGHT BATTLE · PREVIEW',round:1,rounds:4,status:'live',revision:1,
 entries:Array.from({length:count},(_,i)=>({id:'slot-'+(i+1),playerId:'player-'+(i===count-1?1:i+1),displayName:'DEMO BLADER '+(i===count-1?1:i+1)+(i===count-1?' B':' A')})),
 matches:Array.from({length:Math.floor(count/2)},(_,i)=>({id:'match-'+(i+1),a:'slot-'+(i*2+1),b:'slot-'+(i*2+2),status:'pending',stadiumId:null,callSequence:0}))};}
export function configFixture(count=6){return{previewOnly:true,enabled:true,archived:false,slowModeSeconds:3,overlayEnabled:false,overlayPaused:false,strictMode:true,
 stadiums:Array.from({length:count},(_,i)=>stadiumConfig('stadium-'+(i+1),i+1)),
 judges:Array.from({length:4},(_,i)=>({id:'demo-judge-'+(i+1),displayName:'DEMO JUDGE '+(i+1),active:true}))};}
export function demoActor(role){if(role==='admin')return{id:'demo-admin',displayName:'DEMO ADMIN',emailVerified:true,role:'admin',aal:'aal2',preview:true};if(role==='mc')return{id:'demo-mc',displayName:'DEMO MC',emailVerified:true,role:'mc',aal:'aal2',preview:true};if(role==='judge')return{id:'demo-judge-1',displayName:'DEMO JUDGE 1',emailVerified:true,role:'judge',aal:'aal2',preview:true};if(role==='player')return{id:'demo-player-1',displayName:'DEMO BLADER 1',emailVerified:true,role:'player',preview:true};if(role==='other')return{id:'demo-player-2',displayName:'DEMO BLADER 2',emailVerified:true,role:'player',preview:true};return null;}
