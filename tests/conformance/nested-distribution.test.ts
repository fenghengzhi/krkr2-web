import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { copyGameProject, copyProjectSelection } from '../../src/engine/storage/project.ts'
import { parseStoragePath } from '../../src/engine/storage/public-path.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const checkpoint = async () => {}
const base = 'game-' + '3'.repeat(64)
function input(bytes: Buffer, name = 'Box.zip'): Resource {
  return { name, size: bytes.length,
    source: { size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) },
    read: async () => { throw new Error('Unexpected buffered import: ' + name) } }
}
const game = (code: string) => distributionZip([member('Story/data/startup.tjs', code)])
const read = async (file: Resource) => Buffer.from(await file.read()).toString()

test('a single game in a split compressed ZIPX outranks a setup utility and a damaged documentation ZIP', { timeout: 15000 }, async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const data = xp3Fixture({ 'startup.tjs': '42', 'scenario/entry.ks': '*start' }, { compressed: true }).bytes
  const child = distributionZip([directoryMember('Game/Slot/'), member('Game/data.xp3', data)])
  const box = distributionZip([member('Tools/setup.exe', 'utility'), member('Guide.zip', 'not a ZIP'),
    member('Full/Story.zipx.002', child.subarray(9)), member('Full/Story.zipx.001', child.subarray(0, 9)),
    member('wrapper.tjs', '99'), directoryMember('Extras/')])
  const note = input(Buffer.from('readme'), 'Notice.txt')
  for (const file of [input(box), input(box, 'Box.zipx'), input(Buffer.concat([Buffer.from('MZ inert prefix'), box]), 'setup.exe')]) {
    const expected = { directory: 'Game/data.xp3>', executableDirectory: 'Game/', distribution: file.name + '>Full/Story.zipx' }
    for (const files of [[file], [note, file]]) {
      const found = await prepareProject(files, { mode: 'auto' }, reader, checkpoint)
      assert.deepEqual(found.project, expected)
      assert.deepEqual(found.directories, ['Game/Slot'])
      assert.deepEqual(found.resources.map(item => item.name), ['Game/data.xp3'])
      assert.equal(found.resources[0]!.source?.archiveDepth, 2)
      const installed = await reader.open(found.resources[0]!, checkpoint)
      assert.equal(installed?.kind, 'xp3')
      assert.deepEqual(await Promise.all(installed!.entries.map(read)), ['42', '*start'])
      reader.compact()
      const reopened = await prepareProject([...files].reverse(), { mode: 'root', ...found.project! }, reader, checkpoint)
      assert.deepEqual(reopened.project, expected)
      assert.deepEqual(reopened.directories, found.directories)
      assert.equal(await projectIdentity(base, found.project), await projectIdentity(base, reopened.project))
    }
  }
})

test('multiple editions require an exact choice and keep separate identities across reordered or renamed archives', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const a = member('One.zip', game('1')), b = member('ONE.ZIP', game('2')), box = input(distributionZip([a, b]))
  const pick = (name: string) => copyProjectSelection({ mode: 'auto', executable: 'BOX.ZIP>' + name })
  await assert.rejects(prepareProject([box], { mode: 'auto' }, reader, checkpoint), /Box\.zip>One\.zip.*Box\.zip>ONE\.ZIP/)
  await assert.rejects(prepareProject([box], pick('one.zip'), reader, checkpoint), /同名/)
  await assert.rejects(prepareProject([box], pick('Other.zip'), reader, checkpoint), /未找到.*Other\.zip/)
  const ids = new Set<string>()
  for (const [name, code] of [['One.zip', '1'], ['ONE.ZIP', '2']]) {
    const selection = pick(name)
    assert.deepEqual(copyProjectSelection(selection), selection)
    const selected = await prepareProject([box], selection, reader, checkpoint)
    assert.deepEqual(selected.project, { directory: 'Story/data/', executableDirectory: 'Story/', distribution: 'Box.zip>' + name })
    assert.equal(await read(selected.resources[0]!), code)
    ids.add(await projectIdentity(base, selected.project))
    const saved = { mode: 'root' as const, ...selected.project! }
    const reordered = await prepareProject([input(distributionZip([b, a]))], saved, reader, checkpoint)
    assert.equal(await read(reordered.resources[0]!), code)
    const changed = input(distributionZip([name === 'One.zip' ? b : a, member('Story/data/startup.tjs', 'outside')]))
    await assert.rejects(prepareProject([changed], saved, reader, checkpoint), /未找到.*ZIP/)
  }
  assert.equal(ids.size, 2)
  const duplicate = input(distributionZip([a, a]))
  await assert.rejects(prepareProject([duplicate], pick('One.zip'), reader, checkpoint), /同名/)
  await assert.rejects(prepareProject([duplicate], { mode: 'auto' }, reader, checkpoint), /Duplicate/)
})

test('the player resolves a named XP3, explicit subdirectory and launcher inside a particular edition', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const xp3 = xp3Fixture({ 'scenario/boot.tjs': '42' }, { compressed: true }).bytes
  const child = distributionZip([member('Story/Main.xp3', xp3), member('Story/Bonus.xp3', xp3),
    member('Story/Game.exe', 'launcher'), member('Story/Tools.exe', 'utility')])
  const box = input(distributionZip([member('Versions/Full.zip', child), member('startup.tjs', 'outside')]))
  const distribution = 'Box.zip>Versions/Full.zip', directory = 'Story/Main.xp3>scenario/'
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: distribution }, reader, checkpoint, 'scenario/boot.tjs'),
    (error: unknown) => error instanceof Error && error.message.includes(distribution + '>Story/Main.xp3') &&
      error.message.includes(distribution + '>Story/Bonus.xp3'))
  const choice = copyProjectSelection({ mode: 'root', directory: 'scenario/',
    executable: 'game://./box.ZIP>Versions\\FULL.zip>Story/Main.xp3' })
  assert.deepEqual(copyProjectSelection(choice), choice)
  const selected = await prepareProject([box], choice, reader, checkpoint, 'boot.tjs')
  assert.deepEqual(selected.project, { directory, distribution, executableDirectory: 'Story/' })
  const root = copyProjectSelection({ mode: 'root', directory: distribution + '>' + directory, executable: 'Game.exe' })
  assert.deepEqual(copyProjectSelection(root), root)
  const manual = await prepareProject([box], root, reader, checkpoint, 'boot.tjs')
  assert.deepEqual(manual.project, { ...selected.project, executable: 'game://./Story/Game.exe' })
  const restored = await prepareProject([box], { mode: 'root', ...manual.project! }, reader, checkpoint, 'boot.tjs')
  assert.deepEqual(restored.project, manual.project)
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: distribution + '>Main.xp3' }, reader, checkpoint), /未能/)
  const games = input(distributionZip([member('Versions/Full.zip', distributionZip([
    member('A/startup.tjs', 'a'), member('B/startup.tjs', 'b'), member('B/Play.exe', 'player'), member('B/Other.exe', 'backup'),
  ]))]))
  await assert.rejects(prepareProject([games], { mode: 'auto' }, reader, checkpoint),
    (error: unknown) => error instanceof Error && error.message.includes(distribution) && error.message.includes('程序所在目录'))
  const launch = await prepareProject([games], { mode: 'auto', executable: distribution + '>B/Play.exe' }, reader, checkpoint)
  assert.deepEqual(launch.project, { directory: 'B/', executableDirectory: 'B/', executable: 'game://./B/Play.exe', distribution })
  const folder = await prepareProject([games], { mode: 'auto', executable: distribution, executableDirectory: 'B/' }, reader, checkpoint)
  assert.deepEqual(folder.project, { directory: 'B/', executableDirectory: 'B/', distribution })
})

test('selected editions isolate patches and sibling volumes from the installed namespace', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const patch = xp3Fixture({ 'chapter.tjs': 'updated' }).bytes
  const box = input(distributionZip([member('Full.zip', game('42')), member('Update/patch.xp3', patch),
    member('Broken.zip.001', 'abc'), member('Broken.zip.003', 'xyz'), member('installer.reg', 'external')]))
  const chosen = { mode: 'auto' as const, executable: 'Box.zip>Full.zip', registryFile: 'settings.reg',
    externalPatches: ['Box.zip>Update/patch.xp3'] }
  const mounted = await prepareProject([box], chosen, reader, checkpoint)
  assert.deepEqual(mounted.project?.externalPatches, chosen.externalPatches)
  assert.deepEqual(mounted.resources.map(file => file.name), ['Story/data/startup.tjs', 'Story/patch.xp3'])
  assert.deepEqual(Buffer.from(await mounted.resources[1]!.read()), patch)
  assert.equal(mounted.discImports, undefined)
  const reopened = await prepareProject([box], { mode: 'root', ...mounted.project!, registryFile: chosen.registryFile }, reader, checkpoint)
  assert.deepEqual(reopened.project, mounted.project)
  assert.equal(reopened.discImports, undefined)
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: 'Box.zip>Broken.zip' }, reader, checkpoint), /缺少分卷 2/)
})

test('a native game wins without opening a nested package, and frozen roots never search for an edition', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const opened: string[] = [], tracked = { ...reader,
    async open(file: Resource, check: () => Promise<void>) { opened.push(file.name); return reader.open(file, check) } }
  const box = input(distributionZip([member('startup.tjs', '0'), member('Other.zip', game('1'))]))
  const direct = await prepareProject([box], { mode: 'auto' }, tracked, checkpoint)
  assert.equal(direct.project?.distribution, 'Box.zip')
  assert.deepEqual(opened, ['Box.zip'])
  const old = { mode: 'root' as const, ...direct.project! }
  assert.deepEqual((await prepareProject([box], old, tracked, checkpoint)).project, direct.project)
  assert.deepEqual(opened, ['Box.zip', 'Box.zip'])
  opened.length = 0
  const deeper = input(distributionZip([member('Second.zip', distributionZip([member('Third.zip', game('2'))]))]))
  const plain = await prepareProject([deeper], { mode: 'auto' }, tracked, checkpoint)
  assert.equal(plain.project?.distribution, undefined)
  assert.deepEqual(opened, ['Box.zip', 'Second.zip'])
  const collection = await prepareProject([box], { mode: 'collection' }, tracked, checkpoint)
  assert.deepEqual(collection, { resources: [box] })
  const cancelled = new DOMException('Edition cancelled', 'AbortError')
  await assert.rejects(prepareProject([deeper], { mode: 'auto' }, { ...reader,
    async open(file, check) {
      if (file.name === 'Second.zip') throw cancelled
      return reader.open(file, check)
    } }, checkpoint), (error: unknown) => error === cancelled)
})

test('invalid paths and corrupt selected bytes cannot fall through to the wrapper or another game', async t => {
  for (const distribution of ['Box.zip>../game.zip', 'Box.zip>/game.zip', 'Box.xp3>game.zip', 'Box.zip>game.exe',
    'Box.zip>https://host/game.zip', 'Box.zip>One.zip>Two.zip', 'Box.zip>game.zip/', 'Box.zip>game.zip\0']) {
    assert.throws(() => copyGameProject({ directory: '', executableDirectory: '', distribution }), distribution)
    assert.throws(() => copyProjectSelection({ mode: 'auto', executable: distribution }), distribution)
  }
  assert.throws(() => parseStoragePath('Box.zip>Game.zip>Story/data.xp3'), /Nested/)
  assert.throws(() => copyProjectSelection({ mode: 'auto', externalPatches: ['Box.zip>Game.zip>patch.xp3'] }))
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const bad = member('Bad.zip', game('2'))
  bad.crc ^= 1
  const box = input(distributionZip([member('startup.tjs', 'outside'), { ...bad, crc: bad.crc >>> 0 }, member('Good.zip', game('1'))]))
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: 'Box.zip>Bad.zip' }, reader, checkpoint), /CRC32/)
})
