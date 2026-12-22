import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { selectMp4Tracks, selectMp4TracksBlob } from '../../src/formats/video/mp4-audio.ts'
import { overstatedFragmentDuration, VideoEncodedResources } from '../../src/backends/video/browser/encoded-source.ts'
import { needsMp4Preparation, readVideoTimeline, readVideoTimelineBlob } from '../../src/formats/video/mp4.ts'
import { mp4MetadataSource, type Mp4Metadata } from '../../src/formats/video/mp4-source.ts'

interface Box { kind: string; start: number; body: number; end: number }
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
function boxes(bytes: Uint8Array, start = 0, end = bytes.length): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), result: Box[] = []
  for (let at = start; at < end;) {
    const size = view.getUint32(at), header = size === 1 ? 16 : 8,
      length = size === 1 ? Number(view.getBigUint64(at + 8)) : size || end - at
    assert(length >= header && length <= end - at)
    result.push({ kind: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), start: at, body: at + header, end: at + length })
    at += length
  }
  return result
}
function headers(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    child = (box: Box) => boxes(bytes, box.body, box.end),
    one = (items: Box[], kind: string) => { const result = items.filter((box) => box.kind === kind); assert.equal(result.length, 1); return result[0]! },
    movie = one(boxes(bytes), 'moov'), contents = child(movie), mvhd = one(contents, 'mvhd'),
    field = (box: Box, track = false) => {
      const version = bytes[box.body], at = box.body + (track ? (version ? 28 : 20) : (version ? 24 : 16))
      return { at, width: version ? 8 : 4, value: version ? view.getBigUint64(at) : BigInt(view.getUint32(at)) }
    },
    tracks = contents.filter((box) => box.kind === 'trak').map((box) => {
      const tkhd = one(child(box), 'tkhd'), mdia = one(child(box), 'mdia'), mdhd = one(child(mdia), 'mdhd')
      return { box, tkhd, mdhd, id: view.getUint32(tkhd.body + (bytes[tkhd.body] ? 20 : 12)),
        scale: view.getUint32(mdhd.body + (bytes[mdhd.body] ? 20 : 12)), media: field(mdhd), track: field(tkhd, true) }
    })
  return { movie, contents, mvhd, duration: field(mvhd), scale: view.getUint32(mvhd.body + (bytes[mvhd.body] ? 20 : 12)), tracks }
}
const fixture = (name: string) => Uint8Array.from(readFileSync(`out/verification/video-tracks/${name}.mp4`))
interface PacketReport {
  sha256: string
  streams: Array<{ id: string; index: number; time_base: string; codec_name: string; start_pts: number; duration_ts: number }>
  packets: Array<{ stream_index: number; pts: number; dts: number; duration: number; flags: string; pos: string; size: string; data_hash: string }>
}

for (const name of ['fragmented', 'separate-fragments', 'interleaved', 'inherited'])
  test(`finite ${name} selected media publishes complete durations without changing any FFmpeg packet or PTS`, async () => {
    const source = fixture(name), original = headers(source), sourceHash = hash(source),
      report = JSON.parse(readFileSync(`out/verification/video-tracks/${name}.mp4.packets.json`, 'utf8')) as PacketReport,
      timeline = await readVideoTimeline(source)
    assert.equal(report.sha256, sourceHash)
    const video = report.streams.find(stream => stream.codec_name === 'h264')!
    assert.equal(video.time_base, '1/12288')
    const starts = report.packets.filter(packet => packet.stream_index === video.index && packet.flags.includes('K'))
      .map(packet => ({ decodeTime: packet.dts * 1000 / 12288, presentationTime: packet.pts * 1000 / 12288 }))
    assert.equal(starts.length, 12)
    assert.deepEqual(timeline?.videoTracks?.[0]?.fragmentStarts, starts)
    assert.equal(original.duration.value, 0n)
    assert(original.tracks.every((track) => track.media.value === 0n && track.track.value === 0n))
    for (const audio of [0, 1]) {
      const result = await selectMp4Tracks(source, { video: 0, audio }, { completeFragmentDurations: true }),
        unchangedHeaders = await selectMp4Tracks(source, { video: 0, audio })
      assert(result); assert(unchangedHeaders)
      const actual = headers(result.bytes)
      let movieEnd = 0n
      for (const track of actual.tracks) {
        const stream = report.streams.find((stream) => Number(stream.id) === track.id)!
        assert(stream)
        assert.equal(stream.time_base, `1/${track.scale}`)
        const packets = report.packets.filter((packet) => packet.stream_index === stream.index)
        assert(packets.length > 50)
        assert(Number.isSafeInteger(stream.start_pts) && Number.isSafeInteger(stream.duration_ts))
        const end = BigInt(stream.start_pts) + BigInt(stream.duration_ts)
        let lastPacketEnd = 0n
        for (const packet of packets) {
          assert(Number.isSafeInteger(packet.pts) && Number.isSafeInteger(packet.duration))
          const packetEnd = BigInt(packet.pts) + BigInt(packet.duration)
          if (packetEnd > lastPacketEnd) lastPacketEnd = packetEnd
          if (packetEnd > end) {
            // ffprobe reports a whole decoded AAC block even though this
            // six-second source ends 256 samples into the final block.
            assert.equal(stream.codec_name, 'aac')
            assert.equal(packet, packets.at(-1))
            assert.equal(packet.duration, 1024)
            assert.equal(end - BigInt(packet.pts), 256n)
          }
          const at = Number(packet.pos), length = Number(packet.size)
          assert.equal(hash(result.bytes.subarray(at, at + length)), packet.data_hash.slice(7).toLowerCase(),
            'The independent ffprobe packet bytes, including delayed audio, remain at their original offsets')
        }
        assert.equal(lastPacketEnd, stream.codec_name === 'aac' ? end + 768n : end)
        assert.equal(track.media.value, end)
        const movieTicks = (end * BigInt(actual.scale) + BigInt(track.scale) - 1n) / BigInt(track.scale)
        assert.equal(track.track.value, movieTicks)
        if (movieTicks > movieEnd) movieEnd = movieTicks
      }
      assert.equal(actual.duration.value, movieEnd)
      assert(actual.duration.value > BigInt(actual.scale) * 6n)
      const clock = result.completedDuration
      assert(clock)
      assert.equal(clock.fragmentHeader, undefined, 'An unedited fragment needs no added mehd')
      assert.equal(clock.untrimmedAudioEnd, undefined)
      assert.equal(clock.audioTailMatchesVideo, undefined)
      assert.equal(clock.delayedAudio, undefined)
      assert.equal(clock.encodedVideoSeconds, undefined)
      assert.equal(clock.headerSeconds, Number(movieEnd) / actual.scale)
      assert.equal(clock.seconds, Math.max(...actual.tracks.map(t => Number(t.media.value) / t.scale)))
      const restored = result.bytes.slice()
      for (const { offset, width } of clock.fields) restored.fill(0, offset, offset + width)
      assert.deepEqual(restored, unchangedHeaders.bytes, 'Only synthesized duration words may be reverted')
      assert(overstatedFragmentDuration(clock, 12.333))
      assert.equal(clock.repeatedOffsetEnd, 19 / 3)
      assert(overstatedFragmentDuration(clock, 6.333334))
      assert(!overstatedFragmentDuration(clock, 6.182667), 'A decoded AAC packet can cross the track end')
      assert(!overstatedFragmentDuration(clock, 6.166666))
      assert(!overstatedFragmentDuration(clock, 1.510666))
      for (const box of boxes(source).filter((box) => ['moof', 'mdat'].includes(box.kind))) {
        assert.deepEqual(result.bytes.subarray(box.start, box.end),
          (box.kind === 'mdat' ? source : unchangedHeaders.bytes).subarray(box.start, box.end),
          'Every retained fragment timestamp, sample duration and payload byte is unchanged by header completion')
      }
      const after = await readVideoTimeline(result.bytes)
      assert.deepEqual(after?.videoTracks?.[0]?.fragmentStarts, starts)
      assert.deepEqual(after?.times, timeline?.times); assert.equal(after?.duration, timeline?.duration)
      const blob = new Blob([source]), reads: Array<[number, number]> = [],
        media = boxes(source).filter((box) => box.kind === 'mdat'),
        selectedBlob = await selectMp4TracksBlob({ size: blob.size, slice(start = 0, end = blob.size) {
          assert(!media.some((box) => start < box.end && end > box.body), 'No mdat payload read is needed to complete duration')
          return { async arrayBuffer() { reads.push([start, end]); return blob.slice(start, end).arrayBuffer() } }
        } }, { video: 0, audio }, { completeFragmentDurations: true })
      assert(selectedBlob); assert(reads.length > 1)
      assert.deepEqual(selectedBlob.completedDuration, clock)
      const parts: BlobPart[] = []
      let offset = 0
      for (const patch of selectedBlob.patches) { parts.push(blob.slice(offset, patch.offset), patch.bytes); offset = patch.offset + patch.bytes.length }
      parts.push(blob.slice(offset))
      assert.deepEqual(new Uint8Array(await new Blob(parts).arrayBuffer()), result.bytes)
    }
    assert.equal(hash(source), sourceHash)
  })

/** Reuse space from the removed audio track inside moov. Media, moof and
 * absolute random-access offsets never move; only authored metadata changes. */
function withEdit(source: Uint8Array, edit: Uint8Array, index = 0) {
  const bytes = Uint8Array.from(source), h = headers(bytes), track = h.tracks[index]!,
    padding = h.contents.find((box) => box.kind === 'free')!
  assert(padding); assert(padding.end - padding.start > 64)
  const replacement = new Uint8Array(track.box.end - track.box.start + edit.length)
  replacement.set(bytes.subarray(track.box.start, track.box.end)); replacement.set(edit, track.box.end - track.box.start)
  new DataView(replacement.buffer).setUint32(0, replacement.length)
  const free = new Uint8Array(padding.end - padding.start - edit.length)
  new DataView(free.buffer).setUint32(0, free.length); free.set([102, 114, 101, 101], 4)
  let at = h.movie.body
  for (const box of h.contents) {
    const data = box === track.box ? replacement : box === padding ? free : source.subarray(box.start, box.end)
    bytes.set(data, at); at += data.length
  }
  assert.equal(at, h.movie.end)
  return bytes
}

function edited(source: Uint8Array, openEnded: boolean) {
  const h = headers(source), edit = new Uint8Array(48), ed = new DataView(edit.buffer)
  ed.setUint32(0, 48); edit.set([101, 100, 116, 115], 4) // edts
  ed.setUint32(8, 40); edit.set([101, 108, 115, 116], 12) // elst
  ed.setUint32(20, 2)
  ed.setUint32(24, h.scale / 2); ed.setInt32(28, -1); ed.setUint32(32, 0x10000)
  ed.setUint32(36, openEnded ? 0 : h.scale * 3); ed.setInt32(40, 0); ed.setUint32(44, 0x10000)
  const bytes = withEdit(source, edit), view = new DataView(bytes.buffer)
  // Author an audio tail which is longer than the edited video, using the
  // independently parsed original track. Its declared duration must survive.
  const updated = headers(bytes), audio = updated.tracks[1]!
  view.setUint32(audio.track.at, updated.scale * 7)
  return bytes
}

test('duration completion preserves declared lengths, edit-list empty time, long audio and uncertain metadata', async () => {
  const selected = await selectMp4Tracks(fixture('fragmented'), { video: 0, audio: 0 })
  assert(selected)
  const source = edited(selected.bytes, false), before = headers(source),
    result = await selectMp4Tracks(source, { video: 0, audio: 0 }, { completeFragmentDurations: true })
  assert(result)
  assert.equal(result.completedDuration, undefined)
  const after = headers(result.bytes)
  assert.equal(after.tracks[0]!.track.value, BigInt(after.scale * 3.5), 'Initial half-second empty edit plus three-second clip')
  assert.equal(after.tracks[1]!.track.value, BigInt(after.scale * 7), 'An existing audio duration is never rewritten')
  assert.equal(after.duration.value, BigInt(after.scale * 7), 'Movie duration includes the retained audio tail')
  assert.equal(before.duration.value, 0n)
  const oversized = Uint8Array.from(selected.bytes), header = headers(oversized)
  new DataView(oversized.buffer).setUint32(header.mvhd.body + 12, 0xffffffff) // movie ticks cannot fit the original 32-bit fields
  const delayed = edited(selected.bytes, true)
  const delayedResult = await selectMp4Tracks(delayed, { video: 0, audio: 0 }, { completeFragmentDurations: true })
  assert(delayedResult)
  const delayedHeaders = headers(delayedResult.bytes)
  assert.equal(delayedHeaders.tracks[0]!.track.value, BigInt(Math.ceil((.5 + 75776 / 12288) * before.scale)))
  assert.equal(delayedHeaders.tracks[1]!.track.value, BigInt(before.scale * 7))
  assert.equal(delayedHeaders.duration.value, BigInt(before.scale * 7))
  assert.equal(delayedResult.completedDuration, undefined, 'The pre-existing audio length still prevents rollback')
  // A timed media edit before the zero-duration entry cannot be treated
  // as silence. Keep the original uncertainty check for that sequence.
  const multiple = delayed.slice(), track = headers(multiple).tracks[0]!.box
  const edits = boxes(multiple, track.body, track.end).find(box => box.kind === 'edts')!
  new DataView(multiple.buffer).setInt32(edits.start + 28, 0)
  for (const uncertain of [multiple, oversized]) {
    const legacy = await selectMp4Tracks(uncertain, { video: 0, audio: 0 }),
      repaired = await selectMp4Tracks(uncertain, { video: 0, audio: 0 }, { completeFragmentDurations: true })
    assert.deepEqual(repaired?.bytes, legacy?.bytes, 'Ambiguous or overflowing metadata keeps the original duration fields')
  }
})

for (const name of ['fragment-open-edit', 'fragment-delayed-edit']) for (const blob of [false, true])
  test(`${name}/${blob ? 'Blob' : 'buffer'}: supply the edited end in mvex without changing any selected track or fragment`, async () => {
    const input = fixture(name), timeline = await readVideoTimeline(input)
    assert(timeline?.openEndedFragmentEdit)
    const ticks = name === 'fragment-open-edit' ? 6000n : 6500n
    const resources = new VideoEncodedResources(), source = resources.source(blob
      ? { blob: new Blob([Uint8Array.from(input)]), buffered: false } : input)
    const baseline = resources.inspect()
    try {
      for (const audio of [0, 1]) {
        const selected = await selectMp4Tracks(input, { video: 0, audio }, { completeFragmentDurations: true })
        assert(selected?.completedDuration?.fragmentHeader)
        const variant = await resources.select(source, audio, timeline, 'video/mp4', () => {})
        try {
          const decoder = new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
          const h = headers(decoder), mvex = h.contents.find(b => b.kind === 'mvex')!
          const items = boxes(decoder, mvex.body, mvex.end), mehd = items.filter(b => b.kind === 'mehd')
          assert.equal(mehd.length, 1)
          assert.equal(h.scale, 1000)
          assert.equal(h.duration.value, ticks)
          const view = new DataView(decoder.buffer), box = mehd[0]!
          assert.equal(box.end - box.body, 12)
          assert.equal(view.getUint32(box.body), 0x01000000)
          assert.equal(view.getBigUint64(box.body + 4), ticks)
          assert.deepEqual(items.filter(b => b.kind === 'trex').map(b => view.getUint32(b.body + 4)),
            h.tracks.map(t => t.id))
          const space = boxes(selected.bytes, mvex.body, mvex.end).find(b => b.start === box.start)
          assert.equal(space?.kind, 'free')
          assert.equal(items.find(b => b.start === box.end && b.kind === 'free')?.end, space!.end)
          const expected = selected.bytes.slice(), patch = selected.completedDuration.fragmentHeader
          assert.equal(patch.bytes.length, 28)
          expected.set(patch.bytes, patch.offset)
          assert.deepEqual(decoder, expected)
          assert.equal(variant.size, input.length)
          assert.deepEqual((await readVideoTimeline(decoder))?.times, timeline.times)
          // A second selection must reuse this mehd, including an authored
          // duration different from the calculated one. Never add a second.
          view.setBigUint64(box.body + 4, 7111n)
          const reselected = await selectMp4Tracks(decoder, { video: 0, audio: 0 }, { completeFragmentDurations: true })
          assert(reselected)
          assert.equal(reselected.completedDuration, undefined)
          assert.deepEqual(reselected.bytes, decoder)
        } finally { variant.release() }
        assert.deepEqual(resources.inspect(), baseline)
      }
    } finally { source.release() }
    assert.deepEqual(input, fixture(name))
  })

for (const name of ['fragment-open-edit', 'fragment-delayed-edit']) for (const blob of [false, true])
  test(`${name}/${blob ? 'Blob' : 'buffer'}: retire a repeated preroll clock once and carry the selected clock to the alternate language`, async () => {
    const bytes = fixture(name), timeline = await readVideoTimeline(bytes)
    assert(timeline?.openEndedFragmentEdit)
    const resources = new VideoEncodedResources()
    const source = resources.source(blob ? { blob: new Blob([Uint8Array.from(bytes)]), buffered: false } : bytes)
    const baseline = resources.inspect(), seconds = timeline.duration / 1000
    try {
      const first = await resources.select(source, 0, timeline, 'video/mp4', () => {})
      try {
        const clock = first.fragments, originalUrl = first.url
        assert(clock)
        assert.equal(Boolean(clock.original), false)
        assert(clock.overstated(seconds + .166667))
        assert(clock.overstated(seconds + 6.166))
        assert(!clock.overstated(seconds + 6.164))
        assert(!clock.overstated(seconds + .021333))
        assert.equal(clock.presentationSeconds(6.021333), name === 'fragment-open-edit' ? 6 : 6.021333)
        for (const other of [5.999999, 6, 6.02133, 6.02134, 6.022, 6.5, 6.521333])
          assert.equal(clock.presentationSeconds(other), other)
        assert(!clock.missingDelay(6.022, .478))
        const charged = resources.inspect().ownedBytes
        clock.restore()
        const h = headers(bytes)
        const restoredSize = h.duration.width + h.tracks.slice(0, 2).reduce((n, t) => n + t.track.width + t.media.width, 0)
        assert.equal(resources.inspect().ownedBytes, charged - 28 + restoredSize)
        assert.equal(clock.sampleEnd, seconds)
        assert.equal(clock.original, true)
        await assert.rejects(fetch(originalUrl))
        assert.throws(() => clock.restore(), /not available/)
        const alternate = await resources.select(source, 1, timeline, 'video/mp4', () => {}, clock.original)
        try {
          assert.equal(alternate.fragments?.original, true)
          assert.equal(alternate.fragments?.sampleEnd, seconds)
          for (const [audio, variant] of [first, alternate].entries()) {
            const selected = await selectMp4Tracks(bytes, { video: 0, audio })
            assert(selected)
            const loaded = new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
            assert.deepEqual(loaded, selected.bytes)
            assert.deepEqual((await readVideoTimeline(loaded))?.times, timeline.times)
            assert.equal(variant.fragments!.presentationSeconds(6.021333), name === 'fragment-open-edit' ? 6 : 6.021333)
            assert.equal(variant.fragments!.missingDelay(6.022, .478), audio === 1 && name === 'fragment-delayed-edit')
          }
        } finally { alternate.release() }
      } finally { first.release() }
      assert.deepEqual(resources.inspect(), baseline)
    } finally { source.release() }
    assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
  })

for (const blob of [false, true]) for (const inherit of [false, true])
  test(`${blob ? 'Blob' : 'buffer'}/${inherit ? 'selected' : 'restored'}: a delayed language needs its full absolute clock to restore a closing bookmark`, async () => {
    const input = fixture('fragment-delayed-edit'), timeline = await readVideoTimeline(input)
    const reference = await selectMp4Tracks(input, { video: 0, audio: 1 })
    assert(timeline && reference)
    const resources = new VideoEncodedResources(), source = resources.source(blob
      ? { blob: new Blob([input]), buffered: false } : input)
    const baseline = resources.inspect()
    try {
      const variant = await resources.select(source, 1, timeline, 'video/mp4', () => {}, inherit)
      try {
        const clock = variant.fragments!
        if (!inherit) {
          assert(!clock.missingDelay(6.022, .478))
          assert.throws(() => clock.includeDelay(6.022, .478), /not available/)
          clock.restore()
        }
        const before = resources.inspect(), original = variant.url
        for (const [seconds, start] of [[6.022, 0], [6.022, .5], [6, .478], [6.5, .478], [1.834666, .478]] as const) {
          assert(!clock.missingDelay(seconds, start))
          assert.throws(() => clock.includeDelay(seconds, start), /not available/)
          assert.equal(variant.url, original)
        }
        assert(clock.missingDelay(6.022, .478))
        assert.deepEqual(new Uint8Array(await (await fetch(original)).arrayBuffer()), reference.bytes)
        clock.includeDelay(6.022, .478)
        await assert.rejects(fetch(original))
        const aligned = new Uint8Array(await (await fetch(variant.url)).arrayBuffer()), h = headers(aligned)
        const audio = h.tracks[1]!, expected = Uint8Array.from(reference.bytes), data = new DataView(expected.buffer)
        assert.equal(audio.scale, 48000)
        assert.equal(audio.media.value, 312000n)
        if (audio.media.width === 8) data.setBigUint64(audio.media.at, 312000n)
        else data.setUint32(audio.media.at, 312000)
        assert.deepEqual(aligned, expected, 'Only the selected audio duration can differ from the original headers')
        assert.deepEqual((await readVideoTimeline(aligned))?.times, timeline.times)
        assert.deepEqual(resources.inspect(), before)
        assert(!clock.missingDelay(6.022, .478))
        assert.throws(() => clock.includeDelay(6.022, .478), /not available/)
        assert.throws(() => clock.restore(), /not available/)
      } finally { variant.release() }
      assert.deepEqual(resources.inspect(), baseline)
    } finally { source.release() }
    assert.deepEqual(input, fixture('fragment-delayed-edit'))
  })

test('delayed audio can retry a rejected header allocation without losing the paused selection', async () => {
  const input = fixture('fragment-delayed-edit'), timeline = await readVideoTimeline(input)
  assert(timeline)
  const expected = await selectMp4Tracks(input, { video: 0, audio: 1 })
  assert(expected)
  const limit = 3 * input.length + 64
  const resources = new VideoEncodedResources({ ownedBytes: limit }), source = resources.source(input)
  try {
    const variant = await resources.select(source, 1, timeline, 'video/mp4', () => {}, true)
    try {
      const original = variant.url, clock = variant.fragments!
      const other = resources.source(new Uint8Array(limit - resources.inspect().ownedBytes))
      try {
        const full = resources.inspect()
        assert.throws(() => clock.includeDelay(6.022, .478), /owned encoded resource budget/)
        assert.deepEqual(resources.inspect(), full)
        assert.equal(variant.url, original)
        assert.deepEqual(new Uint8Array(await (await fetch(original)).arrayBuffer()), expected.bytes)
      } finally { other.release() }
      assert(clock.missingDelay(6.022, .478))
      clock.includeDelay(6.022, .478)
      assert.notEqual(variant.url, original)
      await assert.rejects(fetch(original))
    } finally { variant.release() }
  } finally { source.release() }
  assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
})

// The hosted FFmpeg fixtures have an AAC edit starting at 1024 and use
// edited PTS for their all-ones tfra entries. A new edit needs a matching
// seek table. Derive each time independently from that fragment's tfdt.
function cutFirstVoice(input: Uint8Array, start: number) {
  const bytes = Uint8Array.from(input), view = new DataView(bytes.buffer)
  const audio = headers(bytes).tracks[1]!
  const top = boxes(bytes), children = (box: Box) => boxes(bytes, box.body, box.end)
  const edits = children(audio.box).find(box => box.kind === 'edts')!
  const list = children(edits).find(box => box.kind === 'elst')!
  assert.equal(view.getUint32(list.body + 4), 1)
  if (bytes[list.body]) {
    assert.equal(view.getBigInt64(list.body + 16), 1024n)
    view.setBigInt64(list.body + 16, BigInt(start))
  } else {
    assert.equal(view.getInt32(list.body + 12), 1024)
    view.setInt32(list.body + 12, start)
  }
  const stale = bytes.slice()
  const footer = top.find(box => box.kind === 'mfra')!
  const index = children(footer).find(box => box.kind === 'tfra' && view.getUint32(box.body + 4) === audio.id)!
  assert.equal(bytes[index.body], 1)
  assert.equal(view.getUint32(index.body + 8), 0)
  const count = view.getUint32(index.body + 12)
  assert(count > 1)
  assert.equal(index.end, index.body + 16 + count * 19)
  for (let i = 0; i < count; i++) {
    const at = index.body + 16 + i * 19, offset = Number(view.getBigUint64(at + 8))
    assert.deepEqual([...bytes.subarray(at + 16, at + 19)], [1, 1, 1])
    const moof = top.find(box => box.kind === 'moof' && box.start === offset)!
    const traf = children(moof).find(box => box.kind === 'traf' &&
      children(box).some(b => b.kind === 'tfhd' && view.getUint32(b.body + 4) === audio.id))!
    const tfdt = children(traf).find(box => box.kind === 'tfdt')!
    assert.equal(bytes[tfdt.body], 1)
    const dts = view.getBigUint64(tfdt.body + 4)
    assert.equal(view.getBigUint64(at), dts < 1024n ? 0n : dts - 1024n)
    view.setBigUint64(at, dts < BigInt(start) ? 0n : dts - BigInt(start))
  }
  return { bytes, stale }
}

test('an open audio cut that differs from the first packet cannot shorten the public clock', async () => {
  const input = fixture('fragment-open-edit')
  for (const ticks of [1023, 1025, 2048]) {
    const { bytes, stale } = cutFirstVoice(input, ticks)
    await assert.rejects(selectMp4Tracks(stale, { video: 0, audio: 0 }), /random access entry/)
    await assert.rejects(selectMp4TracksBlob(new Blob([stale]), { video: 0, audio: 1 }), /random access entry/)
    const selected = await selectMp4Tracks(bytes, { video: 0, audio: 0 }, { completeFragmentDurations: true })
    assert(selected?.completedDuration)
    assert.equal(selected.completedDuration.untrimmedAudioEnd, undefined)
    assert.equal(selected.completedDuration.delayedAudio, undefined)
    assert.equal(selected.completedDuration.seconds, Math.max(6, (289024 - ticks) / 48000))
    const blob = await selectMp4TracksBlob(new Blob([bytes]), { video: 0, audio: 0 }, { completeFragmentDurations: true })
    assert.deepEqual(blob?.completedDuration, selected.completedDuration)
  }
  assert.deepEqual(input, fixture('fragment-open-edit'))
})

test('an edited fragment with no space for mehd keeps all retained defaults and edit bytes', async () => {
  const pair = await selectMp4Tracks(fixture('fragment-delayed-edit'), { video: 0, audio: 1 })
  assert(pair)
  const input = pair.bytes.slice(), mvex = headers(input).contents.find(b => b.kind === 'mvex')!
  const vacant = boxes(input, mvex.body, mvex.end).find(b => b.kind === 'free')!
  // Keep the same layout, with only padding that is not available for reuse.
  input.set([115, 107, 105, 112], vacant.start + 4) // skip
  const result = await selectMp4Tracks(input, { video: 0, audio: 0 }, { completeFragmentDurations: true })
  assert(result?.completedDuration)
  assert.equal(result.completedDuration.fragmentHeader, undefined)
  assert.deepEqual(result.bytes.subarray(mvex.start, mvex.end), input.subarray(mvex.start, mvex.end))
  for (const { offset, width } of result.completedDuration.fields) result.bytes.fill(0, offset, offset + width)
  assert.deepEqual(result.bytes, input)
})

for (const version of [0, 1]) test('an authored zero mehd v' + version + ' survives a clipped voice and duration rollback', async () => {
  const pair = await selectMp4Tracks(fixture('fragment-delayed-edit'), { video: 0, audio: 0 })
  assert(pair)
  const input = pair.bytes.slice(), mvex = headers(input).contents.find(b => b.kind === 'mvex')!
  const slot = boxes(input, mvex.body, mvex.end).find(b => b.kind === 'free')!
  const view = new DataView(input.buffer), length = version ? 20 : 16, next = slot.start + length
  assert(slot.end - next >= 8)
  input.fill(0, slot.start, slot.end)
  view.setUint32(slot.start, length)
  input.set([109, 101, 104, 100, version], slot.start + 4) // mehd
  view.setUint32(next, slot.end - next)
  input.set([102, 114, 101, 101], next + 4) // free
  const timeline = await readVideoTimeline(input)
  assert(timeline?.openEndedFragmentEdit)
  const selected = await selectMp4Tracks(input, { video: 0, audio: 0 },
    { completeFragmentDurations: true, preserveTrackHeaders: true })
  const tail = selected?.completedDuration?.silentTail
  assert(tail)
  assert.equal(selected?.completedDuration?.fragmentHeader, undefined)
  const resources = new VideoEncodedResources(), source = resources.source(input)
  try {
    const variant = await resources.select(source, 0, timeline, 'video/mp4', () => {})
    try {
      const clock = variant.fragments!, clipped = { duration: 6.5, seekable: { length: 1, start: () => .5, end: () => 6 } }
      const read = async () => new Uint8Array(await (await fetch(variant.url)).arrayBuffer())
      const duration = (bytes: Uint8Array) => {
        const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        assert.equal(boxes(bytes, mvex.body, mvex.end).filter(box => box.kind === 'mehd').length, 1)
        return version ? Number(data.getBigUint64(slot.body + 4)) : data.getUint32(slot.body + 4)
      }
      assert.equal(duration(await read()), 6500)
      assert.equal(clock.tailIndex(clipped), 'short')
      clock.extendTail(clipped)
      const advanced = await read()
      assert.equal(duration(advanced), 6500)
      clock.restore()
      const original = await read()
      assert.equal(duration(original), 0)
      assert.deepEqual(original.slice(0, tail.offset), input.slice(0, tail.offset))
      assert.deepEqual(original.slice(tail.offset), advanced.slice(tail.offset))
      assert.deepEqual(original.slice(tail.offset + 344), input.slice(tail.offset))
    } finally { variant.release() }
  } finally { source.release() }
  assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
})

test('failure to reserve a decoder fragment header releases temporary metadata and selected bytes', async () => {
  const input = fixture('fragment-open-edit'), timeline = await readVideoTimeline(input)
  assert(timeline?.openEndedFragmentEdit)
  // The input, temporary copy and selected movie fit. The decoder header
  // needs one more byte than the remaining budget.
  const resources = new VideoEncodedResources({ ownedBytes: 3 * input.length + 27 })
  const source = resources.source(input), baseline = resources.inspect()
  try {
    await assert.rejects(resources.select(source, 0, timeline, 'video/mp4', () => {}), /owned encoded resource budget/)
    assert.deepEqual(resources.inspect(), baseline)
    const restored = await resources.select(source, 0, timeline, 'video/mp4', () => {}, true)
    try {
      assert.equal(restored.fragments?.original, true)
      assert.equal(restored.size, input.length)
    } finally { restored.release() }
    assert.deepEqual(resources.inspect(), baseline)
  } finally { source.release() }
  assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
})

test('duration recovery requires the sum of the retained end and its movie-clock rounding', () => {
  const timing = { seconds: 6 + 1024 / 48000, headerSeconds: 6.022, fields: [] }
  for (const duration of [12.042, 12.043, 12.044]) assert(overstatedFragmentDuration(timing, duration))
  for (const duration of [0, NaN, Infinity, 1.51, 6.022, 6.038, 6.333334, 12, 12.04, 12.046, 13])
    assert(!overstatedFragmentDuration(timing, duration))
})

test('a declared header or timed edit prevents duration rollback for the entire selected graph', async () => {
  const original = fixture('fragmented'), h = headers(original), track = h.tracks[0]!
  for (const field of [h.duration, track.track, track.media]) {
    const declared = original.slice()
    assert.equal(field.width, 4)
    new DataView(declared.buffer).setUint32(field.at, 7000)
    const result = await selectMp4Tracks(declared, { video: 0, audio: 0 }, { completeFragmentDurations: true })
    assert(result)
    assert.equal(new DataView(result.bytes.buffer).getUint32(field.at), 7000)
    assert.equal(result.completedDuration, undefined)
  }
  const selected = await selectMp4Tracks(original, { video: 0, audio: 0 })
  assert(selected)
  const edit = edited(selected.bytes, false)
  new DataView(edit.buffer).setUint32(headers(edit).tracks[1]!.track.at, 0)
  const result = await selectMp4Tracks(edit, { video: 0, audio: 0 }, { completeFragmentDurations: true })
  assert(result)
  assert.equal(result.completedDuration, undefined)
})

for (const blob of [false, true])
  test((blob ? 'Blob' : 'buffer') + ': restore the authored fragment clock once and keep selected media and URL ownership', async () => {
    const input = fixture('fragmented'), timeline = await readVideoTimeline(input), resources = new VideoEncodedResources()
    assert(timeline)
    let released = 0
    const source = resources.source(blob ? { blob: new Blob([Uint8Array.from(input)]), buffered: false } : input,
      () => () => { released++ })
    const load = async (url: string) => new Uint8Array(await (await fetch(url)).arrayBuffer())
    const before = resources.inspect()
    try {
      for (const audio of [0, 1]) {
        const variant = await resources.select(source, audio, timeline, 'video/mp4', () => {}, audio === 1)
        const selected = await selectMp4Tracks(input, { video: 0, audio })
        assert(selected)
        const first = variant.url, fragments = variant.fragments
        assert(fragments)
        try {
          assert.equal(fragments.original, audio === 1)
          if (!audio) {
            const completed = await selectMp4Tracks(input, { video: 0, audio }, { completeFragmentDurations: true })
            assert(completed?.completedDuration)
            assert.deepEqual(await load(first), completed.bytes)
            const charge = resources.inspect().ownedBytes
            assert(fragments.overstated(12.333))
            fragments.restore()
            assert.equal(resources.inspect().ownedBytes - charge,
              completed.completedDuration.fields.reduce((n, field) => n + field.width, 0))
            assert.notEqual(variant.url, first)
            await assert.rejects(load(first))
          }
          assert(fragments.original)
          assert.throws(() => fragments.restore(), /not available/)
          assert.deepEqual(await load(variant.url), selected.bytes)
          assert.equal(variant.size, input.length)
        } finally { variant.release(); variant.release() }
        await assert.rejects(load(variant.url))
        assert.throws(() => fragments.restore(), /not available/)
        assert.deepEqual(resources.inspect(), before)
        assert.equal(released, 0)
      }
    } finally { source.release() }
    assert.equal(released, 1)
    assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
  })

test('a discontinuous fragment decode clock keeps the existing selection path', async () => {
  const source = fixture('fragmented'), view = new DataView(source.buffer)
  const children = (box: Box) => boxes(source, box.body, box.end)
  const fragment = boxes(source).filter(box => box.kind === 'moof').at(-1)!
  const track = children(fragment).find(box => box.kind === 'traf')!
  const base = children(track).find(box => box.kind === 'tfdt')!
  const at = base.body + 4
  if (source[base.body] === 1) view.setBigUint64(at, view.getBigUint64(at) + 1n)
  else view.setUint32(at, view.getUint32(at) + 1)
  const selected = await selectMp4Tracks(source, { video: 0, audio: 0 }, { completeFragmentDurations: true })
  assert(selected)
  assert.equal(selected.completedDuration, undefined)
})

test('a duration repair that exceeds its byte budget leaves the previous URL and bytes intact', async () => {
  const input = fixture('fragmented'), timeline = await readVideoTimeline(input)
  assert(timeline)
  const resources = new VideoEncodedResources({ ownedBytes: input.length * 3 }), source = resources.source(input)
  try {
    const variant = await resources.select(source, 0, timeline, 'video/mp4', () => {})
    try {
      const current = variant.url, fragments = variant.fragments
      assert(fragments)
      const other = resources.source(input.slice())
      try {
        const before = resources.inspect()
        assert.throws(() => fragments.restore(), /owned encoded resource budget/)
        assert.equal(variant.url, current)
        assert(!fragments.original)
        assert.deepEqual(resources.inspect(), before)
        const expected = await selectMp4Tracks(input, { video: 0, audio: 0 }, { completeFragmentDurations: true })
        assert.deepEqual(new Uint8Array(await (await fetch(current)).arrayBuffer()), expected!.bytes)
      } finally { other.release() }
      fragments.restore()
      assert(fragments.original)
      assert.notEqual(variant.url, current)
    } finally { variant.release() }
  } finally { source.release() }
  assert.deepEqual(resources.inspect(), { sources: 0, sourceBytes: 0, ownedBytes: 0 })
})

function singleEdit(start: bigint, version: 0 | 1, rate = 0x10000) {
  const edit = Buffer.alloc(version ? 44 : 36)
  edit.writeUInt32BE(edit.length, 0); edit.write('edts', 4)
  edit.writeUInt32BE(edit.length - 8, 8); edit.write('elst', 12)
  edit[16] = version; edit.writeUInt32BE(1, 20)
  if (version) edit.writeBigInt64BE(start, 32)
  else edit.writeInt32BE(Number(start), 28)
  edit.writeUInt32BE(rate, edit.length - 4)
  return edit
}

test('FFmpeg delayed initialization keeps the complete offset movie and both languages on the same public clock', async () => {
  const name = 'fragment-open-edit', input = fixture(name), h = headers(input)
  const report = JSON.parse(readFileSync(`out/verification/video-tracks/${name}.mp4.packets.json`, 'utf8')) as PacketReport
  assert.equal(report.sha256, hash(input))
  const video = report.streams.find(stream => stream.codec_name === 'h264')!
  assert.equal(video.time_base, '1/12288')
  const packets = report.packets.filter(packet => packet.stream_index === video.index)
  const pts = packets.map(packet => packet.pts).sort((a, b) => a - b)
  assert.deepEqual(pts, Array.from({ length: 72 }, (_, i) => i * 1024))
  assert.equal(packets[0]!.dts, -2048)
  const timeline = await readVideoTimeline(input)
  assert(timeline?.openEndedFragmentEdit)
  assert.equal(timeline.audioStreams, 2)
  assert.equal(timeline.duration, 6000)
  assert.deepEqual(timeline.times, pts.map(time => time * 1000 / 12288))
  assert.deepEqual(timeline.videoTracks![0]!.fragmentStarts, packets.filter(packet => packet.flags.includes('K') && packet.dts >= 0)
    .map(packet => ({ decodeTime: packet.dts * 1000 / 12288, presentationTime: packet.pts * 1000 / 12288 })))
  const blob = new Blob([input])
  let inventory: Mp4Metadata | undefined
  const streamed = await readVideoTimelineBlob(blob, { retainSelectionMetadata(boxes) { inventory = boxes } })
  assert.deepEqual(streamed, timeline)
  assert(inventory)
  const metadata = mp4MetadataSource(blob.size, inventory)
  for (const audio of [0, 1]) {
    const selection = { video: 0, audio }, options = { completeFragmentDurations: true }
    const selected = await selectMp4Tracks(input, selection, options)
    const sparse = await selectMp4TracksBlob(metadata, selection, options)
    assert(selected && sparse)
    const before = await selectMp4Tracks(input, selection)
    assert(before)
    const result = headers(selected.bytes), repaired = Uint8Array.from(input)
    for (const patch of sparse.patches) repaired.set(patch.bytes, patch.offset)
    assert.deepEqual(repaired, selected.bytes)
    assert.equal(result.tracks.length, 2)
    assert.equal(result.duration.value, BigInt(h.scale) * 6n)
    assert.equal(result.tracks[0]!.media.value, 72n * 1024n + 2048n)
    assert.equal(result.tracks[1]!.media.value, 6n * 48000n + 1024n)
    assert.equal(result.tracks[1]!.id, Number(report.streams.filter(row => row.codec_name === 'aac')[audio]!.id))
    for (const track of result.tracks) {
      assert.equal(track.track.value, result.duration.value)
      const edit: Box | undefined = boxes(selected.bytes, track.box.body, track.box.end).find(b => b.kind === 'edts')
      assert(edit)
      assert.deepEqual(selected.bytes.slice(edit.start, edit.end), input.slice(edit.start, edit.end))
    }
    assert(selected.completedDuration)
    assert.equal(selected.completedDuration.seconds, 6)
    assert.equal(selected.completedDuration.audioTailMatchesVideo, undefined)
    assert.equal(selected.completedDuration.untrimmedAudioEnd, 289024 / 48000)
    assert.equal(selected.completedDuration.delayedAudio, undefined)
    assert.equal(selected.completedDuration.repeatedOffsetEnd, 37 / 6)
    assert.equal(selected.completedDuration.encodedVideoSeconds, 37 / 6)
    assert(overstatedFragmentDuration(selected.completedDuration, 12.166))
    assert(!overstatedFragmentDuration(selected.completedDuration, 12.666))
    assert(overstatedFragmentDuration(selected.completedDuration, 6.166667))
    for (const seconds of [6, 6.000999, 6.021333, 6.15, 6.17, 6.333333])
      assert(!overstatedFragmentDuration(selected.completedDuration, seconds))
    assert.deepEqual(sparse.completedDuration, selected.completedDuration)
    const restored = selected.bytes.slice()
    for (const { offset, width } of selected.completedDuration.fields) restored.fill(0, offset, offset + width)
    assert.deepEqual(restored, before.bytes)
    for (const packet of report.packets) {
      const at = Number(packet.pos), size = Number(packet.size)
      assert.equal(hash(selected.bytes.subarray(at, at + size)), packet.data_hash.slice(7).toLowerCase())
    }
    const again = await readVideoTimeline(selected.bytes)
    assert.equal(again?.audioStreams, 1)
    assert.deepEqual(again?.times, timeline.times)
    assert.equal(again?.duration, 6000)
  }
  assert.equal(hash(input), report.sha256)
})

test('FFmpeg leading empty edit delays the picture and alternate language without losing the ending', async () => {
  const name = 'fragment-delayed-edit', source = fixture(name), h = headers(source)
  const reference = JSON.parse(readFileSync('out/verification/video-tracks/' + name + '.mp4.packets.json', 'utf8')) as PacketReport
  assert.equal(reference.sha256, hash(source))
  const video = reference.streams.find(item => item.codec_name === 'h264')!
  assert.equal(video.time_base, '1/12288')
  const packets = reference.packets.filter(packet => packet.stream_index === video.index)
  const pts = packets.map(packet => packet.pts).sort((a, b) => a - b)
  assert.deepEqual(pts, Array.from({ length: 72 }, (_, i) => 6144 + 1024 * i))
  assert.equal(h.scale, 1000)
  const timeline = await readVideoTimeline(source)
  assert(timeline?.openEndedFragmentEdit)
  assert.equal(timeline.duration, 6500)
  assert.equal(timeline.audioStreams, 2)
  assert.deepEqual(timeline.times, pts.map(tick => 500 + (tick - 6144) * 1000 / 12288))
  const starts = timeline.videoTracks![0]!.fragmentStarts!
  assert.equal(starts.length, 12)
  for (const [i, packet] of packets.filter(packet => packet.flags.includes('K')).entries()) {
    assert(Math.abs(starts[i]!.decodeTime - packet.dts * 1000 / 12288) < 1e-8)
    assert(Math.abs(starts[i]!.presentationTime - packet.pts * 1000 / 12288) < 1e-8)
  }
  let inventory: Mp4Metadata | undefined
  assert.deepEqual(await readVideoTimelineBlob(new Blob([source]), { retainSelectionMetadata(boxes) { inventory = boxes } }), timeline)
  assert(inventory)
  for (const audio of [0, 1]) {
    const selection = { audio, video: 0 }, options = { completeFragmentDurations: true }
    const full = await selectMp4Tracks(source, selection, options)
    assert(full?.completedDuration)
    const sparse = await selectMp4TracksBlob(mp4MetadataSource(source.length, inventory), selection, options)
    assert(sparse)
    const applied = source.slice()
    for (const patch of sparse.patches) applied.set(patch.bytes, patch.offset)
    assert.deepEqual(applied, full.bytes)
    assert.deepEqual(sparse.completedDuration, full.completedDuration)
    const result = headers(applied)
    assert.equal(result.tracks[0]!.media.value, 75776n)
    assert.equal(result.tracks[0]!.track.value, 6500n)
    const sound = result.tracks[1]!
    assert.equal(sound.scale, 48000)
    assert.equal(sound.media.value, 289024n)
    // The delayed AAC track includes the first 1024 encoded samples.
    // Its 22976-tick delay is rounded down to 478 movie ticks by FFmpeg.
    assert.equal(sound.track.value, audio ? 478n + 6022n : 6000n)
    assert.equal(result.duration.value, 6500n)
    assert.equal(full.completedDuration.seconds, 6.5)
    assert.equal(full.completedDuration.untrimmedAudioEnd, undefined)
    assert.deepEqual(full.completedDuration.delayedAudio,
      audio ? { delay: .478, offset: sound.media.at, ticks: 312000 } : undefined)
    assert.equal(full.completedDuration.headerSeconds, 6.5)
    assert.equal(full.completedDuration.repeatedOffsetEnd, 20 / 3)
    assert.equal(full.completedDuration.encodedVideoSeconds, 37 / 6)
    assert(overstatedFragmentDuration(full.completedDuration, 12.666))
    assert(!overstatedFragmentDuration(full.completedDuration, 12.166))
    assert(!overstatedFragmentDuration(full.completedDuration, 13.166667))
    assert(overstatedFragmentDuration(full.completedDuration, 6.666667))
    for (const seconds of [6.166667, 6.5, 6.521333, 6.664, 7, 7.166667])
      assert(!overstatedFragmentDuration(full.completedDuration, seconds))
    const after = await readVideoTimeline(applied)
    assert.deepEqual(after?.videoTracks, timeline.videoTracks)
    assert.equal(after?.audioStreams, 1)
    for (const track of result.tracks) {
      const edit: Box | undefined = boxes(applied, track.box.body, track.box.end).find(b => b.kind === 'edts')
      assert(edit)
      assert.deepEqual(applied.slice(edit.start, edit.end), source.slice(edit.start, edit.end))
    }
  }
  assert.equal(hash(source), reference.sha256)
})

for (const version of [0, 1] as const)
  test('leading empty edit v' + version + ' uses movie ticks and clips exact media ticks independently', async () => {
    const pair = await selectMp4Tracks(fixture('fragmented'), { video: 0, audio: 0 })
    assert(pair)
    const stride = version ? 20 : 12, edit = Buffer.alloc(24 + 2 * stride)
    edit.writeUInt32BE(edit.length, 0); edit.write('edts', 4)
    edit.writeUInt32BE(edit.length - 8, 8); edit.write('elst', 12)
    edit[16] = version; edit.writeUInt32BE(2, 20)
    const empty = 24, playback = empty + stride
    edit.writeUInt32BE(0x10000, playback - 4)
    edit.writeUInt32BE(0x10000, edit.length - 4)
    if (version) {
      edit.writeBigUInt64BE(501n, empty); edit.writeBigInt64BE(-1n, empty + 8); edit.writeBigInt64BE(3072n, playback + 8)
    } else {
      edit.writeUInt32BE(501, empty); edit.writeInt32BE(-1, empty + 4); edit.writeInt32BE(3072, playback + 4)
    }
    const input = withEdit(pair.bytes, edit), timeline = await readVideoTimeline(input)
    assert(timeline?.openEndedFragmentEdit)
    assert.equal(headers(input).scale, 1000)
    assert.deepEqual(timeline.times, Array.from({ length: 71 }, (_, i) => 501 + i * 1024 * 1000 / 12288))
    assert.equal(timeline.duration, 501 + 71 * 1024 * 1000 / 12288)
    const selected = await selectMp4Tracks(input, { video: 0, audio: 0 }, { completeFragmentDurations: true })
    assert(selected?.completedDuration)
    assert.equal(headers(selected.bytes).tracks[0]!.track.value, 501n + 5917n)
    assert.equal(headers(selected.bytes).tracks[0]!.media.value, 75776n)
    assert.equal(selected.completedDuration.repeatedOffsetEnd, undefined, 'An edit clipping a complete picture is not just decoder preroll')
    assert.equal(selected.completedDuration.encodedVideoSeconds, undefined)
    for (const bad of ['empty', 'rate', 'origin']) {
      const changed = Buffer.from(edit)
      if (bad === 'empty') changed.fill(0, empty, empty + (version ? 8 : 4))
      if (bad === 'rate') changed.writeUInt32BE(0, playback - 4)
      if (bad === 'origin') changed.fill(255, playback + (version ? 8 : 4), changed.length - 4)
      const result = await selectMp4Tracks(withEdit(pair.bytes, changed), { audio: 0, video: 0 }, { completeFragmentDurations: true })
      assert(result)
      assert.equal(result.completedDuration, undefined)
      assert.equal(headers(result.bytes).duration.value, 0n)
    }
  })

for (const version of [0, 1] as const)
  test(`open elst v${version} clips exactly at track ticks and a single language still gets seekable headers`, async () => {
    const original = fixture('fragmented'), pair = await selectMp4Tracks(original, { video: 0, audio: 1 })
    assert(pair)
    // Unedited PTS are 2048, 3072, ... at timescale 12288. Reuse the
    // removed track's free space to author one edit of either field width.
    for (const origin of [0, 2048, 3072, 3584, 74752]) {
      const input = withEdit(pair.bytes, singleEdit(BigInt(origin), version))
      const time = await readVideoTimeline(input)
      assert(time?.openEndedFragmentEdit)
      assert.equal(time.audioStreams, 1)
      assert(needsMp4Preparation(time))
      const ticks = Array.from({ length: 72 }, (_, i) => 2048 + i * 1024)
      assert.deepEqual(time.times, ticks.filter(pts => pts + 1024 > origin).map(pts => Math.max(0, pts - origin) * 1000 / 12288))
      assert.equal(time.duration, (75776 - origin) * 1000 / 12288)
      const resources = new VideoEncodedResources(), source = resources.source(input, () => () => {})
      try {
        const variant = await resources.select(source, 0, time, 'video/mp4', () => {})
        try {
          const bytes = new Uint8Array(await (await fetch(variant.url)).arrayBuffer()), updated = headers(bytes)
          assert.equal(updated.tracks[0]!.media.value, 75776n)
          assert.equal(updated.tracks[0]!.track.value, BigInt(Math.ceil((75776 - origin) * updated.scale / 12288)))
          if (origin === 2048) {
            // The video edit removes preroll, but this unedited AAC track
            // continues past six seconds. Its tail remains authoritative.
            assert(updated.tracks[1]!.track.value > updated.tracks[0]!.track.value)
            const timing = await selectMp4Tracks(input, { video: 0, audio: 0 }, { completeFragmentDurations: true })
            assert(timing?.completedDuration)
            assert.equal(timing.completedDuration.encodedVideoSeconds, undefined)
            assert.equal(timing.completedDuration.audioTailMatchesVideo, true)
            assert.equal(timing.completedDuration.seconds, 296000 / 48000)
            assert.equal(timing.completedDuration.untrimmedAudioEnd, undefined)
            assert.equal(timing.completedDuration.delayedAudio, undefined)
            assert.equal(variant.fragments!.presentationSeconds(6.021333), 6.021333)
            assert(!variant.fragments!.overstated(Number(updated.duration.value) / updated.scale + 37 / 6))
            assert.equal(variant.fragments!.presentationSeconds(Number(updated.duration.value) / updated.scale + 37 / 6), 37 / 6)
          } else {
            assert(variant.fragments!.overstated(variant.fragments!.sampleEnd * 2))
          }
          assert.deepEqual((await readVideoTimeline(bytes))?.times, time.times)
          assert.equal(variant.fragments?.original, false)
          variant.fragments!.restore()
          assert.deepEqual(new Uint8Array(await (await fetch(variant.url)).arrayBuffer()), input)
        } finally { variant.release() }
      } finally { source.release() }
      assert.equal(resources.inspect().ownedBytes, 0)
    }
    const audioOnly = withEdit(pair.bytes, singleEdit(1024n, version), 1)
    const timeline = await readVideoTimeline(audioOnly)
    assert(timeline?.openEndedFragmentEdit)
    assert.deepEqual(timeline.times, (await readVideoTimeline(pair.bytes))?.times)
    const selected = await selectMp4Tracks(audioOnly, { audio: 0, video: 0 }, { completeFragmentDurations: true })
    assert(selected)
    // This edit is added to the empty_moov fixture, whose audio already
    // includes the muxer's shift for reordered video. Unlike delay_moov,
    // removing one AAC block alone does not give a six-second track.
    const after = headers(selected.bytes), sound = after.tracks[1]!
    const reference = JSON.parse(readFileSync('out/verification/video-tracks/fragmented.mp4.packets.json', 'utf8')) as PacketReport
    assert.equal(reference.sha256, hash(original))
    const stream = reference.streams.find(item => Number(item.id) === sound.id)!
    assert.equal(stream.codec_name, 'aac')
    assert.equal(stream.time_base, '1/' + sound.scale)
    const end = BigInt(stream.start_pts) + BigInt(stream.duration_ts), scale = BigInt(sound.scale)
    assert(end > 6n * scale + 1024n)
    assert.equal(sound.media.value, end)
    assert.equal(sound.track.value, ((end - 1024n) * BigInt(after.scale) + scale - 1n) / scale)
    assert.equal(after.duration.value, after.tracks[0]!.track.value)
    for (const edit of [singleEdit(-1n, version), singleEdit(75776n, version), singleEdit(0n, version, 0)]) {
      const uncertain = withEdit(pair.bytes, edit)
      const result = await selectMp4Tracks(uncertain, { audio: 0, video: 0 }, { completeFragmentDurations: true })
      assert(result)
      assert.equal(result.completedDuration, undefined)
      assert.equal(headers(result.bytes).duration.value, 0n)
    }
  })

for (const audio of [0, 1]) for (const blob of [false, true])
  test(`fragmented language ${audio}/${blob ? 'Blob' : 'memory'} keeps the final 8000 audio samples after the picture edit`, async () => {
    const name = 'fragment-audio-tail', bytes = fixture(name)
    const report = JSON.parse(readFileSync(`out/verification/video-tracks/${name}.mp4.packets.json`, 'utf8')) as PacketReport
    assert.equal(hash(bytes), report.sha256)
    const video = report.streams.find(stream => stream.codec_name === 'h264')!
    const voice = report.streams.filter(stream => stream.codec_name === 'aac')[audio]!
    assert.equal(video.time_base, '1/12288')
    assert.equal(voice.time_base, '1/48000')
    const pictures = report.packets.filter(packet => packet.stream_index === video.index)
    const tones = report.packets.filter(packet => packet.stream_index === voice.index)
    assert.equal(pictures.length, 72)
    assert.equal(Math.max(...pictures.map(packet => packet.pts + packet.duration)), 73728)
    assert.equal(tones[0].pts, -1024)
    assert.equal(tones.at(-1)!.pts, 295936)
    assert(tones.some(packet => packet.pts > 288000))
    const selected = await selectMp4Tracks(bytes, { video: 0, audio }, { completeFragmentDurations: true })
    const timing = selected?.completedDuration
    assert(selected && timing)
    const movie = headers(selected.bytes), end = 296000 / 48000
    assert.equal(movie.scale, 1000)
    assert.equal(movie.duration.value, 6167n)
    assert.equal(movie.tracks[0].track.value, 6000n)
    assert.equal(movie.tracks[0].media.value, 75776n)
    assert.equal(movie.tracks[1].track.value, 6167n)
    assert.equal(movie.tracks[1].media.value, 297024n)
    assert.equal(timing.seconds, end)
    assert.equal(timing.headerSeconds, 6.167)
    assert.equal(timing.audioTailMatchesVideo, true)
    assert.equal(timing.encodedVideoSeconds, undefined)
    assert.equal(timing.untrimmedAudioEnd, 297024 / 48000)
    const timeline = await readVideoTimeline(bytes)
    assert(timeline?.openEndedFragmentEdit)
    assert.equal(timeline.duration, 6000)
    const resources = new VideoEncodedResources()
    const source = resources.source(blob ? { blob: new Blob([bytes]), buffered: false } : bytes)
    try {
      const baseline = resources.inspect()
      const variant = await resources.select(source, audio, timeline, 'video/mp4', () => {})
      try {
        const clock = variant.fragments, url = variant.url
        assert(clock && !clock.original)
        assert.equal(clock.sampleEnd, end)
        for (const duration of [12.333, end * 2, 6.167 + end, 12.334]) {
          assert(!clock.overstated(duration))
          assert.equal(clock.presentationSeconds(duration), end)
          assert(!clock.reachedAudioEnd(duration, 6))
          assert(!clock.reachedAudioEnd(duration, end - 1 / 48000))
          assert(!clock.reachedAudioEnd(duration, Number.POSITIVE_INFINITY))
          assert(clock.reachedAudioEnd(duration, 6.166666))
          assert(clock.reachedAudioEnd(duration, end))
          assert(clock.reachedAudioEnd(duration, end + .25))
        }
        for (const duration of [6.167, 297024 / 48000]) {
          assert.equal(clock.presentationSeconds(duration), end)
          assert(!clock.reachedAudioEnd(duration, end))
        }
        for (const duration of [6, end, 6.21, 12.166, 12.332, 12.336, 12.5]) {
          assert.equal(clock.presentationSeconds(duration), duration)
          assert(!clock.reachedAudioEnd(duration, 13))
        }
        assert.equal(variant.url, url)
        assert(!clock.original)
        const actual = new Uint8Array(await (await fetch(url)).arrayBuffer())
        const expected = selected.bytes.slice(), patch = timing.fragmentHeader
        if (patch) expected.set(patch.bytes, patch.offset)
        assert.deepEqual(actual, expected)
        for (const packet of [...pictures, ...tones]) {
          const at = Number(packet.pos)
          assert.equal(hash(actual.subarray(at, at + Number(packet.size))), packet.data_hash.slice(7).toLowerCase())
        }
      } finally { variant.release() }
      assert.deepEqual(resources.inspect(), baseline)
    } finally { source.release() }
    assert.equal(resources.inspect().ownedBytes, 0)
    assert.equal(hash(bytes), report.sha256)
  })

test('one audio tick either side of the encoded video end cannot claim a matching soundtrack', async () => {
  const input = fixture('fragment-audio-tail')
  for (const start of [1023, 1025]) {
    const { bytes, stale } = cutFirstVoice(input, start)
    await assert.rejects(selectMp4Tracks(stale, { video: 0, audio: 1 }), /random access entry/)
    await assert.rejects(selectMp4TracksBlob(new Blob([stale]), { video: 0, audio: 0 }), /random access entry/)
    const first = await selectMp4Tracks(bytes, { video: 0, audio: 0 }, { completeFragmentDurations: true })
    const other = await selectMp4Tracks(bytes, { video: 0, audio: 1 }, { completeFragmentDurations: true })
    assert(first?.completedDuration && other?.completedDuration)
    assert.equal(first.completedDuration.seconds, (297024 - start) / 48000)
    assert.equal(first.completedDuration.audioTailMatchesVideo, undefined)
    assert.equal(first.completedDuration.headerSeconds, other.completedDuration.headerSeconds)
    assert(overstatedFragmentDuration(first.completedDuration, 12.333))
    assert.equal(other.completedDuration.audioTailMatchesVideo, true)
    assert(!overstatedFragmentDuration(other.completedDuration, 12.333))
  }
})
