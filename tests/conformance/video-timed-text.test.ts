import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { selectMp4Tracks, selectMp4TracksBlob } from '../../src/formats/video/mp4-audio.ts'
import { needsMp4Preparation, readVideoTimeline, readVideoTimelineBlob } from '../../src/formats/video/mp4.ts'
import type { Mp4Metadata } from '../../src/formats/video/mp4-source.ts'
import { VideoEncodedResources } from '../../src/backends/video/browser/encoded-source.ts'
import { boxes, changeType, inside, required, tracks } from '../helpers/mp4-test-boxes.ts'

type Stream = { index: number; id: string; codec_type: string; codec_tag_string: string; time_base: string }
type Packet = { stream_index: number; pos: string; size: string; data_hash: string; pts: number; dts: number; duration?: number }
type Probe = { streams: Stream[]; packets: Packet[]; chapters: { start_time: string; end_time: string; tags: { title: string } }[] }
interface Fixture {
  name: string; bytes: number; sha256: string; metadata: Probe; subtitles: string
  references: { file: string; sha256: string; index: number; frames: number }[]
}
const directory = resolve('out/verification/video-tracks'), output = resolve('out/ci/timed-text')
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
function load(fragmented: boolean) {
  const name = fragmented ? 'timed-text-fragments.mp4' : 'timed-text-chapters.mp4'
  const report = JSON.parse(readFileSync(resolve(directory, 'timed-text.json'), 'utf8')) as {
    commit: string; runId: string; complete: boolean; errors: unknown[]; fixtures: Fixture[]
  }
  assert.equal(report.commit, process.env.GITHUB_SHA)
  assert.equal(report.runId, process.env.GITHUB_RUN_ID)
  const fixture = report.fixtures.find(entry => entry.name === name)
  assert(fixture, JSON.stringify(report.errors))
  const bytes = new Uint8Array(readFileSync(resolve(directory, name)))
  assert.equal(bytes.length, fixture.bytes); assert.equal(sha(bytes), fixture.sha256)
  assert.equal(fixture.references.length, fragmented ? 2 : 0)
  for (const ref of fixture.references) {
    assert.equal(sha(readFileSync(resolve(directory, ref.file))), ref.sha256)
    assert.equal(ref.frames, ref.index ? 60 : 72)
  }
  return { bytes, fixture, report }
}

function independent(file: string, fixture: Fixture, ids: number[]) {
  const options = { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024 } as const
  const probe: Probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_packets',
    '-show_chapters', '-show_data_hash', 'sha256', '-of', 'json', file], options))
  const original = fixture.metadata
  const descriptions = (streams: Stream[]) => streams.map(s => [Number(s.id), s.codec_type, s.codec_tag_string, s.time_base])
  assert.deepEqual(descriptions(probe.streams), descriptions(original.streams.filter(s => ids.includes(Number(s.id)))))
  const packetCounts: Record<string, number> = {}
  for (const stream of probe.streams) {
    const other = original.streams.find(candidate => candidate.id === stream.id)!
    const packets = (metadata: Probe, index: number) => metadata.packets.filter(p => p.stream_index === index)
      .map(p => [p.pos, p.size, p.pts, p.dts, p.duration, p.data_hash])
    const actual = packets(probe, stream.index)
    if (stream.codec_type !== 'data') assert(actual.length > 0)
    for (const packet of actual) assert.match(String(packet[5]), /^SHA256:[0-9a-f]{64}$/i)
    assert.deepEqual(actual, packets(original, other.index), `packet bytes, addresses and timestamps for ${stream.id}`)
    packetCounts[stream.id] = actual.length
  }
  assert.deepEqual(probe.chapters, original.chapters)
  const captions = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:s:0', '-f', 'srt', 'pipe:1'], options)
  assert.equal(captions, fixture.subtitles)
  assert.match(captions, /At the ferry/); assert.match(captions, /Across the river/)
  return { packetCounts, captions, chapters: probe.chapters }
}

test('switching MP4 languages and pictures keeps timed text, chapter links and every retained packet', { timeout: 180000 }, async () => {
  const observations: unknown[] = [], failures: unknown[] = []
  mkdirSync(output, { recursive: true })
  const save = (complete: boolean) => writeFileSync(resolve(output, 'comparison.json'),
    JSON.stringify({ complete, observations, errors: failures.map(String) }, null, 2))
  save(false)
  for (const fragmented of [false, true]) {
    try {
      const { bytes, fixture, report } = load(fragmented), catalog = tracks(bytes)
      const video = catalog.filter(t => t.kind === 'vide'), audio = catalog.filter(t => t.kind === 'soun')
      const text = catalog.filter(t => !video.includes(t) && !audio.includes(t))
      assert.deepEqual(text.map(t => t.kind), fragmented ? ['sbtl'] : ['sbtl', 'text'])
      assert.deepEqual([video.length, audio.length], [fragmented ? 2 : 1, 2])
      assert.deepEqual((fixture.metadata.chapters ?? []).map(c => c.tags.title), fragmented ? [] : ['Opening', 'Arrival'])
      const payload = boxes(bytes).filter(box => box.kind === 'mdat')
      assert(payload.length > 0)
      const reads: [number, number][] = []
      const file = { size: bytes.length, slice(start = 0, end = bytes.length) {
        for (const box of payload) assert(start >= box.end || end <= box.body, 'the Blob reader fetched sample data')
        reads.push([start, end])
        return { async arrayBuffer() { return bytes.slice(start, end).buffer } }
      } }
      const timeline = await readVideoTimelineBlob(file)
      assert(timeline); assert.deepEqual([timeline.audioStreams, timeline.videoStreams], [2, video.length])
      for (const [v, picture] of video.entries()) for (const [a, voice] of audio.entries()) {
        const choice = { video: v, audio: a }, ids = [picture.id, voice.id, ...text.map(t => t.id)]
        const options = { completeFragmentDurations: true }
        const movie = await selectMp4Tracks(bytes, choice, options)
        assert(movie)
        assert.deepEqual([movie.selectedVideoTrackId, movie.selectedAudioTrackId], [picture.id, voice.id])
        reads.length = 0
        const sparse = await selectMp4TracksBlob(file, choice, options)
        assert(sparse && reads.length)
        const replay = bytes.slice()
        for (const patch of sparse.patches) {
          for (const box of payload) assert(patch.offset >= box.end || patch.offset + patch.bytes.length <= box.body)
          replay.set(patch.bytes, patch.offset)
        }
        assert.deepEqual(replay, movie.bytes)
        assert.equal(replay.length, bytes.length)
        for (const box of payload) assert.deepEqual(replay.subarray(box.start, box.end), bytes.subarray(box.start, box.end))
        const retained = tracks(replay)
        assert.deepEqual(retained.map(t => t.id), catalog.map(t => t.id).filter(id => ids.includes(id)))
        for (const entry of text) {
          // Fragment completion can supply durations. The sample description
          // and all of the original chapter pointers must survive unchanged.
          const minf = required(entry.media, 'minf')
          assert.deepEqual(replay.subarray(minf.start, minf.end), bytes.subarray(minf.start, minf.end))
        }
        if (!fragmented) for (const entry of retained.filter(t => t.kind !== 'text')) {
          const refs = required(inside(replay, entry.box), 'tref')
          const chap = required(inside(replay, refs), 'chap')
          assert.equal(new DataView(replay.buffer).getUint32(chap.body), text[1]!.id)
        }
        const after = await readVideoTimeline(replay)
        assert(after)
        assert.deepEqual([after.audioStreams, after.videoStreams, after.videoTracks![0]!.id], [1, 1, picture.id])
        assert.deepEqual(after.times, timeline.videoTracks![v]!.times)
        const path = resolve(output, `${v}-${a}-${fixture.name}`)
        writeFileSync(path, replay)
        const checked = independent(path, fixture, ids)
        observations.push({ source: fixture.name, choice, ids, reads: [...reads], sha256: sha(replay), ...checked })
        save(false)
      }
      assert.equal(sha(bytes), fixture.sha256)
      assert.equal(report.complete, true, JSON.stringify(report.errors))
    } catch (error) { failures.push(error); save(false) }
  }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, failures.map(String).join('\n'), { cause: failures[0] })
  assert.equal(observations.length, 6)
  save(true)
})

test('a silent picture following tx3g keeps every picture, caption and source packet through decoder preparation', async () => {
  const report = JSON.parse(readFileSync(resolve(directory, 'timed-text.json'), 'utf8')) as {
    commit: string; runId: string; silent: (Fixture & { inherited: boolean })[]; errors: unknown[]
  }
  assert.equal(report.commit, process.env.GITHUB_SHA)
  assert.equal(report.runId, process.env.GITHUB_RUN_ID)
  assert.deepEqual(report.silent.map(movie => movie.inherited), [true, false], JSON.stringify(report.errors))
  const observations: unknown[] = []
  mkdirSync(output, { recursive: true })
  const decode = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-i', file,
    '-map', '0:v:0', '-fps_mode', 'passthrough', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'],
    { timeout: 30000, maxBuffer: 4 * 1024 * 1024 })
  let reference: Buffer | undefined
  for (const fixture of report.silent) {
    const original = resolve(directory, fixture.name), bytes = new Uint8Array(readFileSync(original))
    assert.equal(sha(bytes), fixture.sha256)
    const decoded = decode(original)
    assert.equal(decoded.length, 72 * 64 * 48 * 4)
    reference ??= decoded
    assert.deepEqual(decoded, reference)
    const catalog = tracks(bytes), top = boxes(bytes), data = top.filter(box => box.kind === 'mdat')
    assert.deepEqual(catalog.map(track => track.kind), ['sbtl', 'vide'])
    assert(data.length > 1)
    const shared = top.filter(box => box.kind === 'moof')
      .map(box => inside(bytes, box).filter(child => child.kind === 'traf')).filter(parts => parts.length === 2)
    assert(shared.length > 0)
    const view = new DataView(bytes.buffer)
    for (const pair of shared) {
      const header = required(inside(bytes, pair[1]!), 'tfhd')
      assert.equal(view.getUint32(header.body + 4), catalog[1]!.id)
      assert.equal(view.getUint32(header.body) & 0x020001, fixture.inherited ? 0 : 0x020000)
    }
    let metadata: Mp4Metadata | undefined
    const timeline = await readVideoTimelineBlob({ size: bytes.length, slice(start = 0, end = bytes.length) {
      for (const box of data) assert(start >= box.end || end <= box.body)
      return { async arrayBuffer() { return bytes.slice(start, end).buffer } }
    } }, { retainSelectionMetadata: boxes => { metadata = boxes } })
    assert(timeline)
    assert.deepEqual([timeline.videoStreams, timeline.audioStreams, timeline.times.length], [1, 0, 72])
    assert.equal(needsMp4Preparation(timeline), fixture.inherited)
    assert.equal(!!metadata, fixture.inherited)
    assert.deepEqual(timeline, await readVideoTimeline(bytes))
    // Exercise the same address-only path as BrowserVideoHost, including
    // an absent audio selection and the original video track flags.
    const blob = new Blob([bytes])
    let prepared: Uint8Array | undefined
    for (const file of [false, true]) {
      const resources = new VideoEncodedResources(), source = file
        ? resources.source({ blob, buffered: false }, undefined, metadata) : resources.source(bytes)
      try {
        const variant = needsMp4Preparation(timeline) ? await resources.select(source, 0, timeline, 'video/mp4', () => {})
          : resources.original(source, 'video/mp4')
        try {
          assert.equal(variant.fragments, undefined)
          const movie = new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
          prepared ??= movie
          assert.deepEqual(movie, prepared)
        } finally { variant.release() }
      } finally { source.release() }
      assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
    }
    assert(prepared)
    assert.equal(sha(prepared) !== fixture.sha256, fixture.inherited)
    assert.deepEqual(boxes(prepared), top)
    for (const box of [...data, required(top, 'moov')])
      assert.deepEqual(prepared.slice(box.start, box.end), bytes.slice(box.start, box.end))
    const normalized = await readVideoTimeline(prepared)
    assert(normalized && !needsMp4Preparation(normalized))
    assert.deepEqual(normalized.times, timeline.times)
    const file = resolve(output, fixture.name)
    writeFileSync(file, prepared)
    const checked = independent(file, fixture, catalog.map(track => track.id))
    assert.deepEqual(decode(file), decoded)
    assert.equal(sha(bytes), fixture.sha256)
    observations.push({ file: fixture.name, source: fixture.sha256, prepared: sha(prepared),
      shared: shared.length, pixels: sha(decoded), ...checked })
    writeFileSync(resolve(output, 'silent.json'), JSON.stringify({ commit: report.commit, observations }, null, 2))
  }
})

test('invalid chapter links, disguised text, bad sample addresses and external caption data fail before publication', async () => {
  const { bytes, fixture } = load(false), catalog = tracks(bytes)
  const subtitles = catalog.find(t => t.kind === 'sbtl')!, chapter = catalog.find(t => t.kind === 'text')!
  const voices = catalog.filter(t => t.kind === 'soun'), removed = voices[0]!
  const child = (parent: { body: number; end: number }, kind: string) => required(boxes(bytes, parent.body, parent.end), kind)
  const chpl = child(child(required(boxes(bytes), 'moov'), 'udta'), 'chpl')
  const chap = child(child(removed.box, 'tref'), 'chap')
  const minf = required(subtitles.media, 'minf'), table = child(minf, 'stbl'), stsd = child(table, 'stsd')
  const sample = required(boxes(bytes, stsd.body + 8, stsd.end), 'tx3g')
  const fonts = required(boxes(bytes, sample.body + 38, sample.end), 'ftab')
  const dref = child(child(minf, 'dinf'), 'dref'), url = required(boxes(bytes, dref.body + 8, dref.end), 'url ')
  const media = required(chapter.media, 'minf'), style = child(child(media, 'gmhd'), 'text')
  const reject = async (edit: (copy: Uint8Array, fields: DataView) => void, expected: RegExp) => {
    const copy = bytes.slice()
    edit(copy, new DataView(copy.buffer))
    const before = sha(copy), blob = new Blob([copy])
    await assert.rejects(selectMp4Tracks(copy, { audio: 1, video: 0 }), expected)
    await assert.rejects(selectMp4TracksBlob(blob, { audio: 1, video: 0 }), expected)
    assert.equal(sha(copy), before)
  }
  // One referenced track will be removed. Its references still need validation.
  for (const target of [0, removed.id, voices[1]!.id, subtitles.id, 0xffffffff])
    await reject((_, view) => view.setUint32(chap.body, target), /chapter reference/)
  await reject(copy => changeType(copy, chap, 'dpnd'), /Unsupported MP4 dpnd/)
  await reject(copy => changeType(copy, style, 'hint'), /Unsupported MP4 hint/)
  await reject(copy => { copy[chpl.body] = 2 }, /chpl version/)
  await reject((_, view) => view.setUint32(chpl.body + 4, 1), /chapter list prefix/)
  await reject(copy => { copy[chpl.body + 8] = 255 }, /Truncated MP4 timed text/)
  await reject((_, view) => view.setBigUint64(chpl.body + 9, 0xffffffffffffffffn), /chapters are out of order/)
  await reject(copy => changeType(copy, sample, 'enct'), /encrypted/)
  await reject(copy => changeType(copy, fonts, 'sinf'), /encrypted/)
  await reject((_, view) => view.setUint16(fonts.body, 65535), /Truncated MP4 timed text/)
  await reject((_, view) => view.setUint16(sample.body + 6, 2), /sample data reference/)
  await reject(copy => { copy[url.body + 3] = 0 }, /External MP4 data/)
  await reject((_, view) => view.setUint32(child(table, 'stco').body + 8, 0), /outside media data/)
  await reject(copy => changeType(copy, child(minf, 'nmhd'), 'smhd'), /handler/)
  assert.equal(sha(bytes), fixture.sha256)
})

test('a named track may carry a bounded classification without changing its index or opening a URL', async () => {
  const { bytes } = load(false)
  const first = tracks(bytes).find(t => t.kind === 'soun')!
  const udta = required(inside(bytes, first.box), 'udta')
  const name = required(inside(bytes, udta), 'name')
  assert.equal(new TextDecoder().decode(bytes.slice(name.body, name.end)), 'Original')
  // Reuse the exact extent of the authored title, leaving chunk offsets intact.
  changeType(bytes, name, 'kind')
  bytes.set([0, 0, 0, 0, 97, 0, 98, 0], name.body)
  const selected = await selectMp4Tracks(bytes, { audio: 0 })
  assert(selected)
  assert.equal(selected.selectedAudioTrackId, first.id)
  assert.deepEqual(selected.bytes.slice(name.start, name.end), bytes.slice(name.start, name.end))
  bytes[name.end - 1] = 100
  await assert.rejects(selectMp4Tracks(bytes, { audio: 1 }), /track kind/)
})

test('selecting audio alone retains all video, subtitle and chapter tracks and can be cancelled during the scan', async () => {
  for (const fragmented of [false, true]) {
    const { bytes, fixture } = load(fragmented), catalog = tracks(bytes)
    const selected = await selectMp4Tracks(bytes, { audio: 1 })
    assert(selected)
    const firstVoice = catalog.find(t => t.kind === 'soun')!
    assert.deepEqual(tracks(selected.bytes).map(t => t.id), catalog.filter(t => t.id !== firstVoice.id).map(t => t.id))
    await assert.rejects(selectMp4Tracks(bytes, { audio: 2 }), /outside the original track range/)
    await assert.rejects(selectMp4Tracks(bytes, { video: fragmented ? 2 : 1 }), /outside the original track range/)
    let checkpoints = 0
    await assert.rejects(selectMp4Tracks(bytes, { audio: 0, video: 0 }, {
      checkpoint() { if (++checkpoints === 8) throw new Error('game closed while selecting') },
    }), /game closed while selecting/)
    assert.equal(checkpoints, 8)
    assert.equal(sha(bytes), fixture.sha256)
  }
})
