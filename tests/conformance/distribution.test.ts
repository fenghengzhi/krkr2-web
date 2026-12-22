import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { copyGameProject, copyProjectSelection, projectExecutableResource } from '../../src/engine/storage/project.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { member, directoryMember, distributionZip } from '../helpers/deflated-distribution.ts'
import { zipFixture } from '../helpers/zip-fixtures.ts'
import { embedXp3, xp3Fixture } from '../helpers/xp3-fixtures.ts'

const checkpoint = async () => {}
function packed(bytes: Buffer, name = 'release.ZIP'): Resource {
  return { name, size: bytes.length, source: { size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) },
    read: async () => { throw new Error('Unexpected whole ZIP read') } }
}

test('installed ZIP and self-extracting games retain explicit empty save folders and their parent project roots on reopen', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const zip = distributionZip([
    member('Release/data.xp3', xp3Fixture({ 'startup.tjs': '42' }).bytes),
    directoryMember('./Release/Savedata/Slot01/'), directoryMember('Release/Logs', false),
    directoryMember('Release/StorageOnly/Deep/'), member('Release/empty.dat', ''),
  ]), directories = ['Release/Savedata/Slot01', 'Release/Logs', 'Release/StorageOnly/Deep']
  for (const file of [packed(zip), packed(zip, 'release.ZIPX'), packed(Buffer.concat([Buffer.from('MZ inert wrapper'), zip]), 'setup.exe')]) {
    const mount = await prepareProject([file], { mode: 'auto' }, reader, checkpoint)
    assert.deepEqual(mount.project, { directory: 'Release/data.xp3>', executableDirectory: 'Release/', distribution: file.name })
    assert.deepEqual(mount.directories, directories)
    assert.deepEqual(mount.resources.map(entry => entry.name), ['Release/data.xp3', 'Release/empty.dat'])
    const reopened = await prepareProject([file], { mode: 'root', ...mount.project! }, reader, checkpoint)
    assert.deepEqual(reopened.directories, directories); assert.deepEqual(reopened.project, mount.project)
    const gameId = 'game-' + '8'.repeat(64)
    assert.equal(await projectIdentity(gameId, reopened.project), await projectIdentity(gameId, mount.project))
    // Neither StorageOnly nor Release needs its own explicit directory record.
    const selected = await prepareProject([file], { mode: 'root', directory: 'Release/StorageOnly/',
      executableDirectory: 'Release/', distribution: file.name }, reader, checkpoint)
    assert.equal(selected.project!.directory, 'Release/StorageOnly/')
    assert.deepEqual(selected.directories, directories)
    await assert.rejects(prepareProject([file], { mode: 'root', directory: 'Release/Absent/',
      executableDirectory: 'Release/', distribution: file.name }, reader, checkpoint), /Project directory not found/)
  }
  // Native project priority observes an actual empty content-data directory;
  // the launcher must not silently fall back to a lower-priority data.xp3.
  const priority = packed(distributionZip([member('Release/data.xp3', xp3Fixture({ 'startup.tjs': '42' }).bytes),
    directoryMember('Release/content-data/EmptySlot/')]))
  assert.equal((await prepareProject([priority], { mode: 'auto' }, reader, checkpoint)).project!.directory, 'Release/content-data/')
  const named = packed(distributionZip([member('Release/Novel.xp3', xp3Fixture({ 'startup.tjs': '42' }).bytes),
    directoryMember('Release/content-data/EmptySlot/')]))
  assert.equal((await prepareProject([named], { mode: 'auto', executableDirectory: 'Release/' },
    reader, checkpoint)).project!.directory, 'Release/content-data/')
})

test('the program folder, launch script and named XP3 retain their imported kana spellings', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const folder = 'ゲーム/', game = 'ドラマ.xp3', entry = 'ページ/プロローグ.tjs'
  const actual = folder.normalize('NFD'), archive = game.normalize('NFD'), script = entry.normalize('NFD')
  const code = xp3Fixture({ [script]: '42' }, { compressed: true }).bytes
  const note = packed(Buffer.from('notes'), 'notes.txt')
  const loose = packed(code, actual + archive)
  const zip = packed(distributionZip([member(loose.name, code)]), 'ゲーム集.zip'.normalize('NFD'))
  const plain = { directory: loose.name + '>', executableDirectory: actual }
  const packaged = { ...plain, distribution: zip.name }
  for (const choice of [{ mode: 'auto' as const }, { mode: 'auto' as const, executable: game },
    { mode: 'auto' as const, executableDirectory: folder },
    { mode: 'auto' as const, executableDirectory: folder, executable: game }]) {
    const mounted = await prepareProject([loose, note], choice, reader, checkpoint, entry)
    assert.deepEqual(mounted.project, plain)
    assert.deepEqual((await prepareProject([note, zip], choice, reader, checkpoint, entry)).project, packaged)
  }
  const explicit = await prepareProject([note, zip], { mode: 'auto',
    executable: 'ゲーム集.zip>' + folder + game }, reader, checkpoint, entry)
  assert.deepEqual(explicit.project, packaged)
  const reopened = await prepareProject([zip, note], { mode: 'root', ...explicit.project! }, reader, checkpoint, entry)
  assert.deepEqual(reopened.project, packaged)
  const subdir = await prepareProject([loose], { mode: 'root', directory: folder + game + '>ページ/',
    executableDirectory: folder }, reader, checkpoint, 'プロローグ.tjs')
  assert.equal(subdir.project?.directory, loose.name + '>' + 'ページ/'.normalize('NFD'))
  await assert.rejects(prepareProject([loose], { mode: 'auto', executable: 'ﾄﾞﾗﾏ.xp3' }, reader, checkpoint), /未找到/)

  const preferred = packed(xp3Fixture({ [entry]: '99' }).bytes, 'Preferred.xp3')
  for (const files of [[preferred, loose], [loose, preferred]])
    assert.equal((await prepareProject(files, { mode: 'auto' }, reader, checkpoint, entry)).project?.directory, 'Preferred.xp3>')
  const second = packed(code, 'Other.xp3')
  await assert.rejects(prepareProject([loose, second], { mode: 'auto' }, reader, checkpoint, entry), /多个 XP3/)
})

test('a resolved Japanese launcher and its native data come from the same real directory', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const typed = 'ゲーム/', actual = typed.normalize('NFD')
  const files = [packed(Buffer.from('tool'), typed + 'Setup.exe'),
    packed(xp3Fixture({ 'startup.tjs': 'wrong' }).bytes, typed + 'data.xp3'),
    packed(Buffer.from('launcher'), actual + 'Play.exe'), packed(Buffer.from('42'), actual + 'data/startup.tjs'),
    packed(xp3Fixture({ 'startup.tjs': 'other' }).bytes, actual + 'Bonus.xp3')]
  for (const sources of [files, [...files].reverse()]) {
    const selected = await prepareProject(sources, { mode: 'auto', executable: typed + 'Play.exe' }, reader, checkpoint)
    assert.deepEqual(selected.project, { directory: actual + 'data/', executableDirectory: actual })
    const location = { mode: 'auto' as const, executableDirectory: typed }
    assert.equal((await prepareProject(sources, location, reader, checkpoint)).project?.directory, typed + 'data.xp3>')
    for (const executable of ['Play.exe', 'Bonus.xp3'])
      await assert.rejects(prepareProject(sources, { ...location, executable }, reader, checkpoint), /指定的游戏目录/)
  }
})

test('a custom Japanese entry finds its own game ahead of samples, with exact spellings preferred', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const project = (paths: string[], entry: string) => prepareProject([
    packed(distributionZip(paths.map(path => member(path, '42'))))
  ], { mode: 'auto' }, reader, checkpoint, entry)
  for (const entry of ['ボタン.tjs', 'イベント/ボタン.tjs']) {
    const alternate = entry.normalize('NFD')
    const paths = ['Samples/startup.tjs', '本編/data/' + alternate]
    assert.equal((await project(paths, entry)).project?.directory, '本編/data/')
    for (const extra of [entry, entry.toUpperCase()]) {
      const exact = 'Bonus/data/' + extra
      for (const files of [[...paths, exact], [exact, ...paths]])
        assert.equal((await project(files, entry)).project?.directory, 'Bonus/data/')
    }
    await assert.rejects(project([...paths, 'Trial/data/' + alternate], entry), /多个/)
  }
})

test('automatic project selection opens a named XP3 by its actual startup member without reading game payloads', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const game = xp3Fixture({ 'audio/voice.bin': Buffer.alloc(2 * 1024 ** 2), 'STARTUP.tjs': '42' }),
    name = 'Editions/Novel.xp3', reads: Array<[number, number]> = [],
    main: Resource = { ...packed(game.bytes, name), source: { size: game.bytes.length, async read(offset, length) {
      reads.push([offset, length]); return game.bytes.subarray(offset, offset + length)
    } } },
    patch = packed(xp3Fixture({ 'startup.tjs': '0', 'first.ks': 'patched' }).bytes, 'Editions/Patch.xp3'),
    art = packed(xp3Fixture({ 'image/portrait.bmp': 'art' }).bytes, 'Editions/Artwork.xp3'),
    files = [art, main, patch], auto = await prepareProject(files, { mode: 'auto' }, reader, checkpoint)
  assert.deepEqual(auto.project, { directory: name + '>', executableDirectory: 'Editions/' })
  assert.equal(auto.resources.find(file => file.name === name), main)
  assert(reads.length > 0)
  assert(reads.every(([start, length]) => start + length <= 19 || start >= game.indexOffsets[0]!))
  for (const selection of [{ mode: 'auto' as const, executable: 'novel.XP3' },
    { mode: 'auto' as const, executableDirectory: 'editions/', executable: 'Novel.xp3' },
    { mode: 'root' as const, ...auto.project! }]) {
    const reopened = await prepareProject([...files].reverse(), selection, reader, checkpoint)
    assert.deepEqual(reopened.project, auto.project)
  }
  await assert.rejects(prepareProject(files, { mode: 'auto', executable: 'game://./Novel.xp3' }, reader, checkpoint), /未找到/)
  const bonus = packed(xp3Fixture({ 'startup.tjs': '99' }).bytes, 'Editions/Bonus.xp3')
  await assert.rejects(prepareProject([bonus, ...files], { mode: 'auto' }, reader, checkpoint), /多个 XP3 游戏包/)
  const chosen = await prepareProject([bonus, ...files], { mode: 'auto', executable: name }, reader, checkpoint)
  assert.deepEqual(chosen.project, auto.project)
  const legacy = await prepareProject(files, { mode: 'root', directory: '', executableDirectory: '' }, reader, checkpoint)
  assert.deepEqual(legacy.project, { directory: '', executableDirectory: '' })
  assert.deepEqual(await prepareProject(files, { mode: 'collection' }, reader, checkpoint), { resources: files })
})

test('a ZIP or self-extracting release can select a named XP3 next to other projects and keep its save identity', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const game = xp3Fixture({ 'scenario/boot.tjs': '42' }).bytes, sample = xp3Fixture({ 'scenario/boot.tjs': '99' }).bytes,
    packedEntries = [member('Story/Main.xp3', game), member('Story/Bonus.xp3', sample),
      member('Story/Reader.exe', 'ordinary game launcher'), member('Story/Setup.exe', 'setup utility'),
      member('Docs/notes.txt', 'notes')],
    zip = distributionZip(packedEntries), note = packed(Buffer.from('release notes'), 'readme.txt')
  for (const file of [packed(zip, 'release.zip'), packed(zip, 'release.zipx'), packed(Buffer.concat([Buffer.from('MZ inert wrapper'), zip]), 'release.exe')]) {
    const explicit = { mode: 'auto' as const, executable: file.name + '>Story/main.XP3' },
      mount = await prepareProject([note, file], explicit, reader, checkpoint, 'scenario/boot.tjs')
    assert.deepEqual(mount.project, { directory: 'Story/Main.xp3>', executableDirectory: 'Story/', distribution: file.name })
    const reopened = await prepareProject([file, note], { mode: 'root', ...mount.project! }, reader, checkpoint)
    assert.deepEqual(reopened.project, mount.project)
    const base = 'game-' + '5'.repeat(64)
    assert.equal(await projectIdentity(base, reopened.project), await projectIdentity(base, mount.project))
    const alternate = await prepareProject([file, note], { mode: 'auto', executable: file.name + '>Story/Bonus.xp3' }, reader, checkpoint)
    assert.notEqual(await projectIdentity(base, alternate.project), await projectIdentity(base, mount.project))
    const inner = await prepareProject([file], { mode: 'root', directory: 'scenario/', executable: explicit.executable }, reader, checkpoint)
    assert.deepEqual(inner.project, { ...mount.project, directory: 'Story/Main.xp3>scenario/' })
    const manual = copyProjectSelection({ mode: 'root', directory: file.name + '>Story/Main.xp3>scenario/', executable: 'Reader.exe' })
    assert.deepEqual(copyProjectSelection(manual), manual)
    assert.throws(() => copyProjectSelection({ mode: 'root', directory: file.name + '>Story/Main.xp3>', distribution: 'another.zip' }), /不一致/)
    const withLauncher = await prepareProject([file, note], manual, reader, checkpoint)
    assert.deepEqual(withLauncher.project, { ...inner.project, executable: 'game://./Story/Reader.exe' })
    const restored = await prepareProject([file, note], { mode: 'root', ...withLauncher.project! }, reader, checkpoint)
    assert.deepEqual(restored.project, withLauncher.project)
    await assert.rejects(prepareProject([file], { mode: 'auto', executable: file.name + '>Main.xp3' }, reader, checkpoint), /未能.*读取游戏/)
    await assert.rejects(prepareProject([file], { mode: 'auto', executable: file.name + '>absent.xp3' }, reader, checkpoint), /未能.*读取游戏/)
    await assert.rejects(prepareProject([file], { mode: 'auto' }, reader, checkpoint, 'scenario/boot.tjs'), /多个 XP3 游戏包/)
  }
  const single = packed(distributionZip([packedEntries[0]!, member('Story/Voice.xp3', xp3Fixture({ 'say.ogg': 'voice' }).bytes)]))
  const selected = await prepareProject([single, note], { mode: 'auto' }, reader, checkpoint, 'scenario/boot.tjs')
  assert.equal(selected.project?.directory, 'Story/Main.xp3>')
  await assert.rejects(prepareProject([single, packed(Buffer.from('not a game'), 'Story.xp3')],
    { mode: 'auto', executable: 'Story.xp3' }, reader, checkpoint), /不是有效的 XP3/)
})

test('selected external XP3 patches follow their installed game and saved library project', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const patched = (text: string, name: string) => packed(xp3Fixture({ 'first.ks': text, 'settings.reg': 'REGEDIT4\r\n' }).bytes, name)
  const original = xp3Fixture({ 'first.ks': 'packaged' }).bytes
  const zip = packed(distributionZip([member('KAG/data/startup.tjs', '42'), member('KAG/PATCH.xp3', original)]))
  const one = patched('first external', 'Updates/patch.xp3'), two = patched('second external', 'Updates/Patch2.xp3')
  const files = [two, zip, one], selection = { mode: 'auto' as const, externalPatches: ['updates/patch2.xp3', one.name] }
  const mount = await prepareProject(files, selection, reader, checkpoint)
  const project = mount.project!
  assert.deepEqual(project.externalPatches, [one.name, two.name].sort())
  assert.equal(project.directory, 'KAG/data/'); assert.equal(project.distribution, zip.name)
  const replay = await prepareProject([...files].reverse(), { mode: 'root', ...project }, reader, checkpoint)
  assert.deepEqual(replay.project, project)
  for (const current of [mount, replay]) {
    assert.deepEqual(current.resources.map(file => file.name).sort(), ['KAG/data/startup.tjs', 'KAG/PATCH.xp3', 'KAG/Patch2.xp3'].sort())
    for (const [name, exported] of [['KAG/PATCH.xp3', 'first external'], ['KAG/Patch2.xp3', 'second external']] as const) {
      const file = current.resources.find(row => row.name === name)!
      const patch = await reader.open(file, checkpoint)
      assert.equal(Buffer.from(await patch!.entries[0]!.read()).toString(), exported)
      assert.equal(file.archiveAliases, false)
    }
  }
  const base = 'game-' + '6'.repeat(64), identity = await projectIdentity(base, project)
  assert.equal(await projectIdentity(base, replay.project), identity)
  assert.notEqual(await projectIdentity(base, { ...project, externalPatches: [one.name] }), identity)
  const old = { ...project, externalPatches: undefined }
  assert.notEqual(await projectIdentity(base, old), identity)
  const legacy = await prepareProject(files, { mode: 'root', ...old }, reader, checkpoint)
  const internal = legacy.resources.find(row => row.name === 'KAG/PATCH.xp3')!
  assert.equal(Buffer.from(await (await reader.open(internal, checkpoint))!.entries[0]!.read()).toString(), 'packaged')
  assert.equal(legacy.resources.some(row => row.name === 'KAG/Patch2.xp3'), false)
  const withRegistry = await prepareProject(files, { ...selection, registryFile: two.name + '>settings.reg' }, reader, checkpoint)
  const external = withRegistry.discImports?.find(file => file.name === two.name)
  assert(external === two)
  const source = await reader.open(external, checkpoint)
  assert.equal(Buffer.from(await source!.entries.find(file => file.name === 'settings.reg')!.read()).toString(), 'REGEDIT4\r\n')
  await assert.rejects(prepareProject([zip, one], { mode: 'root', ...project }, reader, checkpoint), /未找到.*Patch2/)
})

test('ZIP updates select canonical XP3 members once and reopen without rediscovering other patches or launchers', { timeout: 30000 }, async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const patch = (text: string) => xp3Fixture({ 'chapter.tjs': text }, { compressed: true }).bytes,
    one = patch('one'), two = patch('two'),
    packageBytes = distributionZip([
      member('Tools/startup.tjs', 'throw "wrong launcher"'), member('Tools/patch1.xp3', 'not a KAG patch'),
      member('修正/Patch2.xp3.002', two.subarray(7)), member('修正/Patch2.xp3.001', two.subarray(0, 7)),
      member('修正/PATCH.xp3', one), member('readme.txt', 'instructions'),
    ]), game = packed(distributionZip([member('Game/data/startup.tjs', '42'), member('Game/patch.xp3', patch('old'))]))
  for (const update of [packed(packageBytes, 'Files/Update.zip'), packed(packageBytes, 'Files/Update.ZIPX'),
    packed(Buffer.concat([Buffer.from('MZ inert installer'), packageBytes]), 'Files/Update.exe')]) {
    const names = [update.name + '>修正/PATCH.xp3', update.name + '>修正/Patch2.xp3']
    const automatic = await prepareProject([update, game], { mode: 'auto', externalPatches: [update.name.toLowerCase()] }, reader, checkpoint)
    assert.deepEqual(automatic.project, { directory: 'Game/data/', executableDirectory: 'Game/', distribution: game.name,
      externalPatches: names })
    let indexes = 0
    const opened = { ...reader,
      async open(file: Resource, check: () => Promise<void>) {
        if (file === update) indexes++
        return reader.open(file, check)
      },
      async openDistribution(file: Resource, check: () => Promise<void>) {
        if (file === update) indexes++
        return reader.openDistribution(file, check)
      },
    }
    const replay = await prepareProject([game, update], { mode: 'root', ...automatic.project! }, opened, checkpoint)
    assert.equal(indexes, 1); assert.deepEqual(replay.project, automatic.project)
    const manual = await prepareProject([game, update], { mode: 'auto', externalPatches:
      [update.name + '>修正\\patch2.XP3', update.name + '>修正/./patch.xp3'] }, reader, checkpoint)
    assert.deepEqual(manual.project, automatic.project)
    for (const result of [automatic, manual, replay]) {
      assert.deepEqual(result.resources.map(item => item.name).sort(), ['Game/Patch2.xp3', 'Game/data/startup.tjs', 'Game/patch.xp3'])
      for (const [name, text] of [['Game/patch.xp3', 'one'], ['Game/Patch2.xp3', 'two']] as const) {
        const installed = result.resources.find(file => file.name === name)!
        assert.equal(installed.archiveAliases, false)
        reader.compact()
        const index = await reader.open(installed, checkpoint)
        assert.equal(Buffer.from(await index!.entries[0]!.read()).toString(), text)
      }
    }
    const recovery = packed(distributionZip([member('修正/PATCH.xp3', one),
      member('修正/Patch2.xp3', two), member('new/patch3.xp3', patch('new'))]), 'Files/Update.zip')
    if (update.name === recovery.name) {
      const frozen = await prepareProject([game, recovery], { mode: 'root', ...automatic.project! }, reader, checkpoint)
      assert.deepEqual(frozen.project, automatic.project)
      assert(!frozen.resources.some(file => file.name.endsWith('patch3.xp3')))
    }
  }
})

test('an explicit patch language isolates the chosen input, even beside incomplete parts and a corrupt alternative', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const chapter = (text: string) => xp3Fixture({ 'first.ks': text }).bytes,
    editions = [member('繁體/patch.xp3', chapter('TC')), member('简体/Patch.xp3', chapter('SC'))],
    update = packed(distributionZip(editions), 'Update.zip'),
    game = packed(Buffer.from('42'), 'Game/data/startup.tjs'),
    choose = (file: Resource, ...paths: string[]) => prepareProject([file, game], { mode: 'auto', externalPatches: paths }, reader, checkpoint)
  await assert.rejects(choose(update, update.name), /同名外置补丁.*繁體.*简体/)
  await assert.rejects(choose(update, update.name, 'Update.zip>繁體/patch.xp3'), /重复/)
  const corrupt = { ...editions[0]!, crc: (editions[0]!.crc ^ 1) >>> 0 }
  const damaged = packed(distributionZip([corrupt, editions[1]!, member('Bad/patch2.xp3.001', 'part 1'),
    member('Bad/patch2.xp3.003', 'part 3')]), update.name)
  const tc = 'Update.zip>繁體/patch.xp3', sc = 'Update.zip>简体/Patch.xp3'
  await assert.rejects(choose(damaged, tc), /CRC32/)
  await assert.rejects(choose(damaged, 'Update.zip>Bad/patch2.xp3'), /缺少分卷/)
  const mounted = await choose(damaged, sc), other = await choose(update, tc)
  assert.deepEqual(mounted.project, { directory: 'Game/data/', executableDirectory: 'Game/', externalPatches: [sc] })
  const identity = 'game-' + '1'.repeat(64)
  assert.notEqual(await projectIdentity(identity, other.project), await projectIdentity(identity, (await choose(update, sc)).project))
  assert.deepEqual(Buffer.from(await mounted.resources.find(file => file.name === 'Game/Patch.xp3')!.read()), chapter('SC'))
  const folded = packed(distributionZip([member('sc/patch.xp3.001', 'bad'), member('SC/patch.xp3', chapter('SC')),
    member('sc/patch.xp3.003', 'tail')]), update.name)
  const exact = await choose(folded, 'Update.zip>SC/patch.xp3')
  assert.deepEqual(exact.project?.externalPatches, ['Update.zip>SC/patch.xp3'])
  await assert.rejects(choose(folded, 'Update.zip>sc/patch.xp3'), /分卷/)
  const second = chapter('split'), both = packed(distributionZip([member('SC/patch.xp3', chapter('SC')),
    member('sc/patch.xp3.001', second.subarray(0, 8)), member('sc/patch.xp3.002', second.subarray(8))]), update.name)
  const split = await choose(both, 'Update.zip>sc/patch.xp3')
  assert.deepEqual(Buffer.from(await split.resources.find(file => file.name === 'Game/patch.xp3')!.read()), second)
  await assert.rejects(choose(both, 'Update.zip>Sc/patch.xp3'), /分卷|不唯一/)
  await assert.rejects(choose(update, 'Update.zip>patch.xp3'), /未找到/)
  await assert.rejects(choose(packed(distributionZip([member('data.xp3', chapter('base'))]), update.name), update.name), /没有 patch/)
  await assert.rejects(choose(packed(distributionZip([member('patch.xp3', 'wrong contents')]), update.name), update.name), /不是 XP3/)
  await assert.rejects(choose(update, 'Update.zip>Inner.zip>patch.xp3'), /未找到/)
  for (const path of ['patch.xp3>patch2.xp3', 'Update.zip>Inner.xp3>patch.xp3', 'Update.zip>../patch.xp3',
    'Update.zip>/patch.xp3', 'Update.zip>patch.xp3/', 'Update.zip>data.xp3', 'https://host/patch.xp3'])
    assert.throws(() => copyProjectSelection({ mode: 'auto', externalPatches: [path] }), path)
  assert.throws(() => copyGameProject({ directory: '', executableDirectory: '', externalPatches: [update.name] }))
})

test('a selected self-extracting update cannot become the loose game launcher or hide its configuration', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const game = packed(xp3Fixture({ 'startup.tjs': '42' }).bytes, 'Game/data.xp3'),
    launcher = packed(Buffer.from('MZ inert game'), 'Game/Novel.exe'),
    zip = distributionZip([member('patch.xp3', xp3Fixture({ 'first.ks': 'chapter' }).bytes)]),
    update = packed(Buffer.concat([Buffer.from('MZ inert updater'), zip]), 'Game/Update.exe')
  for (const exe of [undefined, launcher]) {
    const mount = await prepareProject([game, update, ...(exe ? [exe] : [])],
      { mode: 'auto', externalPatches: [update.name] }, reader, checkpoint)
    assert.equal(projectExecutableResource(mount.configFiles ?? mount.resources, mount.project!), exe)
    assert(!mount.resources.some(file => file.name === update.name))
  }
})

test('one ZIP can be explicitly selected as both the release and patch source without enabling updater discovery', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const patch = xp3Fixture({ 'first.ks': 'selected' }).bytes,
    bundle = packed(distributionZip([member('Game/data/startup.tjs', '42'), member('Optional/patch.xp3', patch)])),
    externalPatches = [bundle.name + '>Optional/patch.xp3']
  await assert.rejects(prepareProject([bundle], { mode: 'auto', externalPatches }, reader, checkpoint), /选择游戏本体/)
  const mounted = await prepareProject([bundle], { mode: 'auto', executable: bundle.name, externalPatches }, reader, checkpoint)
  const reopened = await prepareProject([bundle], { mode: 'root', ...mounted.project! }, reader, checkpoint)
  for (const game of [mounted, reopened]) {
    assert.equal(game.project?.distribution, bundle.name)
    assert.deepEqual(game.project?.externalPatches, externalPatches)
    assert.deepEqual(Buffer.from(await game.resources.find(file => file.name === 'Game/patch.xp3')!.read()), patch)
  }
  const cancelled = new Error('Patch selection cancelled')
  let opened = false
  const aborting = { ...reader, async open(file: Resource, step: () => Promise<void>) {
    const index = await reader.open(file, step); opened = true; return index
  } }
  await assert.rejects(prepareProject([bundle], { mode: 'auto', executable: bundle.name, externalPatches },
    aborting, async () => { if (opened) throw cancelled }), (error: unknown) => error === cancelled)
})

test('loose games install only the external patches selected by the player', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const bytes = xp3Fixture({ 'first.ks': 'patched chapter' }).bytes, patch = packed(bytes, 'Extras/PATCH2.xp3'),
    game = packed(Buffer.from('42'), 'Game/data/startup.tjs'), library = [game, patch]
  const selected = { mode: 'auto' as const, externalPatches: ['extras/patch2.xp3'] }
  const mount = await prepareProject(library, selected, reader, checkpoint)
  assert.equal(mount.project?.executableDirectory, 'Game/')
  assert.deepEqual(mount.resources.map(row => row.name).sort(), [game.name, patch.name, 'Game/PATCH2.xp3'].sort())
  await assert.rejects(prepareProject([game, packed(Buffer.from('notes'), patch.name)], selected, reader, checkpoint), /不是 XP3/)
  await assert.rejects(prepareProject([...library, packed(bytes, 'EXTRAS/Patch2.xp3')], selected, reader, checkpoint), /路径不唯一/)
  await assert.rejects(prepareProject(library, { ...selected, externalPatches: ['Extras/patch2.xp3', 'Bonus/PATCH2.xp3'] }, reader, checkpoint), /同名/)
  await assert.rejects(prepareProject(library, { ...selected, externalPatches: ['Extras/data.xp3'] }, reader, checkpoint), /原版文件名/)
  await assert.rejects(prepareProject([patch], selected, reader, checkpoint), /选择游戏本体/)
  const stopped = new Error('Cancelled external patch selection')
  await assert.rejects(prepareProject(library, selected, reader, async () => { throw stopped }), (error: unknown) => error === stopped)
})

test('a normal game ZIP beside documents ignores unreadable and non-game side packages', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const game = packed(distributionZip([member('Story/data/startup.tjs', '"selected game"'), member('Story/readme.txt', 'game notes')]), 'editions/Story.zip'),
    note = packed(Buffer.from('choose a game'), 'readme.txt'), bad = packed(Buffer.from('not a ZIP'), 'broken.zip'),
    documentation = packed(distributionZip([member('manual.txt', 'documentation')]), 'manuals.zip'),
    tools = packed(distributionZip([member('tools/setup.exe', 'MZ ordinary utility')]), 'tools.zip'),
    incomplete = packed(distributionZip([member('asset.zip.001', 'a'), member('asset.zip.003', 'c')]), 'partial-assets.zip'),
    files = [note, tools, incomplete, bad, game, documentation], originalNames = files.map((file) => file.name)
  const mounted = await prepareProject(files, { mode: 'auto' }, reader, checkpoint)
  assert.deepEqual(mounted.project, { directory: 'Story/data/', executableDirectory: 'Story/', distribution: 'editions/Story.zip' })
  assert.equal(Buffer.from(await mounted.resources.find((file) => file.name.endsWith('/startup.tjs'))!.read()).toString(), '"selected game"')
  assert.deepEqual(files.map((file) => file.name), originalNames)
  const replay = await prepareProject([...files].reverse(), { mode: 'root', ...mounted.project! }, reader, checkpoint, 'unrelated.tjs')
  assert.deepEqual(replay.project, mounted.project)
  const base = 'game-' + 'c'.repeat(64)
  assert.equal(await projectIdentity(base, replay.project), await projectIdentity(base, mounted.project))
  const none = [note, tools, documentation, bad]
  assert.deepEqual((await prepareProject(none, { mode: 'auto' }, reader, checkpoint)).project, { directory: '', executableDirectory: '' })
  await assert.rejects(prepareProject(files, { mode: 'auto', executable: 'broken.zip' }, reader, checkpoint), /ZIP/)
})

test('several normal ZIP games require an explicit package and retain confirmed game errors and cancellation', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const first = packed(distributionZip([member('First/data/boot.tjs', '"first"')]), 'first.zip'),
    second = packed(distributionZip([member('Second/data/boot.tjs', '"second"')]), 'second.zip'),
    note = packed(Buffer.from('editions'), 'README.txt'), files = [first, note, second]
  await assert.rejects(prepareProject(files, { mode: 'auto' }, reader, checkpoint, 'boot.tjs'),
    (error: unknown) => error instanceof Error && /多个 ZIP 游戏发行包/.test(error.message) && error.message.includes('first.zip') && error.message.includes('second.zip'))
  const selected = await prepareProject(files, { mode: 'auto', executable: 'SECOND.ZIP' }, reader, checkpoint, 'boot.tjs')
  assert.deepEqual(selected.project, { directory: 'Second/data/', executableDirectory: 'Second/', distribution: 'second.zip' })
  const ambiguousInside = packed(distributionZip([member('One/data/boot.tjs', '1'), member('Two/data/boot.tjs', '2')]), 'both.zip')
  await assert.rejects(prepareProject([note, ambiguousInside, first], { mode: 'auto' }, reader, checkpoint, 'boot.tjs'), /多个游戏/)
  const sfx = packed(Buffer.concat([Buffer.from('MZ inert prefix'), await ambiguousInside.source!.read(0, ambiguousInside.size)]), 'collection.exe')
  for (const [archive, name] of [[ambiguousInside, 'BOTH.ZIP'], [ambiguousInside, 'game://./both.zip'],
    [{ ...ambiguousInside, name: 'both.zipx' }, 'BOTH.ZIPX'],
    [sfx, 'game://./collection.exe']] as const) {
    const requested = copyProjectSelection({ mode: 'auto', executable: name, executableDirectory: 'two/' })
    assert.deepEqual(copyProjectSelection(requested), requested, 'UI and Worker normalization must retain the package address')
    const inputs = [note, first, archive], chosen = await prepareProject(inputs, requested, reader, checkpoint, 'boot.tjs')
    assert.deepEqual(chosen.project, { directory: 'Two/data/', executableDirectory: 'Two/', distribution: archive.name })
    assert.equal(Buffer.from(await chosen.resources.find((file) => file.name === 'Two/data/boot.tjs')!.read()).toString(), '2')
    const reopened = await prepareProject([...inputs].reverse(), { mode: 'root', ...chosen.project! }, reader, checkpoint, 'boot.tjs')
    assert.deepEqual(reopened.project, chosen.project)
    const identity = 'game-' + '9'.repeat(64)
    assert.equal(await projectIdentity(identity, reopened.project), await projectIdentity(identity, chosen.project))
  }
  await assert.rejects(prepareProject([note, ambiguousInside, first],
    { mode: 'auto', executable: 'both.zip', executableDirectory: 'Missing/' }, reader, checkpoint, 'boot.tjs'), /Project directory not found/)
  for (const [name, path] of [['both.zip', 'Two/both.zip'], ['both.zipx', 'Two/both.zipx'], ['Packages/both.zip', 'Two/Packages/both.zip'],
    ['Packages\\both.zip', 'Two/Packages/both.zip']] as const) {
    const localPackage = packed(distributionZip([member('startup.tjs', '"local package root"')]), path),
      requested = copyProjectSelection({ mode: 'auto', executable: name, executableDirectory: 'Two/' }),
      inputs = [ambiguousInside, note, localPackage],
      local = await prepareProject(inputs, requested, reader, checkpoint)
    assert.deepEqual(copyProjectSelection(requested), requested)
    assert.deepEqual(local.project, { directory: '', executableDirectory: '', distribution: path },
      'A relative ZIP found inside the program directory keeps its original outer-location meaning')
    assert.equal(Buffer.from(await local.resources[0]!.read()).toString(), '"local package root"')
    const explicit = await prepareProject(inputs, { mode: 'auto', executable: 'game://./both.zip', executableDirectory: 'Two/' }, reader, checkpoint, 'boot.tjs')
    assert.deepEqual(explicit.project, { directory: 'Two/data/', executableDirectory: 'Two/', distribution: 'both.zip' })
    assert.deepEqual((await prepareProject([...inputs].reverse(), { mode: 'root', ...local.project! }, reader, checkpoint)).project, local.project)
  }
  const missingAtRoot = packed(distributionZip([member('Two/data/startup.tjs', '"root fallback must not run"')]), 'Missing.zip')
  await assert.rejects(prepareProject([note, missingAtRoot, ambiguousInside],
    { mode: 'auto', executable: 'game://./Two/Missing.zip', executableDirectory: 'Two/' }, reader, checkpoint), /not found|not imported|未找到/)
  const otherPackage = packed(distributionZip([member('startup.tjs', '"other game"'),
    member('Missing.zip', distributionZip([member('startup.tjs', '"nested game"')]))]), 'Other.zip'), inspected: string[] = [],
    tracked = { ...reader, async open(resource: Resource, check: () => Promise<void>) {
      inspected.push(resource.name); return reader.open(resource, check)
    } }
  for (const name of ['Missing.zip', 'game://./Missing.zip', 'Missing.zipx', 'game://./Missing.zipx'])
    await assert.rejects(prepareProject([otherPackage], { mode: 'auto', executable: name }, tracked, checkpoint), /未找到指定的游戏发行包/)
  assert.deepEqual(inspected, [], 'A missing chosen package must not inspect the only other ZIP or its namesake inner ZIP')
  assert.deepEqual(copyProjectSelection({ mode: 'auto', executable: 'Tools/Story.exe', executableDirectory: 'Two/' }),
    { mode: 'auto', executable: 'game://./Two/Tools/Story.exe', executableDirectory: 'Two/' })
  const brokenGame = packed(distributionZip([member('Game/data/boot.tjs', '0'), member('assets.zip.001', 'a'), member('assets.zip.003', 'c')]), 'broken-game.zip')
  await assert.rejects(prepareProject([note, brokenGame, first], { mode: 'auto' }, reader, checkpoint, 'boot.tjs'), /缺少分卷 2/)
  const cancelled = new DOMException('Cancelled optional package read', 'AbortError'), aborting = { ...reader,
    async open(resource: Resource, check: () => Promise<void>) {
      if (resource === first) throw cancelled
      return reader.open(resource, check)
    } }
  await assert.rejects(prepareProject([note, first, second], { mode: 'auto' }, aborting, checkpoint, 'boot.tjs'), (error: unknown) => error === cancelled)
})

test('ordinary ZIP discovery does not displace loose native projects, XP3 inputs or an existing SFX choice', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const bytes = distributionZip([member('Wrapped/data/startup.tjs', '"zip game"')]), zip = packed(bytes, 'release.zip'),
    note = packed(Buffer.from('notes'), 'README.txt'), observed: string[] = [], tracked = { ...reader,
      async open(resource: Resource, check: () => Promise<void>) { observed.push(resource.name); return reader.open(resource, check) } }
  for (const native of [packed(Buffer.from('"loose"'), 'data/startup.tjs'),
    packed(xp3Fixture({ 'startup.tjs': '"native"' }).bytes, 'data.xp3'),
    packed(embedXp3(xp3Fixture({ 'startup.tjs': '"combined"' }).bytes), 'Novel.exe')]) {
    const baseline = await prepareProject([native, note], { mode: 'auto' }, reader, checkpoint)
    observed.length = 0
    const actual = await prepareProject([zip, native, note], { mode: 'auto' }, tracked, checkpoint)
    assert.deepEqual(actual.project, baseline.project); assert.deepEqual(observed, [])
    const base = 'game-' + 'e'.repeat(64)
    assert.equal(await projectIdentity(base, actual.project), await projectIdentity(base, baseline.project))
  }
  const unselected = packed(xp3Fixture({ 'startup.tjs': '42' }).bytes, 'patch.xp3')
  assert.equal((await prepareProject([zip, unselected, note], { mode: 'auto' }, tracked, checkpoint)).project?.distribution, undefined)
  const sfx = packed(Buffer.concat([Buffer.from('MZ inert prefix'), bytes]), 'Release.exe')
  observed.length = 0
  assert.equal((await prepareProject([zip, note, sfx], { mode: 'auto' }, tracked, checkpoint)).project?.distribution, 'Release.exe')
  assert.deepEqual(observed, [], 'the existing SFX choice is settled before ordinary sibling ZIPs are inspected')
})

test('distribution discovery preserves native startup priority, independent choices and saved project identity', async () => {
  const reader = createSessionArchiveReader(), opens: string[] = []
  const tracked = { ...reader, async open(resource: Resource, check: () => Promise<void>) {
    opens.push(resource.name); return reader.open(resource, check)
  } }
  const base = 'game-' + 'a'.repeat(64)
  const zip = packed(distributionZip(['Story/data.xp3', 'Story/data/startup.tjs', 'Story/content-data/startup.tjs',
    'Story/examples/A/startup.tjs', 'license.txt'].map((name) => member(name, 'fixture'))))
  try {
    const collection = await prepareProject([zip], { mode: 'collection' }, tracked, checkpoint)
    assert.deepEqual(collection.resources, [zip]); assert.equal(collection.project, undefined); assert.deepEqual(opens, [])
    const mount = await prepareProject([zip], { mode: 'auto' }, tracked, checkpoint)
    assert.deepEqual(mount.project, { executableDirectory: 'Story/', directory: 'Story/content-data/', distribution: 'release.ZIP' })
    assert.deepEqual(opens, ['release.ZIP'], 'Selection only needs the outer directory, including with a lower-priority data.xp3')
    assert.equal(mount.resources[0]?.name, 'Story/data.xp3')
    const replay = await prepareProject([zip], { mode: 'root', ...mount.project! }, tracked, checkpoint)
    assert.deepEqual(replay.project, mount.project)
    assert.equal(await projectIdentity(base, replay.project), await projectIdentity(base, mount.project))
    assert.notEqual(await projectIdentity(base, mount.project), await projectIdentity(base, {
      executableDirectory: 'Story/', directory: 'Story/content-data/',
    }))
    const two = packed(distributionZip([member('One/data.xp3', 'a'), member('Two/DATA/startup.tjs', 'b')]))
    await assert.rejects(prepareProject([two], { mode: 'auto' }, tracked, checkpoint), /多个游戏/)
    assert.equal((await prepareProject([two], { mode: 'auto', executableDirectory: 'two/' }, tracked, checkpoint)).project?.directory, 'Two/DATA/')
    const self = packed(distributionZip([member('Edition/Adventure.exe', embedXp3(xp3Fixture({ 'startup.tjs': '42' }).bytes))]))
    assert.deepEqual((await prepareProject([self], { mode: 'auto' }, tracked, checkpoint)).project,
      { directory: 'Edition/Adventure.exe>', executableDirectory: 'Edition/', distribution: self.name })
    await assert.rejects(prepareProject([], { mode: 'root', ...mount.project! }, tracked, checkpoint), /ZIP is missing/)
  } finally { reader.dispose() }
})

test('a named ZIP launcher resolves beside its game, and duplicate filenames require the program directory', async () => {
  const reader = createSessionArchiveReader()
  const launch = { mode: 'auto' as const, executable: 'story.exe' }
  const inputs = [member('Release/Story.EXE', 'launcher'), member('Release/Setup.exe', 'installer'), member('Release/data.xp3', 'game')]
  try {
    const zip = packed(distributionZip(inputs))
    const selected = (await prepareProject([zip], launch, reader, checkpoint)).project!
    assert.equal(selected.directory, 'Release/data.xp3>')
    assert.equal(selected.executable, 'game://./Release/Story.EXE')
    const ambiguous = packed(distributionZip([...inputs, member('Extras/Story.exe', 'demo')]))
    await assert.rejects(prepareProject([ambiguous], launch, reader, checkpoint), /程序所在目录/)
    const explicit = (await prepareProject([ambiguous], { ...launch, executableDirectory: 'Release/' }, reader, checkpoint)).project!
    assert.equal(explicit.executable, selected.executable)
  } finally { reader.dispose() }
})

test('a chosen inner launcher is found beside release notes without selecting unmatched packages or changing its saved identity', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const files = [member('Release/Game.exe', embedXp3(xp3Fixture({ 'startup.tjs': '42' }).bytes)),
    member('Release/Setup.exe', 'MZ inert setup'), member('Release/Game.cf', 'edition=chosen\r\n')],
    zip = packed(distributionZip(files), 'Story.zip'), note = packed(Buffer.from('Choose Game.exe'), 'Readme.txt'),
    manual = packed(distributionZip([member('Help.txt', 'Manual')]), 'Manual.zip'),
    other = packed(distributionZip([member('Bonus/startup.tjs', 'throw "wrong project";')]), 'Bonus.zip'),
    bad = packed(Buffer.from('not a ZIP'), 'Old.zip'), input = [manual, note, other, bad, zip],
    launch = { mode: 'auto' as const, executable: 'game.exe' },
    baseline = await prepareProject([zip], launch, reader, checkpoint),
    selected = await prepareProject(input, launch, reader, checkpoint)
  assert.deepEqual(selected.project, baseline.project)
  assert.deepEqual(selected.resources.map(({ name }) => name), files.map(({ name }) => name))
  assert.deepEqual((await prepareProject(input, { ...launch, executableDirectory: 'Release/' }, reader, checkpoint)).project,
    baseline.project, 'An explicit inner directory remains relative to the selected release')
  const reopened = await prepareProject([...input].reverse(), { mode: 'root', ...selected.project! }, reader, checkpoint)
  assert.deepEqual(reopened.project, selected.project)
  const identity = 'game-' + 'f'.repeat(64)
  assert.equal(await projectIdentity(identity, selected.project), await projectIdentity(identity, reopened.project))
  const sfx = packed(Buffer.concat([Buffer.from('MZ inert ZIP prefix'), distributionZip(files)]), 'Installer.exe')
  assert.deepEqual((await prepareProject([note, manual, sfx], launch, reader, checkpoint)).project,
    { ...baseline.project!, distribution: sfx.name })
  const duplicate = packed(distributionZip(files), 'Other-edition.zip')
  await assert.rejects(prepareProject([...input, duplicate], launch, reader, checkpoint),
    (error: unknown) => error instanceof Error && error.message.includes('多个发行包') &&
      error.message.includes(zip.name) && error.message.includes(duplicate.name))
  const ambiguous = packed(distributionZip([...files, member('Extras/Game.exe', 'MZ inert second launcher')]), 'Both.zip')
  await assert.rejects(prepareProject([note, ambiguous], launch, reader, checkpoint), /多个同名程序/)
  const payload = member('Release/Game.exe', embedXp3(xp3Fixture({ 'startup.tjs': '42' }).bytes)),
    damaged = packed(distributionZip([{ ...payload, crc: (payload.crc ^ 1) >>> 0 }]), 'Damaged.zip')
  await assert.rejects(prepareProject([note, manual, damaged], launch, reader, checkpoint), /CRC32/,
    'A package containing the chosen program retains its real payload error')
  await assert.rejects(prepareProject(input, { ...launch, executable: 'Missing.exe' }, reader, checkpoint), /not imported|未找到/)
  const loose = packed(embedXp3(xp3Fixture({ 'startup.tjs': '"loose chosen game"' }).bytes), 'Game.exe'), opened: string[] = [],
    tracked = { ...reader, async open(resource: Resource, check: () => Promise<void>) {
      opened.push(resource.name); return reader.open(resource, check)
    } }
  assert.deepEqual((await prepareProject([zip, note, loose], launch, tracked, checkpoint)).project,
    { directory: 'Game.exe>', executableDirectory: '' })
  assert.deepEqual(opened, [], 'A real loose launcher never starts optional ZIP discovery')
  const cancelled = new DOMException('Game selection cancelled', 'AbortError'), aborting = { ...reader,
    async open(resource: Resource, check: () => Promise<void>) {
      if (resource === zip) throw cancelled
      return reader.open(resource, check)
    } }
  await assert.rejects(prepareProject([note, zip], launch, aborting, checkpoint), (error: unknown) => error === cancelled)
})

test('a ZIP honors the same custom startup hint as its loose tree without selecting a bundled tools sample', async () => {
  const reader = createSessionArchiveReader(), base = 'game-' + 'b'.repeat(64)
  try {
    for (const [path, entry, directory, executableDirectory] of [
      ['boot.tjs', 'boot.tjs', '', ''],
      ['Release/boot.tjs', 'boot.tjs', 'Release/', 'Release/'],
      ['Release/DATA/Boot.TJS', 'boot.tjs', 'Release/DATA/', 'Release/'],
      ['Release/boot.tjs', 'game://./Release/boot.tjs', '', ''],
      ['Release/engine.xp3', 'engine.xp3>boot.tjs', 'Release/', 'Release/'],
    ] as const) {
      const inputs = [member(path, 'selected entry'), member('Release/Tools/startup.tjs', 'wrong nested sample'),
        member('Extras/Tools/startup.tjs', 'wrong sibling sample'), member('Readme.txt', 'Choose the boot.tjs entry')],
        zip = packed(distributionZip(inputs)), selected = await prepareProject([zip], { mode: 'auto' }, reader, checkpoint, entry),
        loose = inputs.map((file) => ({ name: file.name, size: 1, read: async () => new Uint8Array([0]) })),
        unpacked = await prepareProject(loose, { mode: 'auto' }, reader, checkpoint, entry)
      assert.deepEqual(selected.project, { directory, executableDirectory, distribution: zip.name })
      assert.deepEqual(unpacked.project, { directory, executableDirectory })
      assert.deepEqual(selected.resources.map((file) => file.name), inputs.map((file) => file.name))
      const replay = await prepareProject([zip], { mode: 'root', ...selected.project! }, reader, checkpoint, 'unrelated.tjs')
      assert.deepEqual(replay.project, selected.project)
      assert.equal(await projectIdentity(base, replay.project), await projectIdentity(base, selected.project))
    }
    const zip = packed(distributionZip([member('Release/boot.tjs', 'game'), member('Release/Tools/startup.tjs', 'sample')]))
    assert.equal((await prepareProject([zip], { mode: 'auto' }, reader, checkpoint)).project!.directory, 'Release/Tools/')
    assert.equal((await prepareProject([zip], { mode: 'auto', executableDirectory: 'Release/Tools/' }, reader, checkpoint, 'boot.tjs')).project!.directory, 'Release/Tools/')
    assert.deepEqual(await prepareProject([zip], { mode: 'collection' }, reader, checkpoint, 'boot.tjs'), { resources: [zip] })
    const outer = await prepareProject([zip], { mode: 'auto' }, reader, checkpoint, 'release.ZIP>Release/boot.tjs')
    assert.deepEqual(outer, { resources: [zip], project: { directory: '', executableDirectory: '' } })
    const frozen = await prepareProject([zip], { mode: 'root', directory: 'Release/', executableDirectory: 'Release/', distribution: zip.name },
      reader, checkpoint, 'release.ZIP>Release/boot.tjs')
    assert.equal(frozen.project!.distribution, zip.name, 'an existing frozen distribution takes precedence over new import hints')
    assert.equal(frozen.resources.some((file) => file.name === 'Release/boot.tjs'), true)
    const two = packed(distributionZip([member('One/boot.tjs', 'one'), member('Two/boot.tjs', 'two')]))
    await assert.rejects(prepareProject([two], { mode: 'auto' }, reader, checkpoint, 'boot.tjs'), /多个游戏/)
    const sibling = packed(distributionZip([member('Release/boot.tjs', 'game'),
      member('Release/Tools/startup.tjs', 'nested sample'), member('Extras/Tools/startup.tjs', 'sibling sample')]))
    for (const absentHint of ['startup.tjs', 'missing.tjs'])
      await assert.rejects(prepareProject([sibling], { mode: 'auto' }, reader, checkpoint, absentHint), /多个游戏/,
        'a default or unmatched hint must not select the unrelated custom entry')
    assert.equal((await prepareProject([sibling], { mode: 'auto', executableDirectory: 'Extras/Tools/' },
      reader, checkpoint, 'boot.tjs')).project!.directory, 'Extras/Tools/', 'an explicit program directory remains authoritative')
  } finally { reader.dispose() }
})

test('a chosen program directory selects its real ZIP game beside manuals and retains loose-directory priority and library identity', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const note = packed(Buffer.from('Choose Release/'), 'Readme.txt'),
    auxiliary = embedXp3(xp3Fixture({ 'startup.tjs': 'throw "nested auxiliary";' }).bytes)
  for (const [inputs, folder, entry, directory] of [
    [[member('Release/data/startup.tjs', '"game"'), member('Other/data/startup.tjs', '"other game"')], 'Release/', 'startup.tjs', 'Release/data/'],
    [[member('Release/Game.exe', embedXp3(xp3Fixture({ 'startup.tjs': '42' }).bytes)),
      member('Release/Setup.exe', 'MZ ordinary utility'), member('Release/Game.cf', 'edition=selected')], 'Release/', 'startup.tjs', 'Release/Game.exe>'],
    [[member('Release/Scripts/boot.tjs', '"custom game"')], 'Release/', 'scripts/boot.tjs', 'Release/'],
    [[member('Release/data/startup.tjs', '"game"')], 'Release/data/', 'startup.tjs', 'Release/data/'],
    [[member('Release/content-data/startup.tjs', '"game"')], 'Release/content-data/', 'startup.tjs', 'Release/content-data/'],
  ] as const) {
    const manual = packed(distributionZip([member(folder + 'Manual.txt', 'manual'),
        member(folder + 'Setup.exe', 'MZ ordinary utility'), member(folder + 'Tools/startup.tjs', 'throw "manual example";'),
        member(folder + 'data/Tools.exe', auxiliary), member(folder + 'content-data/data.xp3', xp3Fixture({ 'startup.tjs': '42' }).bytes)]), 'Manual.zip'),
      partial = packed(distributionZip([member(folder + 'asset.zip.001', 'a'), member(folder + 'asset.zip.003', 'c')]), 'Partial-manual.zip'),
      choice = { mode: 'auto' as const, executableDirectory: folder.toLowerCase() },
      game = packed(distributionZip([...inputs]), 'Game.zip'), sources = [manual, partial, note, game],
      baseline = await prepareProject([game], choice, reader, checkpoint, entry),
      selected = await prepareProject(sources, choice, reader, checkpoint, entry)
    assert.equal(selected.project?.directory, directory)
    assert.deepEqual(selected.project, baseline.project)
    assert.deepEqual(selected.resources.map((file) => file.name), inputs.map((file) => file.name))
    const reopened = await prepareProject([...sources].reverse(), { mode: 'root', ...selected.project! }, reader, checkpoint, entry)
    assert.deepEqual(reopened.project, selected.project)
    const identity = 'game-' + '7'.repeat(64)
    assert.equal(await projectIdentity(identity, reopened.project), await projectIdentity(identity, selected.project))
    const second = packed(distributionZip([...inputs]), 'Second-game.zip')
    await assert.rejects(prepareProject([...sources, second], choice, reader, checkpoint, entry),
      (error: unknown) => error instanceof Error && /多个发行包.*目录/.test(error.message) &&
        error.message.includes('Game.zip') && error.message.includes('Second-game.zip'))
    const loose = packed(Buffer.from('"installed game"'), folder + 'startup.tjs'), opened: string[] = [],
      tracked = { ...reader, async open(resource: Resource, check: () => Promise<void>) {
        opened.push(resource.name); return reader.open(resource, check)
      } }
    assert.deepEqual((await prepareProject([...sources, loose], choice, tracked, checkpoint)).project,
      { directory: folder, executableDirectory: folder })
    assert.equal(opened.length, 0, 'A real imported directory wins before inspecting any release ZIP')
  }
})

test('a multi-component relative startup address identifies the working directory of a wrapped release', async () => {
  const inputs = [member('Bundle/Story/DATA/Scripts/Boot.tjs', 'boot'), member('Extras/Tools/startup.tjs', 'sample')]
  const reader = createSessionArchiveReader()
  try {
    for (const [entry, directory, executableDirectory] of [
      ['scripts/boot.tjs', 'Bundle/Story/DATA/', 'Bundle/Story/'],
      ['data/scripts/boot.tjs', 'Bundle/Story/', 'Bundle/Story/'],
      ['Bundle/Story/DATA/Scripts/Boot.tjs', '', ''],
    ] as const) {
      const loose = inputs.map((input) => ({ name: input.name, size: input.size, read: async () => input.packed }))
      const tree = await prepareProject(loose, { mode: 'auto' }, reader, checkpoint, entry)
      const wrapped = await prepareProject([packed(distributionZip(inputs))], { mode: 'auto' }, reader, checkpoint, entry)
      assert.deepEqual(tree.project, { directory, executableDirectory })
      assert.deepEqual(wrapped.project, { directory, executableDirectory, distribution: 'release.ZIP' })
    }
    const two = packed(distributionZip([...inputs, member('Other/Scripts/boot.tjs', 'second')]))
    await assert.rejects(prepareProject([two], { mode: 'auto' }, reader, checkpoint, 'scripts/boot.tjs'), /多个匹配的入口脚本/)
    assert.equal((await prepareProject([two], { mode: 'auto', executableDirectory: 'Bundle/Story/' }, reader, checkpoint, 'scripts/boot.tjs')).project?.directory,
      'Bundle/Story/DATA/')
  } finally { reader.dispose() }
})

test('ZIP method 8 checks every byte before exposing a requested prefix and supports independent caller ranges', async () => {
  const reader = createSessionArchiveReader()
  try {
    const bytes = Buffer.alloc(2 * 1024 * 1024 + 23)
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 13 + (i >>> 13)) & 255
    const good = member('music.bin', bytes)
    const bad = packed(distributionZip([{ ...good, crc: (good.crc ^ 1) >>> 0 }]))
    const corrupt = (await reader.open(bad, checkpoint))!.entries[0]!
    await assert.rejects(corrupt.source!.read(0, 4), /ZIP CRC32 mismatch: music.bin/)
    await assert.rejects(corrupt.source!.read(bytes.length - 1, 1), /CRC32 mismatch/)
    const short = (await reader.open(packed(distributionZip([{ ...good, size: good.size + 1 }])), checkpoint))!.entries[0]!
    await assert.rejects(short.source!.read(0, 1), /ZIP decompressed size mismatch/)
    const item = (await reader.open(packed(distributionZip([good])), checkpoint))!.entries[0]!
    const offsets = [23, bytes.length - 39, 1024 * 1024 + 53, 0]
    const ranges = await Promise.all(offsets.map((offset) => item.source!.read(offset, 31)))
    for (const [i, offset] of offsets.entries())
      assert.deepEqual(Buffer.from(ranges[i]!), bytes.subarray(offset, offset + 31))
    ranges[0]!.fill(0)
    assert.deepEqual(Buffer.from(await item.source!.read(23, 31)), bytes.subarray(23, 54))
    reader.compact()
    assert.deepEqual(Buffer.from(await item.source!.read(7, 31)), bytes.subarray(7, 38))
    for (const file of ['8-stream1-local640-zip640.zip', '8-stream1-local641-zip640.zip', '8-stream1-local640-zip641.zip']) {
      const entry = (await reader.open(packed(zipFixture(file)), checkpoint))!.entries.find((item) => item.name === 'startup.tjs')!
      assert.deepEqual(await entry.source!.read(2, 19), (await entry.read()).slice(2, 21))
    }
  } finally { reader.dispose() }
})

for (const blocked of ['local header', 'compressed payload']) test(`retiring a ZIP decoder releases a pending ${blocked} read`, { timeout: 30000 }, async () => {
  const reader = createSessionArchiveReader(), item = member('music.wav', 'an authored piece of music'), zip = distributionZip([item])
  let hold = false, release!: () => void, entered!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve }), waiting = new Promise<void>((resolve) => { entered = resolve })
  const resource: Resource = { ...packed(zip), source: { size: zip.length, async read(at, n) {
    if (hold && at === (blocked === 'local header' ? 0 : 30 + Buffer.byteLength(item.name))) { entered(); await gate }
    return zip.subarray(at, at + n)
  } } }
  try {
    const file = (await reader.open(resource, checkpoint))!.entries[0]!
    hold = true
    const operation = file.source!.read(0, 4)
    await Promise.race([waiting, operation.then(() => { throw new Error('ZIP data read was never held') })])
    reader.dispose()
    await assert.rejects(operation, /disposed/)
  } finally { hold = false; release(); reader.dispose() }
})
