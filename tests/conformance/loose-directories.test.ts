import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { joinArchiveVolumes } from '../../src/backends/files/archive-volumes.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { copyImportDirectories } from '../../src/engine/storage/import-directories.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { projectIdentity } from '../../src/player/game-identity.ts'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const checkpoint = async () => {}
function file(name: string, bytes: Uint8Array): Resource {
  return { name, size: bytes.length,
    source: { size: bytes.length, read: async (at, length) => bytes.subarray(at, at + length) },
    read: async () => bytes.slice() }
}

test('loose game directories survive native and unpacked project selection, collection mode and frozen reopen', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const entry = Buffer.from('42'), directories = ['Release/Empty', 'Release/savedata/Chapters'],
    base = 'game-' + 'a'.repeat(64)
  for (const archived of [false, true]) {
    const files = [archived ? file('Release/data.xp3', xp3Fixture({ 'startup.tjs': entry }).bytes)
      : file('Release/startup.tjs', entry)],
      expected = { directory: archived ? 'Release/data.xp3>' : 'Release/', executableDirectory: 'Release/' },
      mount = await prepareProject(files, { mode: 'auto' }, reader, checkpoint, 'startup.tjs', undefined, undefined, directories)
    assert.deepEqual(mount.project, expected); assert.deepEqual(mount.directories, directories)
    assert.deepEqual(mount.resources, files, 'An empty directory is metadata, never a placeholder resource')
    const reopened = await prepareProject(files, { mode: 'root', ...mount.project! }, reader, checkpoint,
      'startup.tjs', undefined, undefined, directories)
    assert.deepEqual(reopened.project, expected); assert.deepEqual(reopened.directories, directories)
    assert.equal(await projectIdentity(base, reopened.project), await projectIdentity(base, mount.project))
    const collection = await prepareProject(files, { mode: 'collection' }, reader, checkpoint,
      'startup.tjs', undefined, undefined, directories)
    assert.equal(collection.project, undefined); assert.deepEqual(collection.resources, files)
    assert.deepEqual(collection.directories, directories)
    const selected = await prepareProject(files, { mode: 'root', directory: 'Release/Empty/', executableDirectory: 'Release/' },
      reader, checkpoint, 'game://./Release/' + (archived ? 'data.xp3>' : '') + 'startup.tjs', undefined, undefined, directories)
    assert.deepEqual(selected.project, { ...expected, directory: 'Release/Empty/' })
    const storage = new StorageResolver(expected.directory, false, reader, checkpoint)
    try {
      storage.mount(mount.resources, { directories: mount.directories })
      assert.deepEqual(await storage.listDirectory('Release/savedata/Chapters/'), {
        name: 'Release/savedata/Chapters/', entries: [], directories: [],
      })
      assert.equal(Buffer.from(await (await storage.resolveAsync('startup.tjs')).read()).toString(), '42')
      await assert.rejects(storage.listDirectory('Release/Absent/'), /not found/)
    } finally { storage.dispose() }
    // Native startup priority checks actual directories, including an empty
    // content-data directory, before data.xp3 or the program's loose root.
    const priority = await prepareProject(files, { mode: 'auto', executableDirectory: 'Release/' }, reader, checkpoint,
      'startup.tjs', undefined, undefined, ['Release/content-data'])
    assert.equal(priority.project?.directory, 'Release/content-data/')
    const legacy = await prepareProject(files, { mode: 'auto' }, reader, checkpoint)
    assert.deepEqual(legacy.project, expected); assert.equal(legacy.directories, undefined)
    assert.equal(await projectIdentity(base, mount.project), await projectIdentity(base, legacy.project))
  }
})

test('a selected ZIP retains its own empty directories without inheriting same-named host folders on launch or reopen', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const archive = file('Game.zip', distributionZip([
    member('Release/data.xp3', xp3Fixture({ 'startup.tjs': '42' }).bytes),
    directoryMember('Release/savedata/Chapters/'),
  ])), note = file('Readme.txt', Buffer.from('Import the game archive')),
    host = ['Release/OutsideOnly', 'Release/content-data', 'Release/savedata/Chapters'],
    expected = { directory: 'Release/data.xp3>', executableDirectory: 'Release/', distribution: 'Game.zip' }
  for (const selection of [{ mode: 'auto' as const }, { mode: 'auto' as const, executable: 'Game.zip' },
    { mode: 'root' as const, ...expected }]) {
    const mounted = await prepareProject([archive, note], selection, reader, checkpoint, 'startup.tjs', undefined, undefined, host)
    assert.deepEqual(mounted.project, expected)
    assert.deepEqual(mounted.resources.map(resource => resource.name), ['Release/data.xp3'])
    assert.deepEqual(mounted.directories, ['Release/savedata/Chapters'])
  }
  await assert.rejects(prepareProject([archive, note], { mode: 'root', ...expected, directory: 'Release/OutsideOnly/' },
    reader, checkpoint, 'startup.tjs', undefined, undefined, host), /Project directory not found/)
  const loose = file('Release/startup.tjs', Buffer.from('7')),
    selected = await prepareProject([archive, loose], { mode: 'root', directory: 'Release/', executableDirectory: 'Release/' },
      reader, checkpoint, 'startup.tjs', undefined, undefined, host)
  assert.deepEqual(selected.project, { directory: 'Release/', executableDirectory: 'Release/' })
  assert.deepEqual(selected.resources, [archive, loose]); assert.deepEqual(selected.directories, host)
})

test('joined archive names and installed patches cannot replace an imported directory with a same-named file', async t => {
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const bytes = xp3Fixture({ 'startup.tjs': '42' }).bytes,
    physical = [file('Release/data.xp3.002', bytes.subarray(32)), file('Release/data.xp3.001', bytes.subarray(0, 32))],
    joined = await joinArchiveVolumes(physical, checkpoint)
  assert.deepEqual(joined.map(resource => resource.name), ['Release/data.xp3'])
  for (const directory of ['Release/data.xp3', 'Release/data.xp3/Slots']) {
    // Both physical piece names can coexist with this real host folder. The
    // conflict arises only when the player creates the logical joined XP3.
    const directories = copyImportDirectories([directory], physical.map(resource => ({ path: resource.name })))
    assert.deepEqual(directories, [directory])
    for (const mode of ['auto', 'collection'] as const)
      await assert.rejects(prepareProject(joined, { mode }, reader, checkpoint, 'startup.tjs', undefined, undefined, directories),
        /directory collides with a file|directory is inside a file/)
  }
  const playable = await prepareProject(joined, { mode: 'auto' }, reader, checkpoint, 'startup.tjs',
    undefined, undefined, ['Release/Savedata'])
  assert.equal(playable.project?.directory, 'Release/data.xp3>')
  assert.deepEqual(playable.directories, ['Release/Savedata'])
  const splitRelease = file('Split.zip', distributionZip([
    member('Release/data.xp3.001', bytes.subarray(0, 32)), member('Release/data.xp3.002', bytes.subarray(32)),
    directoryMember('Release/data.xp3/Slots/'),
  ]))
  await assert.rejects(prepareProject([splitRelease], { mode: 'auto' }, reader, checkpoint), /directory is inside a file/)

  const patch = file('Extras/patch.xp3', xp3Fixture({ 'chapter.tjs': '7' }).bytes), externalPatches = [patch.name],
    files = [file('Release/data.xp3', bytes), patch],
    directories = copyImportDirectories(['Release/patch.xp3'], files.map(resource => ({ path: resource.name })))
  assert.deepEqual(directories, ['Release/patch.xp3'])
  await assert.rejects(prepareProject(files, { mode: 'auto', externalPatches }, reader, checkpoint,
    'startup.tjs', undefined, undefined, directories), /directory collides with a file/)
  for (const folder of ['Release/patch.xp3/Empty', 'Release/Savedata/Empty']) {
    const archive = file('Game.zip', distributionZip([member('Release/data.xp3', bytes), directoryMember(folder + '/')])),
      selection = { mode: 'auto' as const, executable: archive.name }
    const original = await prepareProject([archive], selection, reader, checkpoint)
    assert.deepEqual(original.directories, [folder])
    const patched = prepareProject([archive, patch], { ...selection, externalPatches }, reader, checkpoint)
    if (folder.startsWith('Release/patch.xp3/')) await assert.rejects(patched, /directory is inside a file/)
    else {
      const mounted = await patched
      assert.deepEqual(mounted.directories, [folder])
      assert.deepEqual(mounted.resources.map(resource => resource.name), ['Release/data.xp3', 'Release/patch.xp3'])
      assert.deepEqual(mounted.project?.externalPatches, externalPatches)
    }
  }
})
