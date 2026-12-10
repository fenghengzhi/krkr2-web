import assert from 'node:assert/strict'
import test from 'node:test'
import { copyLibraryFile, hashBlock, type LibraryCopyCheckpoint, type LibraryWriter } from '../../src/backends/files/opfs-library.ts'
import { LIBRARY_BLOCK_BYTES as block, summary, validateRecord, type LibraryRecord, type LibraryDownloadRecord } from '../../src/player/library/records.ts'
import { LibraryService } from '../../src/player/library/service.ts'
import { BlobSource } from '../../src/backends/files/blob-source.ts'
import { gameIdentity, projectIdentity } from '../../src/player/game-identity.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { copyImportDirectories } from '../../src/engine/storage/import-directories.ts'
import { importSources } from '../../src/backends/files/import-resources.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { resolveFiles } from '../../src/backends/files/source-files.ts'
import type { GameProject } from '../../src/engine/storage/project.ts'
import type { GameFile } from '../../src/protocol/session.ts'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'
import { httpServer } from '../helpers/http-server.ts'

/** A fresh handle per attempt, with only flush() surviving abrupt closure. */
function disk(size: number) {
  const durable = new Uint8Array(size)
  let committedSize = 0
  return { durable, open() {
    const buffer = durable.slice()
    let length = committedSize
    const handle: LibraryWriter = {
      truncate(end) { if (end < length) buffer.fill(0, end, length); length = end },
      getSize() { return length },
      write(bytes, { at }) {
        const n = Math.min(bytes.length, 65536)
        buffer.set(bytes.subarray(0, n), at); length = Math.max(length, at + n)
        return n
      },
      read(bytes, { at }) {
        const n = Math.min(bytes.length, 8192, Math.max(0, length - at))
        bytes.set(buffer.subarray(at, at + n))
        return n
      },
      flush() { durable.set(buffer); committedSize = length },
      close() {},
    }
    return handle
  } }
}

test('a restarted download rechecks disk blocks, repairs corrupted bytes and fetches only remaining ranges', async () => {
  const bytes = Uint8Array.from({ length: 3 * block + 7 }, (_, at) => (at >>> 20) + 1),
    file = disk(bytes.length), saved = new Map<number, string>(), reads: number[] = []
  let failure = true
  const source = { path: 'game.xp3', remoteIdentity: 'pinned', source: { size: bytes.length, async read(at: number, length: number) {
    reads.push(at)
    if (failure && at === 2 * block) throw new Error('connection lost')
    return bytes.slice(at, at + length)
  } } }
  const checkpoint: LibraryCopyCheckpoint = {
    hashes: saved, async save(index, hash) {
      // A durable checkpoint always describes already-flushed bytes.
      assert.equal(await hashBlock(file.durable.slice(index * block, (index + 1) * block)), hash)
      saved.set(index, hash)
    },
  }
  const signal = new AbortController().signal
  await assert.rejects(copyLibraryFile(source, file.open(), signal, () => {}, checkpoint), /connection lost/)
  assert.deepEqual([...saved.keys()], [0, 1])
  file.durable[block + 3] = 99
  failure = false; reads.length = 0
  let reused = 0
  const result = await copyLibraryFile(source, file.open(), signal, (n, fromDisk) => { if (fromDisk) reused += n }, checkpoint)
  assert.equal(reused, block)
  assert.deepEqual(reads, [block, 2 * block, 3 * block])
  assert.deepEqual(file.durable, bytes)
  assert.deepEqual(result.hashes, [...saved.values()])
  reads.length = 0; reused = 0
  await copyLibraryFile(source, file.open(), signal, (n, fromDisk) => { if (fromDisk) reused += n }, checkpoint)
  assert.equal(reused, bytes.length); assert.deepEqual(reads, [])
})

test('durable bytes without a committed hash and unchecked local inputs are fetched again', async () => {
  const bytes = Uint8Array.of(10, 20, 30), file = disk(bytes.length), saved = new Map<number, string>()
  let reads = 0
  const source = { path: 'data', source: { size: bytes.length, async read() { reads++; return bytes.slice() } } }
  const signal = new AbortController().signal
  await assert.rejects(copyLibraryFile(source, file.open(), signal, () => {}, {
    hashes: saved, async save() { throw new Error('checkpoint was interrupted') },
  }), /checkpoint was interrupted/)
  assert.deepEqual(file.durable, bytes); assert.equal(reads, 1)
  await copyLibraryFile(source, file.open(), signal, () => {}, { hashes: saved, async save(n, hash) { saved.set(n, hash) } })
  assert.equal(reads, 2)
  bytes[0] = 42
  await copyLibraryFile(source, file.open(), signal, () => {})
  assert.equal(reads, 3); assert.deepEqual(file.durable, bytes)
})

test('reselecting mixed game inputs reuses the pinned remote block and recopies unsampled local edits', async () => {
  const local = new Uint8Array(200000), remote = Buffer.alloc(block + 23, 9)
  let interrupt = true
  const server = await httpServer({ '/voice': { bytes: remote, etag: '"one"', intercept(req, res) {
    if (!interrupt || !req.headers.range?.startsWith('bytes=1048576-')) return false
    res.writeHead(503).end(); return true
  } } })
  const url = server.url + '/voice', remoteIdentity = JSON.stringify([url, url, '"one"'])
  const entries = new Map<number, ReturnType<typeof disk>>(), hashes = new Map<number, string>()
  let pending: LibraryDownloadRecord | undefined, published: LibraryRecord | undefined
  // Storage transactions and real cross-tab locks are exercised in the
  // browser. This isolates the mixed-source policy through importGame itself.
  const index: ConstructorParameters<typeof LibraryService>[0] = {
    async catalog() { return { games: published ? [published] : [], downloads: pending ? [pending] : [] } },
    async get() { assert(published); return published },
    async startDownload(record, request) { assert.equal(request, undefined); pending = record },
    async requestFor() { throw new Error('Supply local files again') },
    async hashes(_id, file) { assert.equal(file, 1); return new Map(hashes) },
    async saveHash(_id, file, index, hash) { assert.equal(file, 1); hashes.set(index, hash) },
    async put(record) { published = record; pending = undefined; hashes.clear() },
    async remove() { throw new Error('Unexpected deletion') },
  }
  const service = new LibraryService(index, {
    async write(_id, index, source, signal, progress, checkpoint) {
      const entry = entries.get(index) ?? disk(source.source.size)
      entries.set(index, entry)
      if (index === 0) assert.equal(checkpoint, undefined)
      return copyLibraryFile(source, entry.open(), signal, progress, checkpoint)
    },
    async sources(_id, records) {
      return records.map((record, i) => ({ path: record.path, remoteIdentity: record.remoteIdentity,
        source: new BlobSource(new Blob([Uint8Array.from(entries.get(i)!.durable)])) }))
    },
    async recover() {}, async remove() { throw new Error('Durable copy was discarded') },
  }, { request: async (_name: string, _options: unknown, task: () => Promise<unknown>) => task() } as unknown as LockManager,
  { async estimate() { return {} }, async persisted() { return false } })
  const signal = new AbortController().signal
  try {
    const blob = new Blob([local]), identity = await gameIdentity([
      { path: 'local.bin', source: new BlobSource(blob) },
      { path: 'voice.bin', source: new BlobSource(new Blob([Uint8Array.from(remote)])), remoteIdentity },
    ])
    const options = { operation: 'first', title: 'Voices', entry: 'startup.tjs', backend: 'auto' as const, expectedGameId: identity }
    const files = (localBlob: Blob) => [{ path: 'local.bin', blob: localBlob }, { path: 'voice.bin', url }]
    await assert.rejects(service.importGame({ ...options, files: files(blob), directories: ['Savedata/Before'] }, signal, () => {}), /503/)
    const [draft] = (await index.catalog()).downloads
    assert(draft); assert.equal(draft.reopenable, false); assert.equal(hashes.size, 1)
    await assert.rejects(service.importGame({ download: draft.id, operation: 'missing-local' }, signal, () => {}), /本地文件/)
    local[90000] = 17 // Outside both 64 KiB game-identity samples.
    const mark = server.requests.length
    interrupt = false
    let reused = 0
    const game = await service.importGame({ ...options, operation: 'retry', files: files(new Blob([local])),
      directories: ['Savedata/After'] }, signal,
      (progress) => { reused = progress.reused ?? 0 })
    assert.equal(game.id, draft.id); assert.equal(game.gameId, identity)
    assert.deepEqual(entries.get(0)!.durable, local); assert.equal(reused, block)
    assert.deepEqual(server.requests.slice(mark).filter((r) => r.method === 'GET').map((r) => r.range),
      ['bytes=0-0', 'bytes=1048576-1048598'])
    assert.deepEqual((await index.get(game.id)).directories, ['Savedata/After'], 'Reselection uses this import’s directories')
    assert.equal(Object.hasOwn(game, 'directories'), false)
  } finally { await server.close() }
})

test('library import and cold acquisition preserve empty host folders without leaking them into a packaged game', async () => {
  const checkpoint = async () => {}, signal = new AbortController().signal,
    records = new Map<string, LibraryRecord>(), entries = new Map<string, Map<number, ReturnType<typeof disk>>>(),
    index: ConstructorParameters<typeof LibraryService>[0] = {
      async catalog() { return { games: [...records.values()].map(summary), downloads: [] } },
      async get(id) { assert(records.has(id)); return validateRecord(structuredClone(records.get(id))) },
      async put(record) { records.set(record.id, structuredClone(validateRecord(record))) },
      async startDownload() { throw new Error('Local files must not create a remote recipe') },
      async requestFor() { throw new Error('No remote recipe') },
      async hashes() { return new Map() }, async saveHash() {}, async remove(id) { records.delete(id) },
    },
    files: ConstructorParameters<typeof LibraryService>[1] = {
      async write(id, file, source, stop, progress) {
        const group = entries.get(id) ?? new Map<number, ReturnType<typeof disk>>()
        entries.set(id, group)
        const saved = disk(source.source.size); group.set(file, saved)
        return copyLibraryFile(source, saved.open(), stop, progress)
      },
      async sources(id, stored) {
        return stored.map((file, at) => ({ path: file.path,
          source: new BlobSource(new Blob([Uint8Array.from(entries.get(id)!.get(at)!.durable)])) }))
      },
      async recover() {}, async remove(id) { entries.delete(id) },
    },
    locks = { request: async (_name: string, options: unknown, task?: () => Promise<unknown>) =>
      (task ?? options as () => Promise<unknown>)() } as unknown as LockManager,
    storage = { async estimate() { return {} }, async persisted() { return false } },
    service = new LibraryService(index, files, locks, storage),
    patch = xp3Fixture({ 'chapter.tjs': '"patched"' }).bytes,
    zip = distributionZip([member('Release/startup.tjs', '42'), directoryMember('Release/Savedata/ArchiveSlot/')]),
    cases: { files: GameFile[]; project: GameProject; directories: string[]; installed: string[]; entry: string }[] = [
      { files: [{ path: 'Release/startup.tjs', blob: new Blob(['42']) }],
        project: { directory: 'Release/Slots/', executableDirectory: 'Release/' },
        directories: ['Release/Slots/Empty'], installed: ['Release/Slots/Empty'], entry: 'game://./Release/startup.tjs' },
      { files: [{ path: 'Release/startup.tjs', blob: new Blob(['42']) },
          { path: 'Extras/patch.xp3', blob: new Blob([Uint8Array.from(patch)]) }],
        project: { directory: 'Release/Slots/', executableDirectory: 'Release/', externalPatches: ['Extras/patch.xp3'] },
        directories: ['Release/Slots/Empty', 'Extras/Unused'], installed: ['Release/Slots/Empty', 'Extras/Unused'],
        entry: 'game://./Release/startup.tjs' },
      { files: [{ path: 'release.zip', blob: new Blob([Uint8Array.from(zip)]) }],
        project: { directory: 'Release/', executableDirectory: 'Release/', distribution: 'release.zip' },
        directories: ['HostOnly/Empty'], installed: ['Release/Savedata/ArchiveSlot'], entry: 'startup.tjs' },
    ]
  for (const item of cases) {
    const sourceGameId = await gameIdentity(await resolveFiles(item.files, checkpoint)),
      expectedGameId = await projectIdentity(sourceGameId, item.project),
      requested = [...item.directories], game = await service.importGame({ operation: 'folders', files: item.files,
        directories: requested, project: item.project, expectedGameId, title: 'Folder game', entry: item.entry,
        backend: 'auto' }, signal, () => {})
    requested.push('NotPartOfImport')
    assert.equal(game.gameId, expectedGameId); assert.equal(Object.hasOwn(game, 'directories'), false)
    const cold = new LibraryService(index, files, locks, storage), lease = await cold.acquire(game.id, signal),
      reader = createSessionArchiveReader()
    try {
      assert.deepEqual(lease.record.directories, copyImportDirectories(item.directories, item.files))
      assert.equal(lease.record.sourceGameId, sourceGameId)
      const mount = await prepareProject(await importSources(lease.files, checkpoint, { lazyArchives: true }),
        { mode: 'root', ...lease.record.project! }, reader, checkpoint, lease.record.entry, undefined, undefined,
        lease.record.directories)
      assert.deepEqual(mount.project, item.project)
      assert.deepEqual(mount.directories, copyImportDirectories(item.installed, []))
      const startup = mount.resources.find(file => file.name === 'Release/startup.tjs')!
      assert.equal(new TextDecoder().decode(await startup.read()), '42')
      assert(!mount.directories?.includes('NotPartOfImport'))
      if (item.project.distribution) assert(!mount.directories?.includes('HostOnly/Empty'))
    } finally { try { reader.dispose() } finally { await lease.close() } }
    await cold.update(game.id, { title: 'Renamed', entry: item.entry, backend: 'jspi' })
    assert.deepEqual((await index.get(game.id)).directories, copyImportDirectories(item.directories, item.files))
    const again = await cold.importGame({ operation: 'again', files: item.files,
      directories: [...item.directories, 'NewImportOnly'], project: item.project, expectedGameId,
      title: 'Second entry', entry: item.entry, backend: 'auto' }, signal, () => {})
    assert.equal(again.gameId, game.gameId); assert.notEqual(again.id, game.id)
    assert(!(await index.get(game.id)).directories?.includes('NewImportOnly'))
    assert((await index.get(again.id)).directories?.includes('NewImportOnly'))
    if (item.project.externalPatches) {
      const before = records.size
      await assert.rejects(cold.importGame({ operation: 'patch-folder-conflict', files: item.files,
        directories: [...item.directories, 'Release/patch.xp3'], project: item.project, expectedGameId,
        title: 'Conflicting patch folder', entry: item.entry, backend: 'auto' }, signal, () => {}), /directory collides/)
      assert.equal(records.size, before)
    }
  }
  const archive = xp3Fixture({ 'startup.tjs': '42' }).bytes, split = Math.floor(archive.length / 2),
    volumes = [{ path: 'data.xp3.001', blob: new Blob([Uint8Array.from(archive.subarray(0, split))]) },
      { path: 'data.xp3.002', blob: new Blob([Uint8Array.from(archive.subarray(split))]) }],
    identity = await gameIdentity(await resolveFiles(volumes, checkpoint)),
    options = { operation: 'collection', files: volumes, expectedGameId: identity,
      title: 'Collection volumes', entry: 'startup.tjs', backend: 'auto' as const },
    count = records.size, copied = entries.size
  await assert.rejects(service.importGame({ ...options, directories: ['data.xp3'] }, signal, () => {}), /directory collides/)
  assert.equal(records.size, count); assert.equal(entries.size, copied, 'Final namespace conflicts are rejected before copying files')
  const legacy = await service.importGame(options, signal, () => {})
  assert.equal(legacy.gameId, identity); assert.equal(legacy.project, undefined)
  assert.equal((await index.get(legacy.id)).directories, undefined, 'No-metadata collection imports retain their legacy route')
  const collection = await service.importGame({ ...options, directories: ['Savedata/Slots'] }, signal, () => {})
  assert.equal(collection.gameId, identity); assert.equal(collection.project, undefined)
  const lease = await service.acquire(collection.id, signal), reader = createSessionArchiveReader()
  try {
    const mounted = await prepareProject(await importSources(lease.files, checkpoint, { lazyArchives: true }),
      { mode: 'collection' }, reader, checkpoint, 'startup.tjs', undefined, undefined, lease.record.directories)
    assert.equal(mounted.project, undefined); assert.deepEqual(mounted.directories, ['Savedata/Slots'])
    assert.deepEqual(mounted.resources.map(file => file.name), ['data.xp3'])
    assert.deepEqual(Buffer.from(await mounted.resources[0]!.read()), archive)
  } finally { try { reader.dispose() } finally { await lease.close() } }
})

test('resuming pinned game volumes rechecks changed folder metadata without refetching completed remote blocks', async () => {
  const archive = xp3Fixture({ 'chapter.tjs': '42' }).bytes, split = Math.floor(archive.length / 2),
    inputs = [Buffer.from('42'), archive.subarray(0, split), archive.subarray(split)],
    names = ['startup.tjs', 'data.xp3.001', 'data.xp3.002'],
    server = await httpServer(Object.fromEntries(inputs.map((bytes, i) => ['/' + i, { bytes, etag: '"folders-v1"' }])))
  try {
    for (const project of [undefined, { directory: '', executableDirectory: '' }]) {
      const files = names.map((path, i) => ({ path, url: server.url + '/' + i })),
        sourceGameId = await gameIdentity(files.map((file, i) => ({ path: file.path,
          remoteIdentity: JSON.stringify([file.url, file.url, '"folders-v1"']),
          source: new BlobSource(new Blob([Uint8Array.from(inputs[i]!)])) }))),
        identity = await projectIdentity(sourceGameId, project),
        entries = new Map<string, Map<number, ReturnType<typeof disk>>>(), hashes = new Map<number, Map<number, string>>()
      let pending: LibraryDownloadRecord | undefined, published: LibraryRecord | undefined,
        recipe: Parameters<ConstructorParameters<typeof LibraryService>[0]['startDownload']>[1],
        allowCommit = false, writes = 0
      const index: ConstructorParameters<typeof LibraryService>[0] = {
        async catalog() { return { games: published ? [summary(published)] : [], downloads: pending ? [pending] : [] } },
        async get() { assert(published); return validateRecord(structuredClone(published)) },
        async startDownload(record, request) { pending = structuredClone(record); recipe = structuredClone(request) },
        async requestFor() { assert(recipe); return structuredClone(recipe) },
        async hashes(_id, file) { return new Map(hashes.get(file)) },
        async saveHash(_id, file, block, hash) {
          const saved = hashes.get(file) ?? new Map<number, string>(); hashes.set(file, saved); saved.set(block, hash)
        },
        async put(record) {
          if (!allowCommit) throw new Error('Catalog commit paused')
          published = structuredClone(validateRecord(record)); pending = undefined
        },
        async remove() { throw new Error('Unexpected catalog deletion') },
      }, service = new LibraryService(index, {
        async write(id, file, source, signal, progress, checkpoint) {
          writes++
          const group = entries.get(id) ?? new Map<number, ReturnType<typeof disk>>(); entries.set(id, group)
          const saved = group.get(file) ?? disk(source.source.size); group.set(file, saved)
          return copyLibraryFile(source, saved.open(), signal, progress, checkpoint)
        },
        async sources(id, stored) {
          return stored.map((file, i) => ({ path: file.path, remoteIdentity: file.remoteIdentity,
            source: new BlobSource(new Blob([Uint8Array.from(entries.get(id)!.get(i)!.durable)])) }))
        },
        async recover() {}, async remove(id) { entries.delete(id) },
      }, { request: async (_name: string, _options: unknown, task: () => Promise<unknown>) => task() } as unknown as LockManager,
      { async estimate() { return {} }, async persisted() { return false } }),
        signal = new AbortController().signal,
        request = { operation: 'first', files, expectedGameId: identity, project,
          directories: ['Savedata/Slots'], title: 'Remote folders', entry: 'startup.tjs', backend: 'auto' as const }
      await assert.rejects(service.importGame(request, signal, () => {}), /Catalog commit paused/)
      const [draft] = (await index.catalog()).downloads
      assert(draft?.reopenable); assert.equal(hashes.size, 3)
      assert.deepEqual((await index.requestFor(draft.id)).directories, ['Savedata/Slots'])
      const copied = writes
      await assert.rejects(service.importGame({ ...request, operation: 'reselected', directories: ['data.xp3'] },
        signal, () => {}), /directory collides/)
      assert.equal(writes, copied, 'A changed directory cannot borrow the earlier project validation')
      assert.equal((await index.catalog()).games.length, 0)
      assert.equal((await index.catalog()).downloads[0]!.id, draft.id)
      allowCommit = true
      const mark = server.requests.length
      let reused = 0
      const game = await service.importGame({ download: draft.id, operation: 'resume-original' }, signal,
        progress => { reused = progress.reused ?? 0 })
      assert.equal(game.id, draft.id); assert.equal(game.gameId, identity)
      assert.equal(reused, inputs.reduce((total, bytes) => total + bytes.length, 0))
      assert.deepEqual((await index.get(game.id)).directories, ['Savedata/Slots'])
      assert.deepEqual(server.requests.slice(mark).filter(request => request.method === 'GET').map(request => request.range),
        ['bytes=0-0', 'bytes=0-0', 'bytes=0-0'], 'An unchanged recipe only reopens its validators; data comes from verified saved blocks')
    }
  } finally { await server.close() }
})
