import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobSource, inflate } from '../../src/backends/files/blob-source.ts'
import { importSources } from '../../src/backends/files/import-resources.ts'
import { prepareVideoBlob } from '../../src/backends/files/video-source.ts'
import { TemporaryMovieFiles } from '../../src/backends/files/temporary-movies.ts'
import { VideoEncodedResources } from '../../src/backends/video/browser/encoded-source.ts'
import { PortVideoBackend } from '../../src/backends/video/port-backend.ts'
import { PausableTimeouts } from '../../src/backends/shared/pausable-timeouts.ts'
import { ExecutionCancelled } from '../../src/engine/scheduler/control.ts'
import { openResourceSource } from '../../src/engine/storage/resource-source.ts'
import { MAX_RESOURCE_BYTES, type Resource } from '../../src/engine/ports/storage.ts'
import { defaultVideoSettings, videoSourceLimits, type VideoCommand, type VideoSourceControl } from '../../src/engine/ports/video.ts'
import type { VideoRequest } from '../../src/protocol/video.ts'
import { readVideoTimeline, readVideoTimelineBlob, selectVideoTimeline } from '../../src/formats/video/mp4.ts'
import { selectMp4Tracks } from '../../src/formats/video/mp4-audio.ts'
import { mp4MetadataSource, type Mp4Metadata } from '../../src/formats/video/mp4-source.ts'
import { readXp3 } from '../../src/formats/xp3/archive.ts'
import { readZip } from '../../src/formats/zip/archive.ts'
import { xp3Fixture, embedXp3 } from '../helpers/xp3-fixtures.ts'
import { writeSegmentedMovieXp3 } from '../helpers/large-video-game.ts'
import { archiveReader } from '../../src/backends/files/archive-reader.ts'
import { zipFixture, zipCodecs, centralRecords } from '../helpers/zip-fixtures.ts'

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail })
  void promise.catch(() => {})
  return { promise, resolve, reject }
}

test('a movie split around another XP3 member borrows slices in logical playback order', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'krkr-split-movie-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const content = Uint8Array.of(2, 3, 5, 7, 11, 13, 17, 19), movie = join(dir, 'scene.avi'),
    archive = join(dir, 'data.xp3'), split = 5, script = 'System.title="Chapter";'
  await writeFile(movie, content)
  await writeSegmentedMovieXp3(archive, movie, 'scene.avi', content.length, split, script)
  const source = new BlobSource(new Blob([Uint8Array.from(await readFile(archive))])),
    borrowed: number[][] = [], ranges: number[][] = [],
    [entry, film] = await readXp3({ size: source.size,
      read: async (at, n) => { ranges.push([at, n]); return source.read(at, n) },
      borrowBlob: async (at, n) => { borrowed.push([at, n]); return source.borrowBlob(at, n) },
    }, inflate, { joinBlobs: archiveReader.joinBlobs })
  assert.equal(new TextDecoder().decode(await entry!.read()), script)
  const view = film!.source; assert(view?.borrowBlob)
  const reads = ranges.length, fromHead = 19 + (content.length - split) + Buffer.byteLength(script)
  const slice = await view.borrowBlob(3, 4)
  assert.deepEqual(borrowed, [[fromHead + 3, 2], [19, 2]])
  assert.deepEqual(new Uint8Array(await slice.arrayBuffer()), content.slice(3, 7))
  const media = await prepareVideoBlob(film!, controls().control)
  assert.equal(media.buffered, false)
  assert.deepEqual(new Uint8Array(await media.blob.arrayBuffer()), content)
  assert.equal(ranges.length, reads)
  assert.equal((await view.borrowBlob(view.size, 0)).size, 0)
  const cancellation = new Error('Scene closed')
  await assert.rejects(view.borrowBlob(0, 8, () => { throw cancellation }), (error) => error === cancellation)
})
function controls() {
  let cancelled = false
  const listeners = new Set<() => void>(), check = () => { if (cancelled) throw new ExecutionCancelled() }
  const control: VideoSourceControl = { check, checkpoint: async () => check(), onCancel(callback) {
    if (cancelled) callback(); else listeners.add(callback)
    return () => { listeners.delete(callback) }
  } }
  return { control, cancel() { cancelled = true; for (const callback of listeners) callback(); listeners.clear() } }
}
const neverRead = async (): Promise<Uint8Array> => { throw new Error('Whole resource read forbidden') }
const blobResource = (blob: Blob): Resource => ({ name: 'movie.mp4', size: blob.size, source: new BlobSource(blob), read: neverRead })
type OpenCommand = Extract<VideoCommand, { op: 'open' }>
const opening = (bytes: OpenCommand['bytes'], id = 1, epoch = 1): OpenCommand =>
  ({ op: 'open', id, epoch, name: 'movie.mp4', bytes, settings: defaultVideoSettings() })
function port(readBlob = readVideoTimelineBlob, timeouts?: PausableTimeouts) {
  const channel = new MessageChannel(), requests: VideoRequest[] = [], received = new Set<(request: VideoRequest) => void>()
  let holdOpen = false
  channel.port2.onmessage = ({ data }: MessageEvent<VideoRequest>) => {
    requests.push(data)
    for (const listener of received) listener(data)
    if (!(holdOpen && data.command.op === 'open'))
      channel.port2.postMessage({ type: 'reply', serial: data.serial, result: { events: [] } })
  }
  const backend = new PortVideoBackend(channel.port1, readVideoTimeline, readBlob, timeouts)
  return { backend, requests, channel, hold() { holdOpen = true },
    next(op: VideoCommand['op']) {
      return new Promise<VideoRequest>((resolve) => {
        const listener = (request: VideoRequest) => { if (request.command.op === op) { received.delete(listener); resolve(request) } }
        received.add(listener)
      })
    }, async close() { try { await backend.close() } finally { channel.port2.close() } } }
}

test('large immutable imported files and embedded stored XP3 retain Blob views without granting bulk reads', { timeout: 60000 }, async () => {
  const block = new Blob([new Uint8Array(1024 * 1024)]), large = new Blob([...Array<Blob>(65).fill(block), Uint8Array.of(17, 29)]),
    original = blobResource(large), [mounted] = await importSources([{ path: 'large.mp4', source: original.source! }], async () => {}, { lazyArchives: true })
  assert(mounted)
  const opened = await openResourceSource(mounted), prepared = await prepareVideoBlob({ ...mounted, source: opened.source }, controls().control)
  assert.equal(prepared.buffered, false); assert.equal(prepared.blob.size, 65 * 1024 ** 2 + 2)
  assert.deepEqual(new Uint8Array(await prepared.blob.slice(-2).arrayBuffer()), Uint8Array.of(17, 29))
  await assert.rejects(mounted.read(), /budget/)
  await assert.rejects(opened.source.read(0, MAX_RESOURCE_BYTES + 1), /64 MiB/)
  const payload = Uint8Array.of(2, 4, 6, 8), file = embedXp3(xp3Fixture({ 'movie.mp4': payload }).bytes),
    physical = new BlobSource(new Blob([Uint8Array.from(file).buffer])), reads: [number, number][] = [],
    source = { size: physical.size, borrowBlob: physical.borrowBlob.bind(physical), read: async (at: number, length: number) => {
      reads.push([at, length]); return physical.read(at, length)
    } }, [member] = await readXp3(source, inflate)
  assert(member?.source?.borrowBlob)
  reads.length = 0
  const movie = await prepareVideoBlob(member, controls().control)
  assert.equal(movie.buffered, false); assert.deepEqual(reads, [])
  assert.deepEqual(new Uint8Array(await movie.blob.arrayBuffer()), payload)
})

test('stored ZIP Blob borrowing preserves CRC and a cancelled scan does not poison a later reader', { timeout: 60000 }, async () => {
  const bytes = zipFixture('0-stream0-local640-zip640.zip'), source = new BlobSource(new Blob([Uint8Array.from(bytes).buffer])),
    [member] = await readZip(source, zipCodecs)
  assert(member?.source?.borrowBlob)
  const sentinel = new Error('This movie was closed')
  let checks = 0
  await assert.rejects(member.source.borrowBlob(0, member.size, () => { if (++checks === 2) throw sentinel }), (error) => error === sentinel)
  const payload = await prepareVideoBlob(member, controls().control)
  assert.equal(payload.buffered, false)
  assert.deepEqual(new Uint8Array(await payload.blob.arrayBuffer()), await member.read())
  // The reference starts with an empty folder/ record. Its data offset is
  // the next local header, so select the actual returned file by name before
  // damaging its payload. This remains a CRC failure, not a header failure.
  const corrupted = Buffer.from(bytes), selected = centralRecords(corrupted).records.find((record) => record.name === member.name)
  assert(selected); assert(member.size > 0)
  assert.equal(corrupted.readUInt16LE(selected.local + 8), 0)
  assert.equal(corrupted.readUInt32LE(selected.local + 18), member.size)
  corrupted[selected.data] = corrupted[selected.data]! ^ 1
  const bad = (await readZip(new BlobSource(new Blob([Uint8Array.from(corrupted).buffer])), zipCodecs))
    .find((resource) => resource.name === member.name)
  assert(bad)
  await assert.rejects(prepareVideoBlob(bad, controls().control), /CRC32 mismatch/)
  const [compressed] = await readXp3(new BlobSource(new Blob([Uint8Array.from(xp3Fixture({ 'movie.mp4': Uint8Array.of(1, 2, 3) }, { compressed: true }).bytes).buffer])), inflate)
  assert(compressed); assert.equal(compressed.source?.borrowBlob, undefined)
  assert.equal((await prepareVideoBlob(compressed, controls().control)).buffered, true)
})

test('range video materialization is bounded, copied, and distinct from immutable borrowing', { timeout: 60000 }, async () => {
  const size = 65 * 1024 ** 2 + 3, reads: [number, number][] = [], scratch = new Uint8Array(1024 * 1024),
    resource: Resource = { name: 'range.mp4', size, read: neverRead, source: { size, read: async (at, length) => {
      assert(length <= 1024 * 1024); reads.push([at, length]); scratch.fill((at / (1024 * 1024)) & 255)
      return scratch.subarray(0, length)
    } } }, payload = await prepareVideoBlob(resource, controls().control)
  scratch.fill(255)
  assert.equal(payload.buffered, true); assert.equal(payload.blob.size, size)
  assert.equal(reads.length, 66); assert.deepEqual(reads.at(-1), [65 * 1024 ** 2, 3])
  assert.deepEqual(new Uint8Array(await payload.blob.slice(1024 * 1024, 1024 * 1024 + 4).arrayBuffer()), Uint8Array.of(1, 1, 1, 1))
  assert.deepEqual(new Uint8Array(await payload.blob.slice(-3).arrayBuffer()), Uint8Array.of(65, 65, 65))
  await assert.rejects(prepareVideoBlob({ name: 'old-api.mp4', size, read: neverRead }, controls().control), /fallback budget/)
})

test('closing a held video read releases its waiter while preserving the actual pending allocation until settlement', { timeout: 60000 }, async () => {
  const f = port(), c = controls(), gate = deferred<Uint8Array>(), entered = deferred<void>(), failure = new Error('Late storage failure')
  const resource: Resource = { name: 'held.mp4', size: 8, read: neverRead, source: { size: 8, read: async () => { entered.resolve(); return gate.promise } } }
  try {
    const work = f.backend.prepareSource(resource, c.control), rejected = assert.rejects(work, ExecutionCancelled)
    await entered.promise; c.cancel(); await rejected
    assert.deepEqual(f.backend.inspectSources(), { preparations: 1, bufferedBytes: 8, metadataBytes: 0 })
    gate.reject(failure)
    await new Promise<void>((resolve) => setImmediate(resolve))
    const next = await f.backend.prepareSource(blobResource(new Blob([Uint8Array.of(1)])), controls().control)
    next.release(); next.release()
    assert.deepEqual(f.backend.inspectSources(), { preparations: 0, bufferedBytes: 0, metadataBytes: 0 })
    await assert.rejects(f.backend.prepareSource({ ...resource, source: { size: 8, read: async () => { throw failure } } }, controls().control), (error) => error === failure)
  } finally { gate.reject(failure); await f.close() }
})

test('source leases enforce aggregate buffered bytes, maximum borrowed size and 64 active preparations', { timeout: 60000 }, async () => {
  const f = port(), c = controls(), gate = deferred<Uint8Array>(), entered = deferred<void>(), leases: Array<{ release(): void }> = []
  let reads = 0
  try {
    const size = videoSourceLimits.bufferedBytes, resource: Resource = { name: 'held', size, read: neverRead, source: { size,
      read: async () => { reads++; entered.resolve(); return gate.promise } } }, first = f.backend.prepareSource(resource, c.control),
      rejected = assert.rejects(first, ExecutionCancelled)
    await entered.promise
    await assert.rejects(f.backend.prepareSource({ ...resource, size: 1, source: { size: 1, read: async () => { reads++; return Uint8Array.of(1) } } }, controls().control), /preparation budget/)
    assert.equal(reads, 1)
    c.cancel(); await rejected; gate.resolve(new Uint8Array(1024 * 1024))
    await new Promise<void>((resolve) => setImmediate(resolve))
    // Let the cancelled source finish before filling the separate count budget.
    const next = await f.backend.prepareSource(blobResource(new Blob()), controls().control); next.release()
    for (let i = 0; i < 64; i++) leases.push(await f.backend.prepareSource(blobResource(new Blob()), controls().control))
    await assert.rejects(f.backend.prepareSource(blobResource(new Blob()), controls().control), /preparation budget/)
    for (const lease of leases) lease.release()
    const oversized = { ...blobResource(new Blob()), size: videoSourceLimits.borrowedBytes + 1 }
    await assert.rejects(f.backend.prepareSource(oversized, controls().control), /source budget/)
    assert.equal(f.backend.inspectSources().preparations, 0)
  } finally { c.cancel(); gate.resolve(new Uint8Array(1024 * 1024)); for (const lease of leases) lease.release(); await f.close() }
})

test('staged movies stay charged through the last host release and the storage deletion commit', { timeout: 30000 }, async (t) => {
  const f = port(async () => undefined), size = videoSourceLimits.bufferedBytes + 1
  const resource = (size: number): Resource => ({
    name: 'movie.mp4', size, read: neverRead, source: { size, read: neverRead },
  })
  const next = resource(videoSourceLimits.borrowedBytes - size + 1)
  const started = deferred<void>(), deletion = deferred<void>(), reachedStorage = new Error('Reservation accepted')
  let releases = 0
  // Browser tests own the actual OPFS and IndexedDB operations. Hold the
  // deletion here so the host acknowledgement cannot race the budget check.
  t.mock.method(TemporaryMovieFiles.prototype, 'stage', async (source: { size: number }) => {
    if (source.size === next.size) throw reachedStorage
    assert.equal(source.size, size)
    const block = new Blob([new Uint8Array(1024 * 1024)])
    return {
      blob: new File([...Array<Blob>(128).fill(block), Uint8Array.of(17)], 'temporary.mp4'),
      async release() { releases++; started.resolve(); await deletion.promise },
    }
  })
  const attempt = () => f.backend.prepareSource(next, controls().control)
  try {
    const prepared = await f.backend.prepareSource(resource(size), controls().control)
    assert.equal(prepared.bytes.buffered, false)
    assert.equal(prepared.bytes.blob.size, size)
    for (const id of [1, 2]) await f.backend.command(opening(prepared.bytes, id))
    prepared.release()
    const [one, two] = f.requests
    assert(one?.holdSource && two?.holdSource)
    assert.notEqual(one.serial, two.serial)
    const drop = (serial: number) => f.channel.port2.postMessage({ type: 'sourceReleased', serial })
    drop(two.serial); drop(two.serial); drop(two.serial + 100)
    await f.backend.command({ op: 'close', id: 2, epoch: 1 })
    assert.equal(releases, 0)
    await assert.rejects(attempt(), /preparation budget/)
    drop(one.serial)
    await started.promise
    assert.equal(releases, 1)
    await assert.rejects(attempt(), /preparation budget/)
    deletion.resolve()
    await new Promise<void>((resolve) => setImmediate(resolve))
    await assert.rejects(attempt(), (error) => error === reachedStorage)
    assert.deepEqual(f.backend.inspectSources(), { preparations: 0, bufferedBytes: 0, metadataBytes: 0 })
  } finally { deletion.resolve(); await f.close() }
  assert.equal(releases, 1)
})

test('a real Blob crosses the video port with its exact metadata, bytes and buffered provenance', { timeout: 60000 }, async () => {
  const bytes = new Uint8Array(readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url))), f = port()
  try {
    for (const borrowed of [true, false]) {
      const resource = borrowed ? blobResource(new Blob([bytes])) : { name: 'movie.mp4', size: bytes.length, read: async () => bytes },
        prepared = await f.backend.prepareSource(resource, controls().control)
      try {
        await f.backend.command(opening(prepared.bytes))
        const command = f.requests.at(-1)!.command
        assert.equal(command.op, 'open'); if (command.op !== 'open') throw new Error('Missing open')
        assert(!(command.bytes instanceof Uint8Array)); assert(command.bytes.blob instanceof Blob)
        assert.equal(command.bytes.buffered, !borrowed)
        assert.deepEqual(new Uint8Array(await command.bytes.blob.arrayBuffer()), bytes)
        assert.deepEqual(command.timeline, await readVideoTimeline(bytes))
        assert.equal(f.requests.at(-1)!.selectionMetadata, undefined, 'One audio and one video track need no selection index')
      } finally { prepared.release() }
    }
    assert.deepEqual(f.backend.inspectSources(), { preparations: 0, bufferedBytes: 0, metadataBytes: 0 })
  } finally { await f.close() }
})

test('parallel metadata reservations remain charged until a cancelled real source reader settles', { timeout: 60000 }, async () => {
  const gate = deferred<void>(), entered = deferred<void>(), c = controls(), f = port(async (_blob, options) => {
    options?.reserveMetadata?.(40 * 1024 ** 2); entered.resolve(); await gate.promise
    await options?.checkpoint?.(); return undefined
  })
  try {
    const source = await f.backend.prepareSource({ name: 'small', size: 1, read: async () => Uint8Array.of(1) }, c.control),
      first = f.backend.command(opening(source.bytes)), rejected = assert.rejects(first, ExecutionCancelled)
    await entered.promise
    await assert.rejects(f.backend.command(opening({ blob: new Blob(), buffered: false }, 2)), /metadata exceeds/)
    c.cancel(); await rejected; source.release()
    assert.deepEqual(f.backend.inspectSources(), { preparations: 1, bufferedBytes: 1, metadataBytes: 40 * 1024 ** 2 })
    gate.resolve()
    await f.backend.command({ op: 'close', id: 1, epoch: 2 })
    assert.deepEqual(f.backend.inspectSources(), { preparations: 0, bufferedBytes: 0, metadataBytes: 0 })
    assert.equal(f.requests.some((request) => request.command.op === 'open'), false)
  } finally { gate.resolve(); await f.close() }
})

test('a delayed successful open cannot publish its old frame after the replacement has replied', { timeout: 10000 }, async () => {
  const f = port(async () => undefined)
  try {
    f.hold()
    const source = { blob: new Blob(), buffered: false }, first = f.next('open')
    const stale = assert.rejects(f.backend.command(opening(source, 3, 1)), /superseded/)
    const old = await first, second = f.next('open'), current = f.backend.command(opening(source, 3, 2))
    const replacement = await second
    f.channel.port2.postMessage({ type: 'reply', serial: replacement.serial, result: { events: [] } })
    assert.deepEqual(await current, { events: [] })
    f.channel.port2.postMessage({ type: 'reply', serial: old.serial, result: { events: [] } })
    await stale
    assert.equal(f.requests.filter(request => request.command.op === 'close').length, 0)
  } finally { await f.close() }
})

test('timed-out Blob opens retire only their matching graph, with a bounded close and no late reply resurrection', { timeout: 60000 }, async () => {
  let now = 0
  const jobs = new Set<{ at: number; callback(): void }>(), timeouts = new PausableTimeouts({ now: () => now,
    schedule(callback, delay) { const job = { at: now + delay, callback }; jobs.add(job); return () => { jobs.delete(job) } } }),
    advance = () => { now += 20000; for (const job of [...jobs]) if (job.at <= now) { jobs.delete(job); job.callback() } },
    f = port(async () => undefined, timeouts)
  try {
    f.hold()
    const seen = f.next('open'), command = opening({ blob: new Blob(), buffered: false }),
      work = f.backend.command(command), rejected = assert.rejects(work, /open timed out/)
    const original = await seen, closed = f.next('close')
    command.epoch = 9 // A caller reusing its request object cannot retarget the pending cleanup.
    advance(); await rejected
    const retirement = await closed
    assert.deepEqual(retirement.command, { op: 'close', id: 1, epoch: 1 })
    f.channel.port2.postMessage({ type: 'reply', serial: original.serial, result: { events: [] } })
    const olderSeen = f.next('open'), older = f.backend.command(opening({ blob: new Blob(), buffered: false }, 2, 3)),
      olderRejected = assert.rejects(older, /open timed out/)
    await olderSeen
    const newerSeen = f.next('open'), newer = f.backend.command(opening({ blob: new Blob(), buffered: false }, 2, 4)),
      newerRejected = assert.rejects(newer, /open timed out/)
    await newerSeen
    const newerClose = f.next('close'); advance(); await Promise.all([olderRejected, newerRejected]); await newerClose
    assert.deepEqual(f.requests.filter((request) => request.command.op === 'close').map((request) => request.command),
      [{ op: 'close', id: 1, epoch: 1 }, { op: 'close', id: 2, epoch: 4 }])
  } finally { await f.close() }
  assert.equal(jobs.size, 0)
})

for (const file of ['video-multitrack', 'video-interleaved', 'video-inherited'])
test('the video port hands off only original MP4 boxes and switches tracks without rereading the Blob: ' + file, async () => {
  const input = Uint8Array.from(readFileSync('out/verification/video-tracks/' + file + '.mp4')),
    captured: Mp4Metadata[] = [], f = port(async (blob, options) => readVideoTimelineBlob(blob, {
      ...options, retainSelectionMetadata(boxes) { captured.push(boxes); options?.retainSelectionMetadata?.(boxes) },
    }))
  const resources = new VideoEncodedResources()
  try {
    const media = new Blob([input.slice(0, 123), input.slice(123)])
    await f.backend.command(opening({ blob: media, buffered: true }))
    assert.equal(captured.length, 1)
    assert(captured[0]!.length && captured[0]!.every(bytes => bytes.buffer.byteLength === 0))
    assert.equal(f.backend.inspectSources().metadataBytes, 0)
    const { command, selectionMetadata: boxes } = f.requests[0]!
    assert(command.op === 'open' && command.timeline && !(command.bytes instanceof Uint8Array))
    assert(boxes && boxes.length === captured[0]!.length)
    let offset = 0, bytes = 0, payloads = 0
    const view = new DataView(input.buffer)
    for (const piece of boxes) {
      const small = view.getUint32(offset), length = small === 1 ? Number(view.getBigUint64(offset + 8)) : small || input.length - offset,
        type = String.fromCharCode(...input.subarray(offset + 4, offset + 8)),
        retained = ['mdat', 'free', 'skip', 'wide'].includes(type) ? (small === 1 ? 16 : 8) : length
      if (type === 'mdat') payloads++
      assert.deepEqual(piece, input.slice(offset, offset + retained))
      bytes += piece.length
      offset += length
    }
    assert(payloads > 0 && offset === input.length && bytes < input.length)
    const delivered = command.bytes.blob
    assert(delivered instanceof Blob)
    const realSlice = delivered.slice.bind(delivered)
    // The URL may borrow immutable media views. Any attempt to materialize
    // the original Blob's ranges a second time must fail this test.
    Object.defineProperty(delivered, 'slice', { value(start: number, end: number) {
      const part = realSlice(start, end)
      Object.defineProperty(part, 'arrayBuffer', { value() { throw new Error('Re-read of transferred movie') } })
      return part
    } })
    const source = resources.source(command.bytes, undefined, boxes)
    try {
      const charge = input.length + bytes, before = boxes.map(bytes => bytes.slice())
      assert.equal(resources.inspect().ownedBytes, charge)
      let checks = 0
      await assert.rejects(resources.select(source, 0, command.timeline, 'video/mp4', () => {
        if (++checks === 3) throw new Error('Cutscene closed')
      }), /Cutscene closed/)
      assert.equal(resources.inspect().ownedBytes, charge)
      for (const [video, audio] of [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const) {
        const selected = await resources.select(source, audio, selectVideoTimeline(command.timeline, video), 'video/mp4', () => {})
        try {
          const reference = await selectMp4Tracks(input, { video, audio }, { completeFragmentDurations: true })
          assert(reference)
          assert.deepEqual(new Uint8Array(await (await fetch(selected.url)).arrayBuffer()), reference.bytes)
          if (file === 'video-multitrack') assert.equal(selected.fragments, undefined)
          else {
            assert(selected.fragments)
            const end = selected.fragments.sampleEnd
            assert(end > 6 && end < 6.1)
            assert(selected.fragments.overstated(end * 2) && !selected.fragments.overstated(end))
            if (file === 'video-interleaved' && video === 0 && audio === 1)
              assert(selected.fragments.overstated(12.042), 'Double duration on the archived language change')
            const baseline = await selectMp4Tracks(input, { video, audio })
            assert(baseline)
            selected.fragments.restore()
            assert.deepEqual(new Uint8Array(await (await fetch(selected.url)).arrayBuffer()), baseline.bytes)
          }
          assert.deepEqual(boxes, before)
        } finally { selected.release() }
        assert.equal(resources.inspect().ownedBytes, charge)
      }
    } finally { source.release() }
    assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
    const limited = new VideoEncodedResources({ ownedBytes: input.length + bytes - 1 })
    assert.throws(() => limited.source((command as OpenCommand).bytes, undefined, boxes), /owned encoded resource budget/)
    assert.deepEqual(limited.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
  } finally { await f.close() }
})

test('transferred box ranges reject payload copies, missing extents, truncated headers and uncharged views', async () => {
  const media = Uint8Array.of(0, 0, 0, 1, 109, 100, 97, 116, 0, 0, 0, 0, 9, 0, 0, 0)
  const tail = Uint8Array.of(0, 0, 0, 8, 109, 111, 111, 118)
  const size = 144 * 1024 * 1024 + tail.length
  const index = mp4MetadataSource(size, [media, tail])
  assert.equal(index.retainedBytes, 24)
  assert.deepEqual(new Uint8Array(await index.slice(size - 8, size).arrayBuffer()), tail)
  assert.throws(() => index.slice(16, 17), /missing range/)
  assert.throws(() => index.slice(0, 17), /missing range/)
  for (const parts of [[], [media], [media.slice(0, 8), tail], [tail, media, tail],
    [media, tail.subarray(1)], [Uint8Array.from([...media, 1]), tail]])
    assert.throws(() => mp4MetadataSource(size, parts), /MP4 metadata/)
})
