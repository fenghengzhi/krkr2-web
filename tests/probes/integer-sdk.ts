import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { directiveCases, directiveScript, integerCases, integerEdges, integerSaveValues, integerScript, integerStartup } from '../helpers/integer-saves.ts'
import { shiftCases, shiftScript } from '../helpers/integer-shifts.ts'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
const root = resolve('out/verification/native-eri/integer'), game = resolve(root, 'game')
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const decode = (bytes: Uint8Array) => new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8').decode(bytes)
const script = (source: string) => Buffer.from('\ufeff' + source, 'utf16le')
const save = (file: string, data: unknown) => writeFileSync(resolve(root, file), JSON.stringify(data, null, 2) + '\n')
const load = (file: string) => JSON.parse(decode(readFileSync(resolve(root, file))))
const read = (file: string) => readFileSync(resolve(game, file))
const groups = [
  { name: 'values', call: 'routeNumbers()', rows: integerCases },
  { name: 'switches', call: 'routeChoices()', rows: directiveCases },
  { name: 'edges', call: 'routeLimits(-9223372036854775808)', rows: integerEdges },
  { name: 'shifts', call: 'shiftResults()', rows: shiftCases },
]
const start = script(`
System.exitOnNoWindowStartup=false;
var events=[];
function record(value){events.add(value);events.save("native-events.txt");}
record("begin");
try{
 Scripts.execStorage("route.tjs");
 ${groups.map(({ name, call }) => `try{
   ${name === 'switches' ? 'Scripts.execStorage("conditions.tjs");' : ''}
   ${name === 'shifts' ? 'Scripts.execStorage("shift-forms.tjs");' : ''}
   record("${name}|"+routeWrite("${name}",${call},false));
 }catch(e){record("${name}-error|"+e.message);}`).join('\n')}
 record("done");
}catch(e){record("error|"+e.message);}
System.exit();
`)
const main = script(integerScript), switches = script(directiveScript), shifts = script(shiftScript)
const manifest = { commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, route: sha(main), startup: sha(start), switches: sha(switches),
  shifts: sha(shifts),
  cases: groups.map(({ name, rows }) => ({ name, items: rows.map(({ id, expression, value }) => ({ id, expression, value: String(value) })) })) }

type Result = { name: string; sha256?: string; values?: string[]; matched: boolean; differences?: unknown[]; error?: string }
function compare(name: string, bytes: Uint8Array, rows: typeof integerCases, expected: string[]): Result {
  const values = integerSaveValues(decode(bytes)), differences = rows.flatMap(({ id, expression }, i) =>
    values[i] === expected[i] ? [] : [{ id, expression, expected: expected[i], actual: values[i] }])
  return { name, sha256: sha(bytes), values, differences,
    matched: values.length === rows.length && expected.length === rows.length && differences.length === 0 }
}
const outputs = groups.flatMap(group => ['', '-restored'].map(suffix => ({ ...group, file: group.name + suffix + '.tjs' })))

if (process.argv[2] === 'prepare') {
  assert.equal(process.env.RUNNER_OS, 'Windows')
  mkdirSync(game, { recursive: true })
  writeFileSync(resolve(game, 'route.tjs'), main)
  writeFileSync(resolve(game, 'conditions.tjs'), switches)
  writeFileSync(resolve(game, 'shift-forms.tjs'), shifts)
  writeFileSync(resolve(game, 'startup.tjs'), start)
  save('inputs.json', manifest)
} else {
  assert.deepEqual(load('inputs.json'), manifest)
  assert.equal(sha(read('route.tjs')), manifest.route)
  assert.equal(sha(read('conditions.tjs')), manifest.switches)
  assert.equal(sha(read('shift-forms.tjs')), manifest.shifts)
  assert.equal(sha(read('startup.tjs')), manifest.startup)
  if (process.argv[2] === 'native') {
    const processState = load('sdk-process.json')
    let events: string[] = []
    try { events = decode(read('native-events.txt')).trimEnd().split(/\r?\n/) } catch { /* preserve missing events */ }
    const results = outputs.map(({ file, rows }) => {
      try { return compare(file, read(file), rows, rows.map(row => String(row.value))) }
      catch (error) { return { name: file, matched: false, error: String(error) } }
    })
    const observed = processState.state === 'observed' && processState.exitCode === 0 && processState.commit === manifest.commit &&
      processState.run === manifest.run &&
      events.join('\n') === ['begin', ...groups.map(g => g.name + '|' + g.rows.length), 'done'].join('\n')
    const complete = observed && results.every(result => result.matched)
    save('native.json', { commit: manifest.commit, run: manifest.run, processState, events, observed, complete, results })
    assert(complete, 'Missing or differing 2.32 integer observations')
  } else if (process.argv[2] === 'web') {
    const { headless } = await import('../helpers/headless.ts')
    const native = load('native.json')
    assert.equal(native.commit, manifest.commit)
    assert.equal(native.run, manifest.run)
    assert.equal(JSON.parse(readFileSync('out/ci/build-info.json', 'utf8')).commit, native.commit)
    const stock = new Map<string, string[]>(), inputs: Record<string, Uint8Array> = {}
    for (const { file, name, rows } of outputs) {
      const row: Result | undefined = native.results.find((r: Result) => r.name === file)
      if (!row?.values || row.values.length !== rows.length) continue
      const bytes = read(file)
      assert.equal(sha(bytes), row.sha256)
      assert.deepEqual(integerSaveValues(decode(bytes)), row.values)
      stock.set(file, row.values)
      if (file === name + '.tjs') inputs['stock-' + file] = bytes
    }
    const results: (Result & { bytecode: boolean })[] = []
    const publish = (complete = false) => save('web.json', { commit: manifest.commit, run: manifest.run, complete, results })
    publish()
    for (const bytecode of [false, true]) {
      const { session } = await headless({ ...inputs, 'route.tjs': main, 'conditions.tjs': switches,
        'shift-forms.tjs': shifts, 'startup.tjs': integerStartup(bytecode) })
      try {
        await session.start()
        for (const { name, call, rows } of groups) {
          try {
            if (name === 'switches') await session.evaluate(`Scripts.exec(${JSON.stringify(integerStartup(bytecode, 'conditions'))})`)
            if (name === 'shifts') await session.evaluate(`Scripts.exec(${JSON.stringify(integerStartup(bytecode, 'shift-forms'))})`)
            assert.equal(await session.evaluate(`routeWrite(System.dataPath+"${name}",${call},false)`), String(rows.length))
            if (inputs['stock-' + name + '.tjs'])
              await session.evaluate(`(function(){var a=Scripts.evalStorage("stock-${name}.tjs");routeCheck(a);
                a.saveStruct(System.dataPath+"${name}-import.tjs");return 1;})()`)
          } catch (error) { results.push({ bytecode, name, matched: false, error: String(error) }) }
          const saves = new Map(session.exportSaves().map(item => [item.path, item.bytes]))
          for (const suffix of ['', '-restored', '-import']) {
            const file = name + suffix + '.tjs'
            try {
              const expected = stock.get(file.replace('-import', '-restored')), bytes = saves.get('savedata/' + file)
              assert(expected && bytes, 'Missing native or Web result for ' + file)
              results.push({ bytecode, ...compare(file, bytes, rows, expected) })
            } catch (error) { results.push({ bytecode, name: file, matched: false, error: String(error) }) }
          }
          publish()
        }
      } catch (error) { results.push({ bytecode, name: 'session', matched: false, error: String(error) }) }
      finally {
        try { await session.stop(); assert.equal(session.snapshot().handles, 0) }
        catch (error) { results.push({ bytecode, name: 'cleanup', matched: false, error: String(error) }) }
        publish()
      }
    }
    const complete = native.observed === true && results.length === 2 * groups.length * 3 && results.every(result => result.matched)
    publish(complete)
    assert(complete, 'Missing or differing integer saves from the original and Web engines')
  } else throw new Error('Expected prepare, native or web')
}
