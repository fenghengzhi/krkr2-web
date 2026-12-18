import { readFileSync } from 'node:fs'
import { readVorbisFile, loadVorbisSpeakers, vorbisSpeakerCases, type Stored } from './vorbis-speakers.ts'
import { xp3Fixture } from './xp3-fixtures.ts'

interface LinkReference {
  stream: { sample_rate: string; channels: number }
  input: Stored; reference: Stored; first: number; end: number
}
interface ChainReference {
  complete: boolean; rate: number; samples: number; surround: string; links: LinkReference[]; input: Stored
}
export function loadVorbisChain() {
  const chain = JSON.parse(readFileSync('out/verification/vorbis-speakers/chain.json', 'utf8')) as ChainReference
  if (!chain.complete || chain.rate !== 48000 || chain.samples !== 192000 ||
      chain.links.length !== 2 || chain.surround !== 'five') throw new Error('Missing independent Vorbis chain')
  const bytes = readVorbisFile(chain.input), surround = loadVorbisSpeakers(vorbisSpeakerCases[0])
  const short = chain.links.map((link, index) => {
    const channels = index + 1, rate = index === 0 ? 32000 : 44100
    const input = readVorbisFile(link.input), pcm = readVorbisFile(link.reference)
    const data = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
    if (link.stream.channels !== channels || Number(link.stream.sample_rate) !== rate || link.end !== rate ||
        link.first < 0 || link.first > rate / 40 || Math.abs(pcm.length / (4 * channels) - 48000) > 1)
      throw new Error('Changed independent Vorbis link')
    // Compare only the interior. Neither FFmpeg priming nor the two
    // resamplers' different end extensions are treated as reference audio.
    const stereo = [0, 1].map(channel => Float32Array.from({ length: 43200 }, (_, at) =>
      data.getFloat32(((at + 2400) * channels + channel % channels) * 4, true)))
    return { input, stereo, position: index * 48000 + 2400 }
  })
  if (!Buffer.from(bytes).equals(Buffer.concat([...short.map(part => part.input), surround.bytes])))
    throw new Error('The game must use exactly the verified links, in order')
  return { bytes, short, surround }
}

const cues = `#2.00
Link {From=43200;To=4800;Smooth=False;Condition=eq;CondVar=0;RefValue=1;}
Link {From=91200;To=52800;Smooth=False;Condition=eq;CondVar=0;RefValue=2;}
Link {From=139200;To=100800;Smooth=False;Condition=eq;CondVar=0;RefValue=3;}
Link {From=168000;To=24000;Smooth=False;}
Label {Position=24000;Name='return';}
Label {Position=48000;Name='duet';}
Label {Position=96000;Name='hall';}
`
const program = String.raw`
System.exitOnNoWindowStartup=false;
class ChainMusic extends WaveSoundBuffer {
 var history=[];
 function ChainMusic(){super.WaveSoundBuffer(null);}
 function onLabel(name){history.add(name);Debug.message("chain-label:"+name+":"+history.count);}
}
var chainMusic=new ChainMusic();
function chainPlay(at=0,part=0){
 chainMusic.open("music.xp3>opening.ogg");chainMusic.flags[0]=part;
 chainMusic.play();if(at)chainMusic.samplePosition=at;
 return chainMusic.status;
}
function chainSave(){
 var at=chainMusic.samplePosition;
 [at].saveStruct(System.dataPath+"music.ksd","b");return at;
}
function chainLoad(){
 var record=Scripts.evalStorage(System.dataPath+"music.ksd");
 chainPlay(record[0]);return chainMusic.samplePosition;
}
function chainListen(part){
 chainPlay(4800+48000*(part-1),part);
 Debug.message("chain-part:"+part);
}
function chainMenu(){
 global.chainWindow=new Window();chainWindow.caption="Opening music";chainWindow.setInnerSize(320,60);
 var root=new Layer(chainWindow,null);chainWindow.add(root);root.setSize(320,60);root.holdAlpha=false;root.fillRect(0,0,320,60,0xff102030);
 var buttons=[];
 for(var i=0;i<4;i++){
  var b=new Layer(chainWindow,root);buttons.add(b);chainWindow.add(b);b.setPos(i*80,0,76,60);b.holdAlpha=false;
  b.fillRect(0,0,76,60,0xff206040+i*0x101010);b.visible=true;
 }
 buttons[0].onClick=function(){global.chainListen(1);};
 buttons[1].onClick=function(){global.chainListen(2);};
 buttons[2].onClick=function(){global.chainListen(3);};
 buttons[3].onClick=function(){global.chainMusic.paused=!global.chainMusic.paused;global.Debug.message("chain-paused:"+global.chainMusic.paused);};
 chainWindow.visible=true;Debug.message("chain-menu-ready");
}
`

function game(binary: boolean, source: string, sli: string, start: string) {
  const pack = xp3Fixture({ 'opening.ogg': loadVorbisChain().bytes, 'opening.ogg.sli': sli }, { compressed: true })
  return { 'music.xp3': pack.bytes, 'opening.tjs': source, 'startup.tjs': (binary
    ? 'Scripts.compileStorage("opening.tjs",System.dataPath+"opening.cjs",false,true,false);Scripts.execStorage(System.dataPath+"opening.cjs");'
    : 'Scripts.execStorage("opening.tjs");') + start }
}

export function vorbisChainFiles(binary: boolean, menu = false) {
  return game(binary, program, cues, menu ? 'chainMenu();' : '')
}

// Both starts park the device at the same audible sample. Only the first
// start redirects future Decode calls. The bookmark stores one integer,
// so reopening must play the bridge that the live queue skipped.
export function vorbisBookmarkFiles(binary: boolean) {
  return game(binary, program + String.raw`
function chainBook(){
 var slot=System.dataPath+"music.ksd",again=Storages.isExistentStorage(slot);
 var cue=again?Scripts.evalStorage(slot)[0]:47520;
 chainMusic.open("music.xp3>opening.ogg");chainMusic.flags[0]=3;
 chainMusic.samplePosition=cue;chainMusic.paused=true;chainMusic.play();
 if(!again){chainMusic.samplePosition=95520;cue=chainSave();}
 global.chainWindow=new Window();chainWindow.caption="Continue music";chainWindow.setInnerSize(240,64);
 var root=new Layer(chainWindow,null);chainWindow.add(root);root.setSize(240,64);root.holdAlpha=false;
 root.fillRect(0,0,240,64,again?0xff335577:0xff205030);
 root.drawText(10,12,"Play from "+cue,0xffffff);
 root.onClick=function(){global.chainMusic.paused=false;global.Debug.message("chain-listening");};
 chainWindow.visible=true;
 Debug.message("chain-book:"+int(again)+":"+cue+":"+chainMusic.samplePosition+":"+chainMusic.history.count);
}
`, cues + "Label {Position=80000;Name='bridge';}\n", 'chainBook();')
}
