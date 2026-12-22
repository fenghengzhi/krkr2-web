import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const speakerRate = 44100, speakerFrames = 12 * speakerRate, speakerGap = 6 * speakerRate
export const speakerFrequencies = [300, 500, 800, 1100] as const
const names = ['dialogue.flac', 'balcony.flac', 'front.flac'] as const
const masks = [0xf, 0x5003, 3]
export const speakerCue = `FILE "dialogue.flac" FLAC
 TRACK 01 AUDIO
 INDEX 01 00:00:00
FILE "balcony.flac" FLAC
 TRACK 02 AUDIO
 INDEX 00 00:00:00
 INDEX 01 00:06:00
FILE "front.flac" FLAC
 TRACK 03 AUDIO
 INDEX 01 00:00:00
`

export function flacSpeakers() {
  const directory = resolve('out/verification/cdda-flac'), hash = (bytes: Uint8Array) =>
    createHash('sha256').update(bytes).digest('hex')
  const manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as {
    complete: boolean; commit: string; speakers: {
      frames: number; frequencies: number[]; peaks: number[]; cycleSha256: string; pcmSha256: string
      layouts: { file: string; mask: number; sha256: string; framesSha256: string; audioOffset: number }[]
    }
  }
  const info = manifest.speakers, cycle = readFileSync(resolve(directory, 'planes-cycle.s16'))
  if (!manifest.complete || (process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA) ||
      info.frames !== speakerFrames || info.frequencies.join(',') !== speakerFrequencies.join(',') ||
      info.peaks.join(',') !== '2048,2048,8192,4096' || info.layouts.length !== names.length ||
      cycle.length !== 441 * 8 || hash(cycle) !== info.cycleSha256 ||
      hash(Buffer.alloc(speakerFrames * 8, cycle)) !== info.pcmSha256)
    throw new Error('Incomplete FLAC channel reference')
  const files: Record<string, Buffer> = {}
  for (const [index, name] of names.entries()) {
    const layout = info.layouts[index]!, bytes = readFileSync(resolve(directory, name))
    if (layout.file !== name || layout.mask !== masks[index] || hash(bytes) !== layout.sha256 ||
        hash(bytes.subarray(layout.audioOffset)) !== layout.framesSha256 ||
        layout.framesSha256 !== info.layouts[0]!.framesSha256)
      throw new Error('Changed FLAC speaker metadata or audio: ' + name)
    files[name] = bytes
  }
  const plane = (channel: number, frame: number) => cycle.readInt16LE((frame % 441) * 8 + channel * 2) / 32768
  // One file per role. Use the independent integer master and explicit
  // stereo expectations, without the product's tag parser or mixing matrix.
  const sample = (track: number, channel: number, frame: number) => {
    const front = plane(channel, frame)
    if (track === 3) return front
    return Math.fround(front + (track === 1 && frame < speakerFrames
      ? plane(2, frame) * .70710678 : plane(2 + channel, frame) * .5))
  }
  return { info, files, plane, sample }
}

const program = String.raw`
var sound=new CDDASoundBuffer(null),win=new Window(),cueFile=System.dataPath+"concert.ksd";
win.caption="Concert";win.innerSunken=false;win.setInnerSize(240,64);
var screen=new Layer(win,null);win.add(screen);screen.setSize(240,64);screen.face=dfAlpha;
screen.fillRect(0,0,80,64,0xff278673);screen.fillRect(80,0,80,64,0xffbf7946);screen.fillRect(160,0,80,64,0xff3c6192);
function concert(track,sample=0){
 sound.open("D:"+track);sound.looping=true;sound.paused=true;sound.play();
 sound.samplePosition=sample;
 var position=sound.samplePosition;
 sound.paused=false;
 Debug.message("concert:"+track+":"+position+":"+sound.status);
}
screen.onClick=function(x,y){
 if(x<80)global.concert(1);
 else if(x<160){
  global.sound.paused=true;global.sound.samplePosition=529200+12345;
  var cue=%[track:1,frame:global.sound.samplePosition];
  (global.Dictionary.saveStruct incontextof cue)(global.cueFile,"b");
  global.Debug.message("concert-saved:"+cue.frame);
 }else global.concert(3);
};
win.visible=true;
if(Storages.isExistentStorage(cueFile)){
 var bookmark=Dictionary.loadStruct(cueFile);
 concert(bookmark.track,bookmark.frame);
}
Debug.message("concert-ready");
`

export function concertGame(binary: boolean, files: Record<string, Buffer>) {
  return { 'startup.tjs': binary
    ? 'Scripts.compileStorage("concert.tjs",System.dataPath+"concert.cjs",false,true,false);Scripts.execStorage(System.dataPath+"concert.cjs");'
    : 'Scripts.execStorage("concert.tjs");', 'concert.tjs': program, 'disc.cue': speakerCue, ...files }
}
