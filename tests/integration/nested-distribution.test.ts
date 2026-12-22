import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { importSources } from '../../src/backends/files/import-resources.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import type { GameProject } from '../../src/engine/storage/project.ts'
import { gameIdentity, projectIdentity } from '../../src/player/game-identity.ts'
import { kanaDistribution, kanaEdition, kanaLauncher, storyDistribution, storyEdition, trialEdition } from '../helpers/edition-story.ts'
import { headless } from '../helpers/headless.ts'
import { launchExpected, sceneExpected } from '../helpers/launcher-story.ts'

const step = async () => {}

for (const kind of ['pair', 'anthology', 'kana']) for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  (kind === 'kana' ? ' with decomposed Japanese names' : kind === 'anthology' ? ' in four ZIPs' : ' in two ZIPs') +
  ' keeps both editions of the same ZIP game separate across cold starts and restores the correct KAG branch',
{ timeout: 60000 }, async () => {
  const kana = kind === 'kana'
  const { bytes: data, prefix, name: archiveName } = kana ? kanaDistribution(binary) : storyDistribution(binary, true, kind === 'anthology')
  const sources = [{ path: archiveName,
    source: { size: data.length, read: async (start: number, length: number) => data.subarray(start, start + length) } }]
  const base = await gameIdentity(sources), stores = new Map<string, MemorySaveStore>()
  const games = new Map<string, { project: GameProject; id: string; bookmark: Uint8Array }>()
  for (const name of ['full', 'trial', 'full', 'trial']) {
    const saved = games.get(name), full = name === 'full'
    const distribution = prefix + '>' + (kana ? kanaEdition(!full) : full ? storyEdition : trialEdition)
    const selector = kana ? distribution.normalize('NFC') + '>' + kanaLauncher : distribution.toUpperCase()
    const reader = createSessionArchiveReader(), archives = createSessionArchiveReader(reader)
    try {
      const files = await importSources(sources, step, { lazyArchives: true })
      const prepared = await prepareProject(files, saved ? { mode: 'root', ...saved.project } :
        { mode: 'auto', executable: selector }, reader, step)
      const project = prepared.project
      assert(project)
      assert.deepEqual(project, { directory: 'Release/data.xp3>', executableDirectory: 'Release/', distribution,
        ...(kana && { executable: 'game://./' + kanaLauncher.normalize('NFD') }) })
      if (!kana) assert.deepEqual(prepared.directories, ['Release/savedata/Extras'])
      const id = await projectIdentity(base, project)
      if (saved) assert.equal(saved.id, id)
      else assert.equal(stores.has(id), false)
      const saveStore = stores.get(id) ?? new MemorySaveStore()
      stores.set(id, saveStore)
      const { session } = await headless({}, { project, archives, saveStore }, prepared.resources)
      try {
        session.mount(prepared.resources, prepared.directories)
        await session.start()
        assert.equal(await session.evaluate('launchState()'), launchExpected)
        const edition = () => session.evaluate('Scripts.evalStorage(System.exePath+"edition.tjs")')
        assert.equal(await edition(), name)
        assert.equal(await session.evaluate('Storages.isExistentStorage("game://./wrapper-only.tjs")'), '0')
        assert.equal(await session.evaluate('Storages.isExistentStorage("game://./collection-only.tjs")'), '0')
        const bookmark = () => session.exportSaves().find(file => file.path === 'Release/savedata/route.kdt')?.bytes
        const branch = sceneExpected(full ? 'east' : 'west')
        if (!saved) {
          assert.equal(bookmark(), undefined)
          assert.equal(await session.evaluate(full ? 'routeAction(0)' : 'routeAction(2)'), branch)
          assert.equal(await session.evaluate('routeAction(1)'), branch)
          const bytes = bookmark()?.slice()
          assert(bytes?.length)
          games.set(name, { project, id, bookmark: bytes })
          assert.equal(await session.evaluate(full ? 'routeAction(2)' : 'routeAction(0)'), sceneExpected(full ? 'west' : 'east'))
        } else {
          assert.deepEqual(bookmark(), saved.bookmark)
          assert.equal(await session.evaluate('routeName'), 'menu')
          await session.evaluate('System.doCompact(clAll)')
          assert.equal(await session.evaluate('routeAction(3)'), branch)
          assert.equal(await edition(), name)
          assert.deepEqual(bookmark(), saved.bookmark)
        }
        assert(session.exportSaves().every(file => !file.path.includes('>')))
      } finally { await session.stop() }
      assert.equal(session.snapshot().handles, 0)
    } finally { archives.dispose(); reader.dispose() }
  }
  assert.equal(stores.size, 2)
  assert.notDeepEqual(games.get('full')!.bookmark, games.get('trial')!.bookmark)
})
