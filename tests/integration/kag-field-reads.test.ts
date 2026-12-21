import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { kagFieldExpected, kagFieldFiles, kagFieldSource } from '../helpers/kag-field-reads.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  const files = { ...kagFieldFiles, 'startup.tjs': integerStartup(binary), 'route.tjs': kagFieldSource }
  test(mode + ': KAG preserves the current attribute on denied reads and scopes control reads to one tag',
    { timeout: 60000 }, async () => {
      const { session } = await headless(files, { createRuntime })
      try {
        await session.start()
        for (const [id, expected] of Object.entries(kagFieldExpected)) {
          assert.equal(await session.evaluate(`kagFieldObserve("${id}")`), expected, id)
          assert.equal(session.inspectOwnership().kagOperations, 0, id)
          assert.equal(session.inspectOwnership().kagParsers, 0, id)
        }
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    })

  test(mode + ': a fresh VM reads both train bookings and returns to the right caller after installing live fields',
    { timeout: 60000 }, async () => {
      const saved = new Map<string, Uint8Array>(), saveStore = new MemorySaveStore()
      const first = await headless(files, { createRuntime, saveStore })
      try {
        await first.session.start()
        for (const name of ['day', 'night']) {
          const path = 'savedata/fields-' + name + '.kdt'
          await first.session.evaluate(`slotSave("${path}",${name === 'night'})`)
          const entry = first.session.exportSaves().find(file => file.path === path)
          assert(entry?.bytes.length)
          saved.set(path, entry.bytes.slice())
          const text = Buffer.from(entry.bytes).toString('utf16le')
          for (const field of ['fields-desk.ks', 'fields-depot.ks', '*gate', '*depart', name === 'night' ? 'NORTH' : 'SOUTH'])
            assert(text.includes(field), field)
          assert(!text.includes('slotDenied'))
        }
      } finally {
        await first.session.stop()
        assert(Object.values(first.session.inspectOwnership()).every(value => value === 0))
      }
      const second = await headless(files, { createRuntime, saveStore })
      try {
        await second.session.start()
        for (const name of ['night', 'day', 'night']) {
          const id = 'fields-' + name
          assert.equal(await second.session.evaluate(`slotLoad("savedata/${id}.kdt")`), kagFieldExpected[id])
          assert.equal(second.session.inspectOwnership().kagOperations, 0)
          assert.equal(second.session.inspectOwnership().kagParsers, 0)
        }
        const reopened = new Map(second.session.exportSaves().map(entry => [entry.path, entry.bytes]))
        for (const [path, bytes] of saved) assert.deepEqual(reopened.get(path), bytes)
      } finally {
        await second.session.stop()
        assert.equal(second.session.snapshot().handles, 0)
        assert(Object.values(second.session.inspectOwnership()).every(value => value === 0))
      }
    })
}
