import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { argumentObservations } from './argument-observations.ts'
import { rebuiltMenuCases, rebuiltMenuSource, returnedCases, returnedObjectSource } from '../helpers/returned-objects.ts'
import { menuReceiverCases, menuReceiverSource } from '../helpers/menu-receivers.ts'
import { windowRegistrationCases, windowRegistrationSource } from '../helpers/window-lifetime-script.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const root = resolve('out/verification/native-eri/returned-objects'), game = resolve(root, 'game'),
  commit = process.env.GITHUB_SHA, run = process.env.GITHUB_RUN_ID,
  source = (s: string) => Buffer.from('\ufeff' + s, 'utf16le'),
  decode = (bytes: Uint8Array) => new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8').decode(bytes),
  sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
  save = (file: string, data: unknown) => writeFileSync(resolve(root, file), JSON.stringify(data, null, 2) + '\n'),
  read = (file: string) => readFileSync(resolve(game, file)),
  journal = 'native-events.txt'
assert(commit && run)
const controls = source(returnedObjectSource + rebuiltMenuSource + windowRegistrationSource + menuReceiverSource)
// In Tests 459 two ordinary menu operations failed near the end of the
// journal. Observe both before the constructor cases too. Keep the original
// sequence and require both occurrences on Windows and in each Web mode.
const earlyMenus = ['menu-ownerless', 'menu-route'].map(id => {
  const control = menuReceiverCases.find(row => row.id === id)
  assert(control, id)
  return { ...control, id: id + '-before-constructors' }
})
const cases = [...returnedCases, ...rebuiltMenuCases, ...windowRegistrationCases, ...earlyMenus, ...menuReceiverCases]
const startup = source([
  'System.exitOnNoWindowStartup=false;',
  'var rows=[];function record(s){rows.add(s);rows.save("native-events.txt");}',
  'System.exceptionHandler=function(e){record("fatal|"+e.message.escape());System.exit();return true;};',
  'record("start");try{Scripts.execStorage("objects.tjs");',
  ...cases.map(({ id, expression }) => `record("begin|${id}");
    try{record("${id}|"+${expression});}catch(e){record("${id}|error:"+e.message.escape());}`),
  'record("done");}catch(error){record("fatal|"+error.message.escape());}System.exit();',
].join('\n'))
if (process.argv[2] === 'prepare') {
  assert.equal(process.env.RUNNER_OS, 'Windows')
  mkdirSync(game, { recursive: true })
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  writeFileSync(resolve(game, 'objects.tjs'), controls)
  save('inputs.json', { commit, run, startup: sha(startup), controls: sha(controls) })
} else {
  const mode = process.argv[2]
  assert(mode === 'native' || mode === 'web')
  assert.deepEqual(read('objects.tjs'), controls)
  assert.deepEqual(read('startup.tjs'), startup)
  const sdk = JSON.parse(decode(readFileSync(resolve(root, 'sdk-process.json')))),
    raw = existsSync(resolve(game, journal)) ? read(journal) : Buffer.alloc(0),
    lines = decode(raw).trimEnd().split(/\r?\n/),
    native = cases.map(({ id, expected }, i) => {
      const line = lines[2 + 2 * i]
      const observed = lines[1 + 2 * i] === 'begin|' + id && line?.startsWith(id + '|') ? line.slice(id.length + 1) : undefined
      return { id, expected, observed, arguments: argumentObservations(id, expected, observed), matched: observed === expected }
    })
  const recorded = sdk.state === 'observed' && sdk.exitCode === 0 && sdk.commit === commit && sdk.run === run &&
    lines.length === 2 + 2 * native.length && lines[0] === 'start' && lines.at(-1) === 'done' &&
    native.every(row => row.observed && !row.observed.startsWith('error:'))
  const complete = recorded && native.every(row => row.matched)
  if (mode === 'native') {
    save('comparison.json', { commit, run, sdk, recorded, complete, journalSha256: sha(raw), controlsSha256: sha(controls),
      last: lines.at(-1), results: native })
    assert(complete, 'Missing or differing original object observations')
  } else {
    const info = JSON.parse(readFileSync('out/ci/build-info.json', 'utf8'))
    assert.equal(info.commit, commit)
    const { headless } = await import('../helpers/headless.ts')
    const results: unknown[] = [], failures: string[] = []
    for (const binary of [false, true]) {
      const { session } = await headless({ 'objects.tjs': read('objects.tjs'), 'startup.tjs': binary
        ? 'Scripts.compileStorage("objects.tjs","savedata/objects.cjs",false,true,false);Scripts.execStorage("savedata/objects.cjs");'
        : 'Scripts.execStorage("objects.tjs");' })
      try {
        await session.start()
        for (const [i, { expression, id, expected }] of cases.entries()) {
          const original = native[i]!.observed
          try {
            const observed = await session.evaluate(expression)
            const matched = observed === expected && original === observed
            results.push({ binary, id, expected, original, observed, matched,
              arguments: argumentObservations(id, expected, observed) })
            if (!matched) failures.push(`${binary}/${id}: expected ${expected}, original ${original}, observed ${observed}`)
          } catch (error) {
            results.push({ binary, id, expected, original, matched: false, error: String(error) })
            failures.push(String(error))
          }
        }
      } catch (error) { failures.push(String(error)) }
      finally {
        try {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(n => n === 0))
        } catch (error) { failures.push(String(error)) }
      }
    }
    const matched = complete && !failures.length && results.length === cases.length * 2
    save('web-comparison.json', { commit, run, complete: matched, journalSha256: sha(raw), controlsSha256: sha(controls), results, failures })
    assert(matched, 'Returned object lifetime differed from the original, or evidence is incomplete')
  }
}
