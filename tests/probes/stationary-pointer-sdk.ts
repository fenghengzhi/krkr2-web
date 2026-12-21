import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stationaryEvents, stationarySource } from '../helpers/stationary-pointer.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.RUNNER_OS, 'Windows')
const root = resolve('out/verification/native-eri/stationary-pointer'), game = resolve(root, 'game')
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const save = (name: string, data: unknown) =>
  writeFileSync(resolve(root, name), JSON.stringify(data, null, 2) + '\n')
const startup = Buffer.from('\ufeff' + stationarySource + String.raw`
var parkedStage=0,parkedAttempts=0,parkedSamples=[];
function parkedFinish(result){
 global.parkedRecording=false;
 global.parkedTimer.enabled=false;
 global.parkedTicks.save("native-ticks.txt");
 global.parkedRows.add(result);global.parkedRows.save("native-events.txt");
 System.exit();
}
System.exceptionHandler=function(e){global.parkedFinish("fatal|"+e.message);return true;};
function parkedStep(){
 parkedTimer.enabled=false;
 var x=parkedRoot.cursorX,y=parkedRoot.cursorY;
 parkedSamples.add([parkedStage,System.getTickCount(),x,y,parkedCurrent,int(parkedApproach)].join("|"));
 parkedSamples.save("native-samples.txt");
 if(++parkedAttempts>=90){parkedFinish("incomplete-"+parkedStage);return;}
 if(parkedStage==0){
  parkedWindow.bringToFront();parkedRoot.setCursorPos(0,0);parkedStage=1;
 }else if(parkedStage==1){
  parkedRoot.setCursorPos(40,30);parkedStage=2;
 }else if(parkedStage==2){
  // A cursor getter alone does not establish a delivered Layer movement.
  if(x==40 && y==30 && parkedCurrent=="base" && parkedApproach){
   parkedCover();parkedStage=3;
  }
 }else if(parkedStage==3 && parkedCurrent=="card"){
  parkedUncover();parkedStage=4;
 }else if(parkedStage==4 && parkedCurrent=="base"){
  parkedFinish("done");return;
 }
 parkedTimer.enabled=true;
}
var parkedTimer=new Timer(global,"parkedStep");
parkedTimer.enabled=false;parkedTimer.interval=100;parkedTimer.capacity=1;parkedTimer.enabled=true;
`, 'utf16le')

const inputs = {
  commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
  startupSha256: sha(startup), helperSha256: sha(readFileSync('tests/helpers/stationary-pointer.ts')),
}
if (process.argv[2] === 'prepare') {
  mkdirSync(game, { recursive: true })
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  save('inputs.json', inputs)
} else {
  assert.equal(process.argv[2], 'compare')
  const read = (path: string) => existsSync(path) ? readFileSync(path) : Buffer.alloc(0)
  const log = (name: string) => {
    const raw = read(resolve(game, name))
    const text = raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').trimEnd()
    return { sha256: sha(raw), lines: text ? text.split(/\r?\n/) : [] }
  }
  const json = (name: string) => JSON.parse(read(resolve(root, name)).toString('utf8').replace(/^\ufeff/, '') || 'null')
  const sdk = json('sdk-process.json'), events = log('native-events.txt'),
    samples = log('native-samples.txt'), times = log('native-ticks.txt')
  const ticks = times.lines.map(Number)
  const points = samples.lines.map(row => row.split('|'))
  const approach = points.findIndex(([stage, , x, y, current, moved]) =>
    stage === '2' && x === '40' && y === '30' && current === 'base' && moved === '1')
  const errors: string[] = []
  try {
    assert.deepEqual(json('inputs.json'), inputs)
    assert(read(resolve(game, 'startup.tjs')).equals(startup))
    assert.equal(sdk.commit, inputs.commit)
    assert.equal(sdk.run, inputs.run)
    assert.equal(sdk.attempt, inputs.attempt)
    assert.equal(sdk.engineSha256, 'b1e9b84905f29489d2a9caba0c45e125c971b19f71156b0cf3f506835c18e19d')
    assert.equal(sdk.state, 'observed')
    assert.equal(sdk.exitCode, 0)
    assert.equal(sdk.timedOut, false)
    assert(approach >= 0, 'Missing delivered move at the base choice')
    assert(points.slice(approach).every(([, , x, y]) => x === '40' && y === '30'), 'Cursor moved during the observation')
    assert(points.some(([stage, , , , name]) => stage === '3' && name === 'card'))
    assert(points.some(([stage, , , , name]) => stage === '4' && name === 'base'))
    assert.deepEqual(events.lines, [...stationaryEvents, 'done'])
    assert.equal(ticks.length, stationaryEvents.length)
    assert(ticks.every(Number.isSafeInteger))
  } catch (error) { errors.push(String(error)) }
  save('comparison.json', { inputs, sdk, approach, samples, events, times, expected: stationaryEvents,
    errors, complete: errors.length === 0,
    scope: 'The game sets its own cursor before the observation. Compare callback order and record watch timing without requiring an exact Windows timer phase.' })
  assert.deepEqual(errors, [])
}
