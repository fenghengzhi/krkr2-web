import { wave } from './audio.ts'

/** An author replaces a named cue later in the SLI file without moving the
 * older record. Native KAG resolves start=chorus before its first Play. */
export function labelOrderFiles(tones = false): Record<string, Uint8Array> {
  const rate = tones ? 48000 : 1000, data = Array.from({ length: 6 * rate * 2 }, (_, i) => {
    const frame = Math.floor(i / 2), section = frame < rate ? 0 : frame < 4 * rate ? 1 : 2
    return tones ? (i % 2 ? .125 : .25) * Math.sin(2 * Math.PI * (i % 2 ? 550 : [220, 440, 880][section]!) * frame / rate)
      : i % 2 ? -.125 : [.125, .25, .5][section]!
  })
  return { 'label-order.wav': wave(data, rate, 2), 'label-order.wav.sli': new TextEncoder().encode(`#2.00
Link {From=${3 * rate};To=${rate};Smooth=False;Condition=no;}
Link {From=${6 * rate};To=${4 * rate};Smooth=False;Condition=no;}
Label {Position=${4 * rate};Name='chorus';}
Label {Position=${5 * rate};Name='later';}
Label {Position=${rate};Name='chorus';}
Label {Position=0;Name='early';}
`) }
}

export const labelOrderExpected = {
  'wave-label-before': '1000|1000|chorus|0|5000|1|1|1000|0|1000',
  'wave-label-after': '4000|4000|1|4000|0|1000',
}

export const labelOrderSource = String.raw`
System.exitOnNoWindowStartup=false;
function labelOrderObserve(after){
 var w=new WaveSoundBuffer(null),saved,parts=[],result,failed=false,primary,cleanup;
 try{
  w.open("label-order.wav");w.paused=true;
  if(after){
   w.play();saved=w.labels;parts.add(saved.chorus.samplePosition);parts.add(saved.chorus.position);
   parts.add(saved===w.labels);w.stop();parts.add(w.labels.chorus.samplePosition);
  }else{
   saved=w.labels;parts.add(saved.chorus.samplePosition);parts.add(saved.chorus.position);parts.add(saved.chorus.name);
   parts.add(saved.early.samplePosition);parts.add(saved.later.samplePosition);parts.add(saved===w.labels);
   w.samplePosition=saved.chorus.samplePosition;w.play();parts.add(saved===w.labels);parts.add(w.labels.chorus.samplePosition);
  }
  w.open("label-order.wav");parts.add(isvalid saved);parts.add(w.labels.chorus.samplePosition);result=parts.join("|");
 }catch(error){failed=true;primary=error;}
 try{invalidate w;}catch(error){cleanup=error;}
 if(failed){if(cleanup!==void)Debug.message("label-order-cleanup:"+cleanup.message);throw primary;}
 if(cleanup!==void)throw cleanup;
 return result;
}
var orderLabels=[];
class LabelOrderSound extends WaveSoundBuffer {
 function LabelOrderSound(){super.WaveSoundBuffer(null);}
 function onLabel(name){global.orderLabels.add(name);}
}
var orderMusic=new LabelOrderSound();
function labelOrderStart(){
 orderLabels.clear();orderMusic.open("label-order.wav");
 orderMusic.samplePosition=orderMusic.labels.chorus.samplePosition;orderMusic.play();return orderMusic.labels.chorus.position;
}
Debug.message("label-order-source-ready");
`

// The template also supports MIDI games. Select Wave through the stock
// pre-construction hook so BGM.playBuffer can resolve the WAV's SLI labels.
export const labelOrderConfig = 'function BGM_config_override(){type="Wave";}'

export const labelOrderGameSource = String.raw`
var labelOrderPhase=0;
function labelOrderGameState(){var b=kag.bgm.currentBuffer;
 return [global.labelOrderPhase,kag.currentLabel,kag.mainConductor.lastTagName,b===void?"none":b.status,
 b===void?0:int(b.paused),global.labelOrderPhase==0?0:b.labels.chorus.position,b===void?0:b.samplePosition].join("|");}
Debug.message("label-order-game-ready");
`

export const labelOrderStory = String.raw`*menu|Music menu
[cm][hr][nowait][link target=*play]Play chorus[endlink][endnowait][s]
*play|Music chapter
[cm][hr][bgmopt volume=100 gvolume=100][playbgm storage="label-order.wav" start="chorus" loop=true paused=true]
[eval exp="global.labelOrderPhase=1"][nowait]CHORUS READY[r]
[link target=*resume]Resume[endlink] / [link target=*stop]Stop[endlink][endnowait][s]
*pause
[cm][hr][pausebgm][eval exp="global.labelOrderPhase=2"][nowait]MUSIC PAUSED[r]
[link target=*resume]Resume[endlink][endnowait][s]
*resume
[cm][hr][resumebgm][eval exp="global.labelOrderPhase=3"][nowait]CHORUS CONTINUES[r]
[link target=*pause]Pause[endlink] / [link target=*stop]Stop[endlink][endnowait][s]
*stop
[cm][hr][stopbgm][eval exp="global.labelOrderPhase=4"][nowait]MUSIC STOPPED[r]
[link target=*play]Play chorus again[endlink][endnowait][s]
`
