import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { importSources } from '../../src/backends/files/import-resources.ts'
import { LocalGameSource, resolveFiles, type SourceFile } from '../../src/backends/files/source-files.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { gameIdentity } from '../../src/player/game-identity.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const step = async () => {}
const hex = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')
type Input = { path: string; bytes: Uint8Array; remote?: string }

// Reconstruct the persisted identity directly from the original input. In
// particular the ordering is on the unslashed path, before normalization.
function expected(input: Input[]) {
  const rows = [...input].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    .map(({ path, bytes, remote }) => {
      const size = bytes.length
      path = path.replaceAll('\\', '/')
      if (remote !== undefined) return { path, size, sample: '', remote }
      const sample = hex(Buffer.concat([bytes.subarray(0, 65536), bytes.subarray(Math.max(65536, size - 65536))]))
      return { path, size, sample }
    })
  return 'game-' + hex(JSON.stringify(rows))
}

test('local, borrowed and remote files keep the previous save namespace at every sample boundary', async () => {
  const paths = ['話.txt', 'a\\b', 'a0', 'A', 'B', 'a/b', 'same', 'same', 'z']
  const input: Input[] = [0, 11, 65535, 65536, 65537, 131071, 131072, 131073, 400011].map((length, i) =>
    ({ path: paths[i]!, bytes: Uint8Array.from({ length }, (_, at) => (at * 7 + i) & 255) }))
  const files = await resolveFiles(input.map(({ path, bytes }) => ({ path, blob: new Blob([Uint8Array.from(bytes)]) })), step)
  const reads: [number, number, number][] = []
  for (const [i, { source }] of files.entries()) {
    const read = source.read.bind(source)
    source.read = (offset, length) => { reads.push([i, offset, length]); return read(offset, length) }
  }
  const remote = 'https://assets.example.org/files.dat#version-3', bytes = new Uint8Array(99)
  input.push({ path: 'a3', bytes, remote })
  files.push({ path: 'a3', remoteIdentity: remote, source: { size: bytes.length, async read() { throw new Error('remote read') } } })
  let busy = false
  for (const length of [23, 65537]) {
    const path = 'shared' + length, backing = new Uint8Array(length + 10).fill(17)
    backing.fill(4, 5, length + 5)
    input.push({ path, bytes: backing.subarray(5, length + 5) })
    files.push({ path, source: { size: length, async read(offset, count) {
      assert.equal(busy, false)
      assert(count <= 65536)
      busy = true
      await Promise.resolve()
      busy = false
      return backing.subarray(offset + 5, offset + 5 + count)
    } } })
  }
  assert.equal(await gameIdentity(files), expected(input))
  assert.deepEqual(reads.sort((a, b) => a[0] - b[0]), [
    [0, 0, 0], [1, 0, 11], [2, 0, 65535], [3, 0, 65536], [4, 0, 65537], [5, 0, 131071],
    [6, 0, 131072], [7, 0, 65536], [7, 65537, 65536], [8, 0, 65536], [8, 334475, 65536],
  ])
  assert.equal(await gameIdentity([]), expected([]))
})

test('cancellation and failures drain the four admitted Blob reads before releasing ownership', async () => {
  for (const fail of [false, true]) {
    const active = new Set<number>(), admitted: number[] = [], completed: number[] = []
    let release!: () => void, full!: () => void, cancelled = false, done = false
    const gate = new Promise<void>(yes => { release = yes }), ready = new Promise<void>(yes => { full = yes })
    const files: SourceFile[] = Array.from({ length: 9 }, (_, i) => {
      const source = new LocalGameSource(new Blob([new Uint8Array(131073)]))
      source.read = async (offset, length) => {
        assert.equal(offset, 0)
        admitted.push(i); active.add(i)
        if (active.size === 4) full()
        try {
          if (i !== 3) await gate
          if (fail && (i === 3 || i === 0)) throw new Error('failed file ' + i)
          return new Uint8Array(length)
        } finally { active.delete(i); completed.push(i) }
      }
      return { path: 'file-' + i, source }
    })
    const saving = gameIdentity(files.reverse(), async () => {
      assert.equal(active.size, 0)
      if (cancelled) throw new Error('cancelled')
    }).finally(() => { done = true })
    const rejected = assert.rejects(saving, fail ? /failed file 0/ : /cancelled/)
    await ready
    await new Promise<void>(yes => setImmediate(yes))
    assert.equal(done, false)
    assert.deepEqual(admitted, [0, 1, 2, 3])
    assert.deepEqual(completed, [3])
    cancelled = true
    release()
    await rejected
    assert.equal(active.size, 0)
    assert.deepEqual(admitted, [0, 1, 2, 3])
    assert.equal(completed.length, 4)
  }
})

test('the 301-file startup reuses only immutable signature bytes and still finds a renamed package', async () => {
  const input: Input[] = [{ path: '本編.bin', bytes: xp3Fixture({
    'startup.tjs': '42', 'Scripts/Story.tjs': 'read the story',
  }, { compressed: true }).bytes }, ...Array.from({ length: 300 }, (_, i) => ({
    path: 'notes-' + i + '.txt', bytes: Buffer.from(i ? 'ordinary loose game file ' + i : 'tiny'),
  }))]
  const files = await resolveFiles(input.map(({ path, bytes }) => ({ path, blob: new Blob([Uint8Array.from(bytes)]) })), step)
  let looseReads = 0, checkpointing = false
  for (const { source } of files.slice(1)) {
    const read = source.read.bind(source)
    source.read = (offset, length) => { looseReads++; return read(offset, length) }
  }
  assert.equal(await gameIdentity([...files].reverse(), async () => {
    assert.equal(checkpointing, false)
    checkpointing = true
    await Promise.resolve()
    checkpointing = false
  }), expected(input))
  assert.equal(looseReads, 300)
  const resources = await importSources(files, step, { lazyArchives: true })
  const reader = createSessionArchiveReader(), resolver = new StorageResolver('', true, reader)
  try {
    reader.useLowMemory()
    const prefix = resources[0]!.source!, tiny = resources[1]!.source!, ordinary = resources[2]!.source!
    const copy = await prefix.read(0, 11)
    assert.equal(copy.buffer.byteLength, 11)
    copy.fill(0)
    assert.deepEqual([...await prefix.read(0, 11)], [...input[0]!.bytes.subarray(0, 11)])
    assert.equal(Buffer.from(await tiny.read(0, 4)).toString(), 'tiny')
    assert.equal(Buffer.from(await ordinary.read(0, 2)).toString(), 'or')
    assert.equal(looseReads, 300)
    resolver.mount(resources)
    assert.equal((await resolver.resolveAsync('STARTUP.TJS')).name, '本編.bin>startup.tjs')
    resolver.addAutoPath('scripts/')
    const story = await resolver.resolveAsync('story.TJS')
    assert.equal(story.name, '本編.bin>Scripts/Story.tjs')
    assert.equal(Buffer.from(await story.read()).toString(), 'read the story')
    for (let i = 0; i < 100; i++) assert.equal(await resolver.lookupAsync('missing-' + i + '.ogg'), undefined)
    assert.equal((await resolver.listDirectory('')).entries.length, 301)
    assert.equal(looseReads, 300)
    assert.equal(Buffer.from(await ordinary.read(0, 12)).toString(), 'ordinary loo')
    assert.equal(Buffer.from(await ordinary.read(1, 2)).toString(), 'rd')
    assert.equal(Buffer.from(await resources[1]!.read()).toString(), 'tiny')
    assert.equal(looseReads, 303)
    await assert.rejects(tiny.read(0, 5), /outside valid range/)
    await assert.rejects(tiny.read(0, -1), /outside valid range/)
    await assert.rejects(tiny.read(0, 1.5), /outside valid range/)
  } finally { resolver.dispose(); reader.dispose() }
})

test('metadata-only remote identities and unverified providers never seed local prefixes', async () => {
  let reads = 0
  const files = await resolveFiles([{ path: 'reference.dat', blob: new Blob(['original file']) }], step)
  const source = files[0]!.source, read = source.read.bind(source)
  source.read = (offset, length) => { reads++; return read(offset, length) }
  files[0]!.remoteIdentity = 'remote'
  await gameIdentity(files)
  assert.equal(reads, 0)
  const [file] = await importSources(files, step, { lazyArchives: true })
  await file!.source!.read(0, 11)
  assert.equal(reads, 1)
  const raw = { path: 'voice.dat', source: { size: 24, async read(_offset: number, count: number) {
    if (++reads > 2) throw new Error('lease expired')
    return new Uint8Array(count)
  } } }
  await gameIdentity([raw])
  const [leased] = await importSources([raw], step, { lazyArchives: true })
  await assert.rejects(leased!.source!.read(0, 11), /lease expired/)
})
