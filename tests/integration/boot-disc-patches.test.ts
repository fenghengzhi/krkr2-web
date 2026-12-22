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
import { cloneCdDiscInput } from '../helpers/clone-cd-game.ts'
import { discBootInput } from '../helpers/disc-boot.ts'
import { headless } from '../helpers/headless.ts'
import { neroGameInput } from '../helpers/nero-game.ts'
import { singleTrackRelease } from '../helpers/single-track.ts'
import { udfGameDisc } from '../helpers/udf-game-discs.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const step = async () => {}
const input = (path: string, bytes: Uint8Array) => ({ path, source: new BlobSource(new Blob([Uint8Array.from(bytes).buffer])) })

for (const [name, pressing] of [
  ['UDF 2.01', () => udfGameDisc(true)], ['CloneCD', cloneCdDiscInput], ['Nero', () => neroGameInput(false)],
  ['Mode 1 BIN', () => singleTrackRelease(false)], ['packaged Mode 2 IMG', () => singleTrackRelease(true)],
] as const) test(name + ' reads a selected update beside the launcher while retaining its original volume and routes', async t => {
  const reader = createSessionArchiveReader()
  t.after(() => reader.dispose())
  const game = pressing().files.map(file => input(file.name, file.buffer)),
    patch = input('PATCH2.XP3', xp3Fixture({ 'bonus.tjs': '"updated"' }).bytes),
    files = await importSources([...game, patch], step, { lazyArchives: true }),
    mount = await prepareProject(files, { mode: 'auto', externalPatches: ['patch2.xp3'] }, reader, step)
  assert.equal(mount.project?.executableDirectory, 'file://./d/discgame/')
  const { session } = await headless({}, { project: mount.project, bootPatches: mount.bootPatches })
  try {
    session.mount(mount.resources)
    assert.equal(await session.evaluate(`[Storages.searchCD("KRKR_STORY"),Scripts.evalStorage("D:/Routes/開幕.tjs"),
      Scripts.evalStorage(System.exePath+"patch2.xp3>bonus.tjs"),int(Storages.isExistentStorage(System.exePath+"patch.xp3>first.ks"))].join("|")`),
      'D|42|updated|1')
  } finally { await session.stop() }
})

for (const format of ['ISO', 'ZIP CUE', 'nested ZIP CUE', 'anthology CUE']) test(format +
  ' applies chosen XP3 files to the boot drive only and restores them with its save after rebinding', async () => {
  const wrapped = format !== 'ISO', anthology = format === 'anthology CUE', nested = anthology || format === 'nested ZIP CUE',
    { files } = discBootInput(wrapped), image = files.find(file => file.name.endsWith('.iso'))!,
    medium = wrapped ? 'Media/boot.cue' : image.name,
    distribution = anthology ? 'Archive.zip>Media.zipx>Box.zip>Discs/Pressing.zip'
      : nested ? 'Box.zip>Discs/Pressing.zip' : wrapped ? 'Pressing.zip' : undefined,
    cue = distribution ? distribution + '>' + medium : medium,
    pressing = () => distributionZip(files.map(file => member('Media/' + file.name, file.buffer))),
    box = () => distributionZip([member('Discs/Pressing.zip', pressing()), member('private.tjs', '42')]),
    game = anthology ? input('Archive.zip', distributionZip([member('Media.zipx', distributionZip([member('Box.zip', box())]))]))
      : nested ? input('Box.zip', box())
      : wrapped ? input('Pressing.zip', pressing()) : input(image.name, image.buffer),
    first = xp3Fixture({ 'lower.tjs': '"first"', 'route.tjs': '"lower"' }).bytes,
    next = xp3Fixture({ 'route.tjs': '"chosen"' }, { compressed: true }).bytes,
    update = distributionZip([member('中文/PATCH2.XP3.002', next.subarray(11)), member('中文/PATCH2.XP3.001', next.subarray(0, 11)),
      member('other/patch2.xp3', first), member('private.tjs', '41'), member('startup.tjs', 'throw "wrong game";')]),
    updatePath = anthology ? 'Update.zip>Languages.zip>ZH.zipx' : 'Update.zip',
    updateBytes = anthology ? distributionZip([member('Languages.zip', distributionZip([member('ZH.zipx', update)]))]) : update,
    inputs = [game, input('Translation/patch.xp3', first), input('Update.zip', updateBytes)],
    selected = ['Translation/patch.xp3', updatePath + '>中文/PATCH2.XP3'], saveStore = new MemorySaveStore()
  let frozen: GameProject | undefined, id: string | undefined
  for (const replay of [false, true]) {
    const drive = replay ? 'J' : 'G', cddaDiscs = [{ drive, cue }, { drive: 'H', cue }],
      sources = replay ? [...inputs].reverse() : inputs, outer = createSessionArchiveReader(), archives = createSessionArchiveReader(outer)
    try {
      const resources = await importSources(sources, step, { lazyArchives: true })
      const mount = await prepareProject(resources, frozen ? { mode: 'root', ...frozen } :
        { mode: 'auto', executable: cue, externalPatches: [updatePath.toLowerCase() + '>中文/patch2.xp3', 'translation/Patch.xp3'] },
        outer, step, 'startup.tjs', cddaDiscs)
      const project = mount.project
      assert(project)
      assert.equal(project.distribution, distribution)
      assert.equal(project.bootDisc, medium)
      assert.deepEqual(project.externalPatches, selected)
      assert.deepEqual(mount.bootPatches?.map(file => file.name).sort(), selected)
      assert(!mount.resources.some(file => file.name === selected[0] || file.name === 'Update.zip' || file.name.startsWith('file:')))
      const base = await gameIdentity(sources), current = await projectIdentity(base, project)
      if (replay) assert.equal(current, id)
      assert.notEqual(current, await projectIdentity(base, { ...project, externalPatches: undefined }))
      assert.notEqual(current, await projectIdentity(base, { ...project, externalPatches: [selected[0]!] }))
      frozen = project; id = current
      const { session } = await headless({}, { project, archives, bootPatches: mount.bootPatches, cddaDiscs, saveStore })
      try {
        session.mount(mount.resources)
        const root = 'file://./' + drive.toLowerCase() + '/discgame/'
        assert.equal(await session.evaluate('System.exePath'), root)
        // The console evaluates one expression (implicit return). Register
        // each path separately and check that a cached lookup is displaced.
        const read = () => session.evaluate('[Scripts.evalStorage("lower.tjs"),Scripts.evalStorage("route.tjs"),Storages.getPlacedPath("route.tjs")].join("|")')
        const lower = 'first|lower|' + root + 'patch.xp3>route.tjs', patched = 'first|chosen|' + root + 'patch2.xp3>route.tjs'
        await session.evaluate('Storages.addAutoPath(System.exePath+"patch.xp3>")')
        assert.equal(await read(), lower)
        const addUpdate = () => session.evaluate('Storages.addAutoPath(System.exePath+"patch2.xp3>")')
        await addUpdate()
        assert.equal(await read(), patched)
        await session.evaluate('Storages.removeAutoPath(System.exePath+"patch2.xp3>")')
        assert.equal(await read(), lower)
        await addUpdate()
        assert.equal(await read(), patched)
        assert.equal(await session.evaluate('int(Storages.isExistentStorage("game://./Translation/patch.xp3"))'), '0')
        assert.equal(await session.evaluate('int(Storages.isExistentStorage("game://./Update.zip"))'), '0')
        assert.equal(await session.evaluate('int(Storages.isExistentStorage("H:/DiscGame/PATCH.xp3>first.ks"))'), '1')
        assert.equal(await session.evaluate('int(Storages.isExistentStorage("H:/DiscGame/patch2.xp3"))'), '0')
        assert.equal(await session.evaluate('(function(){try{["x"].save(System.exePath+"patch.xp3");}catch(e){return 1;}return 0;})()'), '1')
        if (!replay) await session.evaluate('[Scripts.evalStorage("route.tjs")].save(System.dataPath+"route.txt","utf-8")')
        await session.evaluate('System.doCompact(clAll)')
        assert.equal(await read(), patched)
        // Same label, filename and even bytes. The selected replacement
        // and the other drive must both expose the unmodified pressing.
        await session.changeDisc({ kind: 'insert', drive, cue: image.name }, async () => [
          { name: image.name, size: image.buffer.length, read: async () => image.buffer },
        ])
        assert.equal(await session.evaluate('int(Storages.isExistentStorage(System.exePath+"patch.xp3>first.ks"))'), '1')
        assert.equal(await session.evaluate('int(Storages.isExistentStorage("route.tjs"))'), '0')
        await session.changeDisc({ kind: 'eject', drive })
        assert.equal(await session.evaluate('int(Storages.isExistentStorage(System.exePath+"patch.xp3"))'), '0')
        await session.changeDisc({ kind: 'reset', drive })
        assert.equal(await read(), patched)
        assert.equal(await session.evaluate('[].load(System.dataPath+"route.txt")[0]'), 'chosen')
        assert.deepEqual(session.exportSaves().map(entry => entry.path), ['savedata/route.txt'])
      } finally { await session.stop() }
      await assert.rejects(prepareProject(resources.filter(file => file.name !== 'Update.zip'),
        { mode: 'root', ...project }, outer, step, 'startup.tjs', cddaDiscs), /未找到已导入的外置补丁/)
    } finally { archives.dispose(); outer.dispose() }
  }
})
