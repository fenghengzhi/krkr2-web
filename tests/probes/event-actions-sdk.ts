import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { timedEventSource, timedEventExpected } from '../helpers/event-actions.ts'
import { eventReleaseNext, eventReleaseSource, eventReleaseOrder } from '../helpers/event-release.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.RUNNER_OS, 'Windows')
const root = resolve('out/verification/native-eri/event-actions'), game = resolve(root, 'game')
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const save = (name: string, data: unknown) => writeFileSync(resolve(root, name), JSON.stringify(data, null, 2) + '\n')
const nextLine = Buffer.from('\ufeff' + eventReleaseNext, 'utf16le')
const startup = Buffer.from('\ufeff' + timedEventSource + eventReleaseSource + String.raw`
var timedRows=[],timedSamples=[],watchChoice,choiceBegan;
function timedRecord(row){timedRows.add(row);timedRows.save("native-events.txt");}
System.exceptionHandler=function(e){timedRecord("fatal|"+e.message);System.exit();return true;};
function observeChoice(){
 var elapsed=System.getTickCount()-choiceBegan;
 timedSamples.add(elapsed+"|"+timedEventResult());timedSamples.save("native-samples.txt");
 if(elapsed<400 && timedSamples.count<200)return;
 watchChoice.enabled=false;
 timedRecord(timedEventResult());timedEventClose();
 [retiredTimer,releaseRows.join(",")].save("native-release.txt");
 timedRecord("done");System.exit();
}
timedRecord("start");
var retiredTimer=releaseInAction();
timedEventStart();choiceBegan=System.getTickCount();
watchChoice=new Timer(global,"observeChoice");watchChoice.interval=40;watchChoice.capacity=1;watchChoice.enabled=true;
`, 'utf16le')
const inputs = { commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
  startupSha256: sha(startup), helperSha256: sha(readFileSync('tests/helpers/event-actions.ts')),
  releaseSha256: sha(readFileSync('tests/helpers/event-release.ts')), nextLineSha256: sha(nextLine) }
const entry = resolve(game, 'startup.tjs')
if (process.argv[2] === 'prepare') {
  mkdirSync(game, { recursive: true })
  assert(!existsSync(resolve(game, 'native-events.txt')) && !existsSync(resolve(game, 'native-samples.txt')))
  writeFileSync(entry, startup)
  assert(!existsSync(resolve(game, 'native-release.txt')))
  writeFileSync(resolve(game, 'next-line.tjs'), nextLine)
  save('inputs.json', inputs)
} else {
  assert.equal(process.argv[2], 'compare')
  const read = (path: string) => existsSync(path) ? readFileSync(path) : Buffer.alloc(0)
  const journal = (name: string) => {
    const raw = read(resolve(game, name))
    const text = raw.toString(raw[0] === 255 && raw[1] === 254 ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').trimEnd()
    return { sha256: sha(raw), lines: text ? text.split(/\r?\n/) : [] }
  }
  const json = (name: string) => JSON.parse(read(resolve(root, name)).toString('utf8').replace(/^\ufeff/, '') || 'null')
  const sdk = json('sdk-process.json'), events = journal('native-events.txt'), samples = journal('native-samples.txt')
  const errors: string[] = [], release = journal('native-release.txt')
  try {
    assert.deepEqual(json('inputs.json'), inputs)
    assert(read(entry).equals(startup))
    assert(read(resolve(game, 'next-line.tjs')).equals(nextLine))
    assert.equal(sdk.commit, inputs.commit)
    assert.equal(sdk.run, inputs.run)
    assert.equal(sdk.attempt, inputs.attempt)
    assert.equal(sdk.state, 'observed')
    assert.equal(sdk.exitCode, 0)
    assert.equal(sdk.timedOut, false)
    assert.equal(sdk.engineSha256, JSON.parse(readFileSync('tests/fixtures/native-reference/sdk.json', 'utf8')).engineSha256)
    assert.deepEqual(events.lines, ['start', timedEventExpected, 'done'])
    assert(samples.lines.length > 0 && samples.lines.length <= 200)
    let last = 0
    for (const row of samples.lines) {
      const [ms, dormant, fired, waiting, enabled, routes, cancelled, confirmed] = row.split('|')
      assert(Number.isSafeInteger(Number(ms)) && Number(ms) >= last)
      last = Number(ms)
      assert.deepEqual([dormant, waiting, cancelled], ['0', '1', '0'])
      assert([fired, enabled, routes, confirmed].every(value => value === '0' || value === '1'))
    }
    assert(last >= 400)
    assert.equal(samples.lines.at(-1), last + '|' + timedEventExpected)
  } catch (error) { errors.push(String(error)) }
  const timingComplete = !errors.length
  try { assert.deepEqual(release.lines, ['0', eventReleaseOrder]) }
  catch (error) { errors.push(String(error)) }
  save('comparison.json', { inputs, sdk, events, samples, release, expectedRelease: eventReleaseOrder, timingComplete,
    expected: timedEventExpected, complete: !errors.length, errors,
    scope: 'Original Windows message loop. Compare delivered actions after at least 400 ms. Record elapsed ticks without assuming an exact system clock phase.' })
  assert.deepEqual(errors, [])
}
