import {defaultStadiumLabel} from '../stadium-names.mjs';
import {stadiumConfig} from '../stadiums.mjs';
export function newTournamentRoom(count){
 const config=configFixture(count);
 config.stadiumNaming='stage-alpha';
 config.stadiums.forEach((stadium,index)=>{stadium.label=defaultStadiumLabel(index+1);});
 return config;
}
export function configFixture(count){return {previewOnly:false,enabled:true,archived:false,slowModeSeconds:3,overlayEnabled:false,overlayPaused:false,strictMode:true,stadiums:Array.from({length:count},(_,i)=>stadiumConfig('stadium-'+(i+1),i+1)),judges:[]};}
