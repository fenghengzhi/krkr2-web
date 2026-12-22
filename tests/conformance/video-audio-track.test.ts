import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { selectMp4AudioTrack, selectMp4Tracks, selectMp4TracksBlob } from '../../src/formats/video/mp4-audio.ts'
import { needsMp4Preparation, readVideoTimeline, readVideoTimelineBlob } from '../../src/formats/video/mp4.ts'
import { mp4MetadataSource, type Mp4Metadata } from '../../src/formats/video/mp4-source.ts'
import { VideoEncodedResources } from '../../src/backends/video/browser/encoded-source.ts'
import { boxes, changeType, inside, required, text, tracks, words, type RawBox } from '../helpers/mp4-test-boxes.ts'
import { compactPictureAndSound, compactSoundtracks, omitFirstOffsets } from '../helpers/mp4-implicit.ts'

interface Sample { offset: number; size: number; dts: number; cts: number; duration: number; data: string }
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const fixture = (name: string) => new Uint8Array(readFileSync(resolve('out/verification/video-tracks', name)))
function append(...parts: Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let at = 0
  for (const part of parts) { bytes.set(part, at); at += part.length }
  return bytes
}
function box(kind: string, body: Uint8Array = new Uint8Array()): Uint8Array {
  const bytes = new Uint8Array(body.length + 8)
  new DataView(bytes.buffer).setUint32(0, bytes.length)
  bytes.set([...kind].map((character) => character.charCodeAt(0)), 4)
  bytes.set(body, 8)
  return bytes
}
/** Independent test reader, cross-checked against the hosted ffprobe packet
 * inventory. MP4Box 2.4.1 offsets are never used for fragmented samples. */
function fragmentSamples(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), movie = required(boxes(bytes), 'moov'),
    extension = inside(bytes, movie).find((box) => box.kind === 'mvex'), result = new Map<number, Sample[]>(),
    runs: Array<{ id: number; run: RawBox; base: number; offset: number; end: number; previous?: number; explicit: boolean; index: number }> = [],
    attributes = new Map<number, { description: number; flags: number }[]>(),
    defaults = new Map<number, { description: number; duration: number; size: number; flags: number }>()
  if (extension) for (const entry of inside(bytes, extension).filter((box) => box.kind === 'trex'))
    defaults.set(view.getUint32(entry.body + 4), { description: view.getUint32(entry.body + 8),
      duration: view.getUint32(entry.body + 12), size: view.getUint32(entry.body + 16), flags: view.getUint32(entry.body + 20) })
  for (const moof of boxes(bytes).filter((box) => box.kind === 'moof')) {
    let precedingEnd = moof.start
    for (const traf of inside(bytes, moof).filter((box) => box.kind === 'traf')) {
      const items = inside(bytes, traf), tfhd = required(items, 'tfhd'), tfdt = required(items, 'tfdt'),
        flags = view.getUint32(tfhd.body) & 0xffffff, id = view.getUint32(tfhd.body + 4), standard = defaults.get(id)!
      assert(standard)
      let at = tfhd.body + 8, base = flags & 0x020000 ? moof.start : precedingEnd, duration = standard.duration, size = standard.size,
        time = bytes[tfdt.body] ? Number(view.getBigUint64(tfdt.body + 4)) : view.getUint32(tfdt.body + 4), previous: number | undefined
      if (flags & 1) { base = Number(view.getBigUint64(at)); at += 8 }
      const description = flags & 2 ? view.getUint32(at) : standard.description
      if (flags & 2) at += 4
      if (flags & 8) { duration = view.getUint32(at); at += 4 }
      if (flags & 16) { size = view.getUint32(at); at += 4 }
      const sampleFlags = flags & 32 ? view.getUint32(at) : standard.flags
      const track = result.get(id) ?? [], controls = attributes.get(id) ?? []
      result.set(id, track)
      attributes.set(id, controls)
      let runIndex = 0
      for (const run of items.filter((box) => box.kind === 'trun')) {
        const flags = view.getUint32(run.body) & 0xffffff, count = view.getUint32(run.body + 4), explicit = !!(flags & 1)
        let field = run.body + 8, position = previous ?? base
        if (explicit) { position = base + view.getInt32(field); field += 4 }
        const firstFlags = flags & 4 ? view.getUint32(field) : sampleFlags
        if (flags & 4) field += 4
        const offset = position
        for (let i = 0; i < count; i++) {
          const sampleDuration = flags & 0x100 ? view.getUint32(field) : duration
          if (flags & 0x100) field += 4
          const sampleSize = flags & 0x200 ? view.getUint32(field) : size
          if (flags & 0x200) field += 4
          controls.push({ description, flags: flags & 0x400 ? view.getUint32(field) : i ? sampleFlags : firstFlags })
          if (flags & 0x400) field += 4
          const composition = flags & 0x800 ? (bytes[run.body] ? view.getInt32(field) : view.getUint32(field)) : 0
          if (flags & 0x800) field += 4
          assert(position >= 0 && sampleSize <= bytes.length - position)
          track.push({ offset: position, size: sampleSize, dts: time, cts: time + composition, duration: sampleDuration,
            data: hash(bytes.subarray(position, position + sampleSize)) })
          position += sampleSize; time += sampleDuration
        }
        assert.equal(field, run.end)
        runs.push({ id, run, base, offset, end: position, previous, explicit, index: runIndex++ })
        previous = position
      }
      precedingEnd = previous ?? base
    }
  }
  return { tracks: result, attributes, runs }
}
async function samples(bytes: Uint8Array) {
  const { createFile, MP4BoxBuffer } = await import('mp4box'), file = createFile(false)
  file.onError = (message) => { throw new Error(String(message)) }
  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(Uint8Array.from(bytes).buffer, 0)); file.flush()
  const info = file.getInfo(), fragmented = fragmentSamples(bytes), result = new Map<number, Sample[]>()
  for (const track of [...info.videoTracks, ...info.audioTracks]) {
    const all = file.getTrackSamplesInfo(track.id), fragments = fragmented.tracks.get(track.id) ?? [],
      regular = all.slice(0, all.length - fragments.length).map((sample) => ({
        offset: sample.offset, size: sample.size, dts: sample.dts, cts: sample.cts, duration: sample.duration,
        data: hash(bytes.subarray(sample.offset, sample.offset + sample.size)),
      }))
    assert(all.length >= fragments.length)
    result.set(track.id, [...regular, ...fragments])
  }
  return { audio: info.audioTracks.map((track) => track.id), video: info.videoTracks.map((track) => track.id),
    tracks: result }
}
function packetReference(name: string, source: Uint8Array) {
  const report = JSON.parse(readFileSync(resolve('out/verification/video-tracks', name + '.packets.json'), 'utf8')) as {
    schema: number; file: string; sha256: string;
    streams: Array<{ index: number; id: string }>;
    packets: Array<{ stream_index: number; pos: string; size: string; data_hash: string }>;
  }
  assert.equal(report.schema, 1); assert.equal(report.file, name); assert.equal(report.sha256, hash(source))
  const ids = new Map(report.streams.map((stream) => [stream.index, Number(stream.id)])),
    result = new Map<number, Array<{ offset: number; size: number; data: string }>>()
  for (const packet of report.packets) {
    const id = ids.get(packet.stream_index)
    assert(id !== undefined && Number.isSafeInteger(id))
    assert.match(packet.data_hash, /^SHA256:[0-9a-f]{64}$/i)
    assert(Number.isSafeInteger(Number(packet.pos)) && Number(packet.pos) >= 0)
    assert(Number.isSafeInteger(Number(packet.size)) && Number(packet.size) > 0)
    assert(Number(packet.size) <= source.length - Number(packet.pos))
    const samples = result.get(id) ?? []
    samples.push({ offset: Number(packet.pos), size: Number(packet.size), data: packet.data_hash.slice(7).toLowerCase() })
    result.set(id, samples)
  }
  return result
}
/** A player can now locate every retained fragment without reading the
 * preceding track, including the default soundtrack of a shared moof. */
function checkFragmentAddresses(bytes: Uint8Array, packets: ReturnType<typeof packetReference>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), seen = new Map<number, number>()
  for (const moof of boxes(bytes).filter(box => box.kind === 'moof')) {
    for (const traf of inside(bytes, moof).filter(box => box.kind === 'traf')) {
      const contents = inside(bytes, traf), header = required(contents, 'tfhd'),
        id = view.getUint32(header.body + 4), reference = packets.get(id)!
      assert.equal(view.getUint32(header.body) & 0x020001, 0x020000)
      for (const run of contents.filter(box => box.kind === 'trun')) {
        const first = seen.get(id) ?? 0, samples = view.getUint32(run.body + 4)
        assert(samples > 0)
        assert(view.getUint32(run.body) & 1)
        assert.equal(moof.start + view.getInt32(run.body + 8), reference[first]!.offset)
        seen.set(id, first + samples)
      }
    }
  }
  assert.equal(seen.size, 2)
  for (const [id, count] of seen) assert.equal(count, packets.get(id)!.length)
}

function randomAccess(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), result: Array<{
    box: RawBox; id: number; offset: number; offsetAt: number; offsetWidth: number; ordinal: number; ordinalAt: number; ordinalWidth: number
  }> = []
  for (const mfra of boxes(bytes).filter((box) => box.kind === 'mfra'))
    for (const entry of inside(bytes, mfra).filter((box) => box.kind === 'tfra')) {
      const width = bytes[entry.body] ? 8 : 4, bits = view.getUint32(entry.body + 8),
        widths = [(bits >>> 4 & 3) + 1, (bits >>> 2 & 3) + 1, (bits & 3) + 1], count = view.getUint32(entry.body + 12)
      let at = entry.body + 16
      for (let i = 0; i < count; i++) {
        const offsetAt = at + width, offset = width === 8 ? Number(view.getBigUint64(offsetAt)) : view.getUint32(offsetAt)
        at += width * 2
        const ordinalAt = at
        let ordinal = 0
        for (let j = 0; j < widths[0]!; j++) ordinal = ordinal * 256 + bytes[at++]!
        at += widths[1]! + widths[2]!
        result.push({ box: entry, id: view.getUint32(entry.body + 4), offset, offsetAt, offsetWidth: width,
          ordinal, ordinalAt, ordinalWidth: widths[0]! })
      }
    }
  return result
}
function fragmentTrackId(bytes: Uint8Array, traf: RawBox): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    .getUint32(required(inside(bytes, traf), 'tfhd').body + 4)
}

/** Independently decode every retained picture and audio sample. The packet
 * oracle above checks addresses; this checks that an actual player can read
 * those addresses after the preceding traf has been removed. */
async function compareDecoded(name: string, selected: Uint8Array, video: number, audio: number, suffix = '') {
  const directory = resolve('out/ci/mp4-inherited'), stem = `${name}${suffix}-v${video}-a${audio}`,
    original = resolve('out/verification/video-tracks', name), output = resolve(directory, stem + '.mp4'),
    run = promisify(execFile), observations: unknown[] = []
  mkdirSync(directory, { recursive: true }); writeFileSync(output, selected)
  try {
    for (const kind of ['video', 'audio'] as const) {
      const command = (file: string, index: number) => ['-v', 'error', '-i', file, '-map', `0:${kind[0]}:${index}`,
        ...(kind === 'video' ? ['-threads:v', '1', '-vsync', '0', '-pix_fmt', 'rgba', '-f', 'rawvideo']
          : ['-c:a', 'pcm_f32le', '-f', 'f32le']), 'pipe:1'],
        beforeCommand = command(original, kind === 'video' ? video : audio), afterCommand = command(output, 0),
        before = await run('ffmpeg', beforeCommand, { encoding: 'buffer', maxBuffer: 8 * 1024 ** 2, timeout: 30000 }),
        after = await run('ffmpeg', afterCommand, { encoding: 'buffer', maxBuffer: 8 * 1024 ** 2, timeout: 30000 })
      observations.push({ kind, commands: [beforeCommand, afterCommand],
        original: { bytes: before.stdout.length, sha256: hash(before.stdout), stderr: before.stderr.toString() },
        selected: { bytes: after.stdout.length, sha256: hash(after.stdout), stderr: after.stderr.toString() } })
      assert(before.stdout.length > 64 * 48 * 4, `Real ${kind} must be decoded`)
      assert.deepEqual(after.stdout, before.stdout, `Every decoded ${kind} byte must survive selection`)
    }
  } finally {
    writeFileSync(resolve(directory, stem + '.json'), JSON.stringify({ name, video, audio,
      selectedSha256: hash(selected), observations }, null, 2) + '\n')
  }
}

for (const name of ['multitrack.mp4', 'fragmented.mp4', 'separate-fragments.mp4', 'interleaved.mp4', 'inherited.mp4']) for (const index of [0, 1])
  test(`${name}: selecting audio ${index} preserves the actual video and chosen audio samples`, async () => {
    const source = fixture(name), originals = tracks(source), audio = originals.filter((track) => track.kind === 'soun'),
      video = originals.filter((track) => track.kind === 'vide'), selected = audio[index]!, sourceHash = hash(source),
      wrapped = new Uint8Array(source.length + 29)
    assert.equal(audio.length, 2); assert.equal(video.length, 1)
    wrapped.set(source, 13)
    const window = wrapped.subarray(13, source.length + 13), selecting = selectMp4AudioTrack(window, index)
    window.fill(0) // The asynchronous import must not expose caller mutation.
    const chosen = await selecting
    assert(chosen)
    assert.deepEqual({ audio: chosen.audioStreams, video: chosen.videoStreams, id: chosen.selectedTrackId },
      { audio: 2, video: 1, id: selected.id })
    assert.equal(hash(source), sourceHash)
    assert.equal(chosen.bytes.length, source.length)
    const before = await samples(source), after = await samples(chosen.bytes), independent = packetReference(name, source)
    for (const [id, packets] of before.tracks)
      assert.deepEqual(packets.map(({ offset, size, data }) => ({ offset, size, data })), independent.get(id),
        `Every original track ${id} packet extent/hash must match the hosted ffprobe inventory`)
    assert.equal(before.audio.length, 2)
    assert.deepEqual(after.audio, [selected.id])
    assert.deepEqual(after.video, before.video)
    assert(before.tracks.get(selected.id)!.length > 100, 'Fixture must carry real AAC sample data')
    assert(before.tracks.get(video[0]!.id)!.length > 10, 'Fixture must carry real H.264 video samples')
    assert.deepEqual(after.tracks.get(selected.id), before.tracks.get(selected.id))
    for (const id of before.video) assert.deepEqual(after.tracks.get(id), before.tracks.get(id))
    assert.notDeepEqual(before.tracks.get(audio[0]!.id)!.map((sample) => sample.data),
      before.tracks.get(audio[1]!.id)!.map((sample) => sample.data), '440 Hz and 880 Hz are distinct encoded tracks')
    const expectedTimeline = await readVideoTimeline(source), timeline = await readVideoTimeline(chosen.bytes)
    assert(expectedTimeline); assert(timeline)
    assert.equal(timeline.audioStreams, 1); assert.equal(timeline.videoStreams, 1)
    assert.deepEqual(timeline.times, expectedTimeline.times)
    assert.equal(timeline.duration, expectedTimeline.duration)
    for (const track of video)
      assert.deepEqual(chosen.bytes.subarray(track.box.start, track.box.end), source.subarray(track.box.start, track.box.end))
    for (const data of boxes(source).filter((box) => box.kind === 'mdat'))
      assert.deepEqual(chosen.bytes.subarray(data.start, data.end), source.subarray(data.start, data.end))
    assert.equal(text(chosen.bytes, audio[1 - index]!.box.start + 4), 'free')
    const chosenHeader = tracks(chosen.bytes).find((track) => track.id === selected.id)!
    assert.equal(chosen.bytes[chosenHeader.header.body + 3]! & 3, 3)
    assert.equal(new DataView(chosen.bytes.buffer).getUint16(chosenHeader.alternate), 0)
    if (name !== 'multitrack.mp4') {
      const oldIndex = randomAccess(source), newIndex = randomAccess(chosen.bytes)
      assert(oldIndex.length > 0); assert(newIndex.length > 0)
      for (const entry of newIndex) {
        const old = oldIndex.find((item) => item.id === entry.id && item.offset === entry.offset)!
        assert(old)
        const fragment: RawBox = boxes(source).find((box) => box.start === old.offset)!
        const oldTracks: RawBox[] = inside(source, fragment).filter((box) => box.kind === 'traf')
        const kept: RawBox[] = oldTracks.filter((box) => text(chosen.bytes, box.start + 4) === 'traf')
        const originalTrack = oldTracks.filter((box) => fragmentTrackId(source, box) === old.id)
        assert.equal(originalTrack.length, 1, 'Each hosted fixture has exactly one traf per track in each moof')
        assert.equal(entry.ordinal, kept.indexOf(originalTrack[0]!) + 1)
        assert.equal(fragmentTrackId(chosen.bytes, kept[entry.ordinal - 1]!), entry.id)
        assert.equal(entry.offset, old.offset)
      }
      assert(!newIndex.some((entry) => entry.id === audio[1 - index]!.id))
    }
    if (name === 'separate-fragments.mp4') {
      let removedFragments = 0
      for (const fragment of boxes(source).filter((box) => box.kind === 'moof')) {
        const trafs = inside(source, fragment).filter((box) => box.kind === 'traf')
        assert.equal(trafs.length, 1, 'The hosted fixture must use independent per-track fragments')
        const header = required(inside(source, trafs[0]!), 'tfhd'), id = new DataView(source.buffer).getUint32(header.body + 4)
        const removed = id === audio[1 - index]!.id
        assert.equal(text(chosen.bytes, fragment.start + 4), removed ? 'free' : 'moof')
        if (removed) removedFragments++
      }
      assert(removedFragments > 0, 'The whole-moof path must actually be exercised')
    }
    if (name === 'interleaved.mp4') {
      const inspected = fragmentSamples(source)
      assert(inspected.runs.some((run) => run.index > 0), 'The fixture must contain multiple trun boxes in one traf')
      assert(inspected.runs.some((run) => run.index > 0 && run.explicit && run.offset !== run.previous),
        'The fixture must exercise a non-contiguous later explicit offset')
    }
    if (name === 'inherited.mp4') {
      let sharedFragments = 0, fragments = 0
      const fields = new DataView(source.buffer)
      for (const fragment of boxes(source).filter((box) => box.kind === 'moof')) {
        const parts = inside(source, fragment).filter((box) => box.kind === 'traf')
        fragments++
        if (parts.length === 3) sharedFragments++
        for (const part of parts) {
          const header = required(inside(source, part), 'tfhd')
          assert.equal(fields.getUint32(header.body) & 0x020001, 0)
        }
      }
      assert(sharedFragments > 0 && fragments > 1, 'Actual muxing must share all three tracks and span multiple fragments')
      checkFragmentAddresses(chosen.bytes, independent)
      await compareDecoded(name, chosen.bytes, 0, index)
    }
  })

for (const [name, audio] of [['inherited.mp4', 0], ['inherited.mp4', 1], ['single-inherited.mp4', 0]] as const)
for (const layout of name === 'single-inherited.mp4' ? ['implicit', 'compact', 'shared'] : ['implicit', 'compact'])
  test(`${layout === 'shared' ? 'compact picture and sound: ' : layout === 'compact' ? 'compact headers: ' : ''}${name}: omitted first trun offset preserves all packets and decoded samples of language ${audio}`, async () => {
    const make = layout === 'shared' ? compactPictureAndSound : layout === 'compact' ? compactSoundtracks : omitFirstOffsets
    const original = fixture(name), bytes = Uint8Array.from(make(original)), before = hash(bytes),
      packets = packetReference(name, original), source = fragmentSamples(bytes), single = name.startsWith('single-'),
      choice = { video: 0, audio }, options = { preserveTrackHeaders: single }
    assert.notEqual(before, hash(original))
    assert(source.runs.some(run => !run.index && !run.explicit))
    assert.deepEqual(source.tracks, fragmentSamples(original).tracks)
    assert.deepEqual(source.attributes, fragmentSamples(original).attributes)
    for (const [id, samples] of source.tracks)
      assert.deepEqual(samples.map(({ offset, size, data }) => ({ offset, size, data })), packets.get(id))
    let metadata: Mp4Metadata | undefined
    const timeline = await readVideoTimelineBlob(new Blob([bytes]), { retainSelectionMetadata: boxes => { metadata = boxes } })
    assert(timeline && needsMp4Preparation(timeline) && metadata)
    assert.deepEqual(timeline, await readVideoTimeline(original))
    const selected = await selectMp4Tracks(bytes, choice, options),
      inventory = mp4MetadataSource(bytes.length, metadata),
      sparse = await selectMp4TracksBlob(inventory, choice, options)
    assert(selected && sparse)
    assert.equal(selected.bytes.length, bytes.length)
    assert.equal(sparse.size, bytes.length)
    assert(inventory.retainedBytes < bytes.length)
    const rebuilt = bytes.slice(), top = boxes(bytes)
    let previous = 0
    for (const patch of sparse.patches) {
      assert(patch.offset >= previous)
      previous = patch.offset + patch.bytes.length
      assert(top.some(box => ['moof', 'moov', 'mfra'].includes(box.kind) && patch.offset >= box.start && previous <= box.end))
      rebuilt.set(patch.bytes, patch.offset)
    }
    assert.deepEqual(rebuilt, selected.bytes)
    assert.deepEqual(boxes(rebuilt), top)
    for (const data of top.filter(box => box.kind === 'mdat' || (single && box.kind === 'moov')))
      assert.deepEqual(rebuilt.subarray(data.start, data.end), bytes.subarray(data.start, data.end))
    const result = fragmentSamples(rebuilt), indexes = randomAccess(rebuilt)
    assert.equal(result.tracks.size, 2)
    if (layout === 'shared') {
      let borrowed = 0
      for (const moof of top.filter(box => box.kind === 'moof')) {
        const before = inside(bytes, moof).filter(box => box.kind === 'traf')
        if (before.length !== 2) continue
        const after = inside(rebuilt, moof).filter(box => box.kind === 'traf')
        if (after[0]!.end === before[0]!.end) continue
        assert.equal(after[0]!.end, before[0]!.end - 4)
        assert.equal(after[1]!.end, before[1]!.end)
        const header = required(inside(rebuilt, after[0]!), 'tfhd')
        assert.equal(new DataView(rebuilt.buffer).getUint32(header.body) & 0x020003, 0x020000)
        borrowed++
      }
      assert(borrowed > 0)
    }
    for (const id of [selected.selectedVideoTrackId!, selected.selectedAudioTrackId!]) {
      assert.deepEqual(result.tracks.get(id), source.tracks.get(id))
      assert.deepEqual(result.attributes.get(id), source.attributes.get(id))
    }
    checkFragmentAddresses(rebuilt, packets)
    assert(indexes.length > 0)
    for (const entry of indexes) {
      const moof = top.find(box => box.kind === 'moof' && box.start === entry.offset)!
      const trafs = inside(rebuilt, moof).filter(box => box.kind === 'traf')
      assert.equal(fragmentTrackId(rebuilt, trafs[entry.ordinal - 1]!), entry.id)
    }
    const normalized = await readVideoTimeline(rebuilt)
    assert(normalized && !needsMp4Preparation(normalized))
    assert.deepEqual(normalized.times, timeline.times)
    assert.equal(normalized.duration, timeline.duration)
    assert.equal(hash(bytes), before)
    await compareDecoded(name, rebuilt, 0, audio, '-' + layout)
  })

test('inherited fragment bases survive removing the first video and an intervening audio track', async () => {
  const name = 'video-inherited.mp4', source = fixture(name), sourceHash = hash(source),
    original = await samples(source), reference = packetReference(name, source),
    chosen = await selectMp4Tracks(source, { video: 1, audio: 1 })
  assert(chosen)
  assert.equal(original.video.length, 2); assert.equal(original.audio.length, 2)
  for (const [id, packets] of original.tracks)
    assert.deepEqual(packets.map(({ offset, size, data }) => ({ offset, size, data })), reference.get(id))
  const selected = await samples(chosen.bytes)
  assert.deepEqual(selected.video, [original.video[1]])
  assert.deepEqual(selected.audio, [original.audio[1]])
  for (const id of [...selected.video, ...selected.audio])
    assert.deepEqual(selected.tracks.get(id), original.tracks.get(id))
  for (const data of boxes(source).filter((box) => box.kind === 'mdat'))
    assert.deepEqual(chosen.bytes.subarray(data.start, data.end), source.subarray(data.start, data.end))
  assert.equal(hash(source), sourceHash)
  checkFragmentAddresses(chosen.bytes, reference)
  await compareDecoded(name, chosen.bytes, 1, 1)
})

test('a disabled non-default audio track becomes the sole enabled in-movie choice', async () => {
  const bytes = fixture('multitrack.mp4'), audio = tracks(bytes).filter((track) => track.kind === 'soun'), selected = audio[1]!, view = new DataView(bytes.buffer)
  bytes[selected.header.body + 3] = 0
  view.setUint16(selected.alternate, 19)
  const chosen = await selectMp4AudioTrack(bytes, 1)
  assert(chosen)
  assert.equal(chosen.bytes[selected.header.body + 3]! & 3, 3)
  assert.equal(new DataView(chosen.bytes.buffer).getUint16(selected.alternate), 0)
  assert.equal(bytes[selected.header.body + 3], 0)
  assert.equal(view.getUint16(selected.alternate), 19)
})

test('audio indices are validated and only non-MP4 returns undefined', async () => {
  const bytes = fixture('multitrack.mp4')
  for (const index of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(selectMp4AudioTrack(bytes, index), /index/)
  await assert.rejects(selectMp4AudioTrack(bytes, 2), /outside/)
  assert.equal(await selectMp4AudioTrack(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 0), undefined)
  await assert.rejects(selectMp4AudioTrack(box('ftyp'), 0), /moov|Truncated/)
})

test('truncated, oversized and over-budget MP4 boxes reject without mutating the caller', async () => {
  const source = fixture('multitrack.mp4'), before = hash(source)
  await assert.rejects(selectMp4AudioTrack(source.subarray(0, source.length - 1), 0), /Truncated/)
  const extended = source.slice(), view = new DataView(extended.buffer)
  view.setUint32(0, 1); view.setBigUint64(8, 0xffffffffffffffffn)
  await assert.rejects(selectMp4AudioTrack(extended, 0), /safe integer/)
  const many = new Uint8Array(100001 * 8), manyView = new DataView(many.buffer)
  for (let at = 0; at < many.length; at += 8) { manyView.setUint32(at, 8); many.set([102, 114, 101, 101], at + 4) }
  await assert.rejects(selectMp4AudioTrack(many, 0), /box budget/)
  assert.equal(hash(source), before)
})

test('duplicate IDs, unknown handlers, external data and encrypted sample entries are explicit errors', async () => {
  const original = fixture('multitrack.mp4')
  const duplicate = original.slice(), duplicateTracks = tracks(duplicate), duplicateView = new DataView(duplicate.buffer)
  duplicateView.setUint32(duplicateTracks[1]!.header.body + 12, duplicateTracks[0]!.id)
  await assert.rejects(selectMp4AudioTrack(duplicate, 0), /unique/)
  const handlerBytes = original.slice(), audio = tracks(handlerBytes).find((track) => track.kind === 'soun')!, handler = required(audio.media, 'hdlr')
  handlerBytes.set([116, 101, 120, 116], handler.body + 8)
  await assert.rejects(selectMp4AudioTrack(handlerBytes, 0), /handler/)
  const external = original.slice(), externalTrack = tracks(external).find((track) => track.kind === 'soun')!,
    minf = inside(external, required(externalTrack.media, 'minf')),
    dref = required(inside(external, required(minf, 'dinf')), 'dref'), reference = boxes(external, dref.body + 8, dref.end)[0]!
  external[reference.body + 3] = 0
  await assert.rejects(selectMp4AudioTrack(external, 0), /External/)
  const encrypted = original.slice(), encryptedTrack = tracks(encrypted).find((track) => track.kind === 'soun')!,
    encryptedMinf = inside(encrypted, required(encryptedTrack.media, 'minf')),
    stsd = required(inside(encrypted, required(encryptedMinf, 'stbl')), 'stsd')
  changeType(encrypted, boxes(encrypted, stsd.body + 8, stsd.end)[0]!, 'enca')
  await assert.rejects(selectMp4AudioTrack(encrypted, 0), /encrypted/)
  await assert.rejects(selectMp4AudioTrack(append(original, box('uuid', new Uint8Array(16))), 0), /Unsupported/)
})

test('standards-based tfra ordinals and FFmpeg first-sample ordinals select the same media', async () => {
  for (const name of ['fragmented.mp4', 'interleaved.mp4']) {
    const original = fixture(name), corrected = original.slice(), index = randomAccess(corrected)
    assert(index.length > 0)
    for (const entry of index) {
      assert.equal(entry.ordinal, 1, 'The unmodified hosted FFmpeg fixture must exercise its constant-one writer')
      assert.equal(entry.ordinalWidth, 1)
      const moof = boxes(corrected).find((box) => box.start === entry.offset)!,
        trafs = inside(corrected, moof).filter((box) => box.kind === 'traf'),
        ordinal = trafs.findIndex((box) => fragmentTrackId(corrected, box) === entry.id) + 1
      assert(ordinal >= 1)
      corrected[entry.ordinalAt] = ordinal
    }
    assert(randomAccess(corrected).some((entry) => entry.ordinal === 3))
    for (const selected of [0, 1]) {
      const fromOriginal = await selectMp4AudioTrack(original, selected), fromCorrected = await selectMp4AudioTrack(corrected, selected)
      assert(fromOriginal); assert(fromCorrected)
      assert.deepEqual(await samples(fromOriginal.bytes), await samples(fromCorrected.bytes))
      assert.deepEqual(randomAccess(fromOriginal.bytes), randomAccess(fromCorrected.bytes))
    }
  }
})

test('delay_moov audio indexes use a single presentation clock and retain both decoded languages',
  { timeout: 120000 }, async () => {
    const name = 'fragment-open-edit.mp4', source = fixture(name), packets = packetReference(name, source)
    const audio = tracks(source).filter(track => track.kind === 'soun')
    assert.equal(audio.length, 2)
    const original = new DataView(source.buffer), index = randomAccess(source)
    for (const [choice, track] of audio.entries()) {
      const rows = index.filter(row => row.id === track.id)
      assert(rows.length > 3)
      const media = source.slice(), clock = new DataView(media.buffer)
      const times = rows.map((row) => {
        assert.equal(row.offsetWidth, 8)
        assert.equal(row.ordinal, 1)
        const moof = boxes(source).find(box => box.start === row.offset)!
        const traf = inside(source, moof).find(box => box.kind === 'traf' && fragmentTrackId(source, box) === track.id)!
        const tfdt = required(inside(source, traf), 'tfdt')
        assert.equal(source[tfdt.body], 1)
        const tick = original.getBigUint64(tfdt.body + 4), at = row.offsetAt - row.offsetWidth
        // AAC has no composition offsets. FFmpeg writes the first 1024
        // samples as preroll, with the first negative PTS clipped to zero.
        const pts = original.getBigUint64(at)
        assert.equal(pts, tick < 1024n ? 0n : tick - 1024n)
        clock.setBigUint64(at, tick)
        return { tick, pts, at }
      })
      assert.equal(times[0]!.tick, 0n)
      assert(times[1]!.pts > 0n)
      const selected = await selectMp4Tracks(source, { video: 0, audio: choice }, { completeFragmentDurations: true })
      assert(selected?.completedDuration)
      assert.equal(selected.selectedAudioTrackId, track.id)
      checkFragmentAddresses(selected.bytes, packets)
      const retained = randomAccess(selected.bytes).filter(row => row.id === track.id)
      assert.deepEqual(retained.map(row => [row.offset, row.ordinal]), rows.map(row => [row.offset, 2]))
      const output = new DataView(selected.bytes.buffer)
      assert.deepEqual(retained.map(row => output.getBigUint64(row.offsetAt - 8)), times.map(time => time.pts))
      await compareDecoded(name, selected.bytes, 0, choice)
      const raw = await selectMp4Tracks(media, { video: 0, audio: choice })
      assert(raw)
      assert.deepEqual(randomAccess(raw.bytes), randomAccess(selected.bytes))
      // An index switching between two individually plausible origins
      // must be rejected even for a language that will be removed.
      const second = times[1]!
      for (const wrong of [second.pts + 1n, second.tick]) {
        const bad = source.slice()
        new DataView(bad.buffer).setBigUint64(second.at, wrong)
        await assert.rejects(selectMp4Tracks(bad, { video: 0, audio: choice }), /random access entry/)
        await assert.rejects(selectMp4TracksBlob(new Blob([bad]), { video: 0, audio: 1 - choice }), /random access entry/)
      }
    }
    assert.deepEqual(source, fixture(name))
  })

test('a sub-millisecond delayed AAC origin must agree across every shared movie fragment',
  { timeout: 120000 }, async () => {
    const name = 'fragment-delayed-edit.mp4', input = fixture(name), packets = packetReference(name, input)
    const second = tracks(input).filter(track => track.kind === 'soun')[1]!
    const rows = randomAccess(input).filter(row => row.id === second.id)
    assert(rows.length > 3)
    const view = new DataView(input.buffer)
    const fragments = boxes(input).filter(box => box.kind === 'moof')
    let damaged = false
    for (const row of rows) {
      const moof = fragments.find(box => box.start === row.offset)!
      const children = inside(input, moof).filter(box => box.kind === 'traf')
      const index = children.findIndex(child => fragmentTrackId(input, child) === second.id)
      assert(index >= 0)
      const tfdt = required(inside(input, children[index]!), 'tfdt')
      assert.equal(input[tfdt.body], 1)
      assert.equal(row.offsetWidth, 8)
      const at = row.offsetAt - 8, time = view.getBigUint64(at)
      assert.equal(time - view.getBigUint64(tfdt.body + 4), 22976n)
      if (damaged || index === 0 || row.ordinal !== 1 || row === rows[0]) continue
      // Both origins still round down to 478 ms in this movie. Only a
      // constant offset for the whole table can distinguish this change.
      const wrong = input.slice()
      new DataView(wrong.buffer).setBigUint64(at, time + 1n)
      await assert.rejects(selectMp4AudioTrack(wrong, 1), /random access entry/)
      await assert.rejects(selectMp4AudioTrack(wrong, 0), /random access entry/)
      damaged = true
    }
    assert(damaged)
    for (const audio of [0, 1]) {
      const choice = await selectMp4Tracks(input, { video: 0, audio }, { completeFragmentDurations: true })
      assert(choice?.completedDuration)
      checkFragmentAddresses(choice.bytes, packets)
      await compareDecoded(name, choice.bytes, 0, audio)
    }
  })

test('tfra compatibility recovery rejects wrong times, runs, samples, offsets and ambiguous tracks', async () => {
  const original = fixture('fragmented.mp4'), audio = tracks(original).filter((track) => track.kind === 'soun'),
    entry = randomAccess(original).find((entry) => entry.id === audio[0]!.id)!
  assert.equal(entry.ordinal, 1); assert.equal(entry.ordinalWidth, 1)
  assert.equal(entry.offsetWidth, 8)
  assert.equal(new DataView(original.buffer).getUint32(entry.box.body + 8), 0, 'The three ordinal fields each occupy one byte')
  for (const damage of ['time', 'run', 'sample', 'ordinal', 'offset', 'ambiguous'] as const) {
    const bytes = original.slice(), view = new DataView(bytes.buffer)
    if (damage === 'time') {
      const at = entry.offsetAt - entry.offsetWidth
      view.setBigUint64(at, view.getBigUint64(at) + 1n)
    } else if (damage === 'run') bytes[entry.ordinalAt + 1] = 2
    else if (damage === 'sample') bytes[entry.ordinalAt + 2] = 2
    else if (damage === 'ordinal') bytes[entry.ordinalAt] = 3
    else if (damage === 'offset') view.setBigUint64(entry.offsetAt, BigInt(entry.offset + 1))
    else {
      const moof = boxes(bytes).find((box) => box.start === entry.offset)!,
        other = inside(bytes, moof).filter((box) => box.kind === 'traf')
          .find((box) => fragmentTrackId(bytes, box) === audio[1]!.id)!
      view.setUint32(required(inside(bytes, other), 'tfhd').body + 4, audio[0]!.id)
    }
    await assert.rejects(selectMp4AudioTrack(bytes, 0), /random access entry/, damage)
    assert.deepEqual(original, fixture('fragmented.mp4'), 'Malformed candidate copies must not alter the archived fixture')
  }
})

test('an omitted offset pointing at moof and invalid random-access ordinals reject', async () => {
  const original = fixture('fragmented.mp4'),
    moof = boxes(original).find((box) => box.kind === 'moof')!, trafs = inside(original, moof).filter((box) => box.kind === 'traf')
  assert.equal(trafs.length, 3)
  const missing = original.slice(), trun = inside(missing, trafs[0]!).find((box) => box.kind === 'trun')!, missingView = new DataView(missing.buffer)
  missingView.setUint32(trun.body, missingView.getUint32(trun.body) & ~1)
  await assert.rejects(selectMp4AudioTrack(missing, 1), /explicit data offset/)
  const invalidIndex = original.slice(), entry = randomAccess(invalidIndex)[0]!
  invalidIndex.fill(0, entry.ordinalAt, entry.ordinalAt + entry.ordinalWidth)
  await assert.rejects(selectMp4AudioTrack(invalidIndex, 1), /random access entry/)
})

test('explicit zero sizes and empty runs establish an inherited base, but missing size metadata does not', async () => {
  const original = fixture('inherited.mp4'), top = boxes(original), ftyp = required(top, 'ftyp'), moov = required(top, 'moov'),
    audio = tracks(original).filter((track) => track.kind === 'soun'),
    packet = packetReference('inherited.mp4', original).get(audio[1]!.id)![0]!,
    prefix = append(original.subarray(ftyp.start, ftyp.end), original.subarray(moov.start, moov.end)),
    payload = original.subarray(packet.offset, packet.offset + packet.size)
  for (const kind of ['sample-zero', 'default-zero', 'empty', 'missing'] as const) {
    const firstHeader = new Uint8Array(kind === 'default-zero' ? 12 : 8), firstFields = new DataView(firstHeader.buffer),
      firstRun = new Uint8Array(kind === 'sample-zero' ? 16 : 12), firstRunFields = new DataView(firstRun.buffer),
      nextHeader = new Uint8Array(8), nextFields = new DataView(nextHeader.buffer),
      nextRun = new Uint8Array(20), nextRunFields = new DataView(nextRun.buffer), sequence = new Uint8Array(8)
    firstFields.setUint32(0, kind === 'default-zero' ? 16 : 0); firstFields.setUint32(4, audio[0]!.id)
    firstRunFields.setUint32(0, kind === 'sample-zero' ? 0x201 : 1)
    firstRunFields.setUint32(4, kind === 'empty' ? 0 : 1)
    nextFields.setUint32(4, audio[1]!.id)
    nextRunFields.setUint32(0, 0x301); nextRunFields.setUint32(4, 1)
    nextRunFields.setUint32(12, 1024); nextRunFields.setUint32(16, payload.length)
    new DataView(sequence.buffer).setUint32(4, 1)
    const fragment = () => box('moof', append(box('mfhd', sequence),
      box('traf', append(box('tfhd', firstHeader), box('tfdt', new Uint8Array(8)), box('trun', firstRun))),
      box('traf', append(box('tfhd', nextHeader), box('tfdt', new Uint8Array(8)), box('trun', nextRun))))),
      relativeAddress = fragment().length + 8 + 7
    firstRunFields.setInt32(8, relativeAddress)
    // The following run starts at inherited-base + 0, after seven padding
    // bytes. Explicit zero packets and count=0 runs both leave that address.
    const bytes = append(prefix, fragment(), box('mdat', append(new Uint8Array(7).fill(0x5a), payload))),
      defaults = required(inside(bytes, required(boxes(bytes), 'moov')), 'mvex'), view = new DataView(bytes.buffer),
      previousDefault = inside(bytes, defaults).find((entry) => entry.kind === 'trex' && view.getUint32(entry.body + 4) === audio[0]!.id)!
    view.setUint32(previousDefault.body + 16, 0)
    if (kind === 'missing') {
      await assert.rejects(selectMp4AudioTrack(bytes, 1), /known preceding sample sizes/)
      continue
    }
    const selected = await selectMp4AudioTrack(bytes, 1)
    assert(selected)
    assert.deepEqual(fragmentSamples(selected.bytes).tracks.get(audio[1]!.id), [{
      offset: prefix.length + relativeAddress, size: payload.length, dts: 0, cts: 0, duration: 1024, data: packet.data,
    }])
    const data = required(boxes(bytes), 'mdat')
    assert.deepEqual(selected.bytes.subarray(data.start, data.end), bytes.subarray(data.start, data.end))
  }
})

test('later explicit trun offsets cannot bypass validation through MP4Box inferred contiguous addresses', async () => {
  const original = fixture('fragmented.mp4'), moof = boxes(original).find((box) => box.kind === 'moof')!,
    audio = tracks(original).filter((track) => track.kind === 'soun')[0]!, view = new DataView(original.buffer),
    traf = inside(original, moof).filter((box) => box.kind === 'traf').find((box) =>
      view.getUint32(required(inside(original, box), 'tfhd').body + 4) === audio.id)!,
    originalRun = inside(original, traf).find((box) => box.kind === 'trun')!, flags = view.getUint32(originalRun.body) & 0xffffff
  const tfhd = required(inside(original, traf), 'tfhd')
  assert(view.getUint32(tfhd.body) & 0x020000)
  assert.equal(view.getUint32(tfhd.body) & 1, 0)
  assert(flags & 1); assert(flags & 0x200)
  assert(view.getUint32(originalRun.body + 4) >= 3)
  const stride = [0x100, 0x200, 0x400, 0x800].filter((bit) => flags & bit).length * 4,
    sizeAt = originalRun.body + 8 + 4 + (flags & 4 ? 4 : 0) + (flags & 0x100 ? 4 : 0),
    sizes = [0, 1, 2].map((index) => view.getUint32(sizeAt + index * stride)),
    firstOffset = view.getInt32(originalRun.body + 8), thirdOffset = firstOffset + sizes[0]! + sizes[1]!
  // Literal fields are read independently of MP4Box's known later-run bug.
  assert(moof.start + thirdOffset + sizes[2]! <= original.length)
  const run = (offset: number, size: number) => {
    const body = new Uint8Array(16), fields = new DataView(body.buffer)
    fields.setUint32(0, 0x201); fields.setUint32(4, 1)
    fields.setInt32(8, offset); fields.setUint32(12, size)
    return box('trun', body)
  }
  for (const offset of [thirdOffset, 0x7fffffff]) {
    const first = run(firstOffset, sizes[0]!), second = run(offset, sizes[2]!),
      spare = originalRun.end - originalRun.start - first.length - second.length
    assert(spare >= 8)
    const source = original.slice()
    source.set(append(first, second, box('free', new Uint8Array(spare - 8))), originalRun.start)
    if (offset === thirdOffset) {
      const chosen = await selectMp4AudioTrack(source, 0)
      assert(chosen)
      const kept = fragmentSamples(chosen.bytes).tracks.get(audio.id)!
      assert.deepEqual(kept.slice(0, 2).map(({ offset, size, data }) => ({ offset, size, data })), [
        { offset: moof.start + firstOffset, size: sizes[0]!,
          data: hash(original.subarray(moof.start + firstOffset, moof.start + firstOffset + sizes[0]!)) },
        { offset: moof.start + thirdOffset, size: sizes[2]!,
          data: hash(original.subarray(moof.start + thirdOffset, moof.start + thirdOffset + sizes[2]!)) },
      ])
      assert.equal(chosen.bytes.length, source.length)
      assert.deepEqual(chosen.bytes.subarray(originalRun.start, originalRun.end), source.subarray(originalRun.start, originalRun.end))
    } else {
      // Validate even the audio being removed: otherwise a broken parser's
      // invented contiguous address could hide the actual out-of-file offset.
      await assert.rejects(selectMp4AudioTrack(source, 1), /run offset is outside/)
    }
  }
})

/** A small real-AAC fragment with literal addresses: packet A twice, seven
 * sentinel bytes, then packet B. No production parser computes expectations.
 * The explicit-base variant places mdat before moof so both run offsets are
 * negative; the other variant uses the moof start as its base. */
function addressedFragment(override: boolean, negative: boolean, implicitFirst = false) {
  const original = fixture('fragmented.mp4'), audio = tracks(original).find((track) => track.kind === 'soun')!,
    packets = packetReference('fragmented.mp4', original).get(audio.id)!,
    first = packets[0]!, second = packets[1]!,
    a = original.slice(first.offset, first.offset + first.size), b = original.slice(second.offset, second.offset + second.size),
    originalTop = boxes(original), ftyp = required(originalTop, 'ftyp'), moov = required(originalTop, 'moov'),
    prefix = append(original.subarray(ftyp.start, ftyp.end), original.subarray(moov.start, moov.end)),
    prefixView = new DataView(prefix.buffer),
    defaults = required(inside(prefix, required(boxes(prefix), 'moov')), 'mvex'),
    trex = inside(prefix, defaults).find((box) => box.kind === 'trex' && prefixView.getUint32(box.body + 4) === audio.id)!
  assert.equal(hash(a), first.data); assert.equal(hash(b), second.data)
  assert(a.length > 0 && b.length > 0)
  // Deliberately wrong trex defaults in the override variant prove precedence.
  prefixView.setUint32(trex.body + 12, override ? 7 : 1024)
  prefixView.setUint32(trex.body + 16, override ? 1 : a.length)
  const duration = override ? 2048 : 1024, media = box('mdat', append(a, a, new Uint8Array(7).fill(0x5a), b)),
    header = new Uint8Array(8 + (negative ? 8 : 0) + (override ? 8 : 0)), headerView = new DataView(header.buffer),
    clock = new Uint8Array(12), clockView = new DataView(clock.buffer), sequence = new Uint8Array(8),
    firstRun = new Uint8Array(implicitFirst ? 8 : 12), firstView = new DataView(firstRun.buffer),
    nextRun = new Uint8Array(12), nextView = new DataView(nextRun.buffer),
    lastRun = new Uint8Array(24), lastView = new DataView(lastRun.buffer)
  headerView.setUint32(0, (negative ? 1 : 0x020000) | (override ? 0x18 : 0))
  headerView.setUint32(4, audio.id)
  if (override) {
    headerView.setUint32(negative ? 16 : 8, duration)
    headerView.setUint32(negative ? 20 : 12, a.length)
  }
  clockView.setUint32(0, 0x01000000); clockView.setBigUint64(4, 4096n)
  new DataView(sequence.buffer).setUint32(4, 1)
  firstView.setUint32(0, implicitFirst ? 0 : 1); firstView.setUint32(4, 1)
  nextView.setUint32(0, 0x800); nextView.setUint32(4, 1); nextView.setUint32(8, 0x80000000)
  lastView.setUint32(0, 0x01000b01); lastView.setUint32(4, 1)
  lastView.setUint32(12, 512); lastView.setUint32(16, b.length); lastView.setInt32(20, -32)
  const fragment = () => box('moof', append(box('mfhd', sequence), box('traf', append(box('tfhd', header), box('tfdt', clock),
    box('trun', firstRun), box('trun', nextRun), box('trun', lastRun)))))
  const fragmentLength = fragment().length, mediaStart = prefix.length + (negative ? 0 : fragmentLength),
    firstAddress = mediaStart + 8, lastAddress = firstAddress + a.length * 2 + 7,
    base = implicitFirst ? firstAddress : negative ? mediaStart + media.length : prefix.length
  if (negative) headerView.setBigUint64(8, BigInt(base))
  if (!implicitFirst) firstView.setInt32(8, firstAddress - base)
  lastView.setInt32(8, lastAddress - base)
  const bytes = negative ? append(prefix, media, fragment()) : append(prefix, fragment(), media)
  const expected: Sample[] = [
    { offset: firstAddress, size: a.length, dts: 4096, cts: 4096, duration, data: first.data },
    { offset: firstAddress + a.length, size: a.length, dts: 4096 + duration,
      cts: 4096 + duration + 2147483648, duration, data: first.data },
    { offset: lastAddress, size: b.length, dts: 4096 + duration * 2,
      cts: 4096 + duration * 2 - 32, duration: 512, data: second.data },
  ]
  return { bytes, id: audio.id, expected }
}

for (const override of [false, true]) for (const negative of [false, true])
  test(`fragment addresses: ${override ? 'tfhd override' : 'trex default'}, ${negative ? 'negative explicit base' : 'moof base'}`, async () => {
    const { bytes, id, expected } = addressedFragment(override, negative), before = hash(bytes), chosen = await selectMp4AudioTrack(bytes, 0)
    assert(chosen)
    assert.equal(chosen.selectedTrackId, id)
    assert.deepEqual(fragmentSamples(bytes).tracks.get(id), expected)
    assert.deepEqual(fragmentSamples(chosen.bytes).tracks.get(id), expected)
    assert.equal(hash(bytes), before)
    assert.equal(chosen.bytes.length, bytes.length)
    const media = required(boxes(bytes), 'mdat')
    assert.deepEqual(chosen.bytes.subarray(media.start, media.end), bytes.subarray(media.start, media.end))
    const runs = fragmentSamples(chosen.bytes).runs
    assert.equal(runs.length, 3)
    assert.equal(runs[1]!.explicit, false)
    assert.equal(runs[1]!.offset, expected[1]!.offset)
    assert.notEqual(runs[2]!.offset, runs[2]!.previous)
  })

test('first omitted offset uses the absolute tfhd, second continues it and third jumps from that same base', async () => {
  const { bytes, id, expected } = addressedFragment(true, true, true)
  const selected = await selectMp4AudioTrack(bytes, 0)
  assert(selected)
  const result = fragmentSamples(selected.bytes)
  assert.deepEqual(result.runs.map(run => run.explicit), [false, false, true])
  assert.deepEqual(result.tracks.get(id), expected)
  const bad = bytes.slice(), moof = required(boxes(bad), 'moof'), traf = required(inside(bad, moof), 'traf'),
    tfhd = required(inside(bad, traf), 'tfhd')
  new DataView(bad.buffer).setBigUint64(tfhd.body + 8, BigInt(expected[0]!.offset - 1))
  await assert.rejects(selectMp4AudioTrack(bad, 0), /outside media data/)
})

test('an implicit first run, a continuation and a disjoint last run share one fixed base during rewriting', async () => {
  const { bytes, id, expected } = addressedFragment(true, true, true),
    other = tracks(bytes).find(track => track.kind === 'soun' && track.id !== id)!.id,
    moof = required(boxes(bytes), 'moof'), first = expected[0]!, last = expected[2]!
  // The preceding track has a real zero-sized sample at an absolute address.
  // The next track starts there, behind the moof, so the rewritten offsets
  // must be negative. The sentinel gap before the third packet stays intact.
  const previous = box('traf', append(box('tfhd', words(1, other, 0, first.offset)),
    box('tfdt', words(0, 0)), box('trun', words(0x301, 1, 0, 1024, 0))))
  for (const kind of ['trailing-padding', 'unused-size', 'unused-duration', 'duplicate-description', 'required-defaults']) {
    const duration = kind === 'unused-duration', size = kind === 'unused-size'
    // Keep the original 0x1a source: its description is identical to trex.
    // The 0x18 variant needs both defaults and has no such spare word.
    const header = kind === 'duplicate-description' ? words(0x1a, id, 1, first.duration, first.size)
      : words(0x18, id, first.duration, first.size)
    const following = box('traf', append(box('tfhd', header),
      box('tfdt', words(0, first.dts)),
      box('trun', words(0x300, 1, first.duration, first.size)),
      box('trun', words(0x800 | (duration ? 0x100 : 0) | (size ? 0x200 : 0), 1,
        ...(duration ? [first.duration] : []), ...(size ? [first.size] : []), 0x80000000)),
      box('trun', words(0x01000b01, 1, last.offset - first.offset, last.duration, last.size, -32)),
      kind === 'trailing-padding' ? box('free', words(0)) : new Uint8Array()))
    const source = append(bytes.subarray(0, moof.start), box('moof', append(box('mfhd', words(0, 1)), previous, following)))
    const selected = await selectMp4Tracks(source, {})
    assert(selected)
    assert.equal(source.length, selected.bytes.length)
    const { runs, attributes, tracks: output } = fragmentSamples(selected.bytes)
    assert.deepEqual(output.get(id), expected)
    assert.deepEqual(attributes, fragmentSamples(source).attributes)
    const retained = runs.filter(run => run.id === id)
    assert.deepEqual(retained.map(run => run.explicit), [kind !== 'required-defaults', false, true])
    if (kind === 'required-defaults') assert.deepEqual(selected.bytes, source)
    else for (const run of retained) assert.equal(run.base, moof.start)
  }
})

test('compact audio fragments preserve dependent sample flags, defaults, clock widths and disjoint packet offsets', async () => {
  const { bytes, id, expected } = addressedFragment(true, true, true),
    other = tracks(bytes).find(track => track.kind === 'soun' && track.id !== id)!.id,
    moof = required(boxes(bytes), 'moof'), first = expected[0]!, last = expected[2]!,
    mvex = required(inside(bytes, required(boxes(bytes), 'moov')), 'mvex'),
    trex = inside(bytes, mvex).find(item => item.kind === 'trex' && new DataView(bytes.buffer).getUint32(item.body + 4) === id)!,
    sync = 0x02000000, dependent = 0x01010000
  for (const kind of ['duration', 'size', 'flags', 'first-flags', 'later-flags', 'all-overridden',
    'previous-clock', 'previous-default', 'required-previous', 'long-clock', 'following-free', 'short-free', 'different-flags']) {
    const all = kind === 'all-overridden', one = kind === 'first-flags' || kind === 'different-flags' || all,
      third = kind === 'later-flags' || all, wide = kind === 'previous-clock' || kind === 'long-clock'
    const priorDuration = kind === 'previous-default' || kind === 'required-previous'
    const previous = box('traf', append(box('tfhd', priorDuration
      ? words(9, other, 0, first.offset, 900) : words(1, other, 0, first.offset)),
      box('tfdt', wide ? words(0x01000000, kind === 'long-clock' ? 1 : 0, 0xffffffff) : words(0, 0)),
      box('trun', kind === 'required-previous' ? words(0x201, 1, 0, 0) : words(0x301, 1, 0, 1024, 0))))
    const audio = box('traf', append(box('tfhd', words(0x38, id, first.duration, first.size, sync)),
      box('tfdt', words(0, first.dts)),
      box('trun', words(one ? 4 : 0, 1, ...(one ? [kind === 'first-flags' ? sync : dependent] : []))),
      box('trun', words(all ? 0xc00 : 0x800, 1, ...(all ? [dependent] : []), 0x80000000)),
      box('trun', words(third ? 0x01000b05 : 0x01000b01, 1, last.offset - first.offset,
        ...(third ? [all ? dependent : sync] : []), last.duration, last.size, -32))))
    const sibling = kind === 'following-free' ? box('free', words(0)) : kind === 'short-free' ? box('free') : new Uint8Array()
    const source = append(bytes.subarray(0, moof.start), box('moof', append(box('mfhd', words(0, 1)), previous, audio, sibling)))
    const view = new DataView(source.buffer)
    if (kind === 'duration') view.setUint32(trex.body + 12, first.duration)
    if (kind === 'size') view.setUint32(trex.body + 16, first.size)
    view.setUint32(trex.body + 20, kind === 'flags' ? sync : dependent)
    const before = fragmentSamples(source), originalHash = hash(source)
    assert.deepEqual(before.tracks.get(id), expected, kind)
    const selected = await selectMp4Tracks(source, {})
    const sparse = await selectMp4TracksBlob(new Blob([Uint8Array.from(source)]), {})
    assert(selected && sparse)
    const restored = source.slice()
    for (const { offset, bytes: patch } of sparse.patches) {
      assert(offset >= moof.start && offset + patch.length <= source.length)
      restored.set(patch, offset)
    }
    assert.equal(hash(source), originalHash)
    assert.deepEqual(restored, selected.bytes, kind)
    const after = fragmentSamples(restored)
    assert.deepEqual(after.tracks, before.tracks, kind)
    assert.deepEqual(after.attributes, before.attributes, kind)
    const unchanged = ['required-previous', 'long-clock', 'short-free', 'different-flags'].includes(kind)
    assert.deepEqual(after.runs.filter(run => run.id === id).map(run => run.explicit), [!unchanged, false, true], kind)
    if (unchanged) assert.deepEqual(restored, source, kind)
    else {
      for (const run of after.runs.filter(run => run.id === id)) assert.equal(run.base, moof.start)
      const children = inside(restored, required(boxes(restored), 'moof'))
      if (kind === 'following-free') {
        const padding = required(children, 'free')
        assert.equal(padding.body, padding.end)
      }
      if (kind === 'previous-clock') {
        const clock = required(inside(restored, children[1]!), 'tfdt')
        assert.equal(restored[clock.body], 0)
        assert.equal(new DataView(restored.buffer).getUint32(clock.body + 4), 0xffffffff)
      }
      if (kind === 'previous-default') {
        const header = required(inside(restored, children[1]!), 'tfhd')
        assert.equal(new DataView(restored.buffer).getUint32(header.body), 1)
        assert.equal(new DataView(restored.buffer).getBigUint64(header.body + 8), BigInt(first.offset))
      }
    }
  }
})

test('a second sample can require the default flags and an explicit zero byte size can establish the next base', async () => {
  const { bytes, id, expected } = addressedFragment(true, true, true)
  const other = tracks(bytes).find(track => track.kind === 'soun' && track.id !== id)!.id
  const prefix = bytes.slice(0, required(boxes(bytes), 'moof').start), first = expected[0]!
  const mvex = required(inside(prefix, required(boxes(prefix), 'moov')), 'mvex'), view = new DataView(prefix.buffer)
  const trex = inside(prefix, mvex).find(item => item.kind === 'trex' && view.getUint32(item.body + 4) === id)!
  view.setUint32(trex.body + 16, 0)
  view.setUint32(trex.body + 20, 0x01010000)
  const previous = box('traf', append(box('tfhd', words(1, other, 0, first.offset)),
    box('tfdt', words(0, 0)), box('trun', words(0x300, 1, 1024, 0))))
  const clock = box('tfdt', words(0, first.dts))
  const audio = box('traf', append(box('tfhd', words(0x38, id, first.duration, first.size, 0x02000000)), clock,
    box('trun', words(0x804, 2, 0x01010000, 0, 0x80000000))))
  const empty = box('traf', append(box('tfhd', words(16, id, 0)), clock, box('trun', words(0x100, 1, 0))))
  for (const pieces of [[audio], [empty, audio]]) {
    const source = append(prefix, box('moof', append(box('mfhd', words(0, 1)), previous, ...pieces)))
    const selected = await selectMp4Tracks(source, {})
    assert(selected)
    assert.deepEqual(selected.bytes, source)
    const result = fragmentSamples(selected.bytes)
    assert.deepEqual(result.tracks.get(id)!.slice(-2), expected.slice(0, 2))
    assert.deepEqual(result.attributes.get(id)!.slice(-2).map(sample => sample.flags), [0x01010000, 0x02000000])
  }
})

test('adjacent languages borrow from opposite sides of one moof without overlapping their edits', async () => {
  const { bytes, id, expected } = addressedFragment(true, true, true)
  const streams = tracks(bytes), video = streams.find(track => track.kind === 'vide')!.id,
    other = streams.find(track => track.kind === 'soun' && track.id !== id)!.id,
    moof = required(boxes(bytes), 'moof'), [first, second, last] = expected
  assert(first && second && last)
  const lead = box('traf', append(box('tfhd', words(1, video, 0, first.offset)),
    box('tfdt', words(0x01000000, 0, 965)), box('trun', words(0x300, 1, 1024, 0))))
  const a = box('traf', append(box('tfhd', words(0, id)), box('tfdt', words(0, first.dts)),
    box('trun', words(0x300, 1, first.duration, first.size))))
  const b = box('traf', append(box('tfhd', words(0, other)), box('tfdt', words(0, second.dts)),
    box('trun', words(0xb00, 1, second.duration, second.size, 0x80000000)),
    box('trun', words(0x01000b01, 1, last.offset - second.offset, last.duration, last.size, -32))))
  const source = append(bytes.subarray(0, moof.start), box('moof', append(
    box('mfhd', words(0, 1)), lead, a, b, box('free', words(0xaaaaaaaa)))))
  const before = fragmentSamples(source), selected = await selectMp4Tracks(source, {})
  assert(selected)
  const after = fragmentSamples(selected.bytes), top = required(boxes(selected.bytes), 'moof')
  assert.deepEqual(top, required(boxes(source), 'moof'))
  assert.deepEqual(after.tracks, before.tracks)
  assert.deepEqual(after.attributes, before.attributes)
  assert.deepEqual(after.tracks.get(id), [first])
  assert.deepEqual(after.tracks.get(other), [second, last])
  assert.deepEqual(after.runs.slice(1).map(run => [run.explicit, run.base]),
    [[true, moof.start], [true, moof.start], [true, moof.start]])
  assert.deepEqual(inside(selected.bytes, top).slice(1).map(item => item.end - item.start),
    [lead.length - 4, a.length + 4, b.length + 4, 8])
  const again = await selectMp4Tracks(selected.bytes, {})
  assert(again)
  assert.deepEqual(again.bytes, selected.bytes)
})

test('fragment ranges and default sample extents reject without trusting inferred parser offsets', async () => {
  const { bytes } = addressedFragment(true, true),
    moof = required(boxes(bytes), 'moof'), traf = required(inside(bytes, moof), 'traf'),
    items = inside(bytes, traf), runs = items.filter((box) => box.kind === 'trun'), tfhd = required(items, 'tfhd')
  for (const offset of [-0x80000000, 0x7fffffff]) {
    const invalid = bytes.slice()
    new DataView(invalid.buffer).setInt32(runs[2]!.body + 8, offset)
    await assert.rejects(selectMp4AudioTrack(invalid, 0), /run offset is outside/)
  }
  const crossing = bytes.slice(), data = required(boxes(crossing), 'mdat'), crossingView = new DataView(crossing.buffer),
    base = Number(crossingView.getBigUint64(tfhd.body + 8))
  // A valid in-file address that crosses the end of mdat must still reject.
  crossingView.setInt32(runs[2]!.body + 8, data.end - 1 - base)
  await assert.rejects(selectMp4AudioTrack(crossing, 0), /outside media data/)
  const wrongDefault = bytes.slice()
  new DataView(wrongDefault.buffer).setUint32(tfhd.body + 20, bytes.length)
  await assert.rejects(selectMp4AudioTrack(wrongDefault, 0), /outside media data/)
})

test('fragment decode/composition timestamp sums must remain safe integers', async () => {
  const { bytes } = addressedFragment(false, false), moof = required(boxes(bytes), 'moof'),
    traf = required(inside(bytes, moof), 'traf'), tfdt = required(inside(bytes, traf), 'tfdt')
  for (const time of [BigInt(Number.MAX_SAFE_INTEGER), BigInt(Number.MAX_SAFE_INTEGER) - 1000000n]) {
    const unsafe = bytes.slice()
    new DataView(unsafe.buffer).setBigUint64(tfdt.body + 4, time)
    // The second value has safe decode ends, but the unsigned version-0
    // composition offset on run two exceeds the safe timestamp range.
    await assert.rejects(selectMp4AudioTrack(unsafe, 0), /Invalid MP4 sample extent or timestamp/)
  }
})

/** Add a genuine byte-range sidx to the fragmented fixture. Only the insertion
 * itself relocates bytes, so repair its original absolute tfra offsets here;
 * the selector must then preserve this new source's offsets without remuxing. */
function indexedFragment(source: Uint8Array, referenceId: number): Uint8Array {
  const originalTop = boxes(source), ftyp = required(originalTop, 'ftyp'), first = originalTop.find((box) => box.kind === 'moof')!,
    last = originalTop.filter((box) => box.kind === 'mdat').at(-1)!, body = new Uint8Array(36), view = new DataView(body.buffer)
  view.setUint32(4, referenceId); view.setUint32(8, 1000)
  view.setUint32(16, first.start - ftyp.end)
  view.setUint16(22, 1); view.setUint32(24, last.end - first.start); view.setUint32(28, 6000)
  const index = box('sidx', body), bytes = append(source.subarray(0, ftyp.end), index, source.subarray(ftyp.end)), output = new DataView(bytes.buffer)
  for (const entry of randomAccess(source)) {
    const at = entry.offsetAt + index.length, offset = entry.offset + index.length
    if (entry.offsetWidth === 8) output.setBigUint64(at, BigInt(offset))
    else output.setUint32(at, offset)
  }
  return bytes
}

for (const implicit of [false, true])
test(`${implicit ? 'implicit offsets: ' : ''}retained sidx byte ranges stay exact while an unselected track index becomes free`, async () => {
  const original = implicit ? Uint8Array.from(omitFirstOffsets(fixture('inherited.mp4'))) : fixture('fragmented.mp4'),
    audio = tracks(original).filter((track) => track.kind === 'soun')
  for (const reference of [0, 1]) {
    const indexed = indexedFragment(original, audio[reference]!.id), sidx = required(boxes(indexed), 'sidx'), chosen = await selectMp4AudioTrack(indexed, 1)
    assert(chosen)
    assert.equal(chosen.bytes.length, indexed.length)
    assert.equal(text(chosen.bytes, sidx.start + 4), reference === 1 ? 'sidx' : 'free')
    assert.deepEqual(chosen.bytes.subarray(sidx.body, sidx.end), indexed.subarray(sidx.body, sidx.end))
    const before = await samples(indexed), after = await samples(chosen.bytes)
    assert.deepEqual(after.tracks.get(audio[1]!.id), before.tracks.get(audio[1]!.id))
    for (const id of before.video) assert.deepEqual(after.tracks.get(id), before.tracks.get(id))
  }
  const hierarchy = indexedFragment(original, audio[1]!.id), sidx = required(boxes(hierarchy), 'sidx'), view = new DataView(hierarchy.buffer)
  view.setUint32(sidx.body + 24, view.getUint32(sidx.body + 24) | 0x80000000)
  await assert.rejects(selectMp4AudioTrack(hierarchy, 1), /hierarchical/)
})

test('injected task yields admit cancellation before publishing any selected bytes', { timeout: 15000 }, async () => {
  const source = fixture('fragmented.mp4'), before = hash(source)
  let enter!: () => void, release!: () => void, cancelled = false, checkpoints = 0
  const entered = new Promise<void>((resolve) => { enter = resolve }),
    gate = new Promise<void>((resolve) => { release = resolve })
  const selecting = selectMp4AudioTrack(source, 1, {
    checkpoint() { checkpoints++; if (cancelled) throw new Error('Selection cancelled at owner boundary') },
    async yieldControl() { enter(); await gate },
  })
  try {
    await Promise.race([entered, selecting.then(() => { throw new Error('Selection completed before the task yield') })])
    cancelled = true
    release()
    await assert.rejects(selecting, /cancelled at owner boundary/)
    assert(checkpoints >= 2)
    assert.equal(hash(source), before)
    assert.equal(tracks(source).filter((track) => track.kind === 'soun').length, 2)
  } finally { release(); await selecting.catch(() => {}) }
})

test('an inherited soundtrack does not stop inspection of the remaining movie fragments', async () => {
  const bytes = fixture('single-inherited.mp4')
  assert.equal((await readVideoTimeline(bytes))?.inheritedFragmentOffsets, true)
  const oversized = box('moof', box('traf', box('trun', words(0, 1000001))))
  const malformed = append(bytes, oversized)
  await assert.rejects(readVideoTimeline(malformed), /MP4 sample table budget exceeded/)
  let retained = false
  await assert.rejects(readVideoTimelineBlob(new Blob([Uint8Array.from(malformed)]), {
    retainSelectionMetadata() { retained = true },
  }), /MP4 sample table budget exceeded/)
  assert.equal(retained, false)
})

test('a lone soundtrack with inherited offsets is rebased without changing either track or clock', async () => {
  for (const implicit of [false, true]) {
    const name = implicit ? 'single-inherited.mp4' : 'single-explicit.mp4',
      bytes = fixture(name), original = hash(bytes), packets = packetReference(name, bytes),
      timeline = await readVideoTimeline(bytes), blob = new Blob([Uint8Array.from(bytes)])
    assert(timeline)
    assert.deepEqual([timeline.videoStreams, timeline.audioStreams], [1, 1])
    assert.equal(needsMp4Preparation(timeline), implicit)
    let metadata: Mp4Metadata | undefined
    assert.deepEqual(await readVideoTimelineBlob(blob, { retainSelectionMetadata: boxes => { metadata = boxes } }), timeline)
    assert.equal(!!metadata, implicit)
    if (!implicit) {
      checkFragmentAddresses(bytes, packets)
      continue
    }
    assert(metadata && metadata.reduce((sum, slice) => sum + slice.length, 0) < bytes.length)
    const before = await samples(bytes), expected = await selectMp4Tracks(bytes, {})
    assert(expected)
    assert.notEqual(hash(expected.bytes), original)
    assert.deepEqual(await samples(expected.bytes), before)
    checkFragmentAddresses(expected.bytes, packets)
    const allowed = new Set<number>()
    for (const moof of boxes(bytes).filter(box => box.kind === 'moof')) {
      for (const traf of inside(bytes, moof).filter(box => box.kind === 'traf')) {
        for (const box of inside(bytes, traf)) {
          if (box.kind === 'tfhd') allowed.add(box.body + 1)
          if (box.kind === 'trun' && (bytes[box.body + 3]! & 1))
            for (let i = 8; i < 12; i++) allowed.add(box.body + i)
        }
      }
    }
    // FFmpeg can write ordinal 1 for both tracks. A repaired index may
    // change this field only, and must resolve to the track it names.
    const indices = randomAccess(expected.bytes)
    assert.equal(indices.length, randomAccess(bytes).length)
    assert(indices.length > 0)
    for (const entry of indices) {
      const fragment = boxes(bytes).find(box => box.start === entry.offset && box.kind === 'moof')!
      const traf = inside(bytes, fragment).filter(box => box.kind === 'traf')[entry.ordinal - 1]!
      assert.equal(fragmentTrackId(bytes, traf), entry.id)
      for (let i = 0; i < entry.ordinalWidth; i++) allowed.add(entry.ordinalAt + i)
    }
    for (let i = 0; i < bytes.length; i++) if (expected.bytes[i] !== bytes[i]) assert(allowed.has(i), 'unexpected rewrite at ' + i)
    const normalized = await readVideoTimeline(expected.bytes)
    assert(normalized && !needsMp4Preparation(normalized))
    assert.deepEqual({ ...normalized, inheritedFragmentOffsets: true }, timeline)
    for (const file of [false, true]) {
      const resources = new VideoEncodedResources(),
        source = file ? resources.source({ blob, buffered: false }, undefined, metadata) : resources.source(bytes)
      try {
        const variant = await resources.select(source, 0, timeline, 'video/mp4', () => {})
        try {
          assert.equal(variant.fragments, undefined)
          assert.deepEqual(new Uint8Array(await (await fetch(variant.url)).arrayBuffer()), expected.bytes)
        } finally { variant.release() }
      } finally { source.release() }
      assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
    }
    assert.equal(hash(bytes), original)
    await compareDecoded(name, expected.bytes, 0, 0)
  }
})

for (const name of ['fragment-delayed-edit.mp4', 'single-delayed-edit.mp4'])
test(name + ': a verified short AAC selection gains only silence after its last packet on a clipped seek range', async () => {
  const single = name.startsWith('single-'), input = fixture(name), before = hash(input),
    timeline = await readVideoTimeline(input), blob = new Blob([input]), packets = packetReference(name, input),
    choice = { video: 0, audio: 0 }, options = { completeFragmentDurations: true, preserveTrackHeaders: single }
  assert(timeline?.openEndedFragmentEdit && needsMp4Preparation(timeline))
  assert.equal(timeline.audioStreams, single ? 1 : 2)
  assert.equal(timeline.duration, 6500)
  const selected = await selectMp4Tracks(input, choice, options), tail = selected?.completedDuration?.silentTail
  assert(selected?.completedDuration && tail)
  assert.equal(!!selected.completedDuration.fragmentHeader, !single)
  const id = selected.selectedAudioTrackId!, video = selected.selectedVideoTrackId!
  assert.deepEqual([tail.track, tail.pictureStart, tail.audioEnd, tail.samples, tail.decodeTime],
    [id, .5, 6, 24000, 289024])
  assert.equal(tail.offset, required(boxes(selected.bytes), 'mfra').start)
  if (!single)
    assert.equal((await selectMp4Tracks(input, { audio: 1, video: 0 }, options))?.completedDuration?.silentTail, undefined)
  // An otherwise identical AudioSpecificConfig with 960-sample frames
  // cannot accept our 1024-sample access units. Do not infer a profile
  // from the mp4a sample entry, channel count or container timescale.
  const audioTrack = tracks(input).find(track => track.id === id)!
  const table = required(inside(input, required(audioTrack.media, 'minf')), 'stbl')
  const sampleTable = required(inside(input, table), 'stsd')
  const sample = required(boxes(input, sampleTable.body + 8, sampleTable.end), 'mp4a')
  const esds = required(boxes(input, sample.body + 28, sample.end), 'esds')
  const description = Buffer.from(input.subarray(esds.body, esds.end)).indexOf(Buffer.from([0x11, 0x90]))
  assert(description > 0)
  const otherConfig = input.slice()
  otherConfig[esds.body + description + 1] |= 4
  const otherSelection = await selectMp4Tracks(otherConfig, choice, options)
  assert(otherSelection?.completedDuration)
  assert.equal(otherSelection.completedDuration.silentTail, undefined)
  const decoder = (start: number, end: number, duration = 6.5, length = 1) => ({
    duration, seekable: { length, start: () => start, end: () => end },
  })
  const clipped = decoder(.5, 6)
  let published: Uint8Array | undefined, restored: Uint8Array | undefined
  for (const file of [false, true]) {
    const limit = input.length * 5, resources = new VideoEncodedResources({ ownedBytes: limit })
    const source = file ? resources.source({ blob, buffered: false }) : resources.source(input)
    try {
      const baseline = resources.inspect()
      const variant = await resources.select(source, 0, timeline, 'video/mp4', () => {})
      try {
        const clock = variant.fragments!, original = variant.url
        const read = async () => new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
        const first = await read()
        assert.equal(first.length, input.length)
        assert.equal(clock.presentationSeconds(6.521333), 6.521333)
        assert.equal(clock.tailIndex(decoder(.5, 1.834667)), 'pending')
        for (const control of [decoder(0, 6), decoder(.5, 6.5), decoder(.5, 5.99), decoder(.5, 6.02),
          decoder(.5, 6, 6), decoder(.5, 6, NaN), decoder(NaN, 6), decoder(.5, 6, 6.5, 2)]) {
          assert.notEqual(clock.tailIndex(control), 'short')
          assert.throws(() => clock.extendTail(control), /not available/)
          assert.equal(variant.url, original)
        }
        assert.equal(clock.tailIndex(clipped), 'short')
        const other = resources.source(new Uint8Array(limit - resources.inspect().ownedBytes))
        try {
          const full = resources.inspect()
          assert.throws(() => clock.extendTail(clipped), /budget/)
          assert.equal(variant.url, original)
          assert.deepEqual(resources.inspect(), full)
          assert.deepEqual(await read(), first)
        } finally { other.release() }
        clock.extendTail(clipped)
        assert.notEqual(variant.url, original)
        assert.equal(clock.presentationSeconds(6.521333), 6.5)
        assert.equal(clock.presentationSeconds(313024 / 48000), 6.5)
        for (const duration of [6, 6.021333, 6.52133, 6.52134, 6.522])
          assert.equal(clock.presentationSeconds(duration), duration)
        await assert.rejects(fetch(original))
        assert.equal(clock.tailIndex(clipped), 'ready')
        assert.throws(() => clock.extendTail(clipped), /not available/)
        const extended = await read()
        assert.equal(extended.length, variant.size)
        assert.equal(extended.length - input.length, 344)
        published ??= extended
        assert.deepEqual(extended, published)
        // All fields other than the two selected audio duration words
        // remain as published. The footer still addresses the old moofs.
        const prefix = first.slice(0, tail.offset)
        for (const field of tail.durations) {
          assert.equal(field.width, 4)
          new DataView(prefix.buffer).setUint32(field.offset, field.ticks)
        }
        assert.deepEqual(extended.slice(0, tail.offset), prefix)
        assert.deepEqual(extended.slice(tail.offset + 344), first.slice(tail.offset))
        const result = fragmentSamples(extended), retained = fragmentSamples(selected.bytes)
        for (const track of [id, video]) {
          const samples = retained.tracks.get(track)!
          assert.deepEqual(result.tracks.get(track)!.slice(0, samples.length), samples)
          assert.deepEqual(samples.map(({ offset, size, data }) => ({ offset, size, data })), packets.get(track))
        }
        assert.deepEqual(result.tracks.get(video), retained.tracks.get(video))
        const appended = result.tracks.get(id)!.slice(retained.tracks.get(id)!.length)
        assert.equal(appended.length, 24)
        assert.equal(appended[0]!.dts, 289024)
        assert.equal(appended.at(-1)!.duration, 448)
        assert.equal(appended.reduce((length, packet) => length + packet.duration, 0), 24000)
        assert.deepEqual((await readVideoTimeline(extended))?.times, timeline.times)
        // The new decoder can expose a doubled duration only after its
        // range is fixed. A failed rollback must leave this URL playable.
        const live = variant.url, filler = resources.source(new Uint8Array(limit - resources.inspect().ownedBytes))
        try {
          const full = resources.inspect()
          assert.throws(() => clock.restore(), /budget/)
          assert.deepEqual(resources.inspect(), full)
          assert.equal(variant.url, live)
          assert.deepEqual(await read(), extended)
        } finally { filler.release() }
        clock.restore()
        await assert.rejects(fetch(live))
        assert(clock.original)
        assert.equal(clock.presentationSeconds(6.521333), 6.5)
        assert.equal(variant.size, extended.length)
        assert.throws(() => clock.extendTail(clipped), /not available/)
        assert.throws(() => clock.restore(), /not available/)
        const reverted = await read(), zero = selected.bytes.slice()
        for (const { offset, width } of selected.completedDuration.fields) zero.fill(0, offset, offset + width)
        assert.deepEqual(reverted.slice(0, tail.offset), zero.slice(0, tail.offset))
        assert.deepEqual(reverted.slice(tail.offset), extended.slice(tail.offset))
        restored ??= reverted
        assert.deepEqual(reverted, restored)
      } finally { variant.release() }
      assert.deepEqual(resources.inspect(), baseline)
      // Reversing the order, including a language handoff that inherits
      // zero headers, must produce the same movie and exactly one tail.
      for (const preferOriginal of [false, true]) {
        const alternate = await resources.select(source, 0, timeline, 'video/mp4', () => {}, preferOriginal)
        try {
          const clock = alternate.fragments!
          if (!preferOriginal) clock.restore()
          const url = alternate.url, charged = resources.inspect().ownedBytes
          assert(clock.original)
          assert.equal(clock.tailIndex(decoder(.5, 1.5)), 'pending')
          assert.equal(clock.tailIndex(decoder(.5, 6.5)), 'ready')
          assert.equal(clock.tailIndex(clipped), 'short')
          clock.extendTail(clipped)
          assert.equal(clock.presentationSeconds(6.521333), 6.5)
          assert.equal(resources.inspect().ownedBytes, charged + 344)
          await assert.rejects(fetch(url))
          assert.deepEqual(new Uint8Array(await (await fetch(alternate.url)).arrayBuffer()), restored)
          assert.equal(clock.tailIndex(clipped), 'ready')
          assert.throws(() => clock.extendTail(clipped), /not available/)
          assert.throws(() => clock.restore(), /not available/)
        } finally { alternate.release() }
        assert.deepEqual(resources.inspect(), baseline)
      }
    } finally { source.release() }
    assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
  }
  assert(published && restored)
  assert.equal(hash(input), before)
  const prefix = single ? 'single-silent-tail' : 'silent-tail'
  const directory = resolve('out/ci/mp4-inherited'), movie = resolve(directory, prefix + '.mp4')
  mkdirSync(directory, { recursive: true })
  writeFileSync(movie, published)
  const reverted = resolve(directory, prefix + '-restored.mp4')
  writeFileSync(reverted, restored)
  const run = promisify(execFile)
  const decode = async (file: string, picture: boolean) => {
    const format = picture ? ['-threads:v', '1', '-vsync', '0', '-pix_fmt', 'rgba', '-f', 'rawvideo']
      : ['-c:a', 'pcm_f32le', '-f', 'f32le']
    const decoded = await run('ffmpeg', ['-v', 'error', '-xerror', '-i', file,
      '-map', picture ? '0:v:0' : '0:a:0', ...format, 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 8 * 1024 ** 2, timeout: 30000 })
    return decoded.stdout
  }
  const original = resolve('out/verification/video-tracks', name)
  const rgba = await decode(movie, true), voice = await decode(original, false), pcm = await decode(movie, false)
  const authored = 6 * 48000 * 2 * 4
  assert.equal(rgba.length, 72 * 64 * 48 * 4)
  assert.deepEqual(rgba, await decode(original, true))
  assert.deepEqual(rgba, await decode(reverted, true))
  assert.deepEqual(pcm, await decode(reverted, false))
  assert(voice.length >= authored && pcm.length >= authored + 24000 * 2 * 4)
  assert.deepEqual(pcm.subarray(0, authored), voice.subarray(0, authored))
  // Allow the last short AAC packet and one overlap window to drain.
  let peak = 0
  for (let i = authored + 2048 * 8; i < pcm.length; i += 4)
    peak = Math.max(peak, Math.abs(pcm.readFloatLE(i)))
  writeFileSync(resolve(directory, prefix + '.json'), JSON.stringify({ source: before, candidate: hash(published), restored: hash(restored),
    tail, rgba: hash(rgba), originalPcm: hash(voice), preserved: hash(pcm.subarray(0, authored)),
    outputPcm: hash(pcm), outputSamples: pcm.length / 8, peak }, null, 2))
  assert(peak < .00001)
})

test('a paused language change can fill only the exactly indexed empty AAC opening', { timeout: 120000 }, async () => {
  const name = 'fragment-delayed-edit.mp4', input = fixture(name), originalHash = hash(input),
    choice = { video: 0, audio: 1 }, options = { completeFragmentDurations: true },
    selected = await selectMp4Tracks(input, choice, options), timeline = await readVideoTimeline(input),
    timing = selected?.completedDuration, opening = timing?.silentOpening
  assert(selected && timing?.delayedAudio && opening && timeline)
  const audio = selected.selectedAudioTrackId!, video = selected.selectedVideoTrackId!
  assert.deepEqual([opening.track, opening.delay, opening.pictureStart, opening.samples, opening.untrimmedAudioEnd],
    [audio, .478, .5, 23552, 6.512])
  assert.equal(timing.silentTail, undefined)
  assert.equal((await selectMp4Tracks(input, { video: 0, audio: 0 }, options))?.completedDuration?.silentOpening, undefined)
  assert.equal((await selectMp4Tracks(fixture('fragment-open-edit.mp4'), choice, options))?.completedDuration?.silentOpening, undefined)
  // A consistent origin one sample later is still a valid 478 ms edit,
  // but disagrees with both the picture start and the exact media end.
  const shifted = input.slice(), view = new DataView(shifted.buffer)
  for (const row of randomAccess(input).filter(row => row.id === audio)) {
    assert.equal(row.offsetWidth, 8)
    view.setBigUint64(row.offsetAt - 8, view.getBigUint64(row.offsetAt - 8) + 1n)
  }
  const inexact = await selectMp4Tracks(shifted, choice, options)
  assert(inexact?.completedDuration?.delayedAudio)
  assert.equal(inexact.completedDuration.silentOpening, undefined)
  const ranges = (start: number, end: number, length = 1) => ({ length, start: () => start, end: () => end })
  const decoder = { duration: 6.5, currentTime: .478, paused: true, seeking: false, readyState: 4,
    ended: false, error: null, seekable: ranges(0, 6.5) }
  const first = timeline.times[0]!
  assert.equal(first, 500)
  let candidate: Uint8Array | undefined
  for (const file of [false, true]) {
    const limit = input.length * 5, resources = new VideoEncodedResources({ ownedBytes: limit }),
      source = file ? resources.source({ blob: new Blob([input]), buffered: false }) : resources.source(input)
    try {
      const baseline = resources.inspect()
      for (const preferOriginal of [false, true]) {
        const variant = await resources.select(source, 1, timeline, 'video/mp4', () => {}, preferOriginal)
        const clock = variant.fragments!
        try {
          if (!preferOriginal) clock.restore()
          const relative = { ...decoder, duration: 6.022, seekable: ranges(0, 6.022) }
          assert(!clock.needsOpening(relative, first))
          assert(clock.missingDelay(relative.duration, relative.currentTime))
          clock.includeDelay(relative.duration, relative.currentTime)
          const url = variant.url, read = async () => new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
          const previous = await read(), held = resources.inspect().ownedBytes
          assert.equal(clock.presentationSeconds(6.512), 6.512)
          assert(!clock.needsOpening(decoder, first + 1))
          for (const change of [{ currentTime: 0 }, { currentTime: .479 }, { currentTime: NaN },
            { duration: 6.499 }, { paused: false }, { seeking: true }, { ended: true }, { readyState: 1 },
            { seekable: ranges(0, 6) }, { seekable: ranges(.5, 6.5) }, { seekable: ranges(0, 6.5, 2) }]) {
            const other = { ...decoder, ...change }
            assert(!clock.needsOpening(other, first))
            assert.throws(() => clock.includeOpening(other, first), /not available/)
          }
          assert(clock.needsOpening(decoder, first))
          const filler = resources.source(new Uint8Array(limit - held))
          try {
            const full = resources.inspect()
            assert.throws(() => clock.includeOpening(decoder, first), /budget/)
            assert.deepEqual(resources.inspect(), full)
          } finally { filler.release() }
          const create = URL.createObjectURL
          try {
            URL.createObjectURL = () => { throw new Error('Opening URL failure') }
            assert.throws(() => clock.includeOpening(decoder, first), /Opening URL failure/)
          } finally { URL.createObjectURL = create }
          assert.equal(resources.inspect().ownedBytes, held)
          assert.equal(variant.url, url)
          assert.deepEqual(await read(), previous)
          clock.includeOpening(decoder, first)
          await assert.rejects(fetch(url))
          assert(clock.original)
          assert.equal(variant.size, input.length)
          assert.equal(resources.inspect().ownedBytes, held + 334 +
            opening.fields.reduce((sum, field) => sum + field.width, 0) -
            timing.fields.find(field => field.offset === timing.delayedAudio!.offset)!.width)
          assert.equal(clock.presentationSeconds(6.512), 6.5)
          for (const duration of [6.022, 6.51199, 6.51201, 6.521333]) assert.equal(clock.presentationSeconds(duration), duration)
          assert(!clock.needsOpening(decoder, first))
          assert.throws(() => clock.includeOpening(decoder, first), /not available/)
          assert.throws(() => clock.includeDelay(6.022, .478), /not available/)
          assert.throws(() => clock.restore(), /not available/)
          const bytes = await read()
          candidate ??= bytes
          assert.deepEqual(bytes, candidate)
        } finally { variant.release() }
        await assert.rejects(fetch(variant.url))
        assert(!clock.needsOpening(decoder, first))
        assert.deepEqual(resources.inspect(), baseline)
      }
      // A decoder can have the right duration immediately. This path
      // must also discard any synthetic mehd and use the same bytes.
      const direct = await resources.select(source, 1, timeline, 'video/mp4', () => {})
      try {
        assert(!direct.fragments!.original)
        direct.fragments!.includeOpening(decoder, first)
        assert.deepEqual(new Uint8Array(await (await fetch(direct.url)).arrayBuffer()), candidate)
        assert.throws(() => direct.fragments!.restore(), /not available/)
      } finally { direct.release() }
      assert.deepEqual(resources.inspect(), baseline)
    } finally { source.release() }
    assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
  }
  assert(candidate)
  assert.equal(hash(input), originalHash)
  assert.equal(candidate.length, input.length)
  const before = boxes(selected.bytes), after = boxes(candidate)
  const end = required(before, 'moov').end, prefix = required(after, 'moov').end
  assert.equal(end - prefix, 334)
  assert.deepEqual(after.filter(box => box.start >= prefix && box.start < end).map(box => [box.kind, box.end - box.start]),
    [['moof', 188], ['mdat', 146]])
  assert.deepEqual(after.filter(box => box.start >= end), before.filter(box => box.start >= end))
  const footer = required(before, 'mfra').start
  assert.deepEqual(candidate.subarray(footer), selected.bytes.subarray(footer))
  const voice = tracks(candidate).find(track => track.id === audio)!
  const edits = required(inside(candidate, voice.box), 'edts'), edit = required(inside(candidate, edits), 'elst')
  assert.deepEqual(candidate.slice(edit.body, edit.end), words(0, 1, 0, 576, 0x10000))
  const mdhd = required(voice.media, 'mdhd')
  assert.equal(candidate[mdhd.body], 0)
  assert.equal(new DataView(candidate.buffer).getUint32(mdhd.body + 16), 312576)
  const old = fragmentSamples(selected.bytes), output = fragmentSamples(candidate), reference = packetReference(name, input)
  assert.deepEqual(output.tracks.get(video), old.tracks.get(video))
  assert.deepEqual(output.attributes.get(video), old.attributes.get(video))
  const sound = output.tracks.get(audio)!, kept = sound.slice(23)
  assert.equal(sound.length, old.tracks.get(audio)!.length + 23)
  for (const [index, packet] of sound.slice(0, 23).entries()) {
    assert.deepEqual([packet.dts, packet.cts, packet.size, packet.duration], [index * 1024, index * 1024, 6, 1024])
    assert(packet.offset >= prefix && packet.offset + packet.size <= end)
  }
  assert.deepEqual(kept.map(packet => ({ ...packet, dts: packet.dts - 23552, cts: packet.cts - 23552 })), old.tracks.get(audio))
  assert.deepEqual(output.attributes.get(audio)!.slice(23), old.attributes.get(audio))
  for (const id of [audio, video])
    assert.deepEqual((id === audio ? kept : output.tracks.get(video)!).map(({ offset, size, data }) =>
      ({ offset, size, data })), reference.get(id))
  assert.equal(kept[0]!.cts - 576, 22976)
  assert.equal(kept[1]!.cts - 576, 24000)
  assert.equal(kept.at(-1)!.cts + kept.at(-1)!.duration - 576, 312000)
  assert.deepEqual((await readVideoTimeline(candidate))?.times, timeline.times)

  const directory = resolve('out/ci/mp4-inherited'), file = resolve(directory, 'silent-opening.mp4'),
    original = resolve('out/verification/video-tracks', name), run = promisify(execFile)
  mkdirSync(directory, { recursive: true })
  writeFileSync(file, candidate)
  const decode = async (path: string, stream: string, raw = false) => {
    const format = stream.startsWith('v') ? ['-threads:v', '1', '-vsync', '0', '-pix_fmt', 'rgba', '-f', 'rawvideo']
      : ['-c:a', 'pcm_f32le', '-f', 'f32le']
    const result = await run('ffmpeg', ['-v', 'error', '-xerror', ...(raw ? ['-ignore_editlist', '1'] : []),
      '-i', path, '-map', '0:' + stream, ...format, 'pipe:1'],
    { encoding: 'buffer', maxBuffer: 8 * 1024 ** 2, timeout: 30000 })
    return result.stdout
  }
  // Compare every access unit without the two different edits, then
  // decode again with the new edit and check the real transition to audio.
  const rgba = await decode(file, 'v:0'), sourceAudio = await decode(original, 'a:1', true),
    raw = await decode(file, 'a:0', true), pcm = await decode(file, 'a:0')
  const peak = (from: number, to: number) => {
    let max = 0
    for (let at = from * 8; at < to * 8; at += 4) max = Math.max(max, Math.abs(pcm.readFloatLE(at)))
    return max
  }
  const silent = peak(0, 22976), onset = peak(25000, 27000), ending = peak(308000, 310000)
  writeFileSync(resolve(directory, 'silent-opening.json'), JSON.stringify({ source: originalHash,
    candidate: hash(candidate), opening, rgba: hash(rgba), sourceAudio: hash(sourceAudio),
    retainedAudio: hash(raw.subarray(23552 * 8)), pcm: hash(pcm), samples: pcm.length / 8,
    silent, onset, ending }, null, 2))
  assert.equal(rgba.length, 72 * 64 * 48 * 4)
  assert.deepEqual(rgba, await decode(original, 'v:0'))
  assert(sourceAudio.length >= 289024 * 8 && pcm.length >= 312000 * 8)
  assert.equal(raw.length, sourceAudio.length + 23552 * 8)
  assert.equal(hash(raw.subarray(23552 * 8)), hash(sourceAudio))
  assert(silent < .00001 && onset > .01 && ending > .01)
})
