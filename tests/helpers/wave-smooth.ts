import { wave } from './audio.ts'

// Authored signed PCM16 values, independently evaluated from stock's Q32
// two-term floors. 8 samples cover 0..50%; 24 cover 50..100% (endpoint excluded).
export const smoothBefore = [16384, 14848, 13312, 11776, 10240, 8704, 7168, 5632]
export const smoothAfter = [4096, 3583, 3071, 2560, 2047, 1535, 1024, 511, -1, -512, -1025, -1537,
  -2048, -2561, -3073, -3584, -4097, -4609, -5120, -5633, -6145, -6656, -7169, -7681]
export const smoothShortAfter = [4096, 1024, -2048, -5120]
export const smoothCycle = [...smoothBefore, ...smoothAfter, ...Array<number>(40).fill(16384)]
export const smoothShortCycle = [...smoothBefore, ...smoothShortAfter, ...Array<number>(20).fill(-8192), ...Array<number>(40).fill(16384)]
export const smoothInside = [16384, 13312, 10240, 7168, ...smoothAfter]
export const smoothSamples = (values: readonly number[]) => values.map((sample) => sample / 32768)

// A 125-sample phrase at 1 kHz fills exactly one Decode unit. Both
// routes end back at 125. Only the river route mixes the two ramps.
// The label at 125 counts all phrases. The counters at 20 and 145
// identify the chosen branch even while audio output is paused.
export const riverPhrase = [...smoothBefore, ...smoothAfter, ...Array<number>(93).fill(16384)]
export const hillPhrase = Array<number>(125).fill(16384)
// The first four river phrases came from StartPlay. Each hill phrase
// identifies one queued L2 unit. After a paused seek, listen far enough
// to hear the first newly decoded river phrase too.
export const crossingScores = [
  { l2: 1000, held: 12, route: 'RRRRHHHHHHHHR' },
  { l2: 1500, held: 16, route: 'RRRR' + 'H'.repeat(12) + 'R' },
].map(score => ({ ...score, samples: [...score.route].flatMap(route => route === 'R' ? riverPhrase : hillPhrase) }))

export function waveSmoothFiles(): Record<string, Uint8Array> {
  const bytes = wave(Array.from({ length: 104 }, (_, at) => at < 32 ? -0.25 : 0.5), 1000),
    sidecar = (short: boolean, labels: boolean) => new TextEncoder().encode('#2.00\n' +
      'Link {From=80;To=8;Smooth=True;}\n' +
      (short ? 'Link {From=12;To=0;Condition=eq;CondVar=1;RefValue=1;}\n' : '') +
      (labels ? "Label {Position=76;Name='before';}\nLabel {Position=8;Name='jump';}\nLabel {Position=12;Name='after';}" : ''))
  return { 'smooth.wav': bytes, 'smooth.wav.sli': sidecar(false, true),
    'crossing.wav': wave(Array.from({ length: 157 }, (_, at) => at < 32 ? -.25 : .5), 1000),
    'crossing.wav.sli': new TextEncoder().encode(`#2.00
Link {From=133;To=8;Smooth=True;Condition=eq;CondVar=0;RefValue=0;}
Link {From=157;To=32;}
Label {Position=8;Name='river';}
Label {Position=20;Name=':[2]++';}
Label {Position=125;Name=':[1]++';}
Label {Position=133;Name='hill';}
Label {Position=145;Name=':[3]++';}
`),
    'smooth-short.wav': bytes, 'smooth-short.wav.sli': sidecar(true, true),
    'smooth-listen.wav': bytes, 'smooth-listen.wav.sli': sidecar(false, false),
    'smooth-listen-short.wav': bytes, 'smooth-listen-short.wav.sli': sidecar(true, false) }
}
export const waveSmoothSource = String.raw`
System.exitOnNoWindowStartup=false;
class SmoothSound extends WaveSoundBuffer {
 var labelsSeen=[];
 function SmoothSound(){super.WaveSoundBuffer(null);}
 function onLabel(name){labelsSeen.add(name);}
}
class CrossingMusic extends WaveSoundBuffer {
 var route="",phrases=13;
 function CrossingMusic(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  if(route.length>=phrases)return;
  if(name=="river")route+="R";
  else if(name=="hill")route+="H";
 }
}
function crossingPrime(count=13){
 var m=new CrossingMusic();m.phrases=count;m.open("crossing.wav");
 m.paused=true;m.samplePosition=125;m.play();
 m.flags[0]=1;
 return m;
}
function crossingResume(m){
 m.flags[0]=0;m.samplePosition=125;m.paused=false;
}
Debug.message("wave-smooth-ready");
`
