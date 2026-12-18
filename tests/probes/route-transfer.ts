import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { MemorySaveStore, type SaveFile } from '../../src/engine/ports/saves.ts'
import { createHeadlessRuntime, loadHeadlessRuntime, headless } from '../helpers/headless.ts'
import { flagExpected, flagSource, routeFlagFiles } from '../helpers/kag-route-flags.ts'
import { integerScript, integerStartup } from '../helpers/integer-saves.ts'
import { shiftCases, shiftScript } from '../helpers/integer-shifts.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const kernels = { asyncify: createHeadlessRuntime, jspi: await loadHeadlessRuntime('jspi') }
const slots = [['east', 37, false], ['west', 38, true]] as const
const fingerprint = (files: SaveFile[]) => files.map(({ path, bytes }) =>
  [path, bytes.length, createHash('sha256').update(bytes).digest('hex')]).sort()

for (const writer of ['asyncify', 'jspi'] as const) {
  const reader: keyof typeof kernels = writer === 'asyncify' ? 'jspi' : 'asyncify'
  for (const kind of ['branches', 'shifts'] as const) test(`${writer} to ${reader}: reload ${kind} and run the writer's bytecode without game source`,
    { timeout: 90000 }, async t => {
      const saveStore = new MemorySaveStore()
      const source = kind === 'branches' ? flagSource : integerScript + shiftScript
      const expected = shiftCases.map(row => row.value.toString())
      const checkNumbers = (actual: string) => {
        const tokens = actual.split(',')
        assert.equal(tokens.length, expected.length)
        tokens.forEach((value, index) => assert.equal(value, expected[index], shiftCases[index]!.id))
      }
      let original: SaveFile[] = []
      for (const variant of [writer, reader] as const) {
        const writing = variant === writer
        // The second VM has the .ks files and its bootstrap only. It must
        // load the exported instructions without recompiling the TJS game.
        const files: Record<string, string> = writing
          ? { ...routeFlagFiles, 'route.tjs': source, 'startup.tjs': integerStartup(true) }
          : { ...routeFlagFiles, 'startup.tjs': 'System.exitOnNoWindowStartup=false;Scripts.execStorage(System.dataPath+"route.cjs");' }
        const { session } = await headless(files, { createRuntime: kernels[variant], saveStore })
        const failures: unknown[] = []
        try {
          await session.start()
          assert.equal(session.snapshot().backend, variant)
          if (kind === 'branches') {
            if (writing) for (const [name, code, binary] of slots)
              assert.equal(await session.evaluate(`flagSave(System.dataPath+"${name}.kdt",${code},${binary})`), flagExpected(code).split('|')[1])
            for (const [name, code] of [...slots].reverse())
              assert.equal(await session.evaluate(`flagLoad(System.dataPath+"${name}.kdt")`), flagExpected(code))
          } else {
            if (writing) assert.equal(await session.evaluate('routeWrite(System.dataPath+"words",shiftResults(),true)'), String(expected.length))
            checkNumbers(await session.evaluate('routeCheck(shiftResults())'))
            for (const suffix of ['.tjs', '-restored.tjs', '.bin'])
              checkNumbers(await session.evaluate(`routeCheck(Scripts.evalStorage(System.dataPath+"words${suffix}"))`))
          }
          const saved = session.exportSaves()
          const compiled = saved.find(file => file.path === 'savedata/route.cjs')
          assert(compiled)
          assert.equal(Buffer.from(compiled.bytes).toString('ascii', 0, 4), 'TJS2')
          if (writing) original = saved.map(file => ({ path: file.path, bytes: file.bytes.slice() }))
          else assert.deepEqual(fingerprint(saved), fingerprint(original))
          t.diagnostic(JSON.stringify({ variant, kind, writing, files: fingerprint(saved) }))
        } catch (error) { failures.push(error) }
        try {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
          assert.deepEqual(fingerprint(await saveStore.load()), fingerprint(original))
        } catch (error) { failures.push(error) }
        if (failures.length === 1) throw failures[0]
        if (failures.length) throw new AggregateError(failures, 'Route transfer or cleanup failed', { cause: failures[0] })
      }
    })
}
