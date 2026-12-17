import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless } from '../helpers/headless.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { flagExpected, flagSource, routeFlagFiles } from '../helpers/kag-route-flags.ts'

for (const bytecode of [false, true]) test((bytecode ? 'bytecode' : 'source') +
  ': KAG branches with neighboring 64-bit flags survive returning across files and reopening both types of bookmark', async () => {
  const saveStore = new MemorySaveStore()
  const files = { ...routeFlagFiles, 'startup.tjs': integerStartup(bytecode), 'route.tjs': flagSource }
  const slots = [['east', 37, false], ['west', 38, true]] as const
  const original = new Map<string, Uint8Array>()
  for (const reopening of [false, true]) {
    const { session } = await headless(files, { saveStore })
    try {
      await session.start()
      if (!reopening) for (const [name, code, binary] of slots)
        assert.equal(await session.evaluate(`flagSave(System.dataPath+"${name}.kdt",${code},${binary})`),
          flagExpected(code).split('|')[1])
      const saves = new Map(session.exportSaves().map(row => [row.path, row.bytes]))
      if (bytecode) assert.equal(Buffer.from(saves.get('savedata/route.cjs')!).toString('ascii', 0, 4), 'TJS2')
      for (const [name, code, binary] of [...slots].reverse()) {
        const bytes = saves.get('savedata/' + name + '.kdt')
        assert(bytes?.length, name)
        if (binary) assert.equal(Buffer.from(bytes).toString('ascii', 0, 8), 'KBAD100\0')
        else assert(new TextDecoder('utf-16le').decode(bytes).includes(flagExpected(code).split('|')[1]))
        if (reopening) assert.deepEqual(bytes, original.get(name))
        else original.set(name, bytes.slice())
        assert.equal(await session.evaluate(`flagLoad(System.dataPath+"${name}.kdt")`), flagExpected(code))
      }
    } finally { await session.stop() }
    assert.equal(session.snapshot().handles, 0)
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
  }
})
