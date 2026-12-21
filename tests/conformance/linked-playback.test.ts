import test from 'node:test'
import assert from 'node:assert/strict'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { StreamPcm, streamPageFrames as page, streamPcmReservation } from '../../src/engine/media/stream-pcm.ts'
import { defaultSoundSettings, type LoopInfo, type LoopLink, type PcmReadRequest,
  type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'
import { longVorbisLoopStart as phrase, longVorbisLoopEnd as cut,
  longVorbisRate as rate, longVorbisSamples as length } from '../helpers/long-vorbis.ts'

const jump = (from: number, to: number, whenLooping = false): LoopLink =>
  ({ from, to, smooth: false, condition: 'no', variable: 0, reference: 0, whenLooping })
const planes = (position: number, frames: number) => [0, 1].map(channel =>
  Float32Array.from({ length: frames }, (_, i) =>
    channel ? -.25 - ((position + i) % 251) / 4096 : .125 + ((position + i) % 239) / 1024))
const asset = (loops: LoopInfo, sampleCount: number, initial: number[], sampleRate = rate): StreamingPcmAsset => ({
  kind: 'stream', streamId: 7, channels: 2, bits: 32, sampleCount, sampleRate, loops,
  initial: initial.map(index => ({ position: index * page, data: planes(index * page, Math.min(page, sampleCount - index * page)) })),
})
const fill = (mixer: AudioMixer, requests: PcmReadRequest[]) => {
  for (const request of requests) {
    assert.equal(request.streamId, 7)
    mixer.command({ op: 'streamData', request, data: planes(request.position, request.frames) })
    assert(mixer.inspectStreams().bytes <= streamPcmReservation(2))
    assert(mixer.inspectStreams().pending <= 4)
  }
}

for (const start of [phrase, cut - 37]) for (const units of [2, 3, 4]) {
  test(`${units} Wave units cover sample ${start} of the long SLI phrase before a live seek can commit`, t => {
    const loops = { links: [jump(cut, phrase)], labels: [
      { position: phrase, name: 'late' }, { position: phrase, name: ':[1]++' }, { position: cut, name: 'outro' },
    ] }, mixer = new AudioMixer(rate), span = units * rate / 8,
      source = asset(loops, length, Array.from({ length: 16 }, (_, i) => i)),
      expected = (i: number) => start + i < cut ? start + i : phrase + (start + i - cut) % (cut - phrase),
      required = new Set<number>(), arrived: number[] = [], labels: string[] = []
    for (let i = 0; i < span; i++) required.add(Math.floor(expected(i) / page) * page)
    const seek = (restart = false) => mixer.command({ op: 'seekSource', id: 1, streamId: 7,
      position: start, preparation: 19, restart })
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: source, settings: { ...defaultSoundSettings(), waveL1Units: units } })
      assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 7, restart: true }).sourceReady, true)
      assert.deepEqual(mixer.takeStreamRequests(), [])
      const epoch = mixer.snapshot(1).epoch
      let result = seek(true), old = 0
      while (!result.sourceReady) {
        const requests = mixer.takeStreamRequests()
        assert(requests.length > 0 && requests.length <= 4)
        const left = new Float32Array(128), right = new Float32Array(128)
        assert.deepEqual(mixer.render(left, right), [])
        assert.deepEqual([left, right], planes(old, 128))
        old += 128
        assert.equal(mixer.snapshot(1).position, old)
        assert.equal(mixer.snapshot(1).epoch, epoch)
        assert.deepEqual(result.events, [])
        assert.deepEqual(mixer.takeStreamRequests(), [], 'Speculative old reads cannot overtake the seek')
        for (const r of requests) {
          assert(required.has(r.position) && !arrived.includes(r.position), 'Only the selected startup pages may be requested')
          arrived.push(r.position)
        }
        if (arrived.length === required.size) {
          // Finish every page but one. Pausing or cancelling a superseded
          // preparation must not shorten the original in-flight restart.
          const last = requests.pop()!
          fill(mixer, requests.reverse())
          mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
          mixer.command({ op: 'seekSource', id: 1, streamId: 7, position: start, preparation: 18, cancel: true })
          assert.equal(seek().sourceReady, false)
          assert.equal(mixer.snapshot(1).position, old)
          assert.equal(mixer.snapshot(1).epoch, epoch)
          fill(mixer, [last])
        } else fill(mixer, requests.reverse())
        result = seek()
      }
      assert.deepEqual(arrived, [...required])
      assert.equal(result.snapshot?.position, start)
      assert.equal(result.snapshot?.paused, true)
      assert.equal(result.snapshot?.flags[1], 0)
      assert.deepEqual(result.events, [])
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      const held = mixer.takeStreamRequests(), delay = span - rate / 40
      assert.equal(held.length, 4, 'Only background reads stay outstanding after handover')
      // Hold every new reply for 225/350/475 ms. Resume through a second
      // jump and verify both channels and the complete label order.
      let released = false
      for (let at = 0; at < rate * 3; at += 128) {
        const next = mixer.takeStreamRequests()
        if (!released && at >= delay) { next.unshift(...held); released = true }
        for (const r of next) assert(r.position + page > phrase && r.position < cut)
        fill(mixer, next)
        const left = new Float32Array(128), right = new Float32Array(128)
        for (const event of mixer.render(left, right)) {
          assert.equal(event.type, 'label')
          if (event.type === 'label') labels.push(event.label!)
        }
        const samples = [left, right]
        for (let i = 0; i < 128; i++) {
          const frame = expected(at + i)
          assert.equal(samples[0]![i], .125 + (frame % 239) / 1024)
          assert.equal(samples[1]![i], -.25 - (frame % 251) / 4096)
        }
        // The device cursor is the *next* sample. When a block ends on
        // the SLI cut it already reports the new segment, whose labels
        // must still wait for the first rendered destination sample.
        const nextFrame = expected(at + 128)
        const cursor = mixer.snapshot(1)
        assert.equal(cursor.position, nextFrame)
        if (nextFrame === phrase) {
          const completed = Math.floor((start + at + 128 - phrase) / (cut - phrase))
          assert.equal(cursor.flags[1], completed)
          assert.deepEqual(labels, Array.from({ length: completed }, () => ['late', ':[1]++']).flat())
        }
      }
      assert(released)
      assert.deepEqual(labels, ['late', ':[1]++', 'late', ':[1]++'])
      assert.equal(mixer.snapshot(1).flags[1], 2)
      t.diagnostic(JSON.stringify({ start, span, arrived, held: held.map(r => r.position), delay, labels }))
    } finally {
      mixer.command({ op: 'shutdown' })
      assert.deepEqual(mixer.inspectStreams(), { voices: 0, pending: 0, bytes: 0, reservedBytes: 0 })
    }
  })
}

for (const device of [44100, 96000]) for (const conversion of [undefined, 'i16'] as const) {
  test(`${device} Hz ${conversion ?? 'direct'} Wave stages a chain of aligned cuts without reading discarded audio`, () => {
    const entry = 8 * page + 373, total = 40 * page,
      loops = { links: [jump(page, entry), jump(10 * page, 30 * page), jump(32 * page, entry)],
        labels: [{ position: page, name: 'old' }, { position: entry, name: 'verse' },
          { position: 30 * page, name: 'bridge' }, { position: 32 * page, name: 'outro' }] },
      live = new AudioMixer(device), reference = new AudioMixer(device),
      settings = { ...defaultSoundSettings(), waveConversion: conversion }, labels: string[] = []
    try {
      live.command({ op: 'load', id: 1, kind: 'wave', settings, asset: asset(loops, total, [0]) })
      reference.command({ op: 'load', id: 1, kind: 'wave', settings,
        asset: { kind: 'pcm', channels: 2, bits: 32, sampleRate: rate, sampleCount: total, loops, data: planes(0, total) } })
      const start = () => live.command({ op: 'playSource', id: 1, streamId: 7 })
      assert.equal(start().sourceReady, false)
      const reads = live.takeStreamRequests()
      assert.deepEqual(reads.map(r => r.position / page), [8, 9, 30, 31])
      fill(live, reads.reverse())
      assert.equal(start().sourceReady, true)
      reference.command({ op: 'play', id: 1 })
      for (let at = 0; at < device; at += 128) {
        const a = new Float32Array(128), b = new Float32Array(128),
          left = new Float32Array(128), right = new Float32Array(128), events = live.render(left, right)
        assert.deepEqual(events, reference.render(a, b))
        for (const event of events) {
          assert.equal(event.type, 'label')
          if (event.type === 'label') labels.push(event.label!)
        }
        assert.deepEqual(left, a); assert.deepEqual(right, b)
        assert.equal(live.sourcePosition(1), reference.sourcePosition(1))
        assert.deepEqual(live.takeStreamRequests(), [], 'No reads beyond a cut or second reads of a short loop')
      }
      assert.deepEqual(labels, ['verse', 'bridge', 'verse', 'bridge', 'verse', 'bridge'])
    } finally {
      live.command({ op: 'shutdown' }); reference.command({ op: 'shutdown' })
    }
  })
}

test('a seek to the outro protects the live SLI head even when its positions precede the current page', () => {
  const track = asset({ links: [jump(40 * page + 150, 3 * page + 100)], labels: [] }, page * 90,
    [39, 40, ...Array.from({ length: 14 }, (_, i) => i + 3)]),
    stream = new StreamPcm(1, track), cursor = 39 * page + 200, dest = 55 * page + 1,
    ready = () => stream.readyForPlaybackSeek(dest, 6 * page, 0, cursor, false, 1)
  for (const indices of [[55, 56, 57, 58], [59, 60, 61]]) {
    assert.equal(ready(), false)
    const reads = stream.takeRequests()
    assert.deepEqual(reads.map(r => r.position / page), indices)
    for (const r of reads.reverse()) stream.accept(r, planes(r.position, r.frames))
    assert.equal(stream.inspect().pages, 16)
  }
  for (const index of [39, 40, 3, 4, 5, 6, 7, 8, 9])
    assert.equal(stream.sample(0, index * page), planes(index * page, 1)[0]![0])
  assert(ready())
  assert.deepEqual(stream.takeRequests(), [])
})

test('an in-flight sampler jump can be disabled before the destination commits', () => {
  const source = asset({ links: [jump(40 * page, 20 * page, true)], labels: [
    { position: 20 * page, name: 'loop' }, { position: 40 * page, name: 'outro' },
  ] }, page * 80, Array.from({ length: 12 }, (_, i) => i)),
    mixer = new AudioMixer(rate), dest = 40 * page - 64,
    seek = () => mixer.command({ op: 'seekSource', id: 1, streamId: 7, position: dest, preparation: 91 })
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', settings: { ...defaultSoundSettings(), looping: true }, asset: source })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 7 }).sourceReady, true)
    assert.equal(seek().sourceReady, false)
    const stale = mixer.takeStreamRequests()
    assert.deepEqual(stale.map(r => r.position / page), [39, 20, 21, 22])
    mixer.command({ op: 'set', id: 1, property: 'looping', value: false })
    fill(mixer, stale.reverse())
    for (const indices of [[40, 41, 42, 43], [44, 45]]) {
      assert.equal(seek().sourceReady, false)
      const requests = mixer.takeStreamRequests()
      assert.deepEqual(requests.map(r => r.position / page), indices)
      fill(mixer, requests.reverse())
    }
    assert.equal(seek().sourceReady, true)
    const left = new Float32Array(22000), right = new Float32Array(22000)
    const events = mixer.render(left, right)
    assert.deepEqual(events.map(e => e.type === 'label' ? e.label : e.type), ['outro'])
    assert.deepEqual([left, right], planes(dest, 22000))
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('a 384 kHz startup with more than 16 disjoint phrases only reserves a bounded prefix', () => {
  const links = Array.from({ length: 40 }, (_, i) => jump((2 * i + 1) * page, (2 * i + 2) * page)),
    mixer = new AudioMixer(48000), source = asset({ links, labels: [] }, page * 84, [], 384000),
    start = () => mixer.command({ op: 'playSource', id: 1, streamId: 7 })
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', settings: defaultSoundSettings(), asset: source })
    const pages: number[] = []
    for (let round = 0; round < 4; round++) {
      assert.equal(start().sourceReady, false)
      const requests = mixer.takeStreamRequests()
      assert.equal(requests.length, round < 3 ? 4 : 3)
      pages.push(...requests.map(r => r.position / page))
      fill(mixer, requests.reverse())
    }
    assert.deepEqual(pages, Array.from({ length: 15 }, (_, i) => 2 * i))
    assert.equal(start().sourceReady, true)
    const extra = mixer.takeStreamRequests()
    assert.deepEqual(extra.map(r => r.position / page), [30])
    fill(mixer, extra)
    assert.equal(mixer.inspectStreams().bytes, streamPcmReservation(2))
  } finally { mixer.command({ op: 'shutdown' }) }
})

for (const kind of ['wave', 'cdda'] as const)
  test(kind + ' stages the head of a whole-file loop when a live seek leaves just 37 frames before EOF', () => {
    const count = 44 * page + 1234, target = count - 37, mixer = new AudioMixer(rate),
      source = asset({ links: [], labels: [{ position: 0, name: 'head' }, { position: count, name: 'end' }] },
        count, Array.from({ length: 16 }, (_, i) => 12 + i)),
      seek = () => mixer.command({ op: 'seekSource', id: 1, streamId: 7, position: target, preparation: 81 })
    try {
      mixer.command({ op: 'load', id: 1, kind, settings: { ...defaultSoundSettings(), looping: true }, asset: source })
      mixer.command({ op: 'set', id: 1, property: 'position', value: 14 * page })
      assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 7 }).sourceReady, true)
      assert.deepEqual(mixer.takeStreamRequests(), [])
      for (const indices of [[44, 0, 1, 2], [3, 4, 5]]) {
        const result = seek()
        assert.equal(result.sourceReady, false)
        assert.equal(result.snapshot?.position, 14 * page)
        assert.deepEqual(result.events, [])
        const reads = mixer.takeStreamRequests()
        assert.deepEqual(reads.map(r => r.position / page), indices)
        fill(mixer, reads.reverse())
      }
      assert.equal(seek().sourceReady, true)
      const left = new Float32Array(22800), right = new Float32Array(22800),
        tail = planes(target, 37), head = planes(0, 22800 - 37), events = mixer.render(left, right)
      assert.deepEqual(events.map(e => e.type === 'label' ? e.label : e.type), ['end', 'head'])
      for (const [index, channel] of [left, right].entries()) {
        assert.deepEqual(channel.slice(0, 37), tail[index])
        assert.deepEqual(channel.slice(37), head[index])
      }
      assert.equal(mixer.snapshot(1).position, 22800 - 37)
    } finally { mixer.command({ op: 'shutdown' }) }
  })
