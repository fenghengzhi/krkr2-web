import { midi } from './audio.ts'
import { integerStartup } from './integer-saves.ts'

/** At 500 PPQ each tick lasts one ms. Two simultaneous notes compete
 * for a voice when the second part enters at 37 ms.
 * Muted background keys are explicitly stopped immediately afterward. */
export function concertScore(dense: boolean): Uint8Array {
  const part = (id: number, pan: number) => [
    0, 0xc0 + id, 16, 0, 0xb0 + id, 7, 127, 0, 0xb0 + id, 10, pan,
  ]
  const track = [...part(0, 0), ...part(1, 127), 0, 0x90, 69, 64]
  if (dense) {
    // 1 lead + 127 muted backing notes. Channel 16 cannot evict any
    // of these. Channel 2 may replace a backing note, never the lead.
    track.push(0, 0xb5, 7, 0)
    for (let key = 0; key < 127; key++) track.push(0, 0x95, key, 90)
    track.push(...part(15, 64), 37, 0x9f, 76, 127, 0, 0x91, 81, 100, 0, 0xb5, 120, 0)
  } else track.push(37, 0x91, 81, 100)
  track.push(0x83, 0xd4, 0x60, 0xff, 0x2f, 0) // hold for 60 seconds
  return midi([track], 500)
}

const script = String.raw`
var concert=new MIDISoundBuffer(null),concertSlot=System.dataPath+"concert.kdt",concertFrame=0;
function concertStart(){
 concert.open("concert.mid");concert.play();
 return concert.status;
}
function concertPlayKey(){
 MIDISoundBuffer.midiOut(<% c2 10 b2 07 7f 0a 00 92 39 20 %>);
}
function concertLiftKey(){MIDISoundBuffer.midiOut(<% 82 39 00 b2 78 00 %>);}
function concertSave(){
 global.concertFrame=concert.samplePosition;
 var place=%[score:"concert.mid",sample:concertFrame];
 (Dictionary.saveStruct incontextof place)(concertSlot,"b");
 concert.stop();return concertFrame;
}
function concertLoad(){
 var saved=Scripts.evalStorage(concertSlot);
 global.concertFrame=saved.sample;
 concert.open(saved.score);concert.samplePosition=concertFrame;concert.play();
 return [saved.score,concertFrame,concert.status].join("|");
}
`
const display = String.raw`
var concertWindow=new Window();concertWindow.caption="Evening concert";concertWindow.setInnerSize(320,96);
var concertBoard=new Layer(concertWindow,null);concertWindow.add(concertBoard);
concertBoard.setSize(320,96);concertBoard.type=ltOpaque;concertBoard.holdAlpha=false;concertBoard.visible=true;
function concertDraw(step){
 var board=global.concertBoard,labels=["Play","Key","Save","Resume"];
 board.font.face="sans-serif";board.font.height=14;
 board.fillRect(0,0,320,96,0xff112438);
 board.drawText(12,12,"Concert   /   "+labels[step],0xffdf92,255,true);
 for(var i=0;i<labels.count;i++){
  board.fillRect(i*80+4,46,72,40,i==step?0xff196159:0xff364a61);
  board.drawText(i*80+10,56,labels[i],0xffffff,255,true);
 }
 global.concertWindow.update();Debug.message("concert-"+labels[step]+"-"+concert.status);
}
concertBoard.onClick=function(x,y){
 if(y<46 || y>=86)return;
 var i=int(x/80);
 if(i==0)global.concertStart();
 if(i==1)global.concertPlayKey();
 if(i==2){global.concertLiftKey();global.concertSave();}
 if(i==3)global.concertLoad();
 global.concertDraw(i);
};
concertWindow.visible=true;concertStart();concertDraw(0);
`
export function concertFiles(binary: boolean, draw = false) {
  return { 'startup.tjs': integerStartup(binary), 'route.tjs': script + (draw ? display : ''),
    'concert.mid': concertScore(true) }
}
