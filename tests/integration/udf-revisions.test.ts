import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { headless } from '../helpers/headless.ts'
import { discLaunchExpected, discSceneExpected, recordedLabel, revisedStory } from '../helpers/udf-revisions.ts'
import { sessionResources } from '../helpers/session-sources.ts'
import { sessionLabel, sessionStory } from '../helpers/udf-sessions.ts'

for (const binary of [false, true]) for (const kind of ['WORM', 'CCD', 'DAOX'] as const) test((binary ? 'bytecode' : 'source') +
  ' boots the latest recorded XP3, changes branch, then restores a KAG bookmark on the same ' + kind + ' disc',
{ timeout: 60000 }, async () => {
  const disc = kind === 'WORM' ? revisedStory(binary) : undefined,
    update = kind === 'WORM' ? undefined : sessionStory(binary, kind, kind === 'DAOX'),
    images: Resource[] = disc ? [{ name: 'Story.iso', source: disc.source, size: disc.source.size,
      read: async () => { throw new Error('Whole disc read') } }] : sessionResources(update!.files),
    saveStore = new MemorySaveStore(), cue = update?.path ?? 'Story.iso',
    cddaDiscs = [{ drive: 'G', cue }], project = {
      directory: 'file://./g/release/data.xp3>', executableDirectory: 'file://./g/release/',
      bootDisc: update?.tracks[0]!.name ?? cue, ...(kind === 'DAOX' && { distribution: 'Sessions.zip' }),
    }
  let firstSave: Uint8Array | undefined
  for (const reopen of [false, true]) {
    const reader = createSessionArchiveReader(), archives = createSessionArchiveReader(reader)
    try {
      const prepared = await prepareProject(images, reopen ? { mode: 'root', ...project } : { mode: 'auto', ...(update && { executable: cue }) },
        reader, async () => {}, 'startup.tjs', cddaDiscs)
      assert.deepEqual(prepared.project, project)
      assert(prepared.configFiles)
      assert(prepared.configFiles.some(file => file.name === project.executableDirectory + 'msgmap.tjs'))
      const { session } = await headless({}, { project: prepared.project, cddaDiscs, saveStore, archives }, prepared.configFiles)
      try {
        session.mount(prepared.resources)
        await session.start()
        assert.equal(await session.evaluate('Storages.searchCD("' + (update ? sessionLabel : recordedLabel) + '")'), 'G')
        if (update) assert.equal(await session.evaluate('Storages.searchCD("ORIGINAL")'), '')
        assert.equal(await session.evaluate('launchState()'), discLaunchExpected)
        const bookmark = () => session.exportSaves().find(file => file.path === 'savedata/route.kdt')?.bytes
        if (!reopen) {
          assert.equal(bookmark(), undefined)
          assert.equal(await session.evaluate('routeAction(0)'), discSceneExpected('east'))
          assert.equal(await session.evaluate('routeAction(1)'), discSceneExpected('east'))
          firstSave = bookmark()?.slice(); assert(firstSave?.length)
          assert.equal(await session.evaluate('routeAction(2)'), discSceneExpected('west'))
        } else {
          assert.equal(await session.evaluate('routeName'), 'menu')
          assert.deepEqual(bookmark(), firstSave)
          assert.equal(await session.evaluate('routeAction(3)'), discSceneExpected('east'))
        }
        assert.deepEqual(bookmark(), firstSave)
        const compiled = session.exportSaves().find(file => file.path === 'savedata/play.cjs')
        if (binary) {
          assert(compiled)
          assert.equal(Buffer.from(compiled.bytes.subarray(0, 4)).toString('ascii'), 'TJS2')
        } else assert.equal(compiled, undefined)
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    } finally { archives.dispose(); reader.dispose() }
  }
  if (disc) for (const block of disc.updates.values()) {
    const oldData = disc.sector(150 + (block - 32) / 2)
    assert(!disc.reads.some(([at, n]) => at <= oldData && at + n > oldData))
  }
})
