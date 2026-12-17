import assert from 'node:assert/strict'
import test from 'node:test'
import type { DiscEntry, DiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { bootDiscPatches } from '../../src/engine/storage/boot-patches.ts'
import { copyGameProject } from '../../src/engine/storage/project.ts'

const step = async () => {}
const physical = (rows?: DiscEntry[]): DiscFilesystem => ({
  list: async () => rows,
  file: async () => undefined,
})
function edition(dir: string) {
  const at = 'file://./g/' + dir, calls: Array<[number, number]> = []
  const files: Resource[] = ['Extra.zip>語言/PATCH2.xp3', 'patch.xp3'].map((name, i) => ({
    name, size: 400 + i, source: { size: 400 + i, async read(offset, length) {
      calls.push([offset, length]); return new Uint8Array(length).fill(i + 1)
    } }, async read() { throw new Error('Unexpected whole XP3 read') },
  }))
  const game = copyGameProject({ bootDisc: 'Disc.cue', executableDirectory: at, directory: at + 'data.xp3>',
    externalPatches: files.map(file => file.name) })!
  return { game, files, calls }
}

for (const dir of ['', 'Épisode/Story/']) test('boot patches list and read only the selected program directory ' + (dir || '/'), async () => {
  const { game, files, calls } = edition(dir), patches = bootDiscPatches(game, [...files].reverse())!
  const original = [{ name: 'Patch.XP3', size: 34, directory: false }, { name: 'Art', size: 0, directory: true }],
    disc = physical(original), patched = await patches.view(disc, step)
  assert.equal(patches.drive, 'G'); assert.equal(patches.medium, 'Disc.cue')
  assert.equal(patched, await patches.view(disc, step))
  assert.deepEqual(await patched.list(dir.toUpperCase()), [
    { name: 'Patch.XP3', size: 401, directory: false }, original[1], { name: 'PATCH2.xp3', size: 400, directory: false },
  ])
  assert.equal(await patched.list(dir + 'Art'), original)
  assert.equal(await patched.file(dir + 'Art/patch.xp3'), undefined)
  assert.equal(await patched.file(dir + 'patch3.xp3'), undefined)
  assert.equal(await disc.file(dir + 'patch.xp3'), undefined)
  assert.equal(original[0]!.size, 34)
  const first = await patched.file(dir + 'patch.xp3'), second = await patched.file(dir + 'Temp/../patch2.xp3')
  assert(first && second)
  assert.equal(await patched.file(dir.toLowerCase() + 'PATCH.XP3'), first)
  assert.deepEqual(calls, [])
  assert.deepEqual(await first.read(19, 2), Uint8Array.of(2, 2))
  assert.deepEqual(await second.read(32, 2), Uint8Array.of(1, 1))
  assert.deepEqual(calls, [[19, 2], [32, 2]])
  await assert.rejects(first.read(400, 2), /outside valid range/)
  await assert.rejects(patched.file('../patch.xp3'), /disc root/)
})

test('a saved optical edition rejects absent, conflicting or mismatched patch sources', async () => {
  const { game, files } = edition('Game/'), patch = { name: 'PATCH.XP3', directory: false, size: 3 }
  assert.throws(() => bootDiscPatches(game), /不一致/)
  assert.throws(() => bootDiscPatches(game, [files[0]!, files[0]!]), /不一致/)
  assert.throws(() => bootDiscPatches(undefined, files), /未选择/)
  const patches = bootDiscPatches(game, files)!
  await assert.rejects(patches.view(physical(), step), /找不到/)
  await assert.rejects(patches.view(physical([{ ...patch, directory: true }]), step), /冲突/)
  await assert.rejects(patches.view(physical([patch, { ...patch, name: 'patch.xp3' }]), step), /冲突/)
  const disc = physical([patch])
  await assert.rejects(patches.view(disc, async () => { throw new Error('interrupted') }), /interrupted/)
  assert.equal((await (await patches.view(disc, step)).list('Game'))?.length, 2)
})
