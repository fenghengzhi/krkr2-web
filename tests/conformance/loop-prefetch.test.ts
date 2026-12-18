import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { streamPageFrames as page, streamPcmReservation } from '../../src/engine/media/stream-pcm.ts'
import { defaultSoundSettings, emptyLoops, type PcmAsset, type PcmReadRequest } from '../../src/engine/ports/audio.ts'

function recording(rate: number, frames: number): PcmAsset {
  return {
    kind: 'pcm', sampleRate: rate, sampleCount: frames, channels: 2, bits: 32,
    data: [0, 1].map(channel => Float32Array.from({ length: frames }, (_, i) =>
      (channel ? -1 : 1) * (.125 + (i % 251) / 1024))),
    loops: { links: [], labels: [{ position: 0, name: 'start' }, { position: 8192, name: 'phrase' },
      { position: frames - 1, name: 'last' }, { position: frames, name: 'end' }] },
  }
}

const planes = (source: PcmAsset, at: number, size: number) =>
  source.data.map(plane => plane.slice(at, at + size))

// The original WebKit recording for run 50177364363 delivered requests for
// pages 2..5 together and the next reply 475 ms later. Hold *all* decoder
// replies over the wrap, regardless of when the mixer now requests page 2.
for (const mode of ['cdda', 'wave', 'sli', 'sampler'] as const) for (const device of [44100, 48000, 96000]) {
  test(`${mode} at ${device} Hz plays both channels through two wraps with delayed replies`, t => {
    const kind = mode === 'cdda' ? 'cdda' : 'wave', rate = 44100,
      linked = mode === 'sli' || mode === 'sampler', target = linked ? 3 * page - 7 : 0,
      boundary = target + rate * 2, count = boundary + (linked ? 5 * page : 0),
      targetPage = Math.floor(target / page) * page, introFrames = target * device / rate,
      source = recording(rate, count),
      reference = new AudioMixer(device), live = new AudioMixer(device), held: PcmReadRequest[] = [],
      settings = { ...defaultSoundSettings(), looping: mode !== 'sli' }, labels: string[] = []
    if (linked) {
      source.loops.links.push({ from: boundary, to: target, condition: 'no', variable: 0, reference: 0,
        smooth: false, whenLooping: mode === 'sampler' })
      source.loops.labels = [{ position: target, name: 'start' }, { position: target + 8192, name: 'phrase' },
        { position: boundary - 1, name: 'last' }, { position: boundary, name: 'abandoned' }]
    }
    let firstHead = -1, thirdHead = -1, intervals = 0, maximumHeld = 0
    try {
      reference.command({ op: 'load', kind, id: 1, settings, asset: source })
      live.command({ op: 'load', kind, id: 1, settings, asset: { kind: 'stream', sampleRate: rate,
        sampleCount: count, channels: 2, bits: 32, loops: structuredClone(source.loops), streamId: 7,
        initial: [0, page].map(position => ({ position, data: planes(source, position, page) })) } })
      for (const mixer of [reference, live]) mixer.command({ op: 'play', id: 1 })
      const frames = Math.ceil(device * 4.625 + introFrames)
      for (let at = 0; at < frames; at += 128) {
        const requests = live.takeStreamRequests()
        for (const request of requests) {
          assert.equal(request.streamId, 7)
          assert(request.position >= 0 && request.position + request.frames <= count)
          assert(request.position < boundary, 'No speculative fetch of the unused outro')
          if (request.position === targetPage && at > device / 2 && firstHead < 0) firstHead = at
          if (request.position === targetPage + 2 * page && firstHead >= 0 && thirdHead < 0) thirdHead = at
        }
        const phase = (at - introFrames) % (2 * device)
        const delay = at >= device && (phase >= 1.96 * device || phase < .475 * device)
        if (delay) {
          held.push(...requests)
          maximumHeld = Math.max(maximumHeld, held.length)
          assert(held.length <= 4)
        } else {
          if (held.length) intervals++
          for (const request of [...held.splice(0), ...requests])
            live.command({ op: 'streamData', request, data: planes(source, request.position, request.frames) })
        }
        const n = Math.min(128, frames - at), a = new Float32Array(n), b = new Float32Array(n),
          left = new Float32Array(n), right = new Float32Array(n)
        const events = live.render(left, right)
        assert.deepEqual(events, reference.render(a, b), `labels at output ${at}`)
        for (const event of events) if (event.type === 'label') labels.push(event.label!)
        assert.deepEqual(left, a, `left at output ${at}`)
        assert.deepEqual(right, b, `right at output ${at}`)
        assert.equal(live.sourcePosition(1), reference.sourcePosition(1))
        const state = live.inspectStreams()
        assert(state.bytes <= streamPcmReservation(2))
        assert(state.pending <= 4)
      }
      assert.equal(intervals, 2)
      assert.equal(maximumHeld, 4)
      assert(firstHead > 0 && thirdHead > firstHead && thirdHead < 1.5 * device + introFrames)
      const cycle = linked ? ['start', 'phrase', 'last'] : ['start', 'phrase', 'last', 'end']
      assert.deepEqual(labels, [...cycle, ...cycle, 'start', 'phrase'])
      assert.equal(live.snapshot(1).status, 'play')
      t.diagnostic(JSON.stringify({ mode, device, firstHead, thirdHead, maximumHeld, labels }))
    } finally {
      reference.command({ op: 'shutdown' })
      live.command({ op: 'shutdown' })
      assert.deepEqual(live.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
    }
  })
}

test('short Wave queues, high sample rates and non-looping tails keep their own physical read limits', () => {
  for (const [rate, units, remaining, looping, headPages] of [
    [48000, 2, 4096, true, 2],
    [48000, 2, 128, true, 3],
    [48000, 8, 4096, true, 11],
    [384000, 4799, 128, true, 15],
    [48000, 8, 128, false, 0],
  ] as const) {
    const mixer = new AudioMixer(rate), count = 64 * page,
      start = count - remaining - 128, pages = new Set<number>()
    try {
      mixer.command({ op: 'load', kind: 'wave', id: 1,
        settings: { ...defaultSoundSettings(), waveL2Units: units, looping },
        asset: { kind: 'stream', sampleRate: rate, sampleCount: count, channels: 1, bits: 16, streamId: 2,
          initial: [count - page * 2, count - page].map(position => ({ position, data: [new Float32Array(page).fill(.25)] })),
          loops: emptyLoops() } })
      mixer.command({ op: 'set', id: 1, property: 'position', value: start })
      mixer.command({ op: 'play', id: 1 })
      const fill = () => {
        const reads = mixer.takeStreamRequests()
        assert(reads.length <= 4)
        for (const request of reads) {
          assert(!pages.has(request.position), 'The window must not evict its own head')
          pages.add(request.position)
          mixer.command({ op: 'streamData', request, data: [new Float32Array(request.frames).fill(-.5)] })
        }
      }
      fill()
      const samples = new Float32Array(128)
      assert.deepEqual(mixer.render(samples, new Float32Array(128)), [])
      assert(samples.every(value => value === .25))
      fill()
      // Refill across short quanta without shifting the expected page boundary.
      for (let i = 0; i < 8; i++) {
        assert.deepEqual(mixer.render(new Float32Array(1), new Float32Array(1)), [])
        fill()
      }
      assert.deepEqual([...pages], Array.from({ length: headPages }, (_, i) => i * page))
      assert.equal(mixer.snapshot(1).position, count - remaining + 8)
      assert(mixer.inspectStreams().bytes <= streamPcmReservation(1))
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('turning a WAVE sampler loop off while its head is in flight plays the outro and its labels', () => {
  const mixer = new AudioMixer(48000), target = 3 * page - 7, boundary = 38 * page + 256,
    start = boundary - page, end = boundary + 2 * page, labels: string[] = [],
    source = recording(48000, end)
  source.loops = {
    links: [{ from: boundary, to: target, whenLooping: true, smooth: false, condition: 'no', variable: 0, reference: 0 }],
    labels: [{ position: target, name: 'loop' }, { position: boundary, name: 'outro' },
      { position: boundary + page, name: 'finish' }, { position: end, name: 'end' }],
  }
  const supply = (requests: PcmReadRequest[]) => {
    for (const request of requests)
      mixer.command({ op: 'streamData', request, data: planes(source, request.position, request.frames) })
  }
  try {
    mixer.command({ op: 'load', kind: 'wave', id: 1, settings: { ...defaultSoundSettings(), looping: true },
      asset: { kind: 'stream', sampleRate: 48000, channels: 2, bits: 32, sampleCount: end, streamId: 2,
        loops: source.loops, initial: [37 * page, 38 * page].map(position => ({ position, data: planes(source, position, page) })) } })
    mixer.command({ op: 'set', id: 1, property: 'position', value: start })
    mixer.command({ op: 'play', id: 1 })
    const early = mixer.takeStreamRequests()
    assert.deepEqual(early.map(r => r.position), [2 * page, 3 * page])
    supply(early)
    for (let at = start; at < end; at += 128) {
      const left = new Float32Array(128), right = new Float32Array(128)
      const events = mixer.render(left, right)
      assert.deepEqual([left, right], planes(source, at, 128))
      for (const event of events) {
        assert.equal(event.type, 'label')
        if (event.type === 'label') labels.push(event.label!)
      }
      const reads = mixer.takeStreamRequests()
      if (at === start) {
        assert.deepEqual(reads.map(r => r.position), [4, 5, 6, 7].map(i => i * page))
        mixer.command({ op: 'set', id: 1, property: 'looping', value: false })
      } else assert(reads.every(r => r.position > boundary), 'Disabled loop must not refill the head')
      supply(reads.reverse())
      assert(mixer.inspectStreams().bytes <= streamPcmReservation(2))
    }
    assert.deepEqual(labels, ['outro', 'finish'])
    const final = mixer.render(new Float32Array(1), new Float32Array(1))
    assert.deepEqual(final.map(e => e.type === 'label' ? e.label : e.type), ['end', 'ended'])
    assert.equal(mixer.snapshot(1).status, 'stop')
  } finally { mixer.command({ op: 'shutdown' }) }
})
