import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decimalBoundaryBits, decimalBoundaryTokens, decimalCases, decimalPaths, decimalPoolExpected, decimalSource,
  decimalStockBits, doubleBits, savedRealBits } from '../helpers/decimal-reals.ts'
import { decimalFrontierCases, decimalFrontierSource, decimalRoundingCases, decimalRoundingSource,
  decimalScaleCases, decimalScaleSource } from '../helpers/decimal-scale.ts'

assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.GITHUB_ACTIONS, 'true')
const root = resolve('out/verification/native-eri/decimal'), game = resolve(root, 'game')
const sourceBytes = (text: string) => Buffer.from('\ufeff' + text, 'utf16le')
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const save = (name: string, value: unknown) => writeFileSync(resolve(root, name), JSON.stringify(value, null, 2) + '\n')
const decode = (bytes: Uint8Array) => new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : 'utf-8').decode(bytes)
const script = sourceBytes(decimalSource)
const sweeps = [
  { name: 'scale', observe: 'decimalScaleObserve', cases: decimalScaleCases, source: decimalScaleSource },
  { name: 'frontier', observe: 'decimalFrontierObserve', cases: decimalFrontierCases, source: decimalFrontierSource },
  { name: 'rounding', observe: 'decimalRoundingObserve', cases: decimalRoundingCases, source: decimalRoundingSource },
]
const startup = sourceBytes(`
System.exitOnNoWindowStartup=false;
var rows=[];function record(value){rows.add(value);rows.save("native-events.txt");}
record("start");
try{
 Scripts.execStorage("numbers.tjs");
 var n=decimalObserve("");
 record("cases|"+n);record("pool|"+decimalPoolControl());
 record("boundary|"+decimalBoundaryObserve(""));record("done");
}catch(e){record("error|"+e.message);}
${sweeps.map(({ name, observe }) => `try{
 Scripts.execStorage("${name}.tjs");
 [${observe}("")].save("${name}-count.txt");
}catch(e){[e.message].save("${name}-error.txt");}`).join('\n')}
System.exit();
`)
const savedPaths = [...decimalPaths, ...decimalPaths.map((name) => 'boundary-' + name)]

if (process.argv[2] === 'prepare') {
  assert.equal(process.env.RUNNER_OS, 'Windows')
  mkdirSync(game, { recursive: true })
  writeFileSync(resolve(game, 'numbers.tjs'), script)
  for (const sweep of sweeps) writeFileSync(resolve(game, sweep.name + '.tjs'), sourceBytes(sweep.source))
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  save('inputs.json', { commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID,
    sourceSha256: hash(script), startupSha256: hash(startup),
    scaleSha256: hash(sourceBytes(decimalScaleSource)), scaleCases: decimalScaleCases,
    frontierSha256: hash(sourceBytes(decimalFrontierSource)), frontierCases: decimalFrontierCases,
    roundingSha256: hash(sourceBytes(decimalRoundingSource)), roundingCases: decimalRoundingCases,
    cases: decimalCases.map((r, i) => ({ id: r.id, token: r.token, string: 'text' in r ? r.text : r.token,
      bits: decimalStockBits[i], nearestBinary64: doubleBits(r.value) })), boundaryTokens: decimalBoundaryTokens })
} else {
  const read = (name: string) => readFileSync(resolve(game, name))
  const manifest = JSON.parse(readFileSync(resolve(root, 'inputs.json'), 'utf8'))
  assert.equal(manifest.commit, process.env.GITHUB_SHA)
  assert.equal(manifest.run, process.env.GITHUB_RUN_ID)
  assert.equal(manifest.sourceSha256, hash(read('numbers.tjs'))); assert.equal(manifest.sourceSha256, hash(script))
  assert.equal(manifest.startupSha256, hash(read('startup.tjs'))); assert.equal(manifest.startupSha256, hash(startup))
  for (const { name, cases, source } of sweeps) {
    assert.equal(manifest[name + 'Sha256'], hash(read(name + '.tjs')))
    assert.equal(manifest[name + 'Sha256'], hash(sourceBytes(source)))
    assert.deepEqual(manifest[name + 'Cases'], cases)
  }
  if (process.argv[2] === 'native') {
    const processState = JSON.parse(decode(readFileSync(resolve(root, 'sdk-process.json'))))
    const lines = existsSync(resolve(game, 'native-events.txt')) ? decode(read('native-events.txt')).trimEnd().split(/\r?\n/) : []
    const results = savedPaths.map((name) => {
      try {
        const bytes = read(name + '.tjs'), bits = savedRealBits(decode(bytes))
        const expected = name.startsWith('boundary-') ? decimalBoundaryBits : decimalStockBits
        return { name, sha256: hash(bytes), bits, matched: bits.length === expected.length && bits.every((v, i) => v === expected[i]) }
      } catch (error) { return { name, matched: false, error: String(error) } }
    })
    const complete = processState.state === 'observed' && processState.commit === manifest.commit &&
      processState.run === manifest.run && processState.exitCode === 0 &&
      lines.join('\n') === ['start', 'cases|' + decimalCases.length, 'pool|' + decimalPoolExpected,
        'boundary|' + decimalBoundaryTokens.length, 'done'].join('\n') && results.every((r) => r.matched)
    save('native.json', { commit: manifest.commit, complete, results, lines, process: processState })
    let sweepsComplete = true
    for (const { name, cases } of sweeps) {
      // Nearest binary64 is recorded only to locate disagreements with the
      // platform C conversion. The SDK's saved values determine Web parity.
      const results = decimalPaths.map(path => {
        const filename = name + '-' + path
        try {
          const bytes = read(filename + '.tjs'), bits = savedRealBits(decode(bytes))
          const differentFromNearest = cases.flatMap(({ group, token }, i) => {
            const nearest = doubleBits(Number(token))
            return bits[i] === nearest ? [] : [{ index: i, group, token, nearest, native: bits[i] }]
          })
          return { name: filename, sha256: hash(bytes), bits, reported: bits.length === cases.length, differentFromNearest }
        } catch (error) { return { name: filename, reported: false, error: String(error) } }
      })
      const reported = complete && results.every(row => row.reported) && existsSync(resolve(game, name + '-count.txt')) &&
        decode(read(name + '-count.txt')).trim() === String(cases.length)
      save(name + '-native.json', { commit: manifest.commit, complete: reported, results })
      sweepsComplete &&= reported
    }
    assert(complete, 'Incomplete original decimal or structured save observations')
    assert(sweepsComplete, 'Incomplete original decimal sweep observations')
  } else if (process.argv[2] === 'web') {
    assert.equal(JSON.parse(readFileSync('out/ci/build-info.json', 'utf8')).commit, manifest.commit)
    const { headless } = await import('../helpers/headless.ts')
    const native = JSON.parse(readFileSync(resolve(root, 'native.json'), 'utf8'))
    assert.equal(native.commit, manifest.commit)
    const reference = new Map<string, string[]>()
    for (const name of savedPaths) {
      const bytes = read(name + '.tjs'), bits = savedRealBits(decode(bytes))
      const record = native.results.find((r: {name: string}) => r.name === name)
      assert.equal(hash(bytes), record?.sha256); assert.deepEqual(bits, record.bits)
      reference.set(name, bits)
    }
    const results: { binary: boolean; name: string; bits?: string[]; observed?: string; matched?: boolean; error?: string;
      differences?: { token: string; stockBits: string; webBits?: string }[] }[] = []
    const outputs = [...savedPaths, 'from-sdk', 'boundary-from-sdk']
    for (const binary of [false, true]) {
      const { session } = await headless({
        'numbers.tjs': decimalSource, 'stock-save.tjs': read('literal.tjs'), 'stock-boundary.tjs': read('boundary-literal.tjs'),
        'startup.tjs': (binary ? 'Scripts.compileStorage("numbers.tjs",System.dataPath+"numbers.cjs",false,true,false);Scripts.execStorage(System.dataPath+"numbers.cjs");'
          : 'Scripts.execStorage("numbers.tjs");') +
          'decimalObserve(System.dataPath);decimalBoundaryObserve(System.dataPath);' +
          'Scripts.evalStorage("stock-save.tjs").saveStruct(System.dataPath+"from-sdk.tjs");' +
          'Scripts.evalStorage("stock-boundary.tjs").saveStruct(System.dataPath+"boundary-from-sdk.tjs");',
      })
      try {
        await session.start()
        const saves = new Map(session.exportSaves().map((file) => [file.path, file.bytes]))
        for (const name of outputs) {
          const bits = savedRealBits(decode(saves.get('savedata/' + name + '.tjs')!))
          const original = reference.get(name.replace('from-sdk', 'restored'))!
          const tokens = name.startsWith('boundary-') ? decimalBoundaryTokens : decimalCases.map((r) => r.token)
          const differences = original.flatMap((stockBits, i) => stockBits === bits[i] ? []
            : [{ token: tokens[i]!, stockBits, webBits: bits[i] }])
          results.push({ binary, name, bits, differences, matched: bits.length === original.length && !differences.length })
        }
        const observed = await session.evaluate('decimalPoolControl()')
        results.push({ binary, name: 'constant-pool', observed, matched: observed === decimalPoolExpected })
      } catch (error) { results.push({ binary, name: 'session', error: String(error) }) }
      finally { await session.stop() }
    }
    const complete = !!native.complete && results.length === 2 * (outputs.length + 1) && results.every((r) => r.matched)
    save('web.json', { commit: manifest.commit, complete, results })
    // Keep the historical 18 groups and the original 396 inputs separate.
    let sweepsComplete = true
    for (const sweep of sweeps) {
      const prefix = sweep.name + '-', paths = decimalPaths.map(name => prefix + name)
      const observations: { binary?: boolean; name: string; bits?: string[]; differences?: unknown[]; error?: string; matched: boolean }[] = []
      try {
        const stock = JSON.parse(readFileSync(resolve(root, prefix + 'native.json'), 'utf8'))
        assert.equal(stock.commit, manifest.commit)
        assert.equal(stock.complete, true)
        for (const name of paths) {
          const bytes = read(name + '.tjs'), bits = savedRealBits(decode(bytes))
          const record = stock.results.find((r: { name: string }) => r.name === name)
          assert.equal(hash(bytes), record?.sha256)
          assert.equal(bits.length, sweep.cases.length)
          assert.deepEqual(bits, record.bits)
          reference.set(name, bits)
        }
        for (const binary of [false, true]) {
          const { session } = await headless({
            'sweep.tjs': decimalSource + sweep.source, 'stock.tjs': read(prefix + 'literal.tjs'),
            'startup.tjs': (binary
              ? 'Scripts.compileStorage("sweep.tjs",System.dataPath+"sweep.cjs",false,true,false);Scripts.execStorage(System.dataPath+"sweep.cjs");'
              : 'Scripts.execStorage("sweep.tjs");') +
              sweep.observe + '(System.dataPath);Scripts.evalStorage("stock.tjs").saveStruct(System.dataPath+"' + prefix + 'from-sdk.tjs");',
          })
          try {
            await session.start()
            const saves = new Map(session.exportSaves().map(file => [file.path, file.bytes]))
            for (const name of [...paths, prefix + 'from-sdk']) {
              const bits = savedRealBits(decode(saves.get('savedata/' + name + '.tjs')!))
              const original = reference.get(name.replace('from-sdk', 'restored'))!
              const differences = original.flatMap((stockBits, i) => stockBits === bits[i] ? []
                : [{ index: i, ...sweep.cases[i]!, stockBits, webBits: bits[i] }])
              observations.push({ binary, name, bits, differences, matched: bits.length === original.length && !differences.length })
            }
          } catch (error) { observations.push({ binary, name: 'session', error: String(error), matched: false }) }
          finally { await session.stop() }
        }
      } catch (error) { observations.push({ name: sweep.name, error: String(error), matched: false }) }
      const matched = observations.length === 2 * (paths.length + 1) && observations.every(row => row.matched)
      save(prefix + 'web.json', { commit: manifest.commit, complete: matched, results: observations })
      console.log('Decimal comparison', { historicalMatches: results.filter(row => row.matched).length,
        sweep: sweep.name, cases: sweep.cases.length, differences: observations.map(row => [row.binary, row.name, row.differences?.length]) })
      sweepsComplete &&= matched
    }
    assert(complete, 'Original and Web decimal observations differ')
    assert(sweepsComplete, 'Original and Web decimal sweep observations differ')
  } else throw new Error('Expected prepare, native or web')
}
