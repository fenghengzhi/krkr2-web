import assert from 'node:assert/strict'
import test from 'node:test'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { EngineSession } from '../../src/engine/session.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { imageRecoveryCases, imageRecoverySource, recoveryGame, recoveryImages } from '../helpers/image-recovery.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected VM')
const createRuntime = await loadHeadlessRuntime(variant)

async function finish(session: EngineSession) {
  await session.stop()
  assert.equal(session.snapshot().bitmapBytes, 0)
  assert.equal(session.snapshot().imageCacheResidentBytes, 0)
  assert.equal(session.snapshot().handles, 0)
  assert(Object.values(session.inspectOwnership()).every(value => value === 0))
}

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(mode + ': mask failures retain the old Layer clip and province while bitmap work uses actual dimensions',
    { timeout: 60000 }, async t => {
      const { session } = await headless({
        ...recoveryImages(), 'recover.tjs': imageRecoverySource,
        'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
          ? 'Scripts.compileStorage("recover.tjs","savedata/recover.cjs",false,true,false);Scripts.execStorage("savedata/recover.cjs");'
          : 'Scripts.execStorage("recover.tjs");'),
      }, { createRuntime })
      try {
        await session.start()
        const seen: Record<string, string> = {}
        for (const { id } of imageRecoveryCases) {
          seen[id] = await session.evaluate(`(function(){try{return imageRecoveryObserve("${id}");}catch(e){return "error:"+e.message;}})()`)
          t.diagnostic(id + ' ' + seen[id])
        }
        assert.deepEqual(seen, Object.fromEntries(imageRecoveryCases.map(row => [row.id, row.expected])))
      } finally { await finish(session) }
    })

  test(mode + ': the mirrored island marker opens the correct KAG chapter and survives a fresh session',
    { timeout: 60000 }, async () => {
      const saveStore = new MemorySaveStore()
      let saved: Uint8Array | undefined
      for (const reopen of [false, true]) {
        const { session } = await headless(recoveryGame(binary), { createRuntime, saveStore })
        try {
          await session.start()
          if (!reopen) {
            assert.equal(await session.evaluate('mapState'), 'mask|96|128|7')
            assert.equal(await session.evaluate('arrow.getMainPixel(8,1)==0x315472 && arrow.getMainPixel(82,1)==0xefb448'), '1')
            const windowId = Number(await session.evaluate('recoveryWindow.__windowId'))
            for (const x of [68, 142]) {
              await session.input({ type: 'move', x, y: 60, button: 0, shift: 0, clicks: 0, windowId })
              await session.input({ type: 'down', x, y: 60, button: 0, shift: 8, clicks: 0, windowId })
              await session.input({ type: 'up', x, y: 60, button: 0, shift: 0, clicks: 1, windowId })
              if (x === 68) {
                assert.equal(await session.evaluate('mapState'), 'miss')
                assert(!session.exportSaves().some(file => file.path === 'savedata/island.kdt'))
              }
            }
          }
          assert.equal(await session.evaluate('mapClicks.join(",")'), reopen ? '' : 'water,7')
          assert.equal(await session.evaluate('mapState'), (reopen ? 'loaded' : 'saved') + '|EAST|96|0')
          const ticket = session.exportSaves().find(file => file.path === 'savedata/island.kdt')?.bytes
          assert(ticket?.length)
          if (reopen) assert.deepEqual(ticket, saved)
          else saved = ticket.slice()
          assert.equal(session.inspectOwnership().kagOperations, 0)
          assert.equal(session.inspectOwnership().kagParsers, 0)
        } finally { await finish(session) }
      }
    })
}
