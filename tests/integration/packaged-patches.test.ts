import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { importSources } from '../../src/backends/files/import-resources.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import type { GameProject } from '../../src/engine/storage/project.ts'
import { gameIdentity, projectIdentity } from '../../src/player/game-identity.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { headless } from '../helpers/headless.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const step = async () => {}
const file = (path: string, bytes: Uint8Array) => ({ path, source: new BlobSource(new Blob([Uint8Array.from(bytes).buffer])) })
const program = String.raw`
System.exitOnNoWindowStartup=false;
Storages.addAutoPath(System.exePath+"patch.xp3>");
Storages.addAutoPath(System.exePath+"patch2.xp3>");
var caption=Scripts.evalStorage("caption.tjs");
var route=Scripts.evalStorage("route.tjs");
var score=System.readRegValue("HKEY_CURRENT_USER\\Software\\KrkrPatch\\Score");
function saveRoute(){[route,caption,string(score)].save(System.dataPath+"selected.txt","utf-8");}
function loadRoute(){return [].load(System.dataPath+"selected.txt").join("|");}
`
for (const binary of [false, true]) for (const loose of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: a ${loose ? 'directory' : 'ZIP'} game reads its split translation and explicit registry after reordered reimport`, async () => {
    const startup = binary
      ? 'Scripts.compileStorage("main.tjs",System.dataPath+"main.cjs",false,true,false);Scripts.execStorage(System.dataPath+"main.cjs");'
      : 'Scripts.execStorage("main.tjs");'
    const game = xp3Fixture({ 'startup.tjs': startup, 'main.tjs': program }, { compressed: true }).bytes,
      old = xp3Fixture({ 'caption.tjs': '"old"', 'route.tjs': '"old"' }).bytes,
      gameFiles = loose ? [file('Game/data.xp3', game), file('Game/patch.xp3', old)] :
        [file('Story.zip', distributionZip([member('Game/data.xp3', game), member('Game/patch.xp3', old)]))],
      one = xp3Fixture({ 'caption.tjs': '"chapter"', 'route.tjs': '"lower"' }, { compressed: true }).bytes,
      two = xp3Fixture({ 'route.tjs': '"chosen"' }, { compressed: true }).bytes,
      reg = Buffer.from('\ufeffWindows Registry Editor Version 5.00\r\n\r\n' +
        '[HKEY_CURRENT_USER\\Software\\KrkrPatch]\r\n"Score"=dword:00000007\r\n', 'utf16le'),
      update = distributionZip([member('startup.tjs', 'throw "wrong project";'), member('data.xp3', 'not a game'),
        member('Preferences/route.reg', reg), member('private.tjs', '19'),
        member('Translation/patch.xp3', one), member('Translation/patch2.xp3.002', two.subarray(9)),
        member('Translation/patch2.xp3.001', two.subarray(0, 9))]),
      files = [...gameFiles, file('Update.zip.002', update.subarray(35)), file('Update.zip.001', update.subarray(0, 35))],
      registryFile = 'Update.zip>Preferences/route.reg', saveStore = new MemorySaveStore()
    let frozen: GameProject | undefined, identity: string | undefined
    for (const replay of [false, true]) {
      const sources = replay ? [...files].reverse() : files, outer = createSessionArchiveReader(),
        archives = createSessionArchiveReader(outer)
      try {
        const mount = await prepareProject(await importSources(sources, step, { lazyArchives: true }), frozen
          ? { mode: 'root', ...frozen, registryFile }
          : { mode: 'auto', externalPatches: ['update.ZIP'], registryFile }, outer, step)
        assert(mount.project)
        assert.equal(mount.project.directory, 'Game/data.xp3>')
        assert.deepEqual(mount.project.externalPatches, ['Update.zip>Translation/patch.xp3', 'Update.zip>Translation/patch2.xp3'])
        const id = await projectIdentity(await gameIdentity(sources), mount.project)
        if (replay) { assert.deepEqual(mount.project, frozen); assert.equal(id, identity) }
        frozen = mount.project; identity = id
        const { session } = await headless({}, { project: frozen, archives, registryFile, saveStore,
          discImports: mount.discImports ? { resources: mount.discImports, archives: outer } : undefined })
        try {
          session.mount(mount.resources)
          await session.start()
          assert.equal(await session.evaluate('[route,caption,score].join("|")'), 'chosen|chapter|7')
          assert.equal(await session.evaluate('Storages.getPlacedPath("route.tjs")'), 'game://./Game/patch2.xp3>route.tjs')
          assert.equal(await session.evaluate('int(Storages.isExistentStorage("private.tjs"))'), '0')
          assert.equal(await session.evaluate('int(Storages.isExistentStorage("game://./Update.zip"))'), '0')
          await session.evaluate('System.doCompact(clAll)')
          assert.equal(await session.evaluate('Scripts.evalStorage("route.tjs")'), 'chosen')
          if (!replay) await session.evaluate('saveRoute()')
          assert.equal(await session.evaluate('loadRoute()'), 'chosen|chapter|7')
          const paths = session.exportSaves().map(entry => entry.path).sort()
          assert.deepEqual(paths, [...(binary ? ['Game/savedata/main.cjs'] : []), 'Game/savedata/selected.txt'])
        } finally { await session.stop() }
      } finally { archives.dispose(); outer.dispose() }
    }
  })
