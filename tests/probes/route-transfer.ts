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
        const { session, logs } = await headless(files, { createRuntime: kernels[variant], saveStore })
        const failures: unknown[] = []
        let exported: SaveFile[] | undefined
        let phase = 'startup'
        const branch = async (operation: string, expected: string) => {
          phase = operation
          // Report the original TJS exception before it crosses the VM as
          // an opaque object. Every error string still fails the comparison.
          const observed = await session.evaluate(`(function(){
            try{return ${operation};}catch(e){return "exception:"+e.message;}
          })()`)
          t.diagnostic(JSON.stringify({ variant, writing, operation, expected, observed }))
          // A bad slot should not hide the other branch or the durable bytes.
          try { assert.equal(observed, expected, operation) } catch (error) { failures.push(error) }
        }
        try {
          await session.start()
          assert.equal(session.snapshot().backend, variant)
          if (kind === 'branches') {
            if (writing) for (const [name, code, binary] of slots)
              await branch(`flagSave(System.dataPath+"${name}.kdt",${code},${binary})`, flagExpected(code).split('|')[1]!)
            for (const [name, code] of [...slots].reverse())
              await branch(`flagLoad(System.dataPath+"${name}.kdt")`, flagExpected(code))
          } else {
            phase = 'shift calculations and reloaded values'
            if (writing) assert.equal(await session.evaluate('routeWrite(System.dataPath+"words",shiftResults(),true)'), String(expected.length))
            checkNumbers(await session.evaluate('routeCheck(shiftResults())'))
            for (const suffix of ['.tjs', '-restored.tjs', '.bin'])
              checkNumbers(await session.evaluate(`routeCheck(Scripts.evalStorage(System.dataPath+"words${suffix}"))`))
          }
          phase = 'export'
          exported = session.exportSaves().map(file => ({ path: file.path, bytes: file.bytes.slice() }))
          t.diagnostic(JSON.stringify({ variant, kind, writing, files: fingerprint(exported) }))
          const compiled = exported.find(file => file.path === 'savedata/route.cjs')
          assert(compiled)
          assert.equal(Buffer.from(compiled.bytes).toString('ascii', 0, 4), 'TJS2')
          if (writing) original = exported
          else assert.deepEqual(fingerprint(exported), fingerprint(original))
        } catch (error) {
          t.diagnostic(JSON.stringify({ variant, writing, kind, phase, failure: String(error), logs: logs.slice(-6) }))
          failures.push(error)
          if (writing && !exported) {
            try { exported = session.exportSaves() } catch (error) { failures.push(error) }
          }
        }
        try {
          await session.stop()
          assert.equal(session.snapshot().handles, 0)
          assert(Object.values(session.inspectOwnership()).every(count => count === 0))
          const durable = fingerprint(await saveStore.load())
          if (failures.length && writing) t.diagnostic(JSON.stringify({ variant, partialWrite: durable }))
          if (!writing) assert.deepEqual(durable, fingerprint(original))
          else if (exported) assert.deepEqual(durable, fingerprint(exported))
        } catch (error) {
          t.diagnostic(JSON.stringify({ variant, writing, kind, phase: 'cleanup', failure: String(error) }))
          failures.push(error)
        }
        if (failures.length === 1) throw failures[0]
        if (failures.length) throw new AggregateError(failures, 'Route transfer or cleanup failed', { cause: failures[0] })
      }
    })
}
