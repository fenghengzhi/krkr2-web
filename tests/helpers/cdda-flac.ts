import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export interface FlacWindow { name: string; start: number; frames: number; file: string; bytes: number; sha256: string }
export interface FlacVariant {
  complete: boolean; name: string; file: string; bytes: number; sha256: string
  bits: number; frames: number; decodedFrames: number; fullPcmSha256: string; seektable: boolean
  metadata: { audioOffset: number; blocks: { type: number; offset: number; bytes: number }[] }
  windows: FlacWindow[]
}
export function flacReference() {
  const directory = resolve('out/verification/cdda-flac'), manifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8')) as {
    schema: number; complete: boolean; commit: string; rate: number; channels: number; variants: FlacVariant[]
    cue: { file: string; bytes: number; sha256: string; track2Sample: number; track2Sector: number }
  }, hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
  if (manifest.schema !== 1 || manifest.complete !== true || (process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA) ||
      manifest.rate !== 44100 || manifest.channels !== 2 || manifest.variants.length !== 3 ||
      manifest.variants.map((row) => row.name).sort().join(',') !== 'first,first-seektable,second' ||
      manifest.cue.file !== 'disc.cue' || manifest.cue.track2Sample !== 2116800 || manifest.cue.track2Sector !== 3600)
    throw new Error('Incomplete hosted FLAC CD reference')
  const files = new Map<string, Uint8Array>(), windows = new Map<string, Float32Array[]>()
  const cue = readFileSync(resolve(directory, 'disc.cue'))
  if (cue.length !== manifest.cue.bytes || hash(cue) !== manifest.cue.sha256 || cue.toString() !== flacCue)
    throw new Error('FLAC CUE reference changed')
  files.set('disc.cue', cue)
  for (const variant of manifest.variants) {
    const second = variant.name === 'second', frames = second ? 264673 : 4233737,
      expectedWindows = new Map<string, readonly [number, number]>(second ? [
        ['opening', [0, 88200]], ['seek3', [132300, 88200]], ['tail', [255780, 8893]],
      ] as const : [
        ['opening', [0, 88200]], ['seek40', [1764000, 88200]], ['track2', [2072700, 132300]],
        ['far80', [3528000, 88200]], ['far88', [3880800, 88200]], ['tail', [4229190, 4547]],
      ] as const)
    if (variant.complete !== true || variant.file !== variant.name + '.flac' || variant.frames !== frames ||
        variant.decodedFrames !== frames || variant.bits !== (second ? 24 : 16) ||
        variant.seektable !== (variant.name === 'first-seektable') || variant.windows.length !== expectedWindows.size ||
        !/^[a-f0-9]{64}$/.test(variant.fullPcmSha256)) throw new Error('Incomplete FLAC variant: ' + variant.name)
    const encoded = readFileSync(resolve(directory, variant.file))
    if (encoded.length !== variant.bytes || hash(encoded) !== variant.sha256) throw new Error('FLAC source changed: ' + variant.file)
    files.set(variant.file, encoded)
    for (const window of variant.windows) {
      const expected = expectedWindows.get(window.name)
      if (!expected || window.start !== expected[0] || window.frames !== expected[1] ||
          window.file !== `${variant.name}-${window.name}.f32`) throw new Error('Unexpected FLAC window: ' + window.file)
      expectedWindows.delete(window.name)
      const raw = readFileSync(resolve(directory, window.file))
      if (raw.length !== window.bytes || raw.length !== window.frames * 8 || hash(raw) !== window.sha256 ||
          window.start + window.frames > frames) throw new Error('FLAC window changed: ' + window.file)
      windows.set(window.file, [0, 1].map((side) => Float32Array.from({ length: window.frames },
        (_, frame) => raw.readFloatLE(frame * 8 + side * 4))))
    }
  }
  if (manifest.variants.find((row) => row.name === 'first')!.fullPcmSha256 !==
      manifest.variants.find((row) => row.name === 'first-seektable')!.fullPcmSha256)
    throw new Error('Seektable FLAC changed the authored PCM')
  return { manifest, files, windows }
}

export const flacCue = 'FILE "first.flac" WAVE\n TRACK 01 AUDIO\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n INDEX 01 00:48:00\n' +
  'FILE "second.flac" WAVE\n TRACK 03 AUDIO\n INDEX 01 00:00:00\n'
export const flacProgram = String.raw`
var flacMusic=new CDDASoundBuffer(null),flacWindow=new Window(),flacTrack=0,flacSerial=0,flacPauses=0;
flacWindow.caption="FLAC CD music";flacWindow.setInnerSize(400,60);
function flacChoose(track){
 flacTrack=track;flacMusic.open("D:"+track);flacMusic.looping=true;flacMusic.paused=false;flacMusic.play();flacSerial++;
 var state=[flacSerial,track,flacMusic.status,flacMusic.totalTime].join(":");Debug.message("flac-choice:"+state);return state;
}
function flacSeek(){flacMusic.position=flacTrack==3?3000:40000;Debug.message("flac-seek:"+flacTrack);}
function flacLoop(){flacMusic.position=flacMusic.totalTime-100;Debug.message("flac-loop:"+flacTrack);}
function flacMenu(){
 var root=new Layer(flacWindow,null);flacWindow.add(root);root.setSize(400,60);root.holdAlpha=false;root.fillRect(0,0,400,60,0xff182030);
 for(var i=0;i<5;i++){
  var key=new Layer(flacWindow,root);flacWindow.add(key);key.holdAlpha=false;key.setPos(i*80,0,76,60);
  key.fillRect(0,0,76,60,[0xff206040,0xff204870,0xff805020,0xff503070,0xff703030][i]);key.visible=true;
  if(i==0)key.onClick=function(){global.flacChoose(global.flacTrack%3+1);};
  else if(i==1)key.onClick=function(){global.flacSeek();};
  else if(i==2)key.onClick=function(){global.flacMusic.paused=!global.flacMusic.paused;global.flacPauses++;global.Debug.message("flac-pause:"+global.flacPauses+":"+global.flacMusic.paused);};
  else if(i==3)key.onClick=function(){global.flacLoop();};
  else key.onClick=function(){global.flacMusic.stop();global.Debug.message("flac-stop:"+global.flacMusic.samplePosition);};
 }
 flacWindow.visible=true;Debug.message("flac-ready");
}
flacMenu();
`
export function flacGame(binary: boolean, files: ReadonlyMap<string, Uint8Array>): Record<string, string | Uint8Array> {
  return { 'startup.tjs': binary
    ? 'Scripts.compileStorage("flac.tjs",System.dataPath+"flac.cjs",false,true,false);Scripts.execStorage(System.dataPath+"flac.cjs");'
    : 'Scripts.execStorage("flac.tjs");', 'flac.tjs': flacProgram, 'disc.cue': flacCue,
    'first.flac': files.get('first.flac')!, 'second.flac': files.get('second.flac')! }
}
