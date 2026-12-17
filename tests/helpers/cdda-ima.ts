import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

interface AdpcmRecording {
  name: string; channels: number; frames: number; bytes: number; sha256: string
  referenceFile: string; referenceSha256: string
  strictDecode?: boolean; ungroupedBytes?: number
  layout: { tag: number; bits: number; align: number; samplesPerBlock: number; fact: number
    data: { offset: number; bytes: number } }
}
export const adpcmCodecs = ['IMA', 'Microsoft ADPCM'] as const
/** Resample the independent FFmpeg PCM in the actual device interval.
 * Preserve INDEX 01 and the partial final sector. The source clock comes
 * from an earlier inspect reply, never from fitting the captured signal. */
export function discOutputWindow(raw: Buffer, channels: number, channel: number, start: number, frames: number,
  sourcePosition: number, deviceRate: number, length: number): Float32Array {
  const sample = (index: number) => raw.readInt16LE(((start + index) * channels + channel % channels) * 2) / 32768
  return Float32Array.from({ length }, (_, i) => {
    const position = (sourcePosition + i * 44100 / deviceRate) % frames,
      first = Math.floor(position), fraction = position - first
    return sample(first) * (1 - fraction) + sample((first + 1) % frames) * fraction
  })
}
type AdpcmCodec = typeof adpcmCodecs[number]
export function adpcmReference(codec: AdpcmCodec) {
  const microsoft = codec === 'Microsoft ADPCM', samplesPerBlock = microsoft ? 500 : 505,
    directory = resolve(microsoft ? 'out/verification/cdda-ms-adpcm' : 'out/verification/cdda-ima'),
    record = JSON.parse(readFileSync(resolve(directory, 'reference.json'), 'utf8')) as {
      schema: number; complete: boolean; commit?: string; rate: number; sourceFrames: number; variants: AdpcmRecording[]
    }, hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
    expected = new Map([['mono.wav', 1], ['stereo.wav', 2], ['stereo-tail.wav', 2]]), files = new Map<string, Buffer>(), decoded = new Map<string, Buffer>()
  expected.set(microsoft ? 'predictors.wav' : 'stereo-aligned.wav', 2)
  if (record.schema !== 1 || !record.complete || record.rate !== 44100 || record.sourceFrames !== 132337 ||
      (process.env.GITHUB_SHA && record.commit !== process.env.GITHUB_SHA)) throw new Error('Incomplete hosted ' + codec + ' reference')
  for (const item of record.variants) {
    if (!microsoft && (item.strictDecode !== (item.name !== 'stereo-tail.wav') ||
      item.ungroupedBytes !== (item.name === 'stereo-tail.wav' ? 3 : 0))) throw new Error('Missing IMA packet boundary evidence')
    if (expected.get(item.name) !== item.channels || !expected.delete(item.name) || item.referenceFile !== item.name + '.s16le' ||
        !Number.isSafeInteger(item.frames) || item.frames < record.sourceFrames || item.frames >= record.sourceFrames + samplesPerBlock ||
        item.layout.tag !== (microsoft ? 2 : 17) || item.layout.bits !== 4 || item.layout.align !== item.channels * 256 ||
        item.layout.samplesPerBlock !== samplesPerBlock || item.layout.fact !== item.frames ||
        (item.name === 'stereo-tail.wav' && item.frames !== record.sourceFrames)) throw new Error('Unexpected ' + codec + ' reference entry')
    const bytes = readFileSync(resolve(directory, item.name)), raw = readFileSync(resolve(directory, item.referenceFile))
    if (bytes.length !== item.bytes || hash(bytes) !== item.sha256 || raw.length !== item.frames * item.channels * 2 ||
        hash(raw) !== item.referenceSha256) throw new Error('Hosted ' + codec + ' reference bytes differ: ' + item.name)
    files.set(item.name, bytes); decoded.set(item.name, raw)
  }
  if (expected.size) throw new Error('Missing hosted ' + codec + ' reference')
  if (!microsoft && !decoded.get('stereo-aligned.wav')!.equals(decoded.get('stereo-tail.wav')!))
    throw new Error('The short IMA track changed when trimming incomplete groups')
  return { record, files, decoded }
}

export const imaCue = 'FILE "stereo-tail.wav" WAVE\n TRACK 01 AUDIO\n INDEX 01 00:00:00\n TRACK 02 AUDIO\n INDEX 01 00:02:00\n' +
  'FILE "mono.wav" WAVE\n TRACK 03 AUDIO\n INDEX 01 00:00:00\n TRACK 04 AUDIO\n INDEX 01 00:02:00\n'
const program = (codec: AdpcmCodec) => String.raw`
var imaMusic=new CDDASoundBuffer(null),imaWindow=new Window(),imaSerial=0;
imaWindow.caption="${codec} CD music";imaWindow.setInnerSize(320,120);
function imaChoose(n){
 if(n<=3){imaMusic.open("D:"+n);imaMusic.looping=true;imaMusic.paused=false;imaMusic.play();}
 else if(n==4)imaMusic.paused=!imaMusic.paused;
 else if(n==5)imaMusic.samplePosition=44100;
 else imaMusic.stop();
 Debug.message("ima-action:"+(++imaSerial)+":"+n+":"+imaMusic.status+":"+imaMusic.paused);
}
var imaRoot=new Layer(imaWindow,null);imaWindow.add(imaRoot);imaRoot.setSize(320,120);
imaRoot.holdAlpha=false;imaRoot.fillRect(0,0,320,120,0xff182838);
for(var i=0;i<6;i++){
 var b=new Layer(imaWindow,imaRoot);imaWindow.add(b);b.setPos((i%3)*106,i<3?0:60,100,56);
 b.holdAlpha=false;b.fillRect(0,0,100,56,[0xff306040,0xff503070,0xff205080][i%3]);
 b.action=i+1;b.onClick=function(){global.imaChoose(this.action);};b.visible=true;
}
imaWindow.visible=true;Debug.message("ima-ready");
`
export function adpcmGame(codec: AdpcmCodec, binary: boolean, files: ReadonlyMap<string, Buffer>): Record<string, string | Uint8Array> {
  return { 'startup.tjs': binary
    ? 'Scripts.compileStorage("ima.tjs",System.dataPath+"ima.cjs",false,true,false);Scripts.execStorage(System.dataPath+"ima.cjs");'
    : 'Scripts.execStorage("ima.tjs");', 'ima.tjs': program(codec), 'disc.cue': imaCue, ...Object.fromEntries(files) }
}
