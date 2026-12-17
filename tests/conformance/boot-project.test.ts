import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { selectBootDisc } from '../../src/engine/storage/boot-disc.ts'
import { selectProjectLazy } from '../../src/engine/storage/project.ts'
import { normalizeSystemDataPath } from '../../src/engine/system/environment.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import { gameSettings } from '../../src/player/library/records.ts'
import { discBootInput, nestedBootDiscInput, nestedBootEntry } from '../helpers/disc-boot.ts'

function media(name: string, bytes: Uint8Array, reads: number[] = []): Resource {
  return { name, size: bytes.length, source: { size: bytes.length, read: async (at, length) => {
    reads.push(length)
    return bytes.subarray(at, at + length)
  } }, read: async () => {
    if (/\.iso$/i.test(name)) throw new Error('A complete boot image was requested')
    return bytes
  } }
}
const step = async () => {}
const base = 'game-' + 'a'.repeat(64)

test('a named original KAG project on a Joliet disc keeps its optical root and book location after reopening', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const directory = new URL('../../out/verification/disc-volumes/', import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL('boot-manifest.json', directory), 'utf8')) as {
    complete: boolean; commit: string; namedProject: { name: string; sha256: string; independentlyExtracted: string[] }
  }
  assert(manifest.complete)
  if (process.env.GITHUB_SHA) assert.equal(manifest.commit, process.env.GITHUB_SHA)
  const record = manifest.namedProject
  assert.equal(record.name, 'boot-named.iso')
  assert(record.independentlyExtracted.includes('/DiscGame/Novel.xp3'))
  const bytes = readFileSync(new URL(record.name, directory))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256)
  const image = media(record.name, bytes), mapping = [{ drive: 'G', cue: record.name }]
  const selected = await prepareProject([image], { mode: 'auto' }, reader, step, 'startup.tjs', mapping)
  assert.deepEqual(selected.project, { bootDisc: record.name, directory: 'file://./g/discgame/novel.xp3>',
    executableDirectory: 'file://./g/discgame/' })
  const explicit = await prepareProject([image], { mode: 'auto', executable: 'G:/DiscGame/Novel.xp3' }, reader, step, 'startup.tjs', mapping)
  assert.deepEqual(explicit.project, selected.project)
  for (const entry of ['G:/DiscGame/Novel.xp3>startup.tjs', 'file://./g/discgame/novel.xp3>startup.tjs']) {
    const fromEntry = await prepareProject([image], { mode: 'auto' }, reader, step, entry, mapping)
    assert.deepEqual(fromEntry.project, selected.project)
    assert.equal(await projectIdentity(base, fromEntry.project), await projectIdentity(base, selected.project))
    assert(fromEntry.configFiles?.some(file => file.name === 'file://./g/discgame/story.cf'))
    assert(fromEntry.configFiles?.some(file => file.name === 'file://./g/discgame/msgmap.tjs'))
  }
  await assert.rejects(prepareProject([image], { mode: 'auto' }, reader, step, 'G:/Other/Novel.xp3>startup.tjs', mapping),
    /没有找到 KRKR2 游戏入口/)
  const scenario = await prepareProject([image], { mode: 'root', directory: 'scenario/', executable: 'G:/DiscGame/Novel.xp3' },
    reader, step, 'first.ks', mapping)
  assert.deepEqual(scenario.project, { ...selected.project, directory: 'file://./g/discgame/novel.xp3>scenario/' })
  const movedScenario = await prepareProject([image], { mode: 'root', ...scenario.project! }, reader, step, 'first.ks',
    [{ drive: 'H', cue: record.name }])
  assert.equal(movedScenario.project?.directory, 'file://./h/discgame/novel.xp3>scenario/')
  assert.equal(await projectIdentity(base, scenario.project), await projectIdentity(base, movedScenario.project))
  const reopened = await prepareProject([image], { mode: 'root', ...selected.project! }, reader, step, 'startup.tjs',
    [{ drive: 'H', cue: record.name }])
  assert.equal(reopened.project?.directory, 'file://./h/discgame/novel.xp3>')
  assert.equal(await projectIdentity(base, selected.project), await projectIdentity(base, reopened.project))
})

test('a single boot disc opens in collection and automatic mode without replacing an installed game', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const reads: number[] = [], { files } = discBootInput(false), image = media('Disc1.ISO', files[0]!.buffer, reads)
  const expected = { bootDisc: 'Disc1.ISO', directory: 'file://./d/discgame/data.xp3>', executableDirectory: 'file://./d/discgame/' }
  for (const mode of ['collection', 'auto'] as const) {
    const mounted = await prepareProject([image], { mode }, reader, step)
    assert.deepEqual(mounted.project, expected); assert.equal(mounted.resources[0], image)
  }
  assert(reads.length > 0 && Math.max(...reads) <= 65536)
  reads.length = 0
  const installed = media('data.xp3', Uint8Array.of(1))
  const loose = await prepareProject([installed, image], { mode: 'auto' }, reader, step)
  assert.deepEqual(loose.project, { directory: 'data.xp3>', executableDirectory: '' })
  assert.deepEqual(reads, [])
  assert.equal(normalizeSystemDataPath(undefined, expected.executableDirectory), 'savedata/')
  assert.equal(normalizeSystemDataPath('$(exepath)/slots', expected.executableDirectory), 'slots/')
  const nonGame = media('plain.iso', readFileSync(new URL('../../out/verification/disc-volumes/plain.iso', import.meta.url)))
  assert.equal((await prepareProject([nonGame], { mode: 'collection' }, reader, step)).project, undefined)
})

test('CUE plus its data file is one game; a second distinct disc requires a choice; a saved disc follows its new letter', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const original = discBootInput(true).files.map(({ name, buffer }) => media('media/' + name, buffer))
  const source = media('second.iso', discBootInput(false).files[0]!.buffer)
  const automatic = await prepareProject(original, { mode: 'auto' }, reader, step)
  assert.equal(automatic.project?.bootDisc, 'media/boot.cue')
  const both = [...original, source]
  await assert.rejects(prepareProject(both, { mode: 'auto' }, reader, step), /多张可启动/)
  const selected = await prepareProject(both, { mode: 'auto', executable: 'media/boot.cue' }, reader, step, 'startup.tjs',
    [{ drive: 'G', cue: 'media/boot.cue' }, { drive: 'H', cue: 'second.iso' }])
  assert.equal(selected.project?.directory, 'file://./g/discgame/data.xp3>')
  const replay = await prepareProject(both, { mode: 'root', ...selected.project! }, reader, step, 'startup.tjs',
    [{ drive: 'J', cue: 'media/boot.cue' }])
  assert.equal(replay.project?.directory, 'file://./j/discgame/data.xp3>')
  assert.equal(await projectIdentity(base, selected.project), await projectIdentity(base, replay.project))
  assert.equal(gameSettings({ title: 'CD', entry: 'G:/DiscGame/data.xp3>startup.tjs', backend: 'auto' },
    selected.project).entry, 'file://./g/discgame/data.xp3>startup.tjs')
  const alternate = await prepareProject(both, { mode: 'auto', executable: 'SECOND.ISO' }, reader, step)
  assert.notEqual(await projectIdentity(base, selected.project), await projectIdentity(base, alternate.project))
  await assert.rejects(prepareProject([source], { mode: 'root', ...selected.project! }, reader, step), /找不到启动光盘/)
  await assert.rejects(prepareProject(both, { mode: 'root', ...selected.project! }, reader, step, 'startup.tjs', []), /没有绑定/)
})

test('a frozen optical working root with only a nested startup keeps actual directory evidence without rescanning descendants', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const { files } = nestedBootDiscInput(), input = files[0]!, reads: number[] = [],
    image = media(input.name, input.buffer, reads), mapping = [{ drive: 'G', cue: input.name }],
    opened = await prepareProject([image], { mode: 'auto' }, reader, step, nestedBootEntry, mapping)
  assert.deepEqual(opened.project, { bootDisc: input.name, directory: 'file://./g/discgame/data/',
    executableDirectory: 'file://./g/discgame/' })
  const frozen = { mode: 'root' as const, ...opened.project! }
  let selections = 0
  const shallow = await selectBootDisc([image], frozen, mapping, reader, step, reader.decodeText,
    async (listed, choice, directories) => {
      selections++
      assert.deepEqual(new Set(directories), new Set(['discgame/data/', 'discgame/']))
      assert(listed.some(file => file.name.toLowerCase() === 'discgame/story.exe'))
      assert(listed.some(file => file.name.toLowerCase() === 'discgame/story.cf'))
      assert(!listed.some(file => file.name.toLowerCase().startsWith('discgame/data/')),
        'Reopening a frozen root reads its directory listing, not the nested script or engine archive')
      await assert.rejects(selectProjectLazy(listed, choice, reader, step), /Project directory not found/,
        'The listed files alone cannot establish this working directory')
      return selectProjectLazy(listed, choice, reader, step, undefined, directories)
    })
  assert.equal(selections, 1); assert.deepEqual(shallow?.project, opened.project)
  const replay = await prepareProject([image], frozen, reader, step, nestedBootEntry, mapping)
  assert.deepEqual(replay.project, opened.project)
  for (const mount of [opened, replay]) {
    const config = mount.configFiles?.find(file => file.name === 'file://./g/discgame/story.cf')
    assert(config)
    assert.equal(Buffer.from(await config.read()).toString(), 'disc-edition=pressing\r\n')
  }
  const moved = await prepareProject([image], frozen, reader, step, nestedBootEntry, [{ drive: 'H', cue: input.name }])
  assert.deepEqual(moved.project, { ...opened.project, directory: 'file://./h/discgame/data/',
    executableDirectory: 'file://./h/discgame/' })
  assert.equal(await projectIdentity(base, moved.project), await projectIdentity(base, opened.project))
  assert(reads.length > 0 && Math.max(...reads) <= 65536, 'The normal boot/reopen route keeps disc reads bounded')
})

test('optical project selection accepts a listed empty root but rejects an absent frozen root', async (t) => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const input = nestedBootDiscInput().files[0]!, image = media(input.name, input.buffer),
    empty = { mode: 'root' as const, bootDisc: input.name, directory: 'file://./d/discgame/empty/',
      executableDirectory: 'file://./d/discgame/empty/' }
  let selections = 0
  const observed = await selectBootDisc([image], empty, undefined, reader, step, reader.decodeText,
    async (files, choice, directories) => {
      selections++; assert.deepEqual(files, []); assert.deepEqual(directories, ['discgame/empty/'])
      return selectProjectLazy(files, choice, reader, step, undefined, directories)
    })
  assert.equal(selections, 1)
  const prepared = await prepareProject([image], empty, reader, step, nestedBootEntry)
  assert.deepEqual(prepared.project, observed?.project)
  assert.deepEqual(prepared.project, { bootDisc: input.name, directory: empty.directory,
    executableDirectory: empty.executableDirectory })
  await assert.rejects(prepareProject([image], { ...empty, directory: 'file://./d/discgame/absent/',
    executableDirectory: 'file://./d/discgame/' }, reader, step, nestedBootEntry), /Project directory not found/)
})
