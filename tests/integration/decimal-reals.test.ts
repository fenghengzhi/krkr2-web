import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decimalBoundaryBits, decimalPaths, decimalPoolExpected, decimalSource, decimalStockBits, savedRealBits } from '../helpers/decimal-reals.ts'
import { decimalScaleCases, decimalScaleSource } from '../helpers/decimal-scale.ts'
import { headless } from '../helpers/headless.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: game decimal literals and converted strings retain their binary64 values across save and load`, async () => {
  const { session } = await headless({ 'decimals.tjs': decimalSource,
    'startup.tjs': (binary ? 'Scripts.compileStorage("decimals.tjs",System.dataPath+"decimals.cjs",false,true,false);Scripts.execStorage(System.dataPath+"decimals.cjs");'
      : 'Scripts.execStorage("decimals.tjs");') + 'decimalObserve(System.dataPath);decimalBoundaryObserve(System.dataPath);' })
  try {
    await session.start()
    assert.equal(await session.evaluate('decimalPoolControl()'), decimalPoolExpected)
    const saves = new Map(session.exportSaves().map((entry) => [entry.path, entry.bytes]))
    if (binary) assert.equal(Buffer.from(saves.get('savedata/decimals.cjs')!).toString('ascii', 0, 4), 'TJS2')
    for (const [prefix, expected] of [['', decimalStockBits], ['boundary-', decimalBoundaryBits]] as const) {
      for (const name of decimalPaths) {
        const bytes = saves.get('savedata/' + prefix + name + '.tjs')!
        assert(bytes)
        assert.deepEqual(savedRealBits(new TextDecoder('utf-16le').decode(bytes)), expected, prefix + name)
      }
    }
  } finally { await session.stop() }
})

test('equivalent decimal spellings retain the upper value through point shifts, suffixes, large exponents and signs', async () => {
  const digits = '17976931348623159'
  const tokens = [
    '1.7976931348623159E + 0308px',
    '0.' + '0'.repeat(91) + digits + 'e400',
    digits + '0'.repeat(352) + '.0e-60',
    digits + '.0E' + '0'.repeat(40) + '292',
  ]
  const inputs = [...tokens, ...tokens.map(token => '-' + token), '1e' + '9'.repeat(64), '-1e-' + '9'.repeat(64)]
  const { session } = await headless({ 'startup.tjs': `
    System.exitOnNoWindowStartup=false;
    var values=[],numbers=${JSON.stringify(inputs)};
    for(var i=0;i<numbers.count;i++)values.add(real(numbers[i]));
    values.saveStruct(System.dataPath+"shifted.tjs");
  ` })
  try {
    await session.start()
    const bytes = session.exportSaves().find(file => file.path === 'savedata/shifted.tjs')?.bytes
    assert(bytes?.length)
    assert.deepEqual(savedRealBits(new TextDecoder('utf-16le').decode(bytes)), [
      ...tokens.map(() => '7fefffffffffffff'), ...tokens.map(() => 'ffefffffffffffff'),
      '7ff0000000000000', '8000000000000000',
    ])
  } finally { await session.stop() }
})

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: decimal scales match 396 archived Windows values through all three saves`, async () => {
  // Run 50138995335, decimal/inputs.json and decimal/scale-native.json.
  const expected = readFileSync(new URL('../fixtures/native-reference/decimal-232r2.tsv', import.meta.url), 'utf8')
    .trimEnd().split(/\r?\n/).map(line => line.split('\t'))
  assert.equal(expected.length, 396)
  assert.equal(createHash('sha256').update(Buffer.from('\ufeff' + decimalScaleSource, 'utf16le')).digest('hex'),
    'e4ca13abf009442ad18c499b92b684c5414119bc13639fade45a414159a10d50')
  assert.deepEqual(expected.map(([token]) => token), decimalScaleCases.map(row => row.token))
  const { session } = await headless({
    'scale.tjs': decimalSource + decimalScaleSource,
    'startup.tjs': (binary
      ? 'Scripts.compileStorage("scale.tjs",System.dataPath+"scale.cjs",false,true,false);Scripts.execStorage(System.dataPath+"scale.cjs");'
      : 'Scripts.execStorage("scale.tjs");') + 'decimalScaleObserve(System.dataPath);',
  })
  try {
    await session.start()
    const saves = new Map(session.exportSaves().map(entry => [entry.path, entry.bytes]))
    const differences = decimalPaths.flatMap(name => {
      const bytes = saves.get('savedata/scale-' + name + '.tjs')
      assert(bytes?.length, name)
      const actual = savedRealBits(new TextDecoder('utf-16le').decode(bytes))
      assert.equal(actual.length, expected.length, name)
      return expected.flatMap(([token, stock], i) => stock === actual[i] ? [] : [{ name, token, stock, actual: actual[i] }])
    })
    assert.deepEqual(differences, [])
  } finally { await session.stop() }
})
