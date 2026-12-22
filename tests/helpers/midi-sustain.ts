import { midi } from './audio.ts'

/** One minute, 100 PPQ / 500000 us per quarter. The candidate releases the
 * key at 100 ms under CC64; the independent reference keeps the key down.
 * Fixed MIDIImpl.cpp:465ff forwards both messages; Microsoft MIDI 4db4520
 * SynthEngine::NoteOff / ControllerSustainPedal keeps SustainHeld until up.
 * This tests control duration, not a particular Windows instrument bank. */
export function midiSustainFile(reference = false, channel = 0): Uint8Array {
  return midi([[
    0, 0xc0 + channel, 48,
    ...(reference ? [] : [0, 0xb0 + channel, 64, 127]),
    0, 0x90 + channel, 69, 100,
    // The reference's unchanged expression control gives seek integration
    // the same timestamp, while its key remains physically held throughout.
    20, reference ? 0xb0 + channel : 0x80 + channel, reference ? 11 : 69, reference ? 127 : 0,
    0xdd, 0x4c,
    0xff, 0x2f, 0,
  ]], 100)
}
// The player lets go of the pedal after seeking to 31 s and hearing 200 ms.
// Encode that boundary independently as a key release at tick 6240. No
// live message is needed for this reference performance.
export function midiHeldUntilRelease(): Uint8Array {
  return midi([[
    0, 0xc0, 48, 0, 0x90, 69, 100,
    20, 0xb0, 11, 127,
    0xb0, 0x4c, 0x80, 69, 0, // +6220 ticks
    0xad, 0, 0xff, 0x2f, 0, // +5760 ticks
  ]], 100)
}
export const midiSustainFiles = () => ({
  'sustain.mid': midiSustainFile(), 'held-key.mid': midiSustainFile(true),
})

export const midiSustainSource = String.raw`
System.exitOnNoWindowStartup=false;
var sustainMusic=new MIDISoundBuffer(null);
function sustainStart(){sustainMusic.open("sustain.mid");sustainMusic.play();return sustainMusic.status;}
function sustainLater(){sustainMusic.samplePosition=1367100;}
function sustainRelease(){MIDISoundBuffer.midiOut(<%b0 40 00%>);}
function sustainMenu(){
 global.sustainWindow=new Window();sustainWindow.caption="Long MIDI passage";sustainWindow.setInnerSize(240,60);
 var root=new Layer(sustainWindow,null);sustainWindow.add(root);root.setSize(240,60);root.holdAlpha=false;root.fillRect(0,0,240,60,0xff183048);
 var later=new Layer(sustainWindow,root),release=new Layer(sustainWindow,root),replay=new Layer(sustainWindow,root);
 sustainWindow.add(later);sustainWindow.add(release);sustainWindow.add(replay);
 later.setPos(0,0,80,60);release.setPos(80,0,80,60);replay.setPos(160,0,80,60);
 later.holdAlpha=release.holdAlpha=replay.holdAlpha=false;
 later.fillRect(0,0,80,60,0xff306090);release.fillRect(0,0,80,60,0xff806030);replay.fillRect(0,0,80,60,0xff308060);
 later.visible=release.visible=replay.visible=true;
 later.onClick=function(){global.sustainLater();global.Debug.message("sustain-later");};
 release.onClick=function(){global.sustainRelease();global.Debug.message("sustain-release");};
 replay.onClick=function(){global.sustainMusic.stop();global.sustainMusic.play();global.Debug.message("sustain-replay");};
 sustainWindow.onKeyDown=function(key,shift){if(key==27){global.sustainMusic.stop();global.Debug.message("sustain-stopped");}};
 sustainStart();sustainWindow.visible=true;Debug.message("sustain-ready");
}
`
