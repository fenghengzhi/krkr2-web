import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { streamPageFrames as page, streamPcmReservation, StreamPcm } from '../../src/engine/media/stream-pcm.ts'
import { defaultSoundSettings, type LoopInfo, type PcmAsset, type PcmReadRequest,
  type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'

const unit = 6000, settings = defaultSoundSettings()
const sample = (at: number) => .125 + at % 1021 / 4096
function music(loops: LoopInfo, units: number) {
  const sampleCount = 64 * page
  const pcm: PcmAsset = { kind: 'pcm', sampleRate: 48000, channels: 2, bits: 16, sampleCount, loops,
    data: [1, -.5].map(gain => Float32Array.from({ length: sampleCount }, (_, at) => gain * sample(at))) }
  const read = (position: number) => pcm.data.map(plane => plane.slice(position, position + page))
  const initial = Array.from({ length: Math.ceil(unit * units / page) }, (_, index) =>
    ({ position: index * page, data: read(index * page) }))
  const stream: StreamingPcmAsset = { kind: 'stream', streamId: 8, sampleRate: pcm.sampleRate, channels: 2,
    bits: 16, sampleCount, loops, initial }
  const deliver = (mixer: AudioMixer, requests: PcmReadRequest[]) => {
    assert(requests.length <= 4)
    for (const request of requests.reverse())
      mixer.command({ op: 'streamData', request, data: read(request.position) })
    const state = mixer.inspectStreams()
    assert(state.pending <= 4 && state.bytes <= streamPcmReservation(2))
  }
  return { pcm, stream, deliver }
}

function hear(mixer: AudioMixer, frames: number) {
  const left = new Float32Array(frames), right = new Float32Array(frames)
  const events = mixer.render(left, right)
  assert.deepEqual(events.filter(event => event.type !== 'label'), [])
  return { left, right, events }
}

const bookmark = 47520
function reopenedMusic(device: number, waveL2Units?: number) {
  const { pcm, stream, deliver } = music({
    links: [
      { from: 91200, to: 52800, condition: 'eq', variable: 0, reference: 2, smooth: false },
      { from: 139200, to: 100800, condition: 'eq', variable: 0, reference: 3, smooth: false },
    ],
    labels: [{ position: 48000, name: 'duet' }, { position: 80000, name: 'bridge' },
      { position: 96000, name: 'hall' }, { position: 109000, name: ':[1]++' }],
  }, 0)
  const live = new AudioMixer(device), resident = new AudioMixer(device)
  for (const mixer of [live, resident]) {
    mixer.command({ op: 'load', kind: 'wave', id: 1, asset: mixer === live ? stream : pcm,
      settings: waveL2Units === undefined ? settings : { ...settings, waveL2Units } })
    mixer.command({ op: 'flag', id: 1, index: 0, value: 3 })
    mixer.command({ op: 'set', id: 1, property: 'position', value: bookmark })
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    if (mixer === resident) mixer.command({ op: 'play', id: 1 })
    else {
      const start = { op: 'playSource', id: 1, streamId: 8 } as const
      let result = live.command({ ...start, restart: true })
      for (let attempt = 0; !result.sourceReady && attempt < 8; attempt++) {
        deliver(live, live.takeStreamRequests())
        result = live.command(start)
      }
      assert.equal(result.sourceReady, true)
      deliver(live, live.takeStreamRequests())
    }
    assert.equal(mixer.snapshot(1).position, bookmark)
    assert.equal(mixer.snapshot(1).flags[1], 0)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
  }
  return { live, resident, deliver }
}

for (const device of [44100, 48000, 96000])
  test(`${device} Hz: restored music plays across late bridge pages and the next conditional loop`, () => {
    const { live, resident, deliver } = reopenedMusic(device)
    const labels: string[] = [], held: PcmReadRequest[] = []
    try {
      const end = Math.round(92288 * device / 48000)
      for (let at = 0; at < end; at += 128) {
        const count = Math.min(128, end - at), elapsed = at * 48000 / device
        const actual = hear(live, count)
        assert.deepEqual(actual, hear(resident, count), `device frame ${at}`)
        assert.deepEqual(live.snapshot(1), resident.snapshot(1))
        for (const event of actual.events) if (event.type === 'label') labels.push(event.label!)
        // Delay replies around the seventh 6000-frame boundary. A two-unit
        // preview first needs page 22 here, after the bridge has sounded.
        held.push(...live.takeStreamRequests())
        assert(held.length <= 3)
        if (elapsed < 26000 || elapsed >= 60000) deliver(live, held.splice(0))
        else if (elapsed >= 42000) assert.deepEqual(held.map(request => request.position / page), [31, 32, 33])
      }
      assert.deepEqual(labels, ['duet', 'bridge', 'hall', ':[1]++'])
      assert.equal(live.snapshot(1).flags[1], 1)
      if (device === 48000) assert.equal(live.snapshot(1).position, 101408)
      assert.equal(live.inspectStreams().pending, 0)
    } finally {
      for (const mixer of [live, resident]) mixer.command({ op: 'shutdown' })
      assert.equal(live.inspectStreams().reservedBytes, 0)
    }
  })

test('rolling conditional reads honor L2 without decoding the future expression or displacing the next unit', () => {
  for (const units of [2, 4, undefined, 4799]) {
    const { live, resident, deliver } = reopenedMusic(48000, units)
    try {
      const pages: number[] = []
      for (let i = 0; i < 6; i++) {
        assert.deepEqual(hear(live, 128), hear(resident, 128))
        const requests = live.takeStreamRequests()
        assert(requests.length <= 3)
        pages.push(...requests.map(request => request.position / page))
        deliver(live, requests)
      }
      const cursor = bookmark + 4 * unit, coldEnd = Math.ceil((cursor + 2 * unit) / page)
      const end = Math.min(Math.floor(cursor / page) + 13, Math.ceil((cursor + (units ?? 8) * unit) / page))
      assert.deepEqual(pages, Array.from({ length: end - coldEnd }, (_, i) => coldEnd + i))
      assert.equal(live.snapshot(1).flags[1], 0)
      assert.equal(live.snapshot(1).position, bookmark + 6 * 128)
    } finally { for (const mixer of [live, resident]) mixer.command({ op: 'shutdown' }) }
  }
})

for (const device of [44100, 48000, 96000]) for (const change of [false, true])
  test(`${device} Hz: conditional music survives late pages across a ${change ? 'revised' : 'selected'} branch`, () => {
    for (const units of [2, 3, 4]) {
      const ahead = unit * units, cut = ahead + 2000, a = 24 * page - 79, b = 40 * page + 607
      const { pcm, stream, deliver } = music({
        links: [
          { from: cut, to: a, condition: 'eq', variable: 0, reference: 0, smooth: false },
          { from: cut, to: b, condition: 'no', variable: -1, reference: 0, smooth: false },
        ],
        labels: [{ position: ahead - 3, name: 'queued' }, { position: cut - 20, name: 'lead' },
          { position: a, name: ':[1]++' }, { position: a + 601, name: 'a' },
          { position: b, name: ':[1]++' }, { position: b + 601, name: 'b' }],
      }, units)
      const live = new AudioMixer(device), resident = new AudioMixer(device)
      const labels: string[] = []
      try {
        for (const mixer of [live, resident]) {
          mixer.command({ op: 'load', id: 1, kind: 'wave', settings: { ...settings, waveL1Units: units },
            asset: mixer === live ? stream : pcm })
          const start = mixer.command(mixer === live ? { op: 'playSource', id: 1, streamId: 8, restart: true }
            : { op: 'play', id: 1 })
          if (mixer === live) assert.equal(start.sourceReady, true)
          assert.deepEqual(start.events, [])
          assert.equal(start.snapshot?.flags[1], 0)
          if (change) mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
        }
        const first = live.takeStreamRequests()
        const old = first.findIndex(request => request.position === 23 * page)
        assert(old >= 0)
        assert(!first.some(request => request.position === 40 * page))
        // Old replies arrive *after* the script has chosen the next phrase.
        // Even a read failure on a discarded branch cannot end this voice.
        if (change) {
          const [discarded] = first.splice(old, 1)
          live.command({ op: 'streamData', request: discarded!, error: 'discarded phrase' })
        }
        deliver(live, first)
        assert.deepEqual(live.snapshot(1), resident.snapshot(1))
        const held: PcmReadRequest[] = []
        let selected = !change
        for (let at = 0; at * 48000 / device < ahead + 9000; at += 128) {
          const actual = hear(live, 128), expected = hear(resident, 128)
          assert.deepEqual(actual, expected, `${units} units, device frame ${at}`)
          assert.deepEqual(live.snapshot(1), resident.snapshot(1))
          for (const event of actual.events) if (event.type === 'label') labels.push(event.label!)
          const reads = live.takeStreamRequests()
          if (at * 48000 / device < ahead - 1200) {
            selected ||= reads.some(request => request.position === 40 * page)
            deliver(live, reads)
            assert.equal(live.snapshot(1).flags[1], 0)
          } else held.push(...reads)
        }
        assert(selected)
        assert.deepEqual(labels, ['queued', 'lead', ':[1]++', change ? 'b' : 'a'])
        assert.equal(live.snapshot(1).flags[1], 1)
        deliver(live, held)
        assert.equal(live.inspectStreams().pending, 0)
      } finally {
        for (const mixer of [live, resident]) mixer.command({ op: 'shutdown' })
        assert.equal(live.inspectStreams().reservedBytes, 0)
      }
    }
  })

test('a paused seek warms both sides of a distant conditional cut while keeping the remaining queued PCM', () => {
  const next = 37 * page - 200, cut = next + 2100, target = 52 * page - 24
  const { stream, deliver } = music({
    links: [{ from: cut, to: target, condition: 'ge', variable: 0, reference: 0, smooth: false }],
    labels: [{ position: 3000, name: 'queued' }, { position: 24000, name: 'abandoned' },
      { position: next, name: 'destination' }, { position: next + 1200, name: ':[2]++' },
      { position: target, name: 'after' }],
  }, 4)
  const mixer = new AudioMixer(48000)
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', settings, asset: stream })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 8, restart: true }).sourceReady, true)
    deliver(mixer, mixer.takeStreamRequests())
    hear(mixer, 960)
    const previews = mixer.takeStreamRequests()
    assert.equal(previews.length, 3)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    const before = mixer.snapshot(1), seek = { op: 'seekSource', id: 1, streamId: 8, position: next, preparation: 1 } as const
    assert.equal(mixer.command({ ...seek, restart: true }).sourceReady, false)
    const required = mixer.takeStreamRequests()
    assert.deepEqual(required.map(request => request.position / page), [36])
    deliver(mixer, [...previews, ...required])
    assert.equal(mixer.command(seek).sourceReady, true)
    const nextReads = mixer.takeStreamRequests()
    assert.deepEqual(nextReads.map(request => request.position / page), [37, 51, 52, 53])
    deliver(mixer, nextReads)
    assert.deepEqual(mixer.snapshot(1), before)
    assert.equal(before.position, 960)
    assert.equal(before.flags[2], 0)
    assert(hear(mixer, 4800).left.every(value => value === 0))
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    const frames = 24000 - 960 + unit
    const { left, right, events } = hear(mixer, frames)
    const expected = Float32Array.from({ length: frames }, (_, i) => {
      const at = 960 + i
      if (at < 24000) return sample(at)
      const source = next + at - 24000
      return sample(source < cut ? source : target + source - cut)
    })
    assert.deepEqual(left, expected)
    assert.deepEqual(right, expected.map(value => -value / 2))
    assert.deepEqual(events.flatMap(event => event.type === 'label' ? [[event.label, event.snapshot.position]] : []),
      [['queued', 3000], ['destination', next], [':[2]++', next + 1200], ['after', target]])
    assert.equal(mixer.snapshot(1).flags[2], 1)
    assert.equal(mixer.snapshot(1).position, target + unit - 2100)
    assert.equal(mixer.snapshot(1).epoch, before.epoch)
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('a live conditional Smooth seek waits for four split ramp pages and commits every sample and label once', () => {
  const cut = 24 * page, to = 40 * page, half = 1200, start = cut - half
  const { stream, deliver } = music({
    links: [{ from: cut, to, smooth: true, condition: 'eq', variable: 0, reference: 0 }],
    labels: [{ position: start + 4, name: 'lead' }, { position: start + 6, name: ':[1]++' },
      { position: to, name: 'river' }, { position: to + half, name: 'across' }],
  }, 4)
  const mixer = new AudioMixer(48000),
    seek = { op: 'seekSource', id: 1, streamId: 8, position: start, preparation: 9 } as const
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', settings, asset: stream })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 8, restart: true }).sourceReady, true)
    deliver(mixer, mixer.takeStreamRequests())
    const before = mixer.snapshot(1)
    assert.equal(mixer.command({ ...seek, restart: true }).sourceReady, false)
    const ramp = mixer.takeStreamRequests()
    assert.deepEqual(ramp.map(row => row.position / page), [23, 24, 39, 40])
    deliver(mixer, [ramp[0]!, ramp[3]!])
    assert.equal(mixer.command(seek).sourceReady, false)
    assert.deepEqual(mixer.takeStreamRequests(), [])
    deliver(mixer, [ramp[2]!, ramp[1]!])
    let reply = mixer.command(seek)
    for (let retry = 0; !reply.sourceReady && retry < 8; retry++) {
      // Even when the candidate has read its flag, none of its state
      // belongs to the playing voice until all four units are available.
      const pending = mixer.takeStreamRequests()
      assert(pending.length)
      const wait = hear(mixer, 128)
      assert(wait.left.every(value => value === 0) && wait.right.every(value => value === 0))
      assert.deepEqual(wait.events, [])
      assert.deepEqual(mixer.snapshot(1), before)
      deliver(mixer, pending)
      reply = mixer.command(seek)
    }
    assert.equal(reply.sourceReady, true)
    assert.equal(reply.snapshot?.position, start)
    assert.equal(reply.snapshot?.flags[1], 1)
    assert.deepEqual(reply.events, [])
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    const heard = hear(mixer, 4 * unit)
    for (let at = 0; at < heard.left.length; at++) {
      const blend = Math.min(1, at / (2 * half)), expected =
        sample(start + at) * (1 - blend) + sample(to - half + at) * blend
      assert.equal(heard.left[at], Math.fround(expected))
      assert.equal(heard.right[at], Math.fround(-expected / 2))
    }
    assert.deepEqual(heard.events.flatMap(event => event.type === 'label' ? [event.label] : []),
      ['lead', ':[1]++', 'river', 'across'])
    assert.equal(mixer.snapshot(1).position, to - half + 4 * unit)
    assert.equal(mixer.snapshot(1).flags[1], 1)
  } finally { mixer.command({ op: 'shutdown' }) }
  assert.deepEqual(mixer.inspectStreams(), { voices: 0, bytes: 0, pending: 0, reservedBytes: 0 })
})

test('a conditional smooth preview includes both tails without making a speculative target compulsory', () => {
  const from = 2 * page, to = 9 * page
  const { stream } = music({ labels: [],
    links: [{ from, to, smooth: true, condition: 'eq', variable: 0, reference: 0 }] }, 0)
  for (const rolling of [false, true]) {
    const cache = new StreamPcm(1, stream), flags = Array<number>(16).fill(0)
    assert(!cache.fixedRoute)
    // Even a request ending before the cut can enter its 25 ms ramp.
    cache.prefetchConditional(from - 8, 1, false, flags, rolling)
    const requests = cache.takeRequests()
    assert.deepEqual(requests.map(row => row.position), [page, from, to - page, to].slice(0, rolling ? 3 : 4))
    for (const request of requests.reverse()) {
      if (request.position >= to - page) cache.accept(request, undefined, 'unselected ramp unavailable')
      else cache.accept(request, [new Float32Array(page), new Float32Array(page)])
    }
    flags[0] = 1
    cache.prefetchConditional(from - 8, 16, false, flags, rolling)
    assert(cache.ready(from - 8, 16))
    assert.deepEqual(cache.takeRequests(), [])
    // Selecting the original route for real retries its failed preview.
    assert(!cache.ready(to - 8, 1208))
    assert.deepEqual(cache.takeRequests().map(row => row.position), [to - page, to])
  }
})

test('dense choices and long previews are bounded and cannot supply fixed-route readiness', () => {
  const { stream } = music({ labels: [], links: Array.from({ length: 1000 }, () =>
    ({ from: page - 1, to: 16 * page, condition: 'eq' as const, variable: 0, reference: 1, smooth: false })) }, 0)
  const source = new StreamPcm(1, { ...stream, sampleRate: 384000 })
  const feed = () => {
    const reads = source.takeRequests()
    assert(reads.length <= 4)
    for (const request of reads) source.accept(request, [new Float32Array(page), new Float32Array(page)])
    assert(source.inspect().pages <= 16)
    return reads.map(request => request.position / page)
  }
  source.prefetchConditional(0, 96000, false, [0])
  assert.deepEqual(feed(), [0])
  const selected: number[] = []
  for (let i = 0; i < 5; i++) {
    source.prefetchConditional(0, 96000, false, [1])
    selected.push(...feed())
  }
  assert.deepEqual(selected, Array.from({ length: 15 }, (_, i) => 16 + i))
  assert.equal(source.inspect().bytes, streamPcmReservation(2))
  assert.throws(() => source.readyForPlayback(0, 48000, false), /decoder decision/)
  assert.throws(() => source.readyForPlaybackSeek(0, 48000, 0), /decoder decision/)
  source.releaseBuffer()
  assert.deepEqual(source.inspect(), { pages: 0, pending: 0, bytes: 0 })
})

test('only required reads can fail playback, including a preview promoted during I/O', () => {
  const { stream } = music({ labels: [], links: [
    { from: 0, to: 8 * page, condition: 'eq', variable: 0, reference: 1, smooth: false },
  ] }, 0)
  for (const timing of ['early', 'pending', 'transient', 'retired']) {
    const source = new StreamPcm(1, stream), preview = () => source.prefetchConditional(0, unit, false, [1])
    preview()
    const [first, second] = source.takeRequests()
    assert.equal(first!.position, 8 * page)
    assert.equal(second!.position, 9 * page)
    const data = [new Float32Array(page), new Float32Array(page)]
    source.accept(second!, data)
    if (timing === 'pending') assert.equal(source.ready(8 * page, 20), false)
    if (timing === 'retired') source.releaseBuffer()
    source.accept(first!, undefined, 'original page failed')
    if (timing === 'pending') {
      assert.throws(() => source.ready(8 * page, 1), /original page failed/)
      assert.deepEqual(source.takeRequests(), [])
      continue
    }
    if (timing !== 'retired') {
      for (let i = 0; i < 20; i++) preview()
      assert.deepEqual(source.takeRequests(), [])
      assert(source.ready(9 * page, 1))
    }
    assert.equal(source.ready(8 * page, 20), false)
    const [retry] = source.takeRequests()
    assert(retry && retry.serial > first!.serial)
    source.accept(first!, undefined, 'late duplicate')
    if (timing === 'early') {
      source.accept(retry, undefined, 'required page failed')
      assert.throws(() => source.ready(9 * page, 1), /required page failed/)
    } else {
      source.accept(retry, data)
      assert(source.ready(8 * page, 20))
    }
    assert.equal(source.inspect().pending, 0)
  }
})

test('a paused SLI decoder resumes its partial unit after a cold branch without playing or repeating its flags', () => {
  const jump = 12200, destination = 20 * page
  const { stream, deliver } = music({
    links: [{ from: jump, to: destination, condition: 'eq', variable: 0, reference: 1, smooth: false }],
    labels: [{ position: 12010, name: ':[1]++' }, { position: destination + 50, name: ':[2]++' },
      { position: destination + 100, name: 'night' }],
  }, 2)
  const mixer = new AudioMixer(48000)
  const silent = (frames: number) => {
    const { left, right, events } = hear(mixer, frames)
    assert(left.every(value => value === 0) && right.every(value => value === 0))
    assert.deepEqual(events, [])
    const snapshot = mixer.snapshot(1)
    assert.equal(snapshot.position, 0)
    assert.equal(snapshot.status, 'play')
    return snapshot.flags.slice(1, 3)
  }
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', asset: stream,
      settings: { ...settings, waveL1Units: 2, waveL2Units: 2 } })
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 8, restart: true }).sourceReady, true)
    assert.deepEqual(silent(unit - 1), [0, 0])
    mixer.command({ op: 'pauseAll', paused: true })
    assert.equal(mixer.hasClockWork, false)
    assert.deepEqual(silent(unit * 2), [0, 0])
    mixer.command({ op: 'pauseAll', paused: false })
    assert.deepEqual(silent(1), [1, 0])
    const requests = mixer.takeStreamRequests()
    assert(requests.some(request => request.position === destination))
    // The link and the first 200 frames have already been selected.
    mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
    assert.deepEqual(silent(unit), [1, 0])
    deliver(mixer, requests)
    for (let i = 0; i < 6 && mixer.hasClockWork; i++) {
      silent(unit)
      deliver(mixer, mixer.takeStreamRequests())
    }
    assert.equal(mixer.hasClockWork, false)
    assert.deepEqual(silent(2 * unit), [1, 1])
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    const { left, right, events } = hear(mixer, 20000)
    const expected = Float32Array.from({ length: left.length }, (_, i) =>
      sample(i < jump ? i : destination + i - jump))
    assert.deepEqual(left, expected)
    assert.deepEqual(right, expected.map(value => -value / 2))
    assert.deepEqual(events.flatMap(event => event.type === 'label' && event.label === 'night'
      ? [event.snapshot.position] : []), [destination + 100])
    assert.deepEqual(mixer.snapshot(1).flags.slice(1, 3), [1, 1])
  } finally {
    mixer.command({ op: 'shutdown' })
    assert.equal(mixer.inspectStreams().pending, 0)
  }
})
