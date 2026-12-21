import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { AudioClock, settleAudioPages, wave } from '../helpers/audio.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { soundOpenFiles } from '../helpers/sound-open.ts'
import { soundReceiverExpected, soundReceiverSource } from '../helpers/sound-receivers.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected sound VM')
const createRuntime = await loadHeadlessRuntime(variant)

const source = soundReceiverSource + String.raw`
System.exitOnNoWindowStartup=false;
var deckA,deckB,deckLog=[],deckSwitch=false,deckPrevious,deckDuring,deckFilter,deckSaved,deckFlags;
class DeckAction {
 function action(event){
  var deck=event.target;
  if(event.type=="onLabel")global.deckLog.add(deck.track+"-"+event.name);
  if(event.type!="onStatusChanged")return;
  global.deckLog.add(deck.track+"-"+event.status);
  if(global.deckSwitch && event.status=="stop"){
   global.deckSwitch=false;
   deck.open("night.wav");
   deck.play();
  }else if(event.status=="unload")global.deckDuring=deck.labels;
 }
}
class Deck extends WaveSoundBuffer {
 var track,__soundId=1,__soundOwner=null,__soundLabels=3,__soundFlags=4,__filters=5,__soundKind="midi";
 function Deck(name){super.WaveSoundBuffer(new DeckAction());track=name;}
 function __soundRun(args*){throw new Exception("shadowed sound command");}
 function __host(args*){throw new Exception("shadowed host");}
 function stop(){throw new Exception("stop override");}
}
function deckStart(){
 deckA=new Deck("A");deckB=new Deck("B");
 deckA.open("day.wav");(deckA.open incontextof deckB)("day.wav");
 deckA.volume=50000;deckB.volume=100000;
 deckFlags=deckB.flags;deckFlags[1]=7;deckPrevious=deckB.labels;
 (deckA.play incontextof deckB)();
 var samples=[71,72,73,74,75],rows=[deckA.status,deckB.status,deckA.volume,deckB.volume,
  deckA.flags[1],deckB.flags[1],deckB.getVisBuffer(samples,2,2),samples[0]];
 deckB.useVisBuffer=true;
 rows.add(deckB.getVisBuffer(1,2,2));rows.add(deckB.getVisBuffer(samples,2,3));
 rows.add((deckA.getVisBuffer incontextof deckB)(samples,2,2,1));rows.add(samples.join(","));
 rows.add(deckB.getVisBuffer(samples,1,1));rows.add(samples[0]);
 deckB.paused=true;rows.add(deckB.getVisBuffer(samples,2,2));deckB.paused=false;
 rows.add(deckB.samplePosition);rows.add(deckLog.join(","));
 return rows.join("|");
}
function deckReplace(){
 deckSwitch=true;
 (WaveSoundBuffer.stop incontextof deckB)();
 return [deckLog.join(","),int(isvalid deckPrevious),int(isvalid deckDuring),int(deckFlags===deckB.flags),
   deckB.flags[1],deckB.labels.midnight.samplePosition,deckB.samplePosition,deckB.status].join("|");
}
function deckRelease(){
 WaveSoundBuffer.freeDirectSound();
 return [deckA.status,deckB.status,int(deckB.useVisBuffer),deckB.getVisBuffer([],4,2),deckLog.join(",")].join("|");
}
function deckConnect(){
 deckFilter=new WaveSoundBuffer.PhaseVocoder();deckFilter.window=512;
 deckSaved=deckA.filters;deckSaved.add(deckFilter);deckA.open("day.wav");
 deckB.filters.add(deckFilter);
 var refused=false;
 try{deckB.open("night.wav");}catch(e){refused=true;}
 var result=[int(refused),deckA.status,deckB.status,int(deckA.filters===deckSaved)];
 deckSaved.clear();deckA.open("day.wav");deckB.open("night.wav");
 deckFilter.pitch=1.25;result.add(deckB.status);result.add(int(deckFilter.pitch*100));
 invalidate deckA;invalidate deckB;
 result.add(int(isvalid deckSaved));result.add(int(isvalid deckFlags));result.add(int(isvalid deckDuring));
 invalidate deckFilter;
 return result.join("|");
}
`

for (const binary of [false, true]) test(`${variant} ${binary ? 'bytecode' : 'source'} sound receivers keep their own music, actions, visualization, labels and filters across a reentrant chapter change`, { timeout: 60000 }, async () => {
  const clock = new AudioClock(), output = [[], []] as [number[], number[]]
  const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
    (l, r) => { output[0].push(...l); output[1].push(...r) }, 1000)
  const { session } = await headless({
    ...soundOpenFiles(),
    'startup.tjs': binary
      ? 'Scripts.compileStorage("deck.tjs","savedata/deck.cjs",false,true,false);Scripts.execStorage("savedata/deck.cjs");'
      : 'Scripts.execStorage("deck.tjs");',
    'deck.tjs': source,
    'day.wav': wave([.25, -.125, .5, -.25, -.75, .5, ...Array(3994).fill(.25)], 1000, 2),
    'day.wav.sli': "#2.00\nLabel {Position=10;Name='dawn';}",
    'night.wav': wave(Array(2000).fill(.125), 1000),
    'night.wav.sli': "#2.00\nLabel {Position=10;Name='midnight';}",
  }, { createRuntime, audio, now: () => clock.now, schedule: clock.schedule })
  const failures: unknown[] = []
  try {
    await session.start()
    if (binary) assert.equal(new TextDecoder().decode(session.exportSaves()
      .find(entry => entry.path === 'savedata/deck.cjs')!.bytes.subarray(0, 4)), 'TJS2')
    const before = session.inspectOwnership()
    for (const [id, expected] of Object.entries(soundReceiverExpected))
      assert.equal(await session.evaluate(`soundReceiverObserve("${id}")`), expected, id)
    assert.equal(session.inspectOwnership().soundSources, before.soundSources)
    assert.equal(await session.evaluate('deckStart()'),
      'stop|play|50000|100000|0|7|0|71|0|0|2|16384,-8192,-24576,16384,75|1|2048|0|0|A-stop,B-stop,B-play')
    assert.equal(session.inspectOwnership().soundSources, before.soundSources + 2)
    await settleAudioPages(audio)
    clock.advance(20); await session.idle()
    assert.deepEqual(output[0].slice(0, 3), [.25, .5, -.75])
    assert.deepEqual(output[1].slice(0, 3), [-.125, -.25, .5])
    const log = 'A-stop,B-stop,B-play,B-dawn,B-stop,B-unload,B-stop,B-play'
    assert.equal(await session.evaluate('deckReplace()'), log + '|0|0|1|0|10|0|play')
    await settleAudioPages(audio)
    clock.advance(20); await session.idle()
    for (const plane of output) assert.deepEqual(plane.slice(20), Array(20).fill(.125))
    assert.equal(await session.evaluate('deckRelease()'), 'stop|stop|0|0|' + log + ',B-midnight,B-stop')
    assert.equal(await session.evaluate('deckConnect()'), '1|stop|unload|1|stop|125|1|0|0')
    await session.idle()
    assert.equal(audio.inspect().voices, 0)
    assert.equal(audio.mixer.inspectStreams().reservedBytes, 0)
    for (const key of ['soundSources', 'weakOwners', 'dependents'] as const)
      assert.equal(session.inspectOwnership()[key], before[key])
  } catch (error) { failures.push(error) }
  try {
    await session.stop()
    assert.equal(clock.tasks.size, 0)
    assert(Object.values(session.inspectOwnership()).every(count => count === 0))
  } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Sound receiver or shutdown failed', { cause: failures[0] })
})
