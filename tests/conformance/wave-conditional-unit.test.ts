import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings, type PcmAsset, type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { parseSliBytes } from '../../src/formats/audio/sli.ts'
import { conditionalFiles, scriptConditionalSli } from '../helpers/wave-conditional-unit.ts'

function source() {
  const files = conditionalFiles(), asset = decodeWav(files['conditional.wav'])!
  asset.loops = parseSliBytes(files['conditional.wav.sli']); return asset
}
const render = (mixer: AudioMixer, frames: number) => {
  const left = new Float32Array(frames), right = new Float32Array(frames), events = mixer.render(left, right)
  assert(!events.some((event) => event.type === 'error')); return { left, right, events }
}
const read = (asset: PcmAsset, at: number, frames: number) => asset.data.map((plane) => plane.slice(at, at + frames))
const stream = (asset: PcmAsset): StreamingPcmAsset => ({ ...asset, kind: 'stream', streamId: 1,
  initial: [{ position: 0, data: read(asset, 0, 4096) }] })

test('script-only conditional music retains four startup units across flag edits and clears them only on explicit seek or replay', () => {
  for (const streamed of [false, true]) for (const paused of [false, true]) {
    const asset = source(), mixer = new AudioMixer(8000)
    asset.loops = parseSliBytes(new TextEncoder().encode(scriptConditionalSli))
    const oldPhrase = [...Array<number>(400).fill(.125), ...Array<number>(400).fill(.25)],
      nextPhrase = [...Array<number>(400).fill(.125), ...Array<number>(400).fill(.5)],
      play = () => mixer.command(streamed ? { op: 'playSource', id: 1, streamId: 1, restart: true } : { op: 'play', id: 1 }),
      hear = (samples: number[], labels: string[]) => {
        const actual = render(mixer, samples.length)
        assert.deepEqual([...actual.left], samples); assert.deepEqual([...actual.right], samples.map(sample => -sample / 2))
        assert.deepEqual(actual.events.flatMap(event => event.type === 'label' ? [event.label] : []), labels)
      }
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: streamed ? stream(asset) : asset, settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: paused })
      assert.equal(play().events.length, 0)
      assert.equal(mixer.snapshot(1).position, 0); assert.equal(mixer.snapshot(1).flags[0], 0)
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      if (paused) {
        const held = render(mixer, 160)
        assert(held.left.every(sample => sample === 0)); assert.equal(held.events.length, 0)
        assert.equal(mixer.snapshot(1).position, 0)
        mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      }
      hear(Array.from({ length: 5 }, () => oldPhrase).flat(), Array(5).fill('middle'))
      hear(nextPhrase, ['next'])
      mixer.command({ op: 'set', id: 1, property: 'position', value: 0 })
      hear(nextPhrase, ['next'])
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      const positioned = mixer.command(streamed
        ? { op: 'seekSource', id: 1, streamId: 1, position: 0, preparation: 1, restart: true }
        : { op: 'set', id: 1, property: 'position', value: 0 })
      assert.equal(positioned.events.length, 0); assert.equal(positioned.snapshot?.position, 0)
      if (streamed) assert.equal(positioned.sourceReady, true)
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      hear(Array.from({ length: 5 }, () => oldPhrase).flat(), Array(5).fill('middle'))
      hear(nextPhrase, ['next'])
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      mixer.command(streamed ? { op: 'seekSource', id: 1, streamId: 1, position: 0, preparation: 2, restart: true }
        : { op: 'set', id: 1, property: 'position', value: 0 })
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      hear(nextPhrase, ['next'])
      mixer.command({ op: 'stop', id: 1 }); mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      assert.equal(play().events.length, 0)
      hear(oldPhrase, ['middle'])
      assert.equal(mixer.snapshot(1).flags[0], 0)
    } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspect().voices, 0) }
  }
})

test('normal and paused conditional Wave startup decodes four units without publishing their audible labels or cursor', () => {
  for (const streamed of [false, true]) for (const paused of [false, true]) {
    const asset = source(), mixer = new AudioMixer(8000)
    asset.loops.labels.push({ position: 100, name: ':[1]++' })
    asset.loops.labels.sort((a, b) => a.position - b.position)
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: streamed ? stream(asset) : asset,
        settings: { ...defaultSoundSettings(), paused } })
      // Load resets paused like Open; this is the normal post-open setter.
      mixer.command({ op: 'set', id: 1, property: 'paused', value: paused })
      const started = mixer.command(streamed ? { op: 'playSource', id: 1, streamId: 1, restart: true } : { op: 'play', id: 1 })
      assert.equal(started.events.length, 0)
      assert.equal(started.snapshot?.status, 'play'); assert.equal(started.snapshot?.position, 0)
      assert.equal(started.snapshot?.flags[0], 1)
      assert.equal(started.snapshot?.flags[1], 5, 'Four 1000-frame units visit the expression at output 100/900/1700/2500/3300')
      if (paused) {
        const before = mixer.snapshot(1), silence = render(mixer, 800)
        assert(silence.left.every((sample) => sample === 0)); assert.equal(silence.events.length, 0)
        assert.deepEqual(mixer.snapshot(1), before)
      }
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      const heard = render(mixer, 4000), expected = Array.from({ length: 4000 }, (_, at) =>
        at < 400 ? .125 : at < 800 ? .25 : Math.floor((at - 800) / 400) % 2 ? .5 : .125)
      assert.deepEqual([...heard.left], expected)
      assert.deepEqual([...heard.right], expected.map((sample) => -sample / 2))
      assert.deepEqual(heard.events.flatMap((event) => event.type === 'label' && !event.label?.startsWith(':') ? [event.label] : []),
        ['middle', 'next', 'next', 'next', 'next'])
      assert.equal(mixer.snapshot(1).flags[1], 5, 'Playback does not rerun the queued flag expressions')
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('a flag label cannot retroactively enable a conditional link inside the fixed native Decode unit', () => {
  for (const streamed of [false, true]) {
    const asset = source(), mixer = new AudioMixer(8000)
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: streamed ? stream(asset) : asset, settings: defaultSoundSettings() })
      mixer.command({ op: 'play', id: 1 })
      const heard = render(mixer, 2000),
        expected = [...Array(400).fill(.125), ...Array(400).fill(.25), ...Array(400).fill(.125),
          ...Array(400).fill(.5), ...Array(400).fill(.125)]
      assert.deepEqual([...heard.left], expected)
      assert.deepEqual([...heard.right], expected.map((sample) => -sample / 2))
      assert.deepEqual(heard.events.flatMap((event) => event.type === 'label' && event.label !== ':[0]=1' ? [event.label] : []), ['middle', 'next'])
      assert.equal(mixer.snapshot(1).flags[0], 1); assert.equal(mixer.snapshot(1).position, 400)
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      const before = mixer.snapshot(1); assert(render(mixer, 160).left.every((sample) => sample === 0)); assert.deepEqual(mixer.snapshot(1), before)
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      mixer.command({ op: 'set', id: 1, property: 'position', value: 0 })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      assert.deepEqual([...render(mixer, 1000).left], expected.slice(0, 1000))
      mixer.command({ op: 'set', id: 1, property: 'position', value: 0 })
      assert.deepEqual([...render(mixer, 1000).left], [...Array(400).fill(.125), ...Array(400).fill(.5), ...Array(200).fill(.125)])
      mixer.command({ op: 'stop', id: 1 }); mixer.command({ op: 'play', id: 1 })
      assert.deepEqual([...render(mixer, 800).left], [...Array(400).fill(.125), ...Array(400).fill(.5)])
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('condition changes preserve already decoded music; a missing far phrase retains its partial unit and publishes no unheard labels', () => {
  const asset = source(), mixer = new AudioMixer(8000)
  asset.loops.links[0]!.to = 12288
  asset.loops.links[2]!.from = 12688
  asset.loops.labels[2]!.position = 12288
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', asset: stream(asset), settings: defaultSoundSettings() })
    mixer.command({ op: 'play', id: 1 })
    // One native unit is already committed, including its middle phrase.
    const first = render(mixer, 20); assert(first.left.every((sample) => sample === .125))
    mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
    const rest = render(mixer, 980)
    assert.deepEqual([...rest.left], [...Array(380).fill(.125), ...Array(400).fill(.25), ...Array(200).fill(.125)])
    assert.equal(mixer.snapshot(1).flags[0], 0, 'A script assignment does not rerun a queued flag label')
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    const held = render(mixer, 1000)
    // The final old sample needs the next segment's position to commit its
    // advance. It remains pending with the transition until the page arrives.
    assert.deepEqual([...held.left], [...Array(199).fill(.125), ...Array(801).fill(0)])
    assert.deepEqual(held.events, []); assert.equal(mixer.snapshot(1).position, 399)
    const requests = mixer.takeStreamRequests()
    assert(requests.some((request) => request.position === 12288))
    mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
    for (const request of requests) mixer.command({ op: 'streamData', request, data: read(asset, request.position, request.frames) })
    const resumed = render(mixer, 800)
    assert.deepEqual([...resumed.left], [.125, ...Array(400).fill(.5), ...Array(399).fill(.125)])
    assert.equal(resumed.events.filter((event) => event.type === 'label' && event.label === 'next').length, 1)
    assert(mixer.inspectStreams().pending <= 4)
  } finally { mixer.command({ op: 'shutdown' }) }
  for (const seek of [false, true]) {
    const pcm = source(), delayed = new AudioMixer(8000)
    try {
      delayed.command({ op: 'load', id: 1, kind: 'wave', asset: { ...stream(pcm), initial: [] }, settings: defaultSoundSettings() })
      delayed.command({ op: 'play', id: 1 })
      assert(render(delayed, 1).left.every((sample) => sample === 0))
      delayed.command({ op: 'flag', id: 1, index: 0, value: 1 })
      if (seek) delayed.command({ op: 'set', id: 1, property: 'position', value: 0 })
      for (const request of delayed.takeStreamRequests()) delayed.command({ op: 'streamData', request,
        data: read(pcm, request.position, request.frames) })
      assert.deepEqual([...render(delayed, 1000).left], [...Array(400).fill(.125),
        ...Array(400).fill(seek ? .5 : .25), ...Array(200).fill(.125)],
      seek ? 'Seek starts a new Decode decision' : 'A data wait keeps the already selected 800 boundary')
    } finally { delayed.command({ op: 'shutdown' }) }
  }
})

test('conditional music reserves a source-rate-bounded playback queue independent of long recording length', () => {
  const mixer = new AudioMixer(48000), asset: StreamingPcmAsset = { kind: 'stream', streamId: 1,
    sampleRate: 384000, sampleCount: 1_000_000_000, channels: 8, bits: 16, initial: [],
    loops: { links: [{ from: 100000, to: 0, condition: 'eq', variable: 0, reference: 1, smooth: false }],
      labels: [] } }
  try {
    for (let id = 1; id <= 10; id++) mixer.command({ op: 'load', id, kind: 'wave', asset, settings: defaultSoundSettings() })
    // 4 * 48000 * 8 * 4 bytes per voice: ten fit 64 MiB, eleven do not.
    assert.throws(() => mixer.command({ op: 'load', id: 11, kind: 'wave', asset, settings: defaultSoundSettings() }),
      /Audio filter session budget exceeded/)
    assert.equal(mixer.inspect().voices, 10); assert.equal(mixer.inspectStreams().bytes, 0)
    mixer.command({ op: 'close', id: 1 })
    mixer.command({ op: 'load', id: 11, kind: 'wave', asset, settings: defaultSoundSettings() })
    assert.equal(mixer.inspect().voices, 10)
    mixer.command({ op: 'play', id: 2 })
    const before = mixer.snapshot(2)
    assert.throws(() => mixer.command({ op: 'seekSource', id: 2, streamId: 1, position: 123, preparation: 1, restart: true }),
      /Audio filter session budget exceeded/)
    assert.deepEqual(mixer.snapshot(2), before, 'Rejected candidate allocation keeps the old transport')
    mixer.command({ op: 'close', id: 3 })
    assert.equal(mixer.command({ op: 'seekSource', id: 2, streamId: 1, position: 123, preparation: 2, restart: true }).sourceReady, false)
    assert.throws(() => mixer.command({ op: 'load', id: 12, kind: 'wave', asset, settings: defaultSoundSettings() }),
      /Audio filter session budget exceeded/, 'The pending second queue remains charged to the session')
    mixer.command({ op: 'seekSource', id: 2, streamId: 1, position: 123, preparation: 2, cancel: true })
    mixer.command({ op: 'load', id: 12, kind: 'wave', asset, settings: defaultSoundSettings() })
    assert.equal(mixer.inspect().voices, 10)
  } finally { mixer.command({ op: 'shutdown' }) }
})
