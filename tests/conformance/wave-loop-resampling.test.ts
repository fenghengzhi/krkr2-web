import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings, type PcmAsset, type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'
import { streamPageFrames } from '../../src/engine/media/stream-pcm.ts'
import { loopHalfRate, loopPhrase } from '../helpers/wave-loop-resampling.ts'
import { labelOrderFiles } from '../helpers/wave-label-order.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { parseSli } from '../../src/formats/audio/sli.ts'

function asset(sli: boolean): PcmAsset {
  const left = sli ? [...loopPhrase, .875, .875] : [...loopPhrase]
  return { kind: 'pcm', sampleRate: 1000, sampleCount: left.length, channels: 2, bits: 32,
    data: [Float32Array.from(left), Float32Array.from(left, (sample) => -sample / 2)],
    loops: { labels: [], links: sli ? [{ from: 4, to: 0, smooth: false, condition: 'no', variable: 0, reference: 0 }] : [] } }
}
function render(mixer: AudioMixer, count: number) {
  const left = new Float32Array(count), right = new Float32Array(count), events = mixer.render(left, right)
  assert(!events.some((event) => event.type === 'error')); return { left, right, events }
}
const read = (source: PcmAsset, position: number, frames: number) => source.data.map((plane) => plane.slice(position, position + frames))
const stream = (source: PcmAsset): StreamingPcmAsset => ({ ...source, kind: 'stream', streamId: 1,
  initial: [{ position: 0, data: read(source, 0, streamPageFrames) }] })

test('whole-song and hard-SLI WAVE resampling joins logical source samples in buffered and streamed playback', () => {
  for (const sli of [false, true]) for (const streamed of [false, true]) for (const frequency of [1000, 1500]) {
    const source = asset(sli), mixer = new AudioMixer(2000)
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: streamed ? stream(source) : source,
        settings: { ...defaultSoundSettings(), looping: !sli } })
      mixer.command({ op: 'set', id: 1, property: 'frequency', value: frequency }); mixer.command({ op: 'play', id: 1 })
      const heard = render(mixer, 32), expected = Float32Array.from({ length: 32 }, (_, frame) => {
        const position = frame * frequency / 2000, index = Math.floor(position) % 4, fraction = position % 1
        return loopPhrase[index]! * (1 - fraction) + loopPhrase[(index + 1) % 4]! * fraction
      })
      assert.deepEqual(heard.left, expected); assert.deepEqual(heard.right, Float32Array.from(expected, (value) => value ? -value / 2 : 0))
      if (frequency === 1000) assert.deepEqual([...heard.left.subarray(0, 8)], loopHalfRate)
      assert.equal(mixer.snapshot(1).status, 'play')
      mixer.command({ op: 'set', id: 1, property: 'position', value: 4 - Number.EPSILON * 4 })
      assert.equal(render(mixer, 1).left[0], -.5, 'A device-rate rounding tail still interpolates toward the exact next source sample')
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('KAG chorus positions wrap on the 750th render quantum before pause, without consuming the next label', () => {
  const files = labelOrderFiles(true), source = decodeWav(files['label-order.wav']!)!
  source.loops = parseSli(new TextDecoder().decode(files['label-order.wav.sli']!))
  const mixer = new AudioMixer(48000)
  try {
    mixer.command({ op: 'load', id: 1, asset: source, settings: { ...defaultSoundSettings(), looping: true } })
    mixer.command({ op: 'set', id: 1, property: 'position', value: 48000 })
    mixer.command({ op: 'play', id: 1 })
    for (let pass = 0; pass < 2; pass++) {
      for (let block = 0; block < 750; block++) {
        const { events, left, right } = render(mixer, 128)
        if (block === 0) {
          assert.deepEqual(events.map(event => event.type === 'label' && event.label), ['chorus'])
          assert.deepEqual(left, source.data[0]!.subarray(48000, 48128))
          assert.deepEqual(right, source.data[1]!.subarray(48000, 48128))
        } else assert.equal(events.length, 0)
        assert.equal(mixer.sourcePosition(1), 48000 + ((block + 1) * 128) % 96000)
      }
      assert.equal(mixer.command({ op: 'inspect', id: 1 }).snapshot?.position, 48000)
      const paused = mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      assert.equal(paused.snapshot?.position, 48000)
      const silent = render(mixer, 128)
      assert(silent.left.every(value => value === 0) && silent.right.every(value => value === 0))
      assert.deepEqual(silent.events, [])
      assert.equal(mixer.command({ op: 'set', id: 1, property: 'paused', value: false }).snapshot?.position, 48000)
    }
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('an exact hard cut resolves chained destinations and defers flags until the destination plays', () => {
  for (const streamed of [false, true]) {
    const source = asset(true), mixer = new AudioMixer(1000)
    source.loops.links = [{ ...source.loops.links[0]!, from: 2, to: 0 }, { ...source.loops.links[0]!, to: 2 }]
    source.loops.labels = [{ position: 0, name: ':[0]++' }, { position: 2, name: 'skipped' }, { position: 4, name: 'tail' }]
    try {
      mixer.command({ op: 'load', id: 1, asset: streamed ? stream(source) : source, settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'position', value: 3 })
      mixer.command({ op: 'play', id: 1 })
      const before = render(mixer, 1)
      assert.equal(before.left[0], loopPhrase[3])
      assert.deepEqual(before.events, [])
      assert.equal(mixer.snapshot(1).position, 0)
      assert.equal(mixer.snapshot(1).flags[0], 0)
      const first = render(mixer, 1)
      assert.equal(first.left[0], loopPhrase[0])
      assert.deepEqual(first.events.map(event => event.type === 'label' && event.label), [':[0]++'])
      assert.equal(mixer.snapshot(1).flags[0], 1)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('conditional-link previews do not publish target labels and respect live flag, pause and whole-loop changes', () => {
  const source = asset(true), mixer = new AudioMixer(2000)
  source.loops.links[0]!.condition = 'eq'; source.loops.links[0]!.reference = 1
  source.loops.labels = [{ position: 0, name: ':[1]++' }, { position: 0, name: 'phrase' }]
  try {
    mixer.command({ op: 'load', id: 1, asset: source, settings: defaultSoundSettings() })
    mixer.command({ op: 'set', id: 1, property: 'position', value: 3.5 })
    mixer.command({ op: 'set', id: 1, property: 'frequency', value: 500 }); mixer.command({ op: 'play', id: 1 })
    assert.equal(render(mixer, 1).left[0], .6875, 'An inactive link still uses the physical next sample')
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    const paused = mixer.snapshot(1); assert(render(mixer, 10).left.every((value) => value === 0)); assert.deepEqual(mixer.snapshot(1), paused)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    const beforeJump = render(mixer, 1)
    assert.equal(beforeJump.left[0], -.25); assert.deepEqual(beforeJump.events, []); assert.equal(mixer.snapshot(1).flags[1], 0)
    const target = render(mixer, 1)
    assert.equal(target.left[0], -.5); assert.equal(mixer.snapshot(1).flags[1], 1)
    assert.deepEqual(target.events.map((event) => 'label' in event ? event.label : ''), [':[1]++', 'phrase'])
    mixer.command({ op: 'load', id: 1, asset: asset(false), settings: { ...defaultSoundSettings(), looping: true } })
    mixer.command({ op: 'set', id: 1, property: 'position', value: 3.5 }); mixer.command({ op: 'play', id: 1 })
    mixer.command({ op: 'set', id: 1, property: 'looping', value: false })
    assert.equal(render(mixer, 1).left[0], .5, 'Disabled whole-loop keeps the existing genuine EOF endpoint hold')
    assert.deepEqual(render(mixer, 1).events.map((event) => event.type), ['ended'])
    assert.equal(mixer.snapshot(1).position, 0)
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('a fractional conditional stream interpolates until an integral seek restores native Decode units', () => {
  const source = asset(true), mixer = new AudioMixer(2000)
  source.loops.links[0]!.condition = 'eq'; source.loops.links[0]!.reference = 1
  source.loops.labels = [{ position: 0, name: ':[1]++' }]
  const seek = (position: number) => mixer.command({ op: 'seekSource', id: 1, streamId: 1, position, restart: true })
  try {
    mixer.command({ op: 'load', id: 1, asset: stream(source), settings: defaultSoundSettings() })
    assert.equal(seek(3.5).sourceReady, true)
    mixer.command({ op: 'set', id: 1, property: 'frequency', value: 500 })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 1, restart: true }).sourceReady, true)
    assert.equal(render(mixer, 1).left[0], .6875)
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    const crossing = render(mixer, 2)
    assert.deepEqual([...crossing.left], [-.25, -.5])
    assert.equal(mixer.snapshot(1).flags[1], 1)
    const restarted = seek(0)
    assert.equal(restarted.sourceReady, true)
    assert.equal(restarted.snapshot?.position, 0)
    assert.deepEqual(restarted.events, [])
    // Four 125-frame startup units include exactly 125 four-frame loops.
    assert.equal(restarted.snapshot?.flags[1], 126)
    assert.equal(render(mixer, 1).left[0], -.5)
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('a fractional hard join reserves its distant interpolation sample before consuming any audio or labels', () => {
  const length = streamPageFrames * 5, left = new Float32Array(length).fill(.875)
  left[4095] = .75; left[12288] = -.25
  const source: PcmAsset = { kind: 'pcm', sampleRate: 1000, sampleCount: length, channels: 1, bits: 32,
    data: [left], loops: { links: [{ from: 4096, to: 12288, smooth: false, condition: 'no', variable: 0, reference: 0 }],
      labels: [{ position: 12288, name: ':[0]++' }, { position: 12288, name: 'target' }] } }, mixer = new AudioMixer(2000)
  try {
    mixer.command({ op: 'load', id: 1, asset: stream(source), settings: defaultSoundSettings() })
    mixer.command({ op: 'set', id: 1, property: 'position', value: 4095.5 })
    mixer.command({ op: 'set', id: 1, property: 'frequency', value: 500 }); mixer.command({ op: 'play', id: 1 })
    const requests = mixer.takeStreamRequests(), missing = requests.find((request) => request.position === 12288)
    assert(missing)
    for (const request of requests) if (request !== missing)
      mixer.command({ op: 'streamData', request, data: read(source, request.position, request.frames) })
    const before = mixer.snapshot(1), held = render(mixer, 4)
    assert(held.left.every((value) => value === 0)); assert.deepEqual(held.events, []); assert.deepEqual(mixer.snapshot(1), before)
    mixer.command({ op: 'streamData', request: missing, data: read(source, missing.position, missing.frames) })
    const first = render(mixer, 1); assert.equal(first.left[0], .25); assert.deepEqual(first.events, [])
    assert.equal(mixer.snapshot(1).flags[0], 0)
    assert.equal(render(mixer, 1).left[0], 0)
    assert.equal(mixer.sourcePosition(1), 12288)
    assert.equal(mixer.snapshot(1).flags[0], 0)
    const crossed = render(mixer, 1); assert.equal(crossed.left[0], -.25)
    assert.equal(mixer.snapshot(1).flags[0], 1)
    assert.deepEqual(crossed.events.map((event) => 'label' in event ? event.label : ''), [':[0]++', 'target'])
  } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspectStreams().bytes, 0) }
})

test('8 kHz short loops straddling page 8192 reach the cut on the exact device frame', () => {
  const from = 8200, to = 8184, samples = new Float32Array(12288).fill(.875)
  for (let i = to; i < from; i++) samples[i] = (i - to) % 8 < 4 ? .5 : -.5
  const source: PcmAsset = { kind: 'pcm', sampleRate: 8000, sampleCount: samples.length, bits: 16,
    channels: 1, data: [samples], pcmEncoding: 's16', loops: {
      links: [{ from, to, smooth: false, condition: 'no', variable: 0, reference: 0 }],
      labels: [{ position: to, name: 'start' }, { position: 8192, name: 'middle' }, { position: from, name: 'abandoned' }],
    } }
  for (const rate of [44100, 48000, 96000]) for (const streamed of [false, true]) for (const convert of [false, true]) {
    const mixer = new AudioMixer(rate), pages = stream(source)
    for (const position of [4096, 8192]) pages.initial.push({ position, data: read(source, position, streamPageFrames) })
    try {
      mixer.command({ op: 'load', id: 1, asset: streamed ? pages : source,
        settings: { ...defaultSoundSettings(), ...(convert ? { waveConversion: 'i16' as const } : {}) } })
      mixer.command({ op: 'set', id: 1, property: 'position', value: to })
      mixer.command({ op: 'play', id: 1 })
      // 60 ms traverses 30 phrases and crosses the converted-output block
      // at frame 256. End one device sample short, then pause on the cut.
      const frames = rate * 3 / 50, labels: [string | undefined, number][] = []
      let played = 0
      function take(count: number) {
        const { events, left, right } = render(mixer, count)
        for (const event of events) {
          assert(event.type === 'label')
          labels.push([event.label, event.snapshot.position])
        }
        for (let i = 0; i < count; i++, played++) {
          const numerator = played * 8000, phase = Math.floor(numerator / rate) % 8,
            fraction = (numerator % rate) / rate, sign = phase < 4 ? .5 : -.5
          const expected = phase % 4 === 3 ? sign * (1 - 2 * fraction) : sign
          assert(Math.abs(left[i]! - expected) < 1e-7, `${rate} Hz, output frame ${played}`)
          assert.equal(right[i], left[i])
        }
      }
      while (played < frames - 1) take(Math.min(113, frames - 1 - played))
      assert.equal(mixer.snapshot(1).position, from - 1)
      take(1)
      assert.equal(mixer.sourcePosition(1), to)
      assert.deepEqual(labels, Array.from({ length: 30 }, () => [['start', to], ['middle', 8192]]).flat())
      const paused = mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      assert.equal(paused.snapshot?.position, to)
      const silent = render(mixer, 128)
      assert.deepEqual(silent.events, [])
      assert(silent.left.every(value => value === 0))
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      take(1)
      assert.equal(labels.length, 61)
      assert.deepEqual(labels.at(-1), ['start', to])
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('device ticks survive a live rate change, high-rate multi-link steps and return to the original frequency', () => {
  for (const streamed of [false, true]) {
    const source = asset(true), mixer = new AudioMixer(8000)
    source.loops.labels = [{ position: 0, name: 'beat' }, { position: 4, name: 'tail' }]
    try {
      mixer.command({ op: 'load', id: 1, asset: streamed ? stream(source) : source, settings: defaultSoundSettings() })
      mixer.command({ op: 'play', id: 1 })
      const set = (value: number) => mixer.command({ op: 'set', id: 1, property: 'frequency', value })
      const check = (count: number, beats: number, position: number) => {
        const { events } = render(mixer, count)
        assert.deepEqual(events.map(event => event.type === 'label' && event.label), Array(beats).fill('beat'))
        assert.equal(mixer.sourcePosition(1), position)
      }
      set(44100)
      check(1, 2, 12100 / 8000)
      set(19900)
      check(1, 0, 0)
      set(44100)
      check(320, 441, 0)
      set(0)
      check(32, 1, 0)
      // Direct fractional settings retain precision between device ticks.
      mixer.command({ op: 'set', id: 1, property: 'position', value: .1234567 })
      check(1, 0, .1234567 + .125)
      set(1102.5)
      assert(Math.abs(render(mixer, 1).left[0]! + .5) < 1e-7)
      assert(Math.abs(mixer.sourcePosition(1) - (.2484567 + 1102.5 / 8000)) < 1e-12)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})
