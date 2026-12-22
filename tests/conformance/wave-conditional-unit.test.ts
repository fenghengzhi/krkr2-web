import assert from 'node:assert/strict'
import test from 'node:test'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings, type PcmAsset, type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { parseSliBytes } from '../../src/formats/audio/sli.ts'
import { conditionalFiles, scriptConditionalSli } from '../helpers/wave-conditional-unit.ts'
import { queuedRouteFiles } from '../helpers/wave-queued-route.ts'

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

test('a device unit ending on a queued jump reports the next audible sample before its label', () => {
  const files = queuedRouteFiles(), asset = decodeWav(files['concert.wav'])!
  asset.loops = parseSliBytes(files['concert.wav.sli'])
  for (const route of ['pcm', 'stream', 'direct'] as const) for (const [rate, frequency, frames] of [
    [8000, 8000, 1000], [44100, 8820, 5000], [48000, 8000, 6000],
  ] as const) {
    const mixer = new AudioMixer(rate)
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: route === 'pcm' ? asset : stream(asset),
        settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'frequency', value: frequency })
      const play = mixer.command(route === 'stream' ? { op: 'playSource', id: 1, streamId: 1, restart: true } : { op: 'play', id: 1 })
      assert.equal(play.sourceReady, route === 'stream' ? true : undefined)
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      const unit = (from: number, label: string, to: number) => {
        const first = render(mixer, 1)
        assert.deepEqual(first.events.flatMap(event => event.type === 'label'
          ? [[event.label, event.snapshot.position]] : []), [[label, from]])
        assert.equal(first.left[0], asset.data[0]![from])
        assert.equal(first.right[0], asset.data[1]![from])
        const body = render(mixer, frames - 2)
        assert.deepEqual(body.events, [])
        assert.equal(mixer.snapshot(1).position, from + 999)
        const last = render(mixer, 1)
        assert.deepEqual(last.events, [])
        const fraction = 1 - frequency / rate
        for (const [i, plane] of [last.left, last.right].entries()) {
          const data = asset.data[i]!
          assert.equal(plane[0], Math.fround(data[from + 999]! * (1 - fraction) + data[to]! * fraction))
        }
        const snapshot = mixer.snapshot(1)
        assert.equal(snapshot.position, to)
        assert.equal(snapshot.flags[0], 1)
        assert.equal(snapshot.epoch, play.snapshot!.epoch)
        const preview = mixer.command({ op: 'waveSamples', id: 1, frames: 1, channels: 2, ahead: 0 })
        assert.deepEqual(preview.waveSamples, Int16Array.from(asset.data, plane => plane[to]! * 32768))
        assert.deepEqual(preview.events, [])
        assert.deepEqual(mixer.snapshot(1), snapshot)
        assert.equal(mixer.command({ op: 'set', id: 1, property: 'paused', value: true }).snapshot?.position, to)
        const hold = render(mixer, 128)
        assert.deepEqual(hold.events, [])
        assert(hold.left.every(n => n === 0) && hold.right.every(n => n === 0))
        assert.equal(mixer.command({ op: 'set', id: 1, property: 'paused', value: false }).snapshot?.position, to)
      }
      unit(0, 'intro', 2048)
      unit(2048, 'chorus', 0)
      unit(0, 'intro', 2048)
      const last = render(mixer, frames)
      assert.deepEqual(last.events.flatMap(event => event.type === 'label' ? [event.label] : []), ['chorus'])
      // Only the next decode can take the alternate route.
      const later = render(mixer, frames + 1)
      assert.deepEqual(later.events.flatMap(event => event.type === 'label' ? [event.label] : []), ['intro', 'alternate'])
      assert.equal(later.left[frames], .25)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('a paused start and an active seek select the first queued segment even when requested at the cut', () => {
  const files = queuedRouteFiles(), asset = decodeWav(files['concert.wav'])!
  asset.loops = parseSliBytes(files['concert.wav.sli'])
  for (const route of ['pcm', 'stream', 'direct'] as const) {
    const mixer = new AudioMixer(8000)
    const seek = (preparation: number) => mixer.command(route === 'stream'
      ? { op: 'seekSource', id: 1, streamId: 1, position: 1000, restart: true, preparation }
      : { op: 'set', id: 1, property: 'position', value: 1000 })
    const first = (position: number, name: string) => {
      const sample = render(mixer, 1)
      assert.equal(sample.left[0], asset.data[0]![position])
      assert.equal(sample.right[0], asset.data[1]![position])
      assert.deepEqual(sample.events.flatMap(event => event.type === 'label'
        ? [[event.label, event.snapshot.position]] : []), [[name, position]])
    }
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: route === 'pcm' ? asset : stream(asset),
        settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      assert.equal(seek(1).snapshot?.position, 1000)
      const play = mixer.command(route === 'stream' ? { op: 'playSource', id: 1, streamId: 1, restart: true } : { op: 'play', id: 1 })
      assert.equal(play.snapshot?.position, 2048)
      assert.deepEqual(play.events, [])
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      assert.equal(seek(2).snapshot?.position, 2048, 'a paused seek leaves the queued device samples alone')
      assert.equal(mixer.snapshot(1).epoch, play.snapshot!.epoch)
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      first(2048, 'chorus')
      assert.equal(seek(3).snapshot?.position, 1000)
      first(1000, 'alternate')
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      const chosen = seek(4)
      assert.deepEqual(chosen.events, [])
      assert.equal(chosen.snapshot?.position, 2048)
      assert.notEqual(chosen.snapshot?.epoch, play.snapshot!.epoch)
      first(2048, 'chorus')
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('non-waiting stream Play commits the available phrase and preserves a distant choice until an explicit seek', () => {
  const asset = decodeWav(queuedRouteFiles()['concert.wav'])!
  asset.loops = parseSliBytes(new TextEncoder().encode(`#2.00
Link {From=1000;To=12288;Condition=eq;CondVar=0;RefValue=0;}
Link {From=13288;To=12288;}
Label {Position=0;Name=':[1]++';}
Label {Position=1000;Name='alternate';}
Label {Position=12288;Name='distant';}
`))
  for (const seek of [false, true]) {
    const mixer = new AudioMixer(8000)
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: stream(asset), settings: defaultSoundSettings() })
      const play = mixer.command({ op: 'play', id: 1 })
      assert.equal(play.snapshot?.status, 'play')
      assert.equal(play.snapshot?.flags[1], 1)
      assert.deepEqual(play.events, [])
      const requests = mixer.takeStreamRequests()
      assert(requests.some(request => request.position === 12288))
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      const preview = mixer.command({ op: 'waveSamples', id: 1, frames: 2, channels: 2, ahead: 999 })
      assert.deepEqual(preview.waveSamples, Int16Array.of(4096, -2048))
      assert.deepEqual(preview.events, [])
      const first = render(mixer, 1000)
      assert.deepEqual(first.left, asset.data[0]!.slice(0, 1000))
      assert.deepEqual(first.right, asset.data[1]!.slice(0, 1000))
      assert.deepEqual(first.events.map(event => event.type === 'label' && event.label), [':[1]++'])
      const before = mixer.snapshot(1), held = render(mixer, 128)
      assert(held.left.every(value => value === 0) && held.right.every(value => value === 0))
      assert.deepEqual(held.events, [])
      assert.deepEqual(mixer.snapshot(1), before)
      if (seek) mixer.command({ op: 'set', id: 1, property: 'position', value: 1000 })
      for (const request of requests)
        mixer.command({ op: 'streamData', request, data: read(asset, request.position, request.frames) })
      const sample = render(mixer, 1), at = seek ? 1000 : 12288
      assert.deepEqual([sample.left[0], sample.right[0]], asset.data.map(plane => plane[at]))
      assert.deepEqual(sample.events.flatMap(event => event.type === 'label' ?
        [[event.label, event.snapshot.position]] : []), [[seek ? 'alternate' : 'distant', at]])
      assert.equal(mixer.snapshot(1).flags[1], 1)
    } finally {
      mixer.command({ op: 'shutdown' })
      assert.equal(mixer.inspectStreams().pending, 0)
    }
  }
})

test('a streaming seek at a conditional cut publishes the chosen position only when its page is ready', () => {
  const files = queuedRouteFiles(), asset = decodeWav(files['concert.wav'])!, mixer = new AudioMixer(8000)
  asset.loops = parseSliBytes(new TextEncoder().encode(`#2.00
Link {From=1000;To=12288;Condition=eq;CondVar=0;RefValue=1;}
Link {From=2000;To=0;}
Link {From=13288;To=12288;}
Label {Position=1000;Name='alternate';}
Label {Position=12288;Name='distant';}
`))
  const seek = { op: 'seekSource', id: 1, streamId: 1, position: 1000, preparation: 3 } as const
  try {
    mixer.command({ op: 'load', id: 1, kind: 'wave', asset: stream(asset), settings: defaultSoundSettings() })
    assert.equal(mixer.command({ op: 'playSource', id: 1, streamId: 1, restart: true }).sourceReady, true)
    assert.equal(render(mixer, 23).left[0], .125)
    mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
    const before = mixer.snapshot(1)
    assert.equal(before.position, 23)
    const pending = mixer.command({ ...seek, restart: true })
    assert.equal(pending.sourceReady, false)
    assert.deepEqual(pending.snapshot, before)
    assert.deepEqual(pending.events, [])
    const wait = render(mixer, 128)
    assert(wait.left.every(n => n === 0) && wait.right.every(n => n === 0))
    assert.deepEqual(wait.events, [])
    assert.deepEqual(mixer.snapshot(1), before)
    const requests = mixer.takeStreamRequests()
    assert(requests.some(request => request.position === 12288))
    for (const request of requests)
      mixer.command({ op: 'streamData', request, data: read(asset, request.position, request.frames) })
    assert.deepEqual(mixer.snapshot(1), before)
    const ready = mixer.command(seek)
    assert.equal(ready.sourceReady, true)
    assert.equal(ready.snapshot?.position, 12288)
    assert.notEqual(ready.snapshot?.epoch, before.epoch)
    assert.deepEqual(ready.events, [])
    const next = render(mixer, 1)
    assert.equal(next.left[0], -.75)
    assert.equal(next.right[0], .375)
    assert.deepEqual(next.events.flatMap(event => event.type === 'label'
      ? [[event.label, event.snapshot.position]] : []), [['distant', 12288]])
  } finally { mixer.command({ op: 'shutdown' }) }
})

test('script-only conditional music retains four startup units across flag edits and restarts on active seek or Stop/Play', () => {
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
      mixer.command({ op: 'stop', id: 1 })
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      mixer.command(streamed ? { op: 'seekSource', id: 1, streamId: 1, position: 0, preparation: 2, restart: true }
        : { op: 'set', id: 1, property: 'position', value: 0 })
      mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      play()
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

test('paused conditional Wave seek retains the audible queue and its labels before decoding the requested phrase', () => {
  // Same ordinary file/SLI and paused Play -> seek 1200 -> resume operation
  // as run 50095760285's stock observation: public cursor zero, first label
  // middle at 400. The following 4000-frame boundary is our already-bounded
  // four-unit queue, not a claim about native decoder-thread L2 occupancy.
  for (const streamed of [false, true]) {
    const files = conditionalFiles(), asset = decodeWav(files['scripted.wav'])!, mixer = new AudioMixer(8000)
    asset.loops = parseSliBytes(files['scripted.wav.sli'])
    const seek = (position: number) => mixer.command(streamed
      ? { op: 'seekSource', id: 1, streamId: 1, position, preparation: 1, restart: true }
      : { op: 'set', id: 1, property: 'position', value: position }),
      play = () => mixer.command(streamed ? { op: 'playSource', id: 1, streamId: 1, restart: true } : { op: 'play', id: 1 }),
      hear = (values: number[], labels: string[]) => {
        const output = render(mixer, values.length)
        assert.deepEqual([...output.left], values); assert.deepEqual([...output.right], values.map(value => -value / 2))
        assert.deepEqual(output.events.flatMap(event => event.type === 'label' ? [event.label] : []), labels)
        return output
      }
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: streamed ? stream(asset) : asset, settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true }); play()
      const primed = mixer.snapshot(1), positioned = seek(1200)
      assert.equal(positioned.events.length, 0); assert.deepEqual(positioned.snapshot, primed)
      if (streamed) assert.equal(positioned.sourceReady, true)
      const silent = render(mixer, 160)
      assert(silent.left.every(value => value === 0)); assert.equal(silent.events.length, 0)
      assert.deepEqual(mixer.snapshot(1), primed)
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      hear(Array(400).fill(.125), [])
      const first = hear([.25], ['middle']).events.find(event => event.type === 'label')
      assert(first?.type === 'label')
      assert.equal(first.snapshot.position, 400); assert.equal(first.epoch, primed.epoch)
      const oldPhrase = [...Array<number>(400).fill(.125), ...Array<number>(400).fill(.25)]
      hear([...Array<number>(399).fill(.25), ...Array.from({ length: 4 }, () => oldPhrase).flat()], Array(4).fill('middle'))
      hear(Array(400).fill(.5), ['next'])
      // Stop really discards the old queue, unlike paused decoder positioning.
      mixer.command({ op: 'stop', id: 1 }); mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      seek(1200); play(); mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      hear(Array(400).fill(.5), ['next'])
    } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspect().voices, 0) }
  }
})

test('paused conditional Wave cross-page seek waits for data before changing future decoding and retains the old queue on read failure', () => {
  for (const failed of [false, true]) {
    const files = conditionalFiles(), asset = decodeWav(files['scripted.wav'])!, mixer = new AudioMixer(8000)
    asset.loops = parseSliBytes(files['scripted.wav.sli'])
    asset.loops.labels.push({ position: 12288, name: 'far' })
    const seek = { op: 'seekSource', id: 1, streamId: 1, position: 12288, preparation: 1 } as const
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset: stream(asset), settings: defaultSoundSettings() })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      mixer.command({ op: 'playSource', id: 1, streamId: 1, restart: true })
      for (const request of mixer.takeStreamRequests())
        mixer.command({ op: 'streamData', request, data: read(asset, request.position, request.frames) })
      const before = mixer.snapshot(1), waiting = mixer.command({ ...seek, restart: true })
      assert.equal(waiting.sourceReady, false); assert.equal(waiting.events.length, 0)
      assert.deepEqual(waiting.snapshot, before)
      const requests = mixer.takeStreamRequests(), target = requests.find(request => request.position === 12288)
      assert(target); assert.equal(requests.length, 1)
      assert(render(mixer, 160).left.every(value => value === 0)); assert.deepEqual(mixer.snapshot(1), before)
      mixer.command(failed ? { op: 'streamData', request: target, error: 'held target read failed' }
        : { op: 'streamData', request: target, data: read(asset, target.position, target.frames) })
      if (failed) assert.throws(() => mixer.command(seek), /held target read failed/)
      else assert.equal(mixer.command(seek).sourceReady, true)
      assert.deepEqual(mixer.snapshot(1), before)
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      const left = new Float32Array(4000), right = new Float32Array(4000), events = mixer.render(left, right),
        oldPhrase = [...Array<number>(400).fill(.125), ...Array<number>(400).fill(.25)],
        expected = Array.from({ length: 5 }, () => oldPhrase).flat()
      assert.deepEqual([...left], expected); assert.deepEqual([...right], expected.map(value => -value / 2))
      assert.deepEqual(events.flatMap(event => event.type === 'label' ? [event.label] : []), Array(5).fill('middle'))
      // The final output frame prefetches the next pages and reports any
      // latched I/O error after the old PCM and its labels have been mixed.
      assert.deepEqual(events.flatMap(event => event.type === 'error' ? [event.message] : []),
        failed ? ['held target read failed'] : [])
      assert.equal(mixer.snapshot(1).status, failed ? 'stop' : 'play')
      if (!failed) {
        const later = render(mixer, 160)
        assert.deepEqual([...later.left], Array(160).fill(.5)); assert.deepEqual([...later.right], Array(160).fill(-.25))
        assert.deepEqual(later.events.flatMap(event => event.type === 'label' ? [event.label] : []), ['far'])
      }
      // A failed stream retains its existing failure policy; preserving the
      // old queue is not a promise that subsequent failed reads can play.
      mixer.command({ op: 'stop', id: 1 }); assert.equal(mixer.snapshot(1).position, 0)
    } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspectStreams().pending, 0) }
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
      // The first unit kept 400..799, as the actual samples above show.
      // At frame 2000 the already chosen 400 -> 1200 link is at the head
      // of the queue. The next label is due only once its sample is heard.
      assert.equal(mixer.snapshot(1).flags[0], 1)
      assert.equal(mixer.snapshot(1).position, 1200)
      const preview = mixer.command({ op: 'waveSamples', id: 1, frames: 1, channels: 2, ahead: 0 })
      assert.deepEqual(preview.waveSamples, Int16Array.of(16384, -8192))
      assert.deepEqual(preview.events, [])
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      const before = mixer.snapshot(1), paused = render(mixer, 160)
      assert(paused.left.every(sample => sample === 0) && paused.right.every(sample => sample === 0))
      assert.deepEqual(paused.events, [])
      assert.deepEqual(mixer.snapshot(1), before)
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      const next = render(mixer, 1)
      assert.deepEqual([next.left[0], next.right[0]], [.5, -.25])
      assert.deepEqual(next.events.flatMap(event => event.type === 'label'
        ? [[event.label, event.snapshot.position]] : []), [['next', 1200]])
      mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      mixer.command({ op: 'stop', id: 1 })
      mixer.command({ op: 'flag', id: 1, index: 0, value: 0 })
      mixer.command({ op: 'set', id: 1, property: 'position', value: 0 })
      mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
      mixer.command({ op: 'play', id: 1 })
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

test('a paused short final unit queues the end label without reporting a premature stop', () => {
  const mixer = new AudioMixer(8000), clip: PcmAsset = {
    kind: 'pcm', channels: 1, bits: 16, sampleRate: 8000, sampleCount: 2400,
    data: [new Float32Array(2400).fill(.25)],
    loops: { links: [{ from: 2000, to: 0, variable: 0, condition: 'eq', reference: 1, smooth: false }],
      labels: [{ position: 2070, name: ':[1]++' }, { position: 2400, name: 'end' }] },
  }
  try {
    mixer.command({ op: 'load', kind: 'wave', id: 1, asset: clip, settings: { ...defaultSoundSettings(), waveL1Units: 2 } })
    mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
    mixer.command({ op: 'play', id: 1 })
    assert.equal(mixer.hasClockWork, true)
    const held = render(mixer, 8000)
    assert.deepEqual(held.events, [])
    assert(held.left.every(value => value === 0))
    assert.equal(mixer.snapshot(1).status, 'play')
    assert.equal(mixer.snapshot(1).position, 0)
    assert.equal(mixer.snapshot(1).flags[1], 1)
    assert.equal(mixer.hasClockWork, false)
    mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
    const heard = render(mixer, 2401)
    assert(heard.left.slice(0, 2400).every(value => value === .25))
    assert.equal(heard.left[2400], 0)
    assert.deepEqual(heard.events.flatMap<string>(event => event.type !== 'label' ? [event.type]
      : event.label === 'end' ? [event.label] : []), ['end', 'ended'])
    assert.equal(mixer.snapshot(1).status, 'stop')
    assert.equal(mixer.hasClockWork, false)
  } finally { mixer.command({ op: 'shutdown' }) }
})
