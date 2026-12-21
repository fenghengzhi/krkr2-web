import { wave } from './audio.ts'

/** At 8 kHz the native 8 Hz Decode request is 1000 source frames. Flag 0
 * initially disables the 400->1200 link; the first request selects 800->0
 * before evaluating the label at 100. Therefore it must include 400..799. */
export const conditionalSli = `#2.00
Link {From=400;To=1200;Condition=eq;CondVar=0;RefValue=1;}
Link {From=800;To=0;}
Link {From=1600;To=0;}
Label {Position=100;Name=':[0]=1';}
Label {Position=400;Name='middle';}
Label {Position=1200;Name='next';}
`
export const scriptConditionalSli = conditionalSli.replace("Label {Position=100;Name=':[0]=1';}\n", '') +
  'Link {From=24000;To=16000;}\n'
export function conditionalFiles() {
  const samples = Array.from({ length: 32000 * 2 }, (_, at) => {
    const frame = Math.floor(at / 2), value = frame < 400 ? .125 : frame < 800 ? .25 : frame < 1200 ? .375 : .5
    return at % 2 ? -value / 2 : value
  })
  return { 'conditional.wav': wave(samples, 8000, 2),
    'scripted.wav': wave(samples.map((value, at) => at >= 32000 ? 0 : value), 8000, 2),
    'conditional.wav.sli': new TextEncoder().encode(conditionalSli), 'scripted.wav.sli': new TextEncoder().encode(scriptConditionalSli) }
}
export function conditionalGameFiles() {
  const rate = 8000, frames = 32000, samples: number[] = []
  for (let at = 0; at < frames; at++) {
    const frequency = at < 400 ? 400 : at < 800 ? 800 : at < 1200 ? 1000 : 1200,
      sample = Math.round(Math.sin(at * 2 * Math.PI * frequency / rate) * 4096) / 16384
    samples.push(sample, -sample / 2)
  }
  return { 'conditional.wav': wave(samples, rate, 2),
    'scripted.wav': wave(samples.map((value, at) => at >= 32000 ? 0 : value), rate, 2),
    'conditional.wav.sli': new TextEncoder().encode(conditionalSli),
    // One count per 800-frame phrase, independent of the game's flag 0.
    // This makes the paused decoder observable without advancing playback.
    'scripted.wav.sli': new TextEncoder().encode(scriptConditionalSli + "Label {Position=100;Name=':[1]++';}\n") }
}
export const conditionalSdkExpected = 'middle|1|play'
export const conditionalPrimedSdkExpected = '1|play|0|0|1|0'
/** Stock-only observation. A paused StartPlay has already queued real PCM;
 * SetSamplePosition only changes LoopManager when DSBufferPlaying is false.
 * Record which label is first after resume, without assuming an L2 queue
 * length or using this observation as a Web playback expectation. */
export const conditionalPausedSeekSdkSource = String.raw`
var branchPausedSeekTimer,branchPausedSeekTicks=0,branchPausedSeekDone=false,branchPausedSeekTrace=[],branchPausedSeekAfter;
function branchPausedSeekState(){
 return [branchMusic.status,branchMusic.paused,branchMusic.samplePosition,branchMusic.journal.count].join("|");
}
function branchPausedSeekFinish(result){
 if(branchPausedSeekDone)return;branchPausedSeekDone=true;
 if(branchPausedSeekTimer!==void && isvalid branchPausedSeekTimer){branchPausedSeekTimer.enabled=false;invalidate branchPausedSeekTimer;}
 branchPausedSeekTimer=void;
 try{branchClose();}catch(e){result+="|cleanup:"+e.message;}
 branchPausedSeekAfter(result);
}
function branchPausedSeekTick(){
 try{
  if(branchMusic.first!=""){
   branchPausedSeekFinish(branchPausedSeekTrace.join("|")+"|"+branchMusic.first+"|"+branchMusic.journal.join(",")+
    "|"+[branchMusic.status,branchMusic.paused,branchMusic.samplePosition].join("|"));return;
  }
  if(++branchPausedSeekTicks>200)branchPausedSeekFinish("unexpected-error:Paused seek label timed out|"+branchPausedSeekTrace.join("|"));
 }catch(e){branchPausedSeekFinish("unexpected-error:"+e.message+"|"+branchPausedSeekTrace.join("|"));}
}
function branchPausedSeekStart(){
 branchPausedSeekTicks=0;branchPausedSeekDone=false;branchPausedSeekTrace=[];
 try{
  branchPrimeScripted();branchPausedSeekTrace.add(branchPausedSeekState());
  branchMusic.samplePosition=1200;branchPausedSeekTrace.add(branchPausedSeekState());
  branchMusic.paused=false;branchPausedSeekTrace.add(branchPausedSeekState());
  branchPausedSeekTimer=new Timer(global,"branchPausedSeekTick");branchPausedSeekTimer.interval=20;branchPausedSeekTimer.enabled=true;
 }catch(e){branchPausedSeekFinish("unexpected-error:"+e.message+"|"+branchPausedSeekTrace.join("|"));}
}
`
export const conditionalSource = String.raw`
System.exitOnNoWindowStartup=false;
var branchMusic,branchWindow,branchPanel,branchSerial=0;
class ConditionalMusic extends WaveSoundBuffer {
 var first="",journal=[];
 function ConditionalMusic(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  if(name!="middle" && name!="next")return;
  journal.add(name);
  if(first==""){
   first=name;
   if(global.branchPanel!==void && isvalid global.branchPanel)
    global.branchPanel.fillRect(0,0,240,30,name=="middle"?0xff208040:0xff804020);
   global.Debug.message("branch-choice:"+global.branchSerial+":"+name);
  }
 }
}
function branchClose(){if(branchMusic!==void && isvalid branchMusic)invalidate branchMusic;branchMusic=void;}
function branchStart(paused=false){
 branchClose();branchMusic=new ConditionalMusic();branchMusic.open("conditional.wav");
 branchMusic.flags[0]=0;branchMusic.paused=paused;branchMusic.play();return branchMusic.status;
}
function branchSdkPrimed(){
 var result,failed=false,primary;
 try{
  branchStart(true);
  result=[branchMusic.flags[0],branchMusic.status,branchMusic.journal.count,branchMusic.samplePosition].join("|");
  branchMusic.flags[0]=1;result+="|"+branchMusic.flags[0]+"|"+branchMusic.samplePosition;
 }catch(e){failed=true;primary=e;}
 try{branchClose();}catch(e){if(!failed)throw e;Debug.message("branch-prime-cleanup:"+e.message);}
 if(failed)throw primary;return result;
}
function branchRestart(flag){
 branchMusic.paused=true;branchMusic.flags[0]=flag;branchMusic.samplePosition=0;
 branchMusic.first="";branchMusic.journal.clear();branchSerial++;branchMusic.paused=false;
 Debug.message("branch-restart:"+branchSerial+":"+flag);
}
function branchStopRestart(flag){
 branchMusic.stop();branchMusic.paused=true;branchMusic.flags[0]=flag;branchMusic.samplePosition=0;
 branchMusic.first="";branchMusic.journal.clear();branchSerial++;branchMusic.play();branchMusic.paused=false;
 Debug.message("branch-restart:"+branchSerial+":"+flag);
}
function branchPrimeScripted(){
 branchClose();branchMusic=new ConditionalMusic();branchMusic.open("scripted.wav");
 branchMusic.flags[0]=0;branchMusic.paused=true;branchMusic.play();
}
function branchScripted(){
 branchPrimeScripted();branchMusic.flags[0]=1;
 branchSerial++;Debug.message("branch-scripted-ready:"+branchSerial);
}
function branchQuiet(){
 branchClose();branchMusic=new ConditionalMusic();branchMusic.open("scripted.wav");
 branchMusic.flags[0]=0;branchMusic.samplePosition=16000;branchMusic.play();
 Debug.message("branch-quiet-ready:"+branchSerial);
}
function branchSeek(){
 branchMusic.first="";branchMusic.journal.clear();branchSerial++;
 branchMusic.samplePosition=0;branchMusic.flags[0]=1;
 Debug.message("branch-seek:"+branchSerial);
}
function branchMenu(){
 branchStart(true);Debug.message("branch-primed:"+[branchMusic.flags[0],branchMusic.samplePosition,branchMusic.journal.count].join("|"));
 // The first four Decode units are already chosen. This ordinary script
 // write must not retroactively replace their first middle phrase.
 branchMusic.flags[0]=1;
 branchWindow=new Window();branchWindow.caption="Conditional music phrases";branchWindow.setInnerSize(240,180);branchWindow.visible=true;
 var root=new Layer(branchWindow,null);branchWindow.add(root);root.holdAlpha=false;root.setSize(240,180);root.fillRect(0,0,240,180,0xff202020);
 branchPanel=new Layer(branchWindow,root);branchWindow.add(branchPanel);branchPanel.holdAlpha=false;branchPanel.setPos(0,60,240,30);branchPanel.fillRect(0,0,240,30,0xff404060);branchPanel.visible=true;
 for(var i=0;i<4;i++){
  var button=new Layer(branchWindow,root);branchWindow.add(button);button.holdAlpha=false;button.setPos(i*60,0,58,60);
  button.fillRect(0,0,58,60,[0xff208040,0xff805020,0xff406080,0xff804060][i]);button.visible=true;
  if(i==0)button.onClick=function(){global.branchMusic.paused=false;global.Debug.message("branch-playing:"+global.branchSerial);};
  else if(i==1)button.onClick=function(){global.branchMusic.paused=true;global.Debug.message("branch-paused:"+global.branchSerial);};
  else if(i==2)button.onClick=function(){global.branchRestart(0);};
  else button.onClick=function(){global.branchRestart(1);};
 }
 var scripted=new Layer(branchWindow,root);branchWindow.add(scripted);scripted.holdAlpha=false;scripted.setPos(0,90,240,30);
 scripted.fillRect(0,0,240,30,0xff406070);scripted.visible=true;scripted.onClick=function(){global.branchScripted();};
 var quiet=new Layer(branchWindow,root),seek=new Layer(branchWindow,root);branchWindow.add(quiet);branchWindow.add(seek);
 quiet.holdAlpha=false;quiet.setPos(0,120,118,30);quiet.fillRect(0,0,118,30,0xff305060);quiet.visible=true;
 seek.holdAlpha=false;seek.setPos(120,120,118,30);seek.fillRect(0,0,118,30,0xff506030);seek.visible=true;
 quiet.onClick=function(){global.branchQuiet();};seek.onClick=function(){global.branchSeek();};
 var stopMiddle=new Layer(branchWindow,root),stopNext=new Layer(branchWindow,root);branchWindow.add(stopMiddle);branchWindow.add(stopNext);
 stopMiddle.holdAlpha=false;stopMiddle.setPos(0,150,118,30);stopMiddle.fillRect(0,0,118,30,0xff208040);stopMiddle.visible=true;
 stopNext.holdAlpha=false;stopNext.setPos(120,150,118,30);stopNext.fillRect(0,0,118,30,0xff804020);stopNext.visible=true;
 stopMiddle.onClick=function(){global.branchStopRestart(0);};stopNext.onClick=function(){global.branchStopRestart(1);};
 branchWindow.onKeyDown=function(key,shift){if(key==27){global.branchMusic.stop();global.Debug.message("branch-stopped");}};
 Debug.message("branch-ready");
}
var branchSdkTimer,branchSdkTicks=0,branchAfter;
function branchSdkFinish(result){
 if(branchSdkTimer!==void && isvalid branchSdkTimer){branchSdkTimer.enabled=false;invalidate branchSdkTimer;}branchSdkTimer=void;
 try{branchClose();}catch(e){result+="|cleanup:"+e.message;}
 branchAfter(result);
}
function branchSdkTick(){
 try{
  if(branchMusic.first!=""){branchSdkFinish(branchMusic.first+"|"+branchMusic.flags[0]+"|"+branchMusic.status);return;}
  if(++branchSdkTicks>200)branchSdkFinish("unexpected-error:Conditional music label timed out");
 }catch(e){branchSdkFinish("unexpected-error:"+e.message);}
}
function branchSdkStart(scripted=false,seek=false){
 branchSdkTicks=0;branchSdkTimer=new Timer(global,"branchSdkTick");branchSdkTimer.interval=20;branchSdkTimer.enabled=true;
 try{if(seek){branchQuiet();branchSeek();}else if(scripted){branchScripted();branchMusic.paused=false;}else branchStart();}catch(e){branchSdkFinish("unexpected-error:"+e.message);}
}
`
