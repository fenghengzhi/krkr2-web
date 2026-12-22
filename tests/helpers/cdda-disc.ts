import { wave } from './audio.ts'
import { speakerWave } from './wave-speakers.ts'

export function cddaGame(binary: boolean, menu = false): Record<string, string | Uint8Array> {
  const rate = 44100, firstFrames = rate * 2, secondFrames = rate
  return {
    'startup.tjs': (binary
      ? 'Scripts.compileStorage("disc-player.tjs",System.dataPath+"disc-player.cjs",false,true,false);Scripts.execStorage(System.dataPath+"disc-player.cjs");'
      : 'Scripts.execStorage("disc-player.tjs");') + (menu ? 'cdLoopMenu();' : ''),
    'disc-player.tjs': `
System.exitOnNoWindowStartup=false;
var cdFinishCycle=false,cdTailEvents;
class GameDisc extends CDDASoundBuffer {
 function GameDisc(){super.CDDASoundBuffer(null);}
 function onStatusChanged(value){
  if(global.cdTailEvents!==void)global.cdTailEvents.add(value);
  if(value=="stop" && global.cdFinishCycle){global.cdFinishCycle=false;Debug.message("disc-cycle-complete");}
 }
}
var cd=new GameDisc();
function cdOpen(name){global.cdTailEvents=void;cd.open(name);return [cd.status,cd.totalTime,cd.samplePosition,cd.channels,cd.bits].join(",");}
function cdSeek(ms){cd.position=ms;return cd.samplePosition;}
function cdPlay(loop){cd.looping=loop;cd.paused=false;cd.play();return cd.status;}
function cdPlayTail(){
 global.cdTailEvents=[];
 var inspected=cdPlay(false);
 Debug.message("disc-tail-inspected:"+inspected);
 return global.cdTailEvents[0];
}
function cdLoopMenu(){
 global.cdWindow=new Window();cdWindow.caption="CD music loop";cdWindow.setInnerSize(240,60);
 var root=new Layer(cdWindow,null);cdWindow.add(root);root.setSize(240,60);root.holdAlpha=false;root.fillRect(0,0,240,60,0xff102030);
 var play=new Layer(cdWindow,root),finish=new Layer(cdWindow,root);cdWindow.add(play);cdWindow.add(finish);
 play.setPos(0,0,116,60);play.holdAlpha=false;play.fillRect(0,0,116,60,0xff206040);play.visible=true;
 finish.setPos(120,0,116,60);finish.holdAlpha=false;finish.fillRect(0,0,116,60,0xff804020);finish.visible=true;
 play.onClick=function(){global.cdOpen("D:2");global.cdPlay(0.5);global.Debug.message("disc-loop:"+global.cd.looping);};
 finish.onClick=function(){global.cdFinishCycle=true;global.cd.looping="0.5";global.Debug.message("disc-finish-cycle:"+global.cd.looping);};
 cdWindow.visible=true;Debug.message("disc-loop-menu-ready");
}
Debug.message("disc-player-ready");
`,
    'disc.cue': 'FILE "audio/disc.wav" WAVE\n TRACK 01 AUDIO\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n INDEX 01 00:02:00\n',
    // Two distinct stereo signals make a wrong track offset audible even when
    // its time, length and playback status all look plausible.
    'audio/disc.wav': wave(Array.from({ length: (firstFrames + secondFrames) * 2 }, (_, i) =>
      i < firstFrames * 2 ? (i % 2 ? -0.125 : 0.25) : (i % 2 ? 0.375 : -0.5)), rate, 2),
  }
}

/** Track 2 starts one CD frame into a 32 kHz mono rip. Its final silent
 * sector and track 3's recorded stereo INDEX 00 complete exactly two seconds.
 * Adjacent music has deliberately distinct levels on both sides. */
export function mixedCddaGame(binary: boolean, menu = false) {
  const game = cddaGame(binary, menu)
  delete game['audio/disc.wav']
  game['disc.cue'] = [
    'FILE "audio/first.wav" WAVE', ' TRACK 01 AUDIO', ' INDEX 01 00:00:00',
    ' TRACK 02 AUDIO', ' INDEX 01 00:00:01', ' POSTGAP 00:00:01',
    'FILE "audio/next.wav" WAVE', ' TRACK 03 AUDIO', ' INDEX 00 00:00:00', ' INDEX 01 00:01:00',
  ].join('\n')
  game['audio/first.wav'] = wave(Array.from({ length: 32000 }, (_, frame) => frame < 426 ? -.75 : .25), 32000)
  game['audio/next.wav'] = wave(Array.from({ length: 2 * 48000 * 2 }, (_, i) =>
    i < 96000 ? (i % 2 ? .375 : -.5) : (i % 2 ? -.75 : .75)), 48000, 2)
  return game
}

/** Track 1 uses BC, track 2 switches from FC to a separate 2.1 file's
 * recorded pregap, track 3 starts after that pregap. The LFE amplitudes
 * would be heard as loud dialogue if the mixer guessed from plane count. */
export function surroundCddaGame(binary: boolean, menu = false) {
  const game = cddaGame(binary, menu)
  delete game['audio/disc.wav']
  game['disc.cue'] = [
    'FILE "audio/crossing.wav" WAVE', ' TRACK 01 AUDIO', ' INDEX 01 00:00:00',
    ' TRACK 02 AUDIO', ' INDEX 01 00:01:00',
    'FILE "audio/reply.wav" WAVE', ' TRACK 03 AUDIO', ' INDEX 00 00:00:00', ' INDEX 01 00:01:00',
  ].join('\n')
  const seconds = (rate: number, mask: number, first: number[], second: number[]) =>
    speakerWave(Array.from({ length: 2 * rate }, (_, i) => i < rate ? first : second), { rate, mask })
  game['audio/crossing.wav'] = seconds(32000, 0x107, [0, 0, 0, .5], [0, 0, .5, 0])
  game['audio/reply.wav'] = seconds(48000, 0x0b, [-.5, .125, .5], [.25, -.25, .75])
  return game
}
