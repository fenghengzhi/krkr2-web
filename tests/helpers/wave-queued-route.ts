import { wave } from './audio.ts'

// At 8 kHz each of the first four Wave buffers holds 1000 frames. The
// selected chorus starts at the very first sample of the second buffer.
// Changing the route after play() must not rewrite those four buffers.
export function queuedRouteFiles() {
  const stereo: number[] = []
  for (let at = 0; at < 16000; at++) {
    const left = at < 1000 ? .125 : at < 2048 ? .25 : at < 3048 ? .5 : -.75
    stereo.push(left, -left / 2)
  }
  return {
    'concert.wav': wave(stereo, 8000, 2),
    'concert.wav.sli': new TextEncoder().encode(`#2.00
Link {From=1000;To=2048;Condition=eq;CondVar=0;RefValue=0;}
Link {From=3048;To=0;}
Label {Position=0;Name='intro';}
Label {Position=1000;Name='alternate';}
Label {Position=2048;Name='chorus';}
`),
  }
}

export const concertFiles = {
  'auditorium.ks': '*start\n@call storage=stage.ks target=*reprise\n@exit place=LOBBY\n',
  'stage.ks': '*reprise\n@music storage=concert.wav\n@return\n',
}

export const concertScript = String.raw`
System.exitOnNoWindowStartup=false;
class ConcertParser extends KAGParser {
 function ConcertParser(){super.KAGParser();ignoreCR=true;debugLevel=tkdlNone;}
}
class ConcertPlayer extends WaveSoundBuffer {
 var cues=[];
 function ConcertPlayer(){super.WaveSoundBuffer(null);}
 function onLabel(name){cues.add(name);}
}
var score=new ConcertParser(),concert=new ConcertPlayer(),concertPath=System.dataPath+"concert.kdt";
function concertStart(resume,atCut=false){
 var saved;
 if(resume){
  saved=Scripts.evalStorage(concertPath);
  score.restore(saved.chapter);
 }else score.loadScenario("auditorium.ks");
 var cue=score.getNextTag();
 if(cue.tagname!="music" || score.callStackDepth!=1)throw new Exception("Lost the stage");
 concert.open(cue.storage);concert.flags[0]=resume?saved.choice:0;
 if(resume)concert.samplePosition=saved.sample;
 else if(atCut)concert.samplePosition=1000;
 concert.paused=atCut;
 concert.play();
 // Choose the alternate for the next traversal, after the current
 // chorus has already been queued.
 if(!resume)concert.flags[0]=1;
 return concertState();
}
function concertState(){
 return [score.curStorage,score.callStackDepth,concert.samplePosition,concert.position,
  concert.flags[0],concert.paused,concert.cues.join(",")].join("|");
}
function concertSave(){
 concert.paused=true;
 var slot=%[chapter:score.store(),sample:concert.samplePosition,choice:concert.flags[0]];
 (Dictionary.saveStruct incontextof slot)(concertPath,"b");
 return concertState();
}
function concertReturn(){
 concert.stop();
 var cue=score.getNextTag();
 var result=[cue.tagname,cue.place,score.callStackDepth,concert.cues.join(",")].join("|");
 invalidate concert;invalidate score;
 return result;
}
`
