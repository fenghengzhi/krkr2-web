import { midi } from './audio.ts'

// Independent authored GS wire addresses. Microsoft MIDI 4db4520,
// UmpDispatcher::GsPartToChannel / DispatchSysEx, SynthEngine::SetDrumChannel:
// part 0 -> channel 10, 1..9 -> channels 1..9, 10..15 -> channels 11..16.
// The selected compatible device ignores dd; routing starts after GS Reset.
// KRKR MIDIImpl.cpp516-566 forwards F0/F7 rather than interpreting this address.
export const gsResetPacket = (device = 0x10) => [0x41, device, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41, 0xf7]
export function gsPartPacket(part: number, value: number, device = 0x10): number[] {
  const address = 0x10 + part
  return [0x41, device, 0x42, 0x12, 0x40, address, 0x15, value,
    (128 - ((0x40 + address + 0x15 + value) & 127)) & 127, 0xf7]
}
export function gsReceivePacket(part: number, input: number): number[] {
  const address = 0x10 + part
  return [0x41, 0x10, 0x42, 0x12, 0x40, address, 0x02, input,
    (128 - ((0x40 + address + 0x02 + input) & 127)) & 127, 0xf7]
}

/** A melodic part on the left and a kick on the right. The reference SMF
 * writes both channels explicitly; the GS edition has just one note event. */
export function layeredScore(routed: boolean): Uint8Array {
  const track: number[] = []
  if (routed) {
    const reset = gsResetPacket(0x7f)
    track.push(0, 0xf0, reset.length, ...reset)
  }
  track.push(0, 0xc0, 80, 0, 0xb0, 10, 0, 0, 0xb9, 10, 127)
  if (routed) {
    const packet = gsReceivePacket(0, 1)
    track.push(0, 0xf0, 6, ...packet.slice(0, 6), 0, 0xf7, packet.length - 6, ...packet.slice(6))
    // Channel ten now has no listener. A second kick here would be audible.
    track.push(0, 0x99, 36, 120)
  }
  track.push(20, 0x90, 36, 100)
  if (!routed) track.push(0, 0x99, 36, 100)
  track.push(0x81, 0x20, 0x80, 36, 0)
  if (!routed) track.push(0, 0x89, 36, 0)
  track.push(20, 0xff, 0x2f, 0)
  return midi([track], 100)
}
/** 100 PPQ: 5 ms/tick. Note 36 starts at .1 s, ends at .9 s; EOT = 1 s.
 * The two reference songs have no GS messages, only ordinary GM channels. */
export function rhythmScore(options: { channel: number; part?: number; value?: number; device?: number; split?: boolean; reset?: boolean }): Uint8Array {
  const { channel, part, value = 1, device = 0x10, split = false, reset = true } = options, track: number[] = []
  if (part !== undefined) {
    const packet = gsPartPacket(part, value, device)
    if (reset) { const bytes = gsResetPacket(device); track.push(0, 0xf0, bytes.length, ...bytes) }
    if (split) track.push(0, 0xf0, 5, ...packet.slice(0, 5), 0, 0xf7, packet.length - 5, ...packet.slice(5))
    else track.push(0, 0xf0, packet.length, ...packet)
  }
  track.push(20, 0xc0 + channel, 80, 0, 0x90 + channel, 36, 100,
    0x81, 0x20, 0x80 + channel, 36, 0, 20, 0xff, 0x2f, 0)
  return midi([track], 100)
}
export const midiRhythmFiles = () => ({
  'rhythm-reference.mid': rhythmScore({ channel: 9 }),
  'rhythm-gs.mid': rhythmScore({ channel: 0, part: 1, split: true }),
  'rhythm-melodic.mid': rhythmScore({ channel: 9, part: 0, value: 0, device: 0x7f }),
  'melodic-reference.mid': rhythmScore({ channel: 0 }),
  'layered-gs.mid': layeredScore(true),
  'layered-reference.mid': layeredScore(false),
})
export const midiRhythmSource = String.raw`
System.exitOnNoWindowStartup=false;
var rhythmMusic=new MIDISoundBuffer(null),rhythmSerial=0,rhythmSaved=0;
function rhythmStart(index){
 var names=["rhythm-reference.mid","rhythm-gs.mid","rhythm-melodic.mid","melodic-reference.mid","layered-gs.mid","layered-reference.mid"];
 rhythmMusic.open(names[index]);rhythmMusic.looping=true;rhythmMusic.play();
 rhythmSerial++;Debug.message("rhythm-selected:"+rhythmSerial+":"+index+":"+rhythmMusic.status);
 return rhythmMusic.status;
}
function rhythmMenu(){
 global.rhythmWindow=new Window();rhythmWindow.caption="GS rhythm parts";rhythmWindow.setInnerSize(320,120);
 var root=new Layer(rhythmWindow,null);rhythmWindow.add(root);root.setSize(320,120);root.holdAlpha=false;root.fillRect(0,0,320,120,0xff183048);
 for(var i=0;i<6;i++){
  var b=new Layer(rhythmWindow,root);rhythmWindow.add(b);b.setPos((i%4)*80,(i>>2)*60,76,60);
  b.holdAlpha=false;b.fillRect(0,0,76,60,0xff306040+i*0x101010);b.visible=true;
  b.track=i;b.onClick=function(){global.rhythmStart(this.track);};
 }
 rhythmWindow.onKeyDown=function(key,shift){if(key==27){global.rhythmMusic.stop();global.Debug.message("rhythm-stopped");}};
 rhythmWindow.visible=true;Debug.message("rhythm-menu-ready");
}
Debug.message("rhythm-source-ready");
`
