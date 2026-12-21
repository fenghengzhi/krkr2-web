import { midi } from './audio.ts'
import { integerStartup } from './integer-saves.ts'

/** At 440 PPQ the default tempo gives 1/880 s per tick. Program 16
 * contains only odd harmonics in the Web bank. Two equal A4s one tick apart
 * cancel after attack. The hard-left C4 must remain audible throughout. */
export function pairedNotes(offset: boolean): Uint8Array {
  const part = (channel: number, key: number, pan: number, delay: number) => [
    0, 0xc0 + channel, 16, 0, 0xb0 + channel, 10, pan,
    delay, 0x90 + channel, key, 100,
    0x83, 0x9c, 0x40, 0xff, 0x2f, 0, // hold 52800 ticks
  ]
  return midi([part(0, 60, 0, 0), part(1, 69, 127, 0), part(2, 69, 127, offset ? 1 : 0)], 440)
}

export const midiIntervalSource = String.raw`
var bandMusic=new MIDISoundBuffer(null),bandSlot=System.dataPath+"ensemble.kdt",bandFile="",bandSaved=0;
function bandStart(offset){
 global.bandFile=offset?"offset.mid":"together.mid";
 bandMusic.open(bandFile);bandMusic.play();return bandMusic.status;
}
function bandSave(){
 global.bandSaved=bandMusic.samplePosition;
 var entry=%["score"=>bandFile,"frame"=>bandSaved];
 (Dictionary.saveStruct incontextof entry)(bandSlot);
 bandMusic.stop();return bandSaved;
}
function bandRestore(){
 var entry=Scripts.evalStorage(bandSlot);
 global.bandFile=entry.score;global.bandSaved=entry.frame;
 bandMusic.open(bandFile);bandMusic.samplePosition=bandSaved;bandMusic.play();
 return [bandFile,bandSaved,bandMusic.status].join("|");
}
`
const display = String.raw`
var bandWindow=new Window();bandWindow.caption="Ensemble";bandWindow.setInnerSize(320,88);
var bandBoard=new Layer(bandWindow,null);bandWindow.add(bandBoard);
bandBoard.setSize(320,88);bandBoard.type=ltOpaque;bandBoard.holdAlpha=false;bandBoard.visible=true;
function bandDraw(stage){
 var b=global.bandBoard,labels=["Together","Offset","Save","Load"];
 b.font.face="sans-serif";b.font.height=14;
 b.fillRect(0,0,320,88,0xff1c3444);b.drawText(12,10,"REHEARSAL   /   "+labels[stage],0xffebc5,255,true);
 for(var i=0;i<4;i++){
  b.fillRect(i*80+3,42,74,40,i==stage?0xff217060:0xff394e65);
  b.drawText(i*80+10,52,labels[i],0xffffff,255,true);
 }
 global.bandWindow.update();Debug.message("band-"+labels[stage]+"-"+bandMusic.status);
}
bandBoard.onClick=function(x,y){
 if(y<42)return;
 var action=int(x/80);
 if(action<2)global.bandStart(action==1);
 else if(action==2)global.bandSave();
 else if(action==3)global.bandRestore();
 global.bandDraw(action);
};
bandWindow.visible=true;bandStart(false);bandDraw(0);
`
export function midiIntervalFiles(binary: boolean, draw = false) {
  return {
    'startup.tjs': integerStartup(binary), 'route.tjs': midiIntervalSource + (draw ? display : ''),
    'offset.mid': pairedNotes(true), 'together.mid': pairedNotes(false),
  }
}
