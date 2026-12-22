import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { DistributionChoiceError } from '../../src/engine/storage/distribution-path.ts'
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
  await assert.rejects(prepareProject([box], { mode: 'auto' }, reader, checkpoint), (error: unknown) => {
    assert(error instanceof DistributionChoiceError)
    assert.deepEqual(error.choices, ['Box.zip>One.zip', 'Box.zip>ONE.ZIP'])
    return /Box\.zip>One\.zip.*Box\.zip>ONE\.ZIP/.test(error.message)
  })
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

test('canonical aliases select one complete edition, never a replacement for a stored ZIP or a missing volume', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const name = 'ガイド/ゲーム.zip', decomposed = name.normalize('NFD')
  const other = 'ガイド/'.normalize('NFD') + 'ゲーム.zip', prepared = game('main')
  const launch = (box: Resource, entry: string) =>
    prepareProject([box], { mode: 'auto', executable: 'Box.zip>' + entry }, reader, checkpoint)
  const main = member(decomposed, prepared), trial = member(name, game('trial'))
  const found = await launch(input(distributionZip([main])), name)
  assert.equal(found.project!.distribution, 'Box.zip>' + decomposed)
  assert.equal(await read(found.resources[0]!), 'main')
  await assert.rejects(prepareProject([input(distributionZip([trial]))],
    { mode: 'root', ...found.project! }, reader, checkpoint), /未找到.*ZIP/)
  const both = input(distributionZip([trial, main]))
  const first = await launch(both, decomposed), second = await launch(both, name)
  assert.equal(await read(first.resources[0]!), 'main')
  assert.equal(await read(second.resources[0]!), 'trial')
  assert.equal(await projectIdentity(base, found.project), await projectIdentity(base, first.project))
  assert.notEqual(await projectIdentity(base, first.project), await projectIdentity(base, second.project))
  await assert.rejects(launch(both, other), /Ambiguous ZIP edition/)
  const incomplete = input(distributionZip([
    member(decomposed + '.001', prepared.subarray(0, 7)),
    member(name + '.002', prepared.subarray(7, -10)),
    member(decomposed + '.003', prepared.subarray(-10)),
  ]))
  await assert.rejects(launch(incomplete, decomposed), /缺少分卷 2/)
})

test('typed ZIP and XP3 roots resolve equivalent names once, before storing the library selection', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const outer = 'ゲーム集.zip', inner = 'ボーナス.zip', pack = 'ディスク/ドラマ.xp3', folder = 'ページ/'
  const contents = distributionZip([member(pack.normalize('NFD'), xp3Fixture({
    [folder.normalize('NFD') + 'startup.tjs']: '42',
  }).bytes)])
  const release = input(distributionZip([member(inner.normalize('NFD'), contents)]), outer.normalize('NFD'))
  const choice = copyProjectSelection({ mode: 'root', directory: [outer, inner, pack, folder].join('>') })
  assert.deepEqual(copyProjectSelection(choice), choice)
  const { project } = await prepareProject([release], choice, reader, checkpoint)
  assert.deepEqual(project, { distribution: (outer + '>' + inner).normalize('NFD'),
    directory: (pack + '>' + folder).normalize('NFD'), executableDirectory: 'ディスク/'.normalize('NFD') })
  const pinned = { mode: 'root' as const, ...project! }
  assert.deepEqual((await prepareProject([release], pinned, reader, checkpoint)).project, project)
  await assert.rejects(prepareProject([{ ...release, name: outer }], pinned, reader, checkpoint), /Saved game distribution ZIP is missing/)
})

test('an explicitly named Japanese update keeps its physical patch directory across library reopen', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const pack = 'アップデート.zip', edition = 'ボーナス.zip', language = 'ボイス/'
  const source = pack.normalize('NFD'), child = edition.normalize('NFD'), folder = language.normalize('NFD')
  const patch = xp3Fixture({ 'first.ks': 'bonus' }).bytes, parts = [
    member(folder + 'patch.xp3.002', patch.subarray(18)),
    member(folder + 'patch.xp3.001', patch.subarray(0, 18)),
    member('Trial/patch.xp3.003', 'broken'),
  ]
  const update = input(distributionZip([member(child, distributionZip(parts))]), source)
  const release = input(game('base'))
  const project = await prepareProject([release, update], { mode: 'auto',
    externalPatches: [pack + '>' + edition + '>' + language + 'patch.xp3'] }, reader, checkpoint)
  assert.deepEqual(project.project?.externalPatches, [source + '>' + child + '>' + folder + 'patch.xp3'])
  const reopened = await prepareProject([update, release], { mode: 'root', ...project.project! }, reader, checkpoint)
  assert.deepEqual(reopened.project, project.project)
  for (const mounted of [project, reopened]) {
    const file = mounted.resources.find(item => item.name === 'Story/patch.xp3')
    assert(file)
    assert.deepEqual(Buffer.from(await file.read()), patch)
  }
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
  const third = await prepareProject([deeper], { mode: 'auto' }, tracked, checkpoint)
  assert.equal(third.project?.distribution, 'Box.zip>Second.zip>Third.zip')
  assert.equal(await read(third.resources[0]!), '2')
  assert.deepEqual(opened, ['Box.zip', 'Second.zip', 'Third.zip'])
  opened.length = 0
  const frozen = await prepareProject([deeper], old, tracked, checkpoint)
  assert.equal(frozen.project?.distribution, 'Box.zip')
  assert.deepEqual(frozen.resources.map(file => file.name), ['Second.zip'])
  assert.deepEqual(opened, ['Box.zip'])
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
  assert.throws(() => copyGameProject({ directory: '', executableDirectory: '', distribution: 'Box.zip>game.exe' }))
  for (const distribution of ['Box.zip>../game.zip', 'Box.zip>/game.zip', 'Box.xp3>game.zip', 'Box.zip>game.exe>sub.zip',
    'Box.zip>https://host/game.zip', 'Box.zip>One.zip>Two.zip>Three.zip>Four.zip', 'Box.zip>game.zip/', 'Box.zip>game.zip\0',
    'Box.zip>One.zip>/Two.zip', 'Box.zip>One.zip>../Two.zip', 'Box.zip>>Two.zip', 'Box.zip>One.zip>file://./g/Game.zip']) {
    assert.throws(() => copyGameProject({ directory: '', executableDirectory: '', distribution }), distribution)
    assert.throws(() => copyProjectSelection({ mode: 'auto', executable: distribution }), distribution)
  }
  assert.throws(() => parseStoragePath('Box.zip>Game.zip>Story/data.xp3'), /Nested/)
  for (const path of ['Box.zip>Game.zip>../patch.xp3', 'Box.zip/>patch.xp3', 'Box.zip>Game.zip/dir/..',
    'Box.zip>Play.zip>One.zip>Two.zip>Three.zip>patch.xp3', 'Box.zip>Game.zip/>patch.xp3'])
    assert.throws(() => copyProjectSelection({ mode: 'auto', externalPatches: [path] }), path)
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const bad = member('Bad.zip', game('2'))
  bad.crc ^= 1
  const box = input(distributionZip([member('startup.tjs', 'outside'), { ...bad, crc: bad.crc >>> 0 }, member('Good.zip', game('1'))]))
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: 'Box.zip>Bad.zip' }, reader, checkpoint), /CRC32/)
})

test('explicit release chains isolate case collisions and broken sibling volumes at every level', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const first = game('first'), other = game('second')
  const box = input(distributionZip([
    member('Docs.zip.001', 'ignored'), member('Docs.zip.003', 'broken'),
    member('Games.zip', distributionZip([
      member('Story.zip', first),
      member('Story.exe.001', 'unrelated'), member('Story.exe.003', 'broken'),
      member('STORY.ZIP.001', other.subarray(0, 25)), member('STORY.ZIP.002', other.subarray(25)),
      member('Bad.zip.001', 'ignored'), member('Bad.zip.003', 'broken'),
    ])),
    member('GAMES.ZIP.001', 'ignored'), member('GAMES.ZIP.003', 'broken'),
    member('startup.tjs', 'wrapper'),
  ]))
  const ids = new Set<string>()
  for (const [leaf, expected] of [['Story.zip', 'first'], ['STORY.ZIP', 'second']]) {
    const distribution = 'Box.zip>Games.zip>' + leaf
    const mounted = await prepareProject([box], { mode: 'auto', executable: distribution }, reader, checkpoint)
    assert.equal(mounted.project?.distribution, distribution)
    ids.add(await projectIdentity(base, mounted.project))
    assert.equal(await read(mounted.resources[0]!), expected)
    reader.compact()
    const replay = await prepareProject([box], { mode: 'root', ...mounted.project! }, reader, checkpoint)
    assert.deepEqual(replay.project, mounted.project)
    assert.equal(await read(replay.resources[0]!), expected)
  }
  assert.equal(ids.size, 2)
  const select = (name: string) => prepareProject([box], { mode: 'auto', executable: 'Box.zip>' + name }, reader, checkpoint)
  await assert.rejects(select('Games.zip>story.zip'), /同名/)
  await assert.rejects(select('games.zip>Story.zip'), /同名/)
  await assert.rejects(select('Games.zip>Bad.zip'), /缺少分卷 2/)
  await assert.rejects(select('GAMES.ZIP>Story.zip'), /缺少分卷 2/)
  const stray = input(distributionZip([member('Story.zip', first), member('STORY.ZIP.003', 'stray last disk')]))
  const exact = await prepareProject([stray], { mode: 'auto', executable: 'Box.zip>Story.zip' }, reader, checkpoint)
  assert.equal(await read(exact.resources[0]!), 'first')
})

test('a four-level release can select an XP3 subdirectory, launcher and optional patch packages independently', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const program = xp3Fixture({ 'scenario/boot.tjs': '42' }, { compressed: true }).bytes
  const version = distributionZip([member('Game/Play.exe', 'launcher'), member('Game/Config.exe', 'settings'),
    member('Game/Story.xp3', program), member('Game/Other.xp3', program)])
  const update = xp3Fixture({ 'chapter.tjs': '"chosen"' }).bytes
  const fixes = distributionZip([
    member('ZH/patch.xp3.002', update.subarray(13)), member('ZH/patch.xp3.001', update.subarray(0, 13)),
    member('Manual.zip', distributionZip([member('patch2.xp3', update)])),
    member('private.tjs', 'private'),
  ])
  const inner = distributionZip([member('Editions/One.zipx', version), member('Editions/Two.zipx', version)])
  const box = input(distributionZip([
    member('Games/Spring.zip', distributionZip([member('Full.zip', inner)])),
    member('Translations.zip', distributionZip([member('2010/Pack.zip', fixes),
      member('Extras.zip', distributionZip([member('patch2.xp3', program)])),
      member('broken.zip.003', 'not requested')])),
    member('setup.exe', 'outside'),
  ]))
  const distribution = 'Box.zip>Games/Spring.zip>Full.zip>Editions/One.zipx'
  const selected = distribution + '>Game/Story.xp3>scenario/'
  const patches = ['Box.zip>Translations.zip>2010/Pack.zip>ZH/patch.xp3', 'Box.zip>Translations.zip>Extras.zip>patch2.xp3']
  for (const whole of [false, true]) {
    const externalPatches = [whole ? 'box.zip>translations.zip>2010/pack.zip' : patches[0]!.toUpperCase(),
      patches[1]!.toLowerCase()]
    const choice = copyProjectSelection({ mode: 'root', directory: selected, executable: 'Play.exe', externalPatches })
    assert.deepEqual(copyProjectSelection(choice), choice)
    const mounted = await prepareProject([box], choice, reader, checkpoint, 'boot.tjs')
    const project = { directory: 'Game/Story.xp3>scenario/', executableDirectory: 'Game/',
      executable: 'game://./Game/Play.exe', distribution, externalPatches: patches }
    assert.deepEqual(mounted.project, project)
    assert.equal(mounted.discImports, undefined)
    assert.deepEqual(mounted.resources.map(file => file.name).sort(), [
      'Game/Config.exe', 'Game/Other.xp3', 'Game/Play.exe', 'Game/Story.xp3', 'Game/patch.xp3', 'Game/patch2.xp3',
    ])
    reader.compact()
    const reopened = await prepareProject([box], { mode: 'root', ...project }, reader, checkpoint, 'boot.tjs')
    assert.deepEqual(reopened.project, project)
    assert.deepEqual(Buffer.from(await reopened.resources.find(file => file.name === 'Game/patch.xp3')!.read()), update)
    assert.deepEqual(Buffer.from(await reopened.resources.find(file => file.name === 'Game/patch2.xp3')!.read()), program)
  }
  const named = await prepareProject([box], { mode: 'auto', executable: distribution.toUpperCase() + '>Game/Other.xp3' },
    reader, checkpoint, 'scenario/boot.tjs')
  assert.equal(named.project?.directory, 'Game/Other.xp3>')
  assert.equal(named.project?.distribution, distribution)
  const different = { ...named.project!, distribution: distribution.replace('Spring', 'Summer') }
  await assert.rejects(prepareProject([box], { mode: 'root', ...different }, reader, checkpoint), /未找到/)
  assert.notEqual(await projectIdentity(base, named.project), await projectIdentity(base, different))
  await assert.rejects(prepareProject([box], { mode: 'auto', executable: distribution,
    externalPatches: ['Box.zip>Translations.zip>2010/Pack.zip', patches[0]!] }, reader, checkpoint), /重复选择/)
})

test('a single ZIP with multiple launchers accepts an explicit packaged program without choosing a sibling', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const files = [input(distributionZip([member('Game/data/startup.tjs', 'story'),
    member('Game/Play.exe', 'launcher'), member('Game/Setup.exe', 'installer')])),
    input(game('wrong'), 'Other.zip')]
  const found = await prepareProject(files, { mode: 'auto', executable: 'box.zip>Game/Play.exe' }, reader, checkpoint)
  assert.deepEqual(found.project, { directory: 'Game/data/', executableDirectory: 'Game/',
    executable: 'game://./Game/Play.exe', distribution: 'Box.zip' })
  await assert.rejects(prepareProject(files, { mode: 'auto', executable: 'Box.zip>Game/Absent.exe' }, reader, checkpoint), /not imported/)
})

test('four independently compressed levels retain ranged XP3 reads after compaction without flattening the import',
  { timeout: 60000 }, async t => {
    const reader = createSessionArchiveReader(), gameReader = createSessionArchiveReader(reader)
    t.after(() => { gameReader.dispose(); reader.dispose() })
    // Make every intermediate container larger than the small-segment cache.
    const bytes = Buffer.alloc(1152 * 1024)
    let value = 0x12345678
    for (let i = 0; i < bytes.length; i++) {
      value ^= value << 13
      value ^= value >>> 17
      value ^= value << 5
      bytes[i] = value & 255
    }
    const xp3 = xp3Fixture({ 'startup.tjs': '42', 'voice.bin': bytes }, { compressed: true }).bytes
    let data = distributionZip([member('Game/data.xp3', xp3)])
    for (const name of ['Game.zip', 'Inside.zipx', 'Archive.zip']) {
      assert(data.length > 1024 * 1024)
      data = distributionZip([member(name, data)])
    }
    let accesses = 0, largest = 0
    const file = input(data), source = file.source!
    const mounted = await prepareProject([{ ...file, source: { size: source.size, async read(at, length) {
      accesses++
      largest = Math.max(largest, length)
      return source.read(at, length)
    } } }], { mode: 'auto' }, reader, checkpoint)
    assert.equal(mounted.project?.distribution, 'Box.zip>Archive.zip>Inside.zipx>Game.zip')
    const installed = mounted.resources[0]!
    assert.equal(installed.source?.archiveDepth, 4)
    const opened = await gameReader.open(installed, checkpoint)
    const voice = opened?.entries.find(file => file.name === 'voice.bin')?.source
    assert(voice)
    assert.equal(voice.archiveDepth, 5)
    const offsets = [bytes.length - 64, 0, 1048576 - 8, 913, bytes.length - 121]
    for (const low of [false, true]) {
      if (low) gameReader.useLowMemory()
      gameReader.compact()
      const before = accesses
      const pieces: Uint8Array[] = await Promise.all(offsets.map(at => voice.read(at, 64)))
      for (const [i, piece] of pieces.entries())
        assert.deepEqual(Buffer.from(piece), bytes.subarray(offsets[i]!, offsets[i]! + 64))
      assert(accesses > before)
    }
    assert(largest < data.length)
    t.diagnostic(JSON.stringify({ bytes: data.length, largest, accesses, offsets }))
  })

test('automatic discovery is bounded and an exact deep selection bypasses unopened siblings', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const guide = distributionZip([member('notes.txt', 'guide')])
  const second = distributionZip([...Array.from({ length: 128 }, (_, i) => member('Manual' + i + '.zip', guide)),
    member('Play.zip', game('selected'))])
  const box = input(distributionZip([member('Second.zip', second)]))
  await assert.rejects(prepareProject([box], { mode: 'auto' }, reader, checkpoint), /ZIP 太多/)
  const seen: string[] = []
  const picked = await prepareProject([box], { mode: 'auto', executable: 'Box.zip>Second.zip>Play.zip' },
    { ...reader, async open(file, check) { seen.push(file.name); return reader.open(file, check) } }, checkpoint)
  assert.deepEqual(seen, ['Box.zip', 'Second.zip', 'Play.zip'])
  assert.equal(await read(picked.resources[0]!), 'selected')

  let deep = game('fifth')
  for (const path of ['Fifth.zip', 'Fourth.zip', 'Third.zip', 'Second.zip']) deep = distributionZip([member(path, deep)])
  seen.length = 0
  const result = await prepareProject([input(deep)], { mode: 'auto' },
    { ...reader, async open(file, check) { seen.push(file.name); return reader.open(file, check) } }, checkpoint)
  assert.equal(result.project?.distribution, undefined)
  assert.deepEqual(seen, ['Box.zip', 'Second.zip', 'Third.zip', 'Fourth.zip'])
})

test('deep edition discovery preserves cancellation, CRC failures and the full names of ambiguous releases', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const full = member('Full.zip', game('full')), trial = member('Trial.zip', game('trial'))
  const box = (crc: number) => input(distributionZip([member('Choices.zipx',
    distributionZip([{ ...full, crc }, trial]))]))
  await assert.rejects(prepareProject([box(full.crc)], { mode: 'auto' }, reader, checkpoint),
    /Box\.zip>Choices\.zipx>Full\.zip.*Box\.zip>Choices\.zipx>Trial\.zip/)
  const stop = new DOMException('Cancelled while reading the third ZIP', 'AbortError')
  await assert.rejects(prepareProject([box(full.crc)], { mode: 'auto' }, { ...reader,
    async open(file, check) {
      if (file.name === full.name) throw stop
      return reader.open(file, check)
    },
  }, checkpoint), (error: unknown) => error === stop)
  await assert.rejects(prepareProject([box((full.crc ^ 1) >>> 0)], {
    mode: 'auto', executable: 'Box.zip>Choices.zipx>Full.zip',
  }, reader, checkpoint), /CRC32/)
})
