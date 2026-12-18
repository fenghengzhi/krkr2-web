import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { openNativeSaveZip } from '../../src/player/native-saves.ts'
import { headless } from '../helpers/headless.ts'
import { launchExpected, sceneExpected } from '../helpers/launcher-story.ts'
import { nativeSdkSaveFiles } from '../helpers/native-saves.ts'
import { pkzipReference, pkzipResume } from '../helpers/pkzip-game.ts'

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  ' launches XP3 from a mixed PKZIP game, restores an SDK macro, then reopens the saved route', { timeout: 60000 }, async () => {
  const { bytes, record } = await pkzipReference(binary ? 'routes-bytecode' : 'routes-source')
  const saveStore = new MemorySaveStore(), name = 'Routes.zip', resource = {
    name, size: bytes.length,
    read: async () => { throw new Error('Unexpected full release read') },
    source: { size: bytes.length, read: async (offset: number, length: number) => bytes.subarray(offset, offset + length) },
  }
  assert.deepEqual(new Set(record.entries.map(entry => entry.method)), new Set([1, 2, 3, 4, 5, 6]))
  const target = sceneExpected(binary ? 'west' : 'east'), other = sceneExpected(binary ? 'east' : 'west')
  const sdk = 'native-bookmark.tjs'
  let saved: Uint8Array | undefined
  for (const reopen of [false, true]) {
    const reader = createSessionArchiveReader(), archives = createSessionArchiveReader(reader)
    try {
      const prepared = await prepareProject([resource], { mode: 'auto' }, reader, async () => {})
      assert.equal(prepared.project?.directory, 'Release/data.xp3>')
      assert.equal(prepared.project?.distribution, name)
      const { session } = await headless({}, { project: prepared.project, saveStore, archives }, prepared.resources)
      try {
        session.mount(prepared.resources, prepared.directories)
        await session.start()
        assert.equal(await session.evaluate('launchState()'), launchExpected)
        const slot = (path: string) => session.exportSaves('data-directory').find(row => row.path === path)?.bytes
        if (!reopen) {
          assert.equal(await session.evaluate(binary ? 'routeAction(2)' : 'routeAction(0)'), target)
          assert.equal(await session.evaluate('routeAction(1)'), target)
          saved = slot('route.kdt')?.slice()
          assert(saved?.length)
          assert.equal(await session.evaluate(binary ? 'routeAction(0)' : 'routeAction(2)'), other)
          session.pause()
          const picker = await openNativeSaveZip(new File([Uint8Array.from(bytes).buffer], name), () => {})
          const selected = picker.select('Release/Reference/')
          selected.set(selected.files.findIndex(row => row.name === sdk), true)
          await session.importSaves(await selected.read(), 'data-directory')
          session.resume()
          assert.equal(await session.evaluate('routeState()'), other)
        } else assert.equal(await session.evaluate('routeName'), 'menu')
        assert.equal(slot('chapter.ks'), undefined)
        assert.equal(slot('entry.ks'), undefined)
        assert.deepEqual(Buffer.from(slot(sdk)!), nativeSdkSaveFiles().get(sdk))
        assert.deepEqual(slot('route.kdt'), saved)
        if (binary) assert.equal(Buffer.from(slot('play.cjs')!).toString('ascii', 0, 4), 'TJS2')
        await session.evaluate('System.doCompact(clAll)')
        assert.equal(await session.evaluate(pkzipResume), 'Alice|1|Alice|live|finished|0|1')
        assert.equal(await session.evaluate('routeAction(3)'), target)
        assert.equal(await session.evaluate('launchState()'), launchExpected)
        assert.deepEqual(slot('route.kdt'), saved)
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    } finally { archives.dispose(); reader.dispose() }
  }
})
