import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { PortAudioBackend } from '../../src/backends/audio/port-backend.ts'
import { SourceSeeks } from '../../src/backends/audio/source-seeks.ts'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { StreamPcm } from '../../src/engine/media/stream-pcm.ts'
import { defaultSoundSettings, emptyLoops, type AudioCommand, type AudioEvent, type AudioResult, type PcmReadRequest, type StreamingPcmAsset } from '../../src/engine/ports/audio.ts'
import type { AudioRequest } from '../../src/protocol/audio.ts'
import { AudioClock, settleAudioPages, wave } from '../helpers/audio.ts'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}
const turn = () => new Promise<void>((resolve) => setImmediate(resolve))
function observed<T>(signal: AbortSignal, event: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Audio seek observation was cancelled'))
    if (signal.aborted) { abort(); return }
    signal.addEventListener('abort', abort, { once: true })
    event.then((value) => { signal.removeEventListener('abort', abort); resolve(value) },
      (error: unknown) => { signal.removeEventListener('abort', abort); reject(error) })
  })
}
const samples = wave(Array.from({ length: 40000 }, (_, at) => at < 16384 ? .25 : .5), 1000)
function opening(read: (offset: number, length: number) => Promise<Uint8Array>, kind: 'wave' | 'cdda' = 'wave'): Extract<AudioCommand, { op: 'openSource' }> {
  return { op: 'openSource', id: 1, kind, source: { size: samples.length, read }, bufferedBytes: 0,
    loops: emptyLoops(), settings: defaultSoundSettings() }
}
const seek = { op: 'set', id: 1, property: 'position', value: 16391 } as const

test('conditional Wave seek stages four units, isolates old cancellation and releases its hold after ordinary failures', { timeout: 30000 }, async (t) => {
  for (const action of ['complete', 'pause', 'edit', 'pause-edit', 'replace', 'pause-replace', 'stop', 'cancel', 'timeout', 'error'] as const) {
    const target = 16384, held = deferred(), entered = deferred(), mixer = new AudioMixer(8000),
      plane = (position: number, frames: number, right = false) => Float32Array.from({ length: frames }, (_, at) => {
        const frame = position + at, value = frame < target ? .125 : frame < target + 400 ? .25 : frame < target + 800 ? .5 : -.25
        return right ? -value / 2 : value
      }), data = (position: number, frames: number) => [plane(position, frames), plane(position, frames, true)],
      asset: StreamingPcmAsset = { kind: 'stream', streamId: 1, sampleRate: 8000, sampleCount: 32000, channels: 2, bits: 16,
        initial: [{ position: 0, data: data(0, 4096) }], loops: {
          links: [
            { from: 800, to: 0, condition: 'no', variable: -1, reference: 0, smooth: false },
            { from: target + 400, to: 24576, condition: 'eq', variable: 0, reference: 1, smooth: false },
            { from: target + 800, to: target, condition: 'no', variable: -1, reference: 0, smooth: false },
            { from: 24976, to: target, condition: 'no', variable: -1, reference: 0, smooth: false },
          ], labels: [{ position: target + 400, name: 'middle' }, { position: 24576, name: 'next' }],
        } }, jobs: Promise<unknown>[] = [], commands: Array<{ preparation?: number; cancel?: boolean }> = []
    let expire = () => {}, failRead = false
    const coordinator = new SourceSeeks((callback) => { expire = callback; return () => {} }),
      send: Parameters<SourceSeeks['run']>[1] = async (command) => {
        if (command.op === 'seekSource') commands.push({ preparation: command.preparation, cancel: command.cancel })
        const result = mixer.command(command)
        for (const request of mixer.takeStreamRequests()) {
          const job = coordinator.track(request, (async () => {
            if (request.position === target) { entered.resolve(); await held.promise }
            mixer.command({ op: 'streamData', request, ...(failRead && request.position === target
              ? { error: 'Held conditional seek page failed' } : { data: data(request.position, request.frames) }) })
          })())
          jobs.push(job); void job.catch(() => {})
        }
        return result
      }, render = (frames: number) => {
        const left = new Float32Array(frames), right = new Float32Array(frames), events = mixer.render(left, right)
        return { left: [...left], right: [...right], events }
      }, request = { op: 'seekSource' as const, id: 1, streamId: 1, position: target }
    try {
      mixer.command({ op: 'load', id: 1, kind: 'wave', asset, settings: defaultSoundSettings() })
      mixer.command({ op: 'playSource', id: 1, streamId: 1, restart: true })
      for (const request of mixer.takeStreamRequests()) mixer.command({ op: 'streamData', request, data: data(request.position, request.frames) })
      assert.deepEqual(render(160).left, Array(160).fill(.125))
      const before = mixer.snapshot(1), pending = coordinator.run(request, send)
      void pending.catch(() => {})
      await observed(t.signal, entered.promise)
      assert.deepEqual(render(32), { left: Array(32).fill(0), right: Array(32).fill(0), events: [] })
      assert.equal(mixer.snapshot(1).position, before.position); assert.equal(mixer.snapshot(1).epoch, before.epoch)
      const pause = action === 'pause' || action === 'pause-edit' || action === 'pause-replace',
        edit = action === 'edit' || action === 'pause-edit'
      if (pause) mixer.command({ op: 'set', id: 1, property: 'paused', value: true })
      if (edit) {
        mixer.command({ op: 'flag', id: 1, index: 0, value: 9 }); mixer.command({ op: 'resetFlags', id: 1 })
        mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
      }
      if (action === 'pause-replace') {
        // A new seek issued after pausing is distinct from a retry of the
        // first seek. Only the new one preserves the old audible queue.
        const retired = assert.rejects(pending, /superseded/)
        coordinator.cancel({ op: 'set', id: 1, property: 'position', value: target })
        const newer = coordinator.run(request, send)
        await retired
        held.resolve()
        const ready = await newer
        assert.equal(ready.sourceReady, true); assert.equal(ready.snapshot?.position, before.position)
        assert.equal(ready.snapshot?.epoch, before.epoch); assert.equal(ready.snapshot?.paused, true)
        assert.deepEqual(ready.events, [])
        mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
        const old = render(4000 - 160)
        assert.deepEqual(old.left, Array(3840).fill(.125)); assert.deepEqual(old.right, Array(3840).fill(-.0625))
        assert.deepEqual(old.events, [])
        const resumed = render(800)
        assert.deepEqual(resumed.left, [...Array(400).fill(.25), ...Array(400).fill(.5)])
        assert.deepEqual(resumed.right, resumed.left.map(value => -value / 2))
        assert.deepEqual(resumed.events.flatMap(event => event.type === 'label' ? [event.label] : []), ['middle'])
      } else if (action === 'replace') {
        const retired = assert.rejects(pending, /superseded/)
        coordinator.cancel({ op: 'set', id: 1, property: 'position', value: target })
        mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
        const newer = coordinator.run(request, send)
        await retired
        assert.deepEqual(render(32).left, Array(32).fill(0), 'Old cancellation cannot release the newer same-target hold')
        held.resolve(); assert.equal((await newer).sourceReady, true)
        const next = render(800)
        assert.deepEqual(next.left, [...Array(400).fill(.25), ...Array(400).fill(-.25)])
        assert.deepEqual(next.events.flatMap(event => event.type === 'label' ? [event.label] : []), ['next'])
        assert.notEqual(commands[0]!.preparation, commands.find(command => !command.cancel && command.preparation !== commands[0]!.preparation)!.preparation)
      } else if (action === 'stop' || action === 'cancel' || action === 'timeout') {
        const rejected = assert.rejects(pending, /superseded|cancelled|timed out/)
        if (action === 'timeout') expire()
        else if (action === 'cancel') coordinator.cancel()
        else { coordinator.cancel({ op: 'stop', id: 1 }); mixer.command({ op: 'stop', id: 1 }) }
        await rejected
        assert(commands.some(command => command.cancel && command.preparation === commands[0]!.preparation))
        assert.deepEqual(render(32).left, Array(32).fill(action === 'stop' ? 0 : .125), 'A retired preparation cannot leave an otherwise playable old voice frozen')
        held.resolve(); await Promise.all(jobs)
        assert.equal(mixer.snapshot(1).position, action === 'stop' ? 0 : before.position + 32)
      } else if (action === 'error') {
        failRead = true
        const rejected = assert.rejects(pending, /Held conditional seek page failed/)
        held.resolve(); await rejected
        assert.equal(mixer.snapshot(1).position, before.position); assert.equal(mixer.snapshot(1).epoch, before.epoch)
        assert(commands.some(command => command.cancel))
        // Keep the existing stream-wide read-error policy. Cleanup discards
        // the private preparation; it does not pretend failed media can play.
      } else {
        held.resolve(); const ready = await pending
        assert.equal(ready.sourceReady, true); assert.equal(ready.snapshot?.position, target); assert.equal(ready.events.length, 0)
        mixer.command({ op: 'flag', id: 1, index: 0, value: 1 })
        assert.notEqual(ready.snapshot?.epoch, before.epoch)
        if (pause) {
          assert.equal(ready.snapshot?.paused, true); assert.deepEqual(render(32).left, Array(32).fill(0))
          assert.equal(mixer.snapshot(1).position, target)
          mixer.command({ op: 'set', id: 1, property: 'paused', value: false })
        }
        const old = [...Array(400).fill(.25), ...Array(400).fill(.5)], next = [...Array(400).fill(.25), ...Array(400).fill(-.25)],
          expected = edit ? [...old, ...Array.from({ length: 4 }, () => next).flat()] : Array.from({ length: 5 }, () => old).flat(),
          heard = render(4000)
        assert.deepEqual(heard.left, expected); assert.deepEqual(heard.right, expected.map(value => -value / 2))
        assert.deepEqual(heard.events.flatMap(event => event.type === 'label' ? [event.label] : []),
          edit ? ['middle', 'next', 'next', 'next', 'next'] : Array(5).fill('middle'))
      }
      assert(mixer.inspectStreams().pending <= 4); assert(mixer.inspectStreams().bytes <= 16 * 4096 * 2 * 4)
    } finally {
      held.resolve(); await Promise.allSettled(jobs); coordinator.cancel(); mixer.command({ op: 'shutdown' })
      assert.equal(mixer.inspect().voices, 0)
    }
  }
})

test('a real streamed Wave or CD seek preserves active, paused and stopped transport until its required target PCM arrives', { timeout: 30000 }, async (t) => {
  for (const kind of ['wave', 'cdda'] as const) for (const mode of ['playing', 'paused', 'stopped']) {
    const clock = new AudioClock(), entered = deferred(), release = deferred(), output: number[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left) => output.push(...left), 1000)
    let complete = false
    try {
      await audio.command(opening(async (offset, length) => {
        if (offset === 44 + 16384 * 2) { entered.resolve(); await release.promise }
        return samples.slice(offset, offset + length)
      }, kind))
      if (mode !== 'stopped') await audio.command({ op: 'play', id: 1 })
      if (mode === 'paused') await audio.command({ op: 'set', id: 1, property: 'paused', value: true })
      const epoch = audio.mixer.snapshot(1).epoch, pending = audio.command(seek).then((result) => { complete = true; return result })
      void pending.catch(() => {})
      await observed(t.signal, entered.promise); await turn()
      assert.equal(complete, false); assert.equal(audio.mixer.snapshot(1).position, 0)
      assert.equal(audio.mixer.snapshot(1).epoch, epoch)
      clock.advance(20)
      assert.deepEqual(output, mode === 'playing' ? Array(20).fill(.25) : [])
      release.resolve()
      const result = await pending
      assert.equal(result.sourceReady, true); assert.equal(result.snapshot?.position, 16391)
      assert.equal(result.snapshot?.status, mode === 'stopped' ? 'stop' : 'play')
      assert.equal(result.snapshot?.paused, mode === 'paused')
      if (mode === 'paused') await audio.command({ op: 'set', id: 1, property: 'paused', value: false })
      if (mode === 'stopped') await audio.command({ op: 'play', id: 1 })
      output.length = 0; clock.advance(20)
      assert.deepEqual(output, Array(20).fill(.5), 'No settleAudioPages or clock tick is needed before the first actual target PCM')
      assert.equal(audio.mixer.snapshot(1).position, 16411)
      assert(audio.mixer.inspectStreams().pending <= 4); assert(audio.mixer.inspectStreams().bytes <= 16 * 4096 * 4)
    } finally { release.resolve(); await audio.close(); assert.equal(clock.tasks.size, 0) }
  }
})

test('a playing streamed Wave or CD seek prepares its startup PCM before committing, with delayed pages, Stop and read failure', { timeout: 30000 }, async (t) => {
  // Frozen Chromium Ogg failure: target 192007 was acknowledged with only
  // page 188416 available, then output froze at 192510 before page 192512.
  // A real PCM source gives the same transport a deterministic read boundary.
  const rate = 48000, target = 192007,
    bytes = wave(Array.from({ length: rate * 6 }, (_, frame) => frame < target ? .25 : .5), rate)
  for (const kind of ['wave', 'cdda'] as const) for (const action of ['complete', 'stop', 'error'] as const) {
    const clock = new AudioClock(), entered = deferred(), release = deferred(),
      laterEntered = deferred(), later = deferred(), output: number[] = [], events: AudioEvent[] = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left) => output.push(...left), rate)
    let completed = false
    audio.listen((event) => events.push(event))
    try {
      await audio.command({ op: 'openSource', id: 1, kind, bufferedBytes: 0,
        source: { size: bytes.length, async read(offset, length) {
          if (offset === 44 + 192512 * 2) {
            entered.resolve(); await release.promise
            if (action === 'error') throw new Error('Held destination startup page failed')
          }
          if (offset === 44 + 217088 * 2) { laterEntered.resolve(); await later.promise }
          return bytes.slice(offset, offset + length)
        } }, loops: { links: [], labels: [{ position: target, name: 'destination' }] }, settings: defaultSoundSettings() })
      await audio.command({ op: 'play', id: 1 }); await settleAudioPages(audio)
      clock.advance(20)
      assert.deepEqual(output, Array(960).fill(.25))
      const before = audio.mixer.snapshot(1), pending = audio.command({ op: 'set', id: 1, property: 'position', value: target })
        .then((result) => { completed = true; return result })
      void pending.catch(() => {})
      await observed(t.signal, entered.promise); await turn()
      assert.equal(completed, false, 'The first target page alone cannot publish a playing seek')
      assert.equal(audio.mixer.snapshot(1).position, before.position)
      assert.equal(audio.mixer.snapshot(1).epoch, before.epoch)
      assert.equal(events.length, 0)
      output.length = 0; clock.advance(20)
      assert.deepEqual(output, Array(960).fill(.25), 'Pending target reads do not replace the still-active old PCM')
      assert(audio.mixer.inspectStreams().pending <= 4)
      if (action === 'stop') {
        const rejected = assert.rejects(pending, /superseded/)
        await audio.command({ op: 'stop', id: 1 }); await rejected
        release.resolve(); await turn()
        assert.equal(completed, false); assert.equal(audio.mixer.snapshot(1).position, 0)
        assert.equal(audio.mixer.snapshot(1).status, 'stop'); assert.equal(events.length, 0)
      } else if (action === 'error') {
        const oldPosition = audio.mixer.snapshot(1).position,
          rejected = assert.rejects(pending, /Held destination startup page failed/)
        release.resolve(); await rejected
        assert.equal(completed, false); assert.equal(audio.mixer.snapshot(1).position, oldPosition)
        assert.equal(audio.mixer.snapshot(1).epoch, before.epoch); assert.equal(events.length, 0)
      } else {
        release.resolve(); const selected = await pending
        assert.equal(selected.sourceReady, true); assert.equal(selected.snapshot?.position, target)
        assert.equal(selected.snapshot?.status, 'play'); assert.equal(events.length, 0)
        // The one-second rolling horizon may remain held beyond the
        // prepared half-second, for both Wave and virtual CD playback.
        // Neither path may settle more pages, tick silence or drop a prefix.
        await observed(t.signal, laterEntered.promise)
        output.length = 0; clock.advance(300)
        assert.deepEqual(output, Array(14400).fill(.5))
        assert.equal(audio.mixer.snapshot(1).position, target + 14400)
        assert.deepEqual(events.flatMap((event) => event.type === 'label' ? [event.label] : []), ['destination'])
        assert(!events.some((event) => event.type === 'error'))
      }
      assert(audio.mixer.inspectStreams().pending <= 4)
      assert(audio.mixer.inspectStreams().bytes <= 16 * 4096 * 4)
    } finally { release.resolve(); later.resolve(); await audio.close(); assert.equal(clock.tasks.size, 0) }
  }
})

test('old Wave or CD background prefetch cannot evict a destination startup window between real render quanta', () => {
  const stale = new StreamPcm(1, { kind: 'stream', streamId: 1, sampleRate: 48000, sampleCount: 576000,
    channels: 1, bits: 16, loops: emptyLoops(), initial: [] })
  assert.equal(stale.readyForPlaybackSeek(192007, 24000, 5), false)
  assert.equal(stale.preparingPlaybackSeek(24), true)
  assert.equal(stale.preparingPlaybackSeek(25), false, 'An abandoned host operation cannot shrink old playback forever')
  assert.equal(stale.readyForPlaybackSeek(230007, 24000, 30), false)
  assert.equal(stale.readyForPlaybackSeek(230007, 24000, 31), false)
  assert.equal(stale.preparingPlaybackSeek(50.5), true, 'An older deadline cannot clear a newer seek attempt')
  assert.equal(stale.preparingPlaybackSeek(51), false)
  assert(stale.inspect().pending <= 4)
  for (const kind of ['wave', 'cdda'] as const) for (const rate of [48000, 384000]) {
    const target = 192007, mixer = new AudioMixer(48000),
      asset: StreamingPcmAsset = { kind: 'stream', streamId: 1, sampleRate: rate, sampleCount: 576000,
        channels: 1, bits: 16, loops: emptyLoops(),
        initial: Array.from({ length: rate === 48000 ? 12 : 11 }, (_, page) => ({ position: page * 4096, data: [new Float32Array(4096).fill(.25)] })) }
    try {
      mixer.command({ op: 'load', id: 1, kind, asset, settings: defaultSoundSettings() })
      mixer.command({ op: 'play', id: 1 })
      const destinations: number[] = [], lateOld: PcmReadRequest[] = [],
        supply = (request: PcmReadRequest) => mixer.command({ op: 'streamData', request,
          data: [Float32Array.from({ length: request.frames }, (_, at) => request.position + at < target ? .25 : .5)] })
      if (rate === 384000) {
        const old = mixer.takeStreamRequests()
        assert.deepEqual(old.map((request) => request.position), [45056, 49152, 53248, 57344])
        supply(old[0]!); supply(old[1]!)
        lateOld.push(...old.slice(2))
      }
      let complete = false
      for (let round = 0; round < 8; round++) {
        const result = mixer.command({ op: 'seekSource', id: 1, streamId: 1, position: target })
        if (result.sourceReady) { complete = true; assert.equal(result.snapshot?.position, target); break }
        const before = mixer.snapshot(1), left = new Float32Array(128), right = new Float32Array(128)
        assert.deepEqual(mixer.render(left, right), [])
        assert.deepEqual([...left], Array(128).fill(.25)); assert.deepEqual(right, left)
        assert.equal(mixer.snapshot(1).position, before.position + 128 * rate / 48000)
        const requests = mixer.takeStreamRequests()
        assert(requests.length > 0 && requests.length <= 4)
        for (const request of requests) {
          if (request.position < 188416) lateOld.push(request)
          else { destinations.push(request.position); supply(request) }
        }
        assert(mixer.inspectStreams().bytes <= 16 * 4096 * 4)
      }
      assert.equal(complete, true, 'The old horizon must not repeatedly displace the destination startup window')
      assert.deepEqual(destinations, rate === 48000
        ? [188416, 192512, 196608, 200704, 204800, 208896, 212992]
        : [188416, 192512, 196608, 200704, 204800, 208896, 212992, 217088, 221184, 225280])
      if (rate === 384000) assert(lateOld.length > 0, 'The high-rate case must retain an old rolling read through commit')
      for (const request of lateOld) supply(request)
      const count = rate === 48000 ? 4800 : 512, left = new Float32Array(count), right = new Float32Array(count)
      assert.deepEqual(mixer.render(left, right), [])
      assert.deepEqual([...left], Array(count).fill(.5)); assert.deepEqual(right, left)
      assert.equal(mixer.snapshot(1).position, target + count * rate / 48000)
      assert(mixer.inspectStreams().pending <= 4)
      assert(mixer.inspectStreams().bytes <= 16 * 4096 * 4)
      // Once committed, normal rolling priority must be restored. Traverse
      // twice the cache capacity, checking every output and rejecting rereads
      // of unused upcoming pages displaced by already-consumed old pages.
      const readPages = new Set(destinations)
      for (let round = 0; round < 32; round++) {
        for (const request of mixer.takeStreamRequests()) {
          assert.equal(readPages.has(request.position), false, 'Sequential playback requested a prepared page again')
          readPages.add(request.position); supply(request)
        }
        const frames = 4096 * 48000 / rate, left = new Float32Array(frames), right = new Float32Array(frames)
        assert.deepEqual(mixer.render(left, right), [])
        assert.deepEqual([...left], Array(frames).fill(.5)); assert.deepEqual(right, left)
        assert(mixer.inspectStreams().bytes <= 16 * 4096 * 4)
        assert(mixer.inspectStreams().pending <= 4)
      }
      assert(readPages.size > 32)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('a distant live seek keeps the old audio resident without sending the serial decoder back between destination pages', () => {
  // Firefox batch 224. Between the two groups of MP3 target requests
  // the old voice moved from 77263 to 96314. Despite already having read
  // 102400 it requested that page again before resuming at 1789952.
  const rate = 44100, page = 4096, target = 1764000, origin = 77263, first = 1761280,
    old = (at: number) => .25 + (at % 113) / 1024,
    next = (at: number) => .5 + (at % 101) / 1024,
    planes = (at: number) => [Float32Array.from({ length: page }, (_, i) => at < first ? old(at + i) : next(at + i))]
  for (const kind of ['wave', 'cdda'] as const) for (const looping of [false, true]) {
    const mixer = new AudioMixer(rate),
      render = (frames: number, start: number, sample: (at: number) => number) => {
        for (let i = 0; i < frames; i += 128) {
          const count = Math.min(128, frames - i), left = new Float32Array(count), right = new Float32Array(count)
          assert.deepEqual(mixer.render(left, right), [])
          assert.deepEqual(left, Float32Array.from({ length: count }, (_, j) => sample(start + i + j)))
          assert.deepEqual(right, left)
        }
        assert.equal(mixer.snapshot(1).position, start + frames)
      },
      seek = (preparation: number) => mixer.command({ op: 'seekSource', id: 1, streamId: 1, position: target, preparation }),
      supply = (requests: PcmReadRequest[]) => {
        for (const request of requests) mixer.command({ op: 'streamData', request, data: planes(request.position) })
        assert(mixer.inspectStreams().bytes <= 16 * page * 4)
      }
    try {
      mixer.command({ op: 'load', id: 1, kind, settings: { ...defaultSoundSettings(), looping },
        asset: { kind: 'stream', streamId: 1, sampleRate: rate, sampleCount: 2646137,
          channels: 1, bits: 16, loops: emptyLoops(),
          initial: Array.from({ length: 16 }, (_, i) => ({ position: (i + 13) * page, data: planes((i + 13) * page) })) } })
      mixer.command({ op: 'set', id: 1, property: 'position', value: origin })
      mixer.command({ op: 'play', id: 1 })
      assert.deepEqual(mixer.takeStreamRequests(), [])
      const epoch = mixer.snapshot(1).epoch
      assert.equal(seek(11).sourceReady, false)
      const initial = mixer.takeStreamRequests()
      assert.deepEqual(initial.map(r => r.position), [1761280, 1765376, 1769472, 1773568])
      render(96314 - origin, origin, old)
      supply(initial)
      assert.equal(seek(11).sourceReady, false)
      const rest = mixer.takeStreamRequests()
      assert.deepEqual(rest.map(r => r.position), [1777664, 1781760, 1785856])
      supply(rest)
      mixer.command({ op: 'seekSource', id: 1, streamId: 1, position: target, preparation: 10, cancel: true })
      render(8192, 96314, old)
      assert.equal(mixer.snapshot(1).epoch, epoch)
      assert.deepEqual(mixer.takeStreamRequests(), [], 'a retained page must not restart the MP3 reservoir')
      assert.equal(seek(11).sourceReady, true)
      const following = mixer.takeStreamRequests()
      assert.deepEqual(following.map(r => r.position), [1789952, 1794048, 1798144, 1802240])
      supply(following)
      render(40000, target, next)
      assert(mixer.inspectStreams().pending <= 4)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('a backwards seek preserves the live loop across a short final page and out-of-order replies', () => {
  const page = 4096, sampleCount = 40 * page - 37, cursor = 38 * page + 100,
    target = 20 * page + 22, frames = 6 * page,
    block = (index: number) => ({ position: index * page,
      data: [new Float32Array(Math.min(page, sampleCount - index * page)).fill(index + 1)] }),
    stream = new StreamPcm(1, { kind: 'stream', streamId: 8, sampleRate: 48000, sampleCount,
      channels: 1, bits: 16, loops: emptyLoops(),
      initial: [38, 39, ...Array.from({ length: 14 }, (_, i) => i)].map(block) })
  for (const indices of [[20, 21, 22, 23], [24, 25, 26]]) {
    assert.equal(stream.readyForPlaybackSeek(target, frames, 0, cursor, true, 1), false)
    const requests = stream.takeRequests()
    assert.deepEqual(requests.map(request => request.position / page), indices)
    for (const request of requests.reverse()) stream.accept(request, block(request.position / page).data)
    assert.equal(stream.inspect().pages, 16)
  }
  assert.equal(stream.sample(0, cursor), 39)
  assert.equal(stream.sample(0, sampleCount - 1), 40)
  for (let i = 0; i < 7; i++) assert.equal(stream.sample(0, i * page), i + 1)
  assert.equal(stream.readyForPlaybackSeek(target, frames, 1, 0, true, 1), true)
  assert.equal(stream.preparingPlaybackSeek(1), false)
  assert.deepEqual(stream.takeRequests(), [])
})

test('a cancelled ordinary seek releases its old-page protection without touching a replacement', () => {
  const stream = new StreamPcm(1, { kind: 'stream', streamId: 8, sampleRate: 44100,
    sampleCount: 2000000, channels: 1, bits: 16, loops: emptyLoops(), initial: [] })
  assert.equal(stream.readyForPlaybackSeek(1764000, 22050, 0, 77263, true, 1), false)
  assert.equal(stream.readyForPlaybackSeek(1764000, 22050, 1, 81000, true, 2), false)
  stream.cancelPlaybackSeek(1)
  assert.equal(stream.preparingPlaybackSeek(2), true)
  stream.cancelPlaybackSeek(2)
  assert.equal(stream.preparingPlaybackSeek(2), false)
  assert.equal(stream.inspect().pending, 4)
})

test('CD playback keeps exact stereo PCM through a delayed post-seek page and a bounded whole-track loop', () => {
  // Batch 200's three MP3 recordings stopped at 1789950 for 674 frames:
  // page 1789952 was requested ~182 ms before use; the next replies were
  // observed ~197 ms later (the archive timestamps message receipt).
  // Model a single 200 ms read at that same page, not a faster decoder or a
  // relaxed spectrum. Other replies remain immediate, like the recording.
  const rate = 44100, target = 40 * rate, count = target + 2 * rate + 137,
    value = (channel: number, frame: number) => channel === 0 ? .125 + (frame % 257) / 4096 : -.25 + (frame % 127) / 4096,
    planes = (position: number, frames: number) => [0, 1].map((channel) =>
      Float32Array.from({ length: frames }, (_, at) => value(channel, position + at)))
  for (const looping of [false, true]) {
    const mixer = new AudioMixer(rate), events: AudioEvent[] = [],
      asset: StreamingPcmAsset = { kind: 'stream', streamId: 1, sampleRate: rate, sampleCount: count,
        channels: 2, bits: 32, loops: emptyLoops(),
        initial: [0, 4096].map((position) => ({ position, data: planes(position, 4096) })) },
      supply = (request: PcmReadRequest) => {
        assert(request.position + request.frames <= count)
        mixer.command({ op: 'streamData', request, data: planes(request.position, request.frames) })
      }
    let held: { request: PcmReadRequest; due: number } | undefined, delayed = false, elapsed = 0
    try {
      mixer.command({ op: 'load', id: 1, kind: 'cdda', asset, settings: { ...defaultSoundSettings(), looping } })
      mixer.command({ op: 'play', id: 1 })
      for (const request of mixer.takeStreamRequests()) supply(request)
      let ready = false
      for (let attempt = 0; attempt < 8; attempt++) {
        const result = mixer.command({ op: 'seekSource', id: 1, streamId: 1, position: target })
        assert.equal(result.events.length, 0)
        if (result.sourceReady) { ready = true; break }
        for (const request of mixer.takeStreamRequests()) supply(request)
      }
      assert.equal(ready, true); assert.equal(mixer.snapshot(1).position, target)
      const epoch = mixer.snapshot(1).epoch, outputFrames = count - target + 1024
      while (elapsed < outputFrames) {
        if (held && elapsed >= held.due) { supply(held.request); held = undefined }
        for (const request of mixer.takeStreamRequests()) {
          if (!delayed && request.position === 1789952) {
            delayed = true; held = { request, due: elapsed + Math.ceil(rate * .2) }
          } else supply(request)
        }
        const frames = Math.min(128, outputFrames - elapsed), left = new Float32Array(frames), right = new Float32Array(frames)
        events.push(...mixer.render(left, right))
        for (let at = 0; at < frames; at++) {
          const source = target + elapsed + at, position = looping ? source % count : source
          assert.equal(left[at], position < count ? value(0, position) : 0, `left at output ${elapsed + at}`)
          assert.equal(right[at], position < count ? value(1, position) : 0, `right at output ${elapsed + at}`)
        }
        elapsed += frames
        assert.equal(mixer.snapshot(1).position, looping ? (target + elapsed) % count : Math.min(count, target + elapsed))
        assert.equal(mixer.snapshot(1).epoch, epoch)
        assert(mixer.inspectStreams().bytes <= 16 * 4096 * 2 * 4)
        assert(mixer.inspectStreams().pending <= 4)
      }
      assert.equal(delayed, true); assert.equal(held, undefined)
      assert.equal(mixer.snapshot(1).status, looping ? 'play' : 'stop')
      assert.deepEqual(events.map((event) => event.type), looping ? [] : ['ended'])
      mixer.command({ op: 'stop', id: 1 })
      assert.equal(mixer.snapshot(1).position, 0)
    } finally { mixer.command({ op: 'shutdown' }); assert.equal(mixer.inspectStreams().voices, 0) }
  }
  // At high sample rates the forward window and loop head must fit together;
  // endlessly refetching one end would evict the other before actual playback.
  for (const kind of ['wave', 'cdda'] as const) {
    const highRate = 384000, sampleCount = 80 * 4096 + 137, mixer = new AudioMixer(highRate),
      start = sampleCount - 14 * 4096 + 1, requested = new Set<number>(),
      asset: StreamingPcmAsset = { kind: 'stream', streamId: 1, sampleRate: highRate, sampleCount,
        channels: 1, bits: 32, loops: emptyLoops(), initial: [] }
    try {
      mixer.command({ op: 'load', id: 1, kind, asset, settings: { ...defaultSoundSettings(), looping: true } })
      mixer.command({ op: 'set', id: 1, property: 'position', value: start })
      for (let round = 0; round < 8; round++) {
        const reads = mixer.takeStreamRequests()
        if (!reads.length) break
        for (const request of reads) {
          assert.equal(requested.has(request.position), false, 'Loop preparation must not evict and request its own pages again')
          requested.add(request.position)
          mixer.command({ op: 'streamData', request, data: [new Float32Array(request.frames).fill(.25)] })
        }
        mixer.command({ op: 'set', id: 1, property: 'position', value: start })
      }
      assert(requested.size <= 16)
      mixer.command({ op: 'play', id: 1 })
      // The initial window may stop before the last partial page. Normal
      // sequential quantum prefetch fills it before the actual endpoint.
      for (let elapsed = 0; elapsed < 15 * 4096; elapsed += 128) {
        for (const request of mixer.takeStreamRequests())
          mixer.command({ op: 'streamData', request, data: [new Float32Array(request.frames).fill(.25)] })
        const left = new Float32Array(128), right = new Float32Array(128)
        assert.deepEqual(mixer.render(left, right), [])
        assert.deepEqual(left, new Float32Array(128).fill(.25)); assert.deepEqual(left, right)
        assert(mixer.inspectStreams().bytes <= 16 * 4096 * 4); assert(mixer.inspectStreams().pending <= 4)
      }
      assert.equal(mixer.snapshot(1).position, (start + 15 * 4096) % sampleCount)
    } finally { mixer.command({ op: 'shutdown' }) }
  }
})

test('converted and spatial Wave seek warms the next physical page before its first linked playback block', { timeout: 30000 }, async (t) => {
  const rows = [[.125, .375], [.25, .5], [-.125, -.375], [-.25, -.5]],
    bytes = wave(Array.from({ length: 8208 * 2 }, (_, at) => rows[Math.floor(at / 2) % 4]![at % 2]!), 1000, 2)
  for (const spatial of [false, true]) {
    const clock = new AudioClock(), entered = deferred(), release = deferred(), events: AudioEvent[] = [],
      output: number[][] = [[], []], reads: Array<[number, number]> = [],
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
        output[0]!.push(...left); output[1]!.push(...right)
      }, 1000)
    audio.listen((event) => events.push(event))
    try {
      await audio.command({ op: 'openSource', id: 1, kind: 'wave', bufferedBytes: 0,
        source: { size: bytes.length, async read(offset, length) {
          reads.push([offset, length])
          if (offset === 44 + 8192 * 4) { entered.resolve(); await release.promise }
          return bytes.slice(offset, offset + length)
        } }, settings: { ...defaultSoundSettings(), waveConversion: 'i16m', waveUse3d: spatial, wavePosition: [0, 0, 0] },
        loops: { links: [{ from: 8200, to: 8184, smooth: false, condition: 'no', variable: 0, reference: 0 }],
          labels: [{ position: 8192, name: 'phrase' }] } })
      const result = await audio.command({ op: 'set', id: 1, property: 'position', value: 8188 })
      assert.equal(result.snapshot?.position, 8188)
      // The target sample is cached; its converted Decode also crosses 8192.
      // Observe that real read before any render rather than priming with silence.
      await observed(t.signal, entered.promise)
      assert.equal(clock.now, 0); assert.deepEqual(output, [[], []]); assert.equal(events.length, 0)
      assert.equal(audio.mixer.snapshot(1).position, 8188)
      assert(audio.mixer.inspectStreams().pending <= 4)
      const playing = audio.command({ op: 'play', id: 1 }); void playing.catch(() => {})
      release.resolve(); await playing; await settleAudioPages(audio)
      assert.equal(audio.mixer.snapshot(1).position, 8188); assert.equal(events.length, 0)
      clock.advance(40)
      const expected = Array.from({ length: 40 }, (_, at) => {
        const row = rows[at % 4]!
        return Math.fround((row[0]! + row[1]!) / 2 * (spatial ? Math.SQRT1_2 : 1))
      })
      assert.deepEqual(output, [expected, expected])
      assert.equal(audio.mixer.snapshot(1).position, 8196)
      assert.deepEqual(events.flatMap((event) => event.type === 'label' ? [event.label] : []), ['phrase', 'phrase', 'phrase'])
      assert(!events.some((event) => event.type === 'error'))
      assert(reads.every(([offset, length]) => length <= 65536 && offset + length <= bytes.length))
      assert(audio.mixer.inspectStreams().bytes <= 16 * 4096 * 2 * 4)
    } finally { release.resolve(); await audio.close(); assert.equal(clock.tasks.size, 0) }
  }
})

test('a port seek waits for the actual target streamData ACK without requiring render ticks or later background pages', { timeout: 30000 }, async (t) => {
  const channel = new MessageChannel(), mixer = new AudioMixer(1000), installed = deferred<{ serial: number; result: AudioResult }>(),
    background = deferred(), backgroundEntered = deferred(), requests: PcmReadRequest[] = []
  let complete = false
  channel.port2.onmessage = ({ data }: MessageEvent<AudioRequest>) => {
    const { command, serial } = data
    if (command.op === 'open' || command.op === 'focusMode') { channel.port2.postMessage({ type: 'reply', serial, error: 'Unexpected fallback' }); return }
    try {
      const result = mixer.command(command), flush = () => {
        for (const request of mixer.takeStreamRequests()) { requests.push(request); channel.port2.postMessage({ type: 'streamRead', request }) }
      }
      if (command.op === 'seekSource' && result.sourceReady === false) flush()
      if (command.op === 'streamData' && command.request.position === 16384) { installed.resolve({ serial, result }); return }
      channel.port2.postMessage({ type: 'reply', serial, result }); flush()
    } catch (error) { channel.port2.postMessage({ type: 'reply', serial, error: String(error) }) }
  }
  const audio = new PortAudioBackend(channel.port1)
  try {
    await audio.command(opening(async (offset, length) => {
      if (offset === 44 + 20480 * 2) { backgroundEntered.resolve(); await background.promise }
      return samples.slice(offset, offset + length)
    }))
    await audio.command({ op: 'pauseAll', paused: true })
    const pending = audio.command(seek).then((result) => { complete = true; return result })
    void pending.catch(() => {})
    const held = await observed(t.signal, installed.promise)
    await turn(); assert.equal(complete, false); assert.equal(mixer.snapshot(1).position, 0)
    channel.port2.postMessage({ type: 'reply', serial: held.serial, result: held.result })
    assert.equal((await pending).snapshot?.position, 16391)
    await observed(t.signal, backgroundEntered.promise)
    assert.equal(complete, true, 'An unrelated prefetch remains held after public seek completion')
    assert.equal(mixer.frames, 0); assert(requests.some((request) => request.position === 16384))
    await audio.command({ op: 'pauseAll', paused: false }); await audio.command({ op: 'play', id: 1 })
    const left = new Float32Array(20), right = new Float32Array(20)
    mixer.render(left, right); assert.deepEqual([...left], Array(20).fill(.5)); assert.deepEqual(left, right)
  } finally { background.resolve(); try { await audio.close() } finally { channel.port2.close() } }
})

test('later seeks, Stop and close cancel a held source seek without letting its late page move the new transport', { timeout: 30000 }, async (t) => {
  for (const kind of ['wave', 'cdda'] as const) for (const action of ['seek', 'stop', 'close', 'reopen'] as const) {
    const clock = new AudioClock(), entered = deferred(), release = deferred(),
      audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, undefined, 1000)
    try {
      await audio.command(opening(async (offset, length) => {
        if (offset === 44 + 16384 * 2) { entered.resolve(); await release.promise }
        return samples.slice(offset, offset + length)
      }, kind))
      await audio.command({ op: 'play', id: 1 })
      const pending = audio.command(seek), rejected = assert.rejects(pending, /superseded/)
      void rejected.catch(() => {})
      await observed(t.signal, entered.promise)
      const later = audio.command(action === 'seek' ? { op: 'set', id: 1, property: 'position', value: 20 }
        : action === 'reopen' ? opening(async (offset, length) => samples.slice(offset, offset + length), kind) : { op: action, id: 1 })
      void later.catch(() => {})
      await rejected // Must not need the held decoder to finish first.
      release.resolve(); await later; await turn()
      if (action === 'close') assert.equal(audio.inspect().voices, 0)
      else {
        assert.equal(audio.mixer.snapshot(1).position, action === 'seek' ? 20 : 0)
        assert.equal(audio.mixer.snapshot(1).status, action === 'seek' ? 'play' : 'stop')
      }
    } finally { release.resolve(); await audio.close() }
  }
})

test('destination read failures and a bounded seek timeout reject without a fabricated ready result', { timeout: 30000 }, async () => {
  const clock = new AudioClock(), audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, undefined, 1000)
  try {
    await audio.command(opening(async (offset, length) => {
      if (offset === 44 + 16384 * 2) throw new Error('Recording page unavailable')
      return samples.slice(offset, offset + length)
    }))
    await assert.rejects(audio.command(seek), /Recording page unavailable/)
    assert.equal(audio.mixer.snapshot(1).position, 0)
  } finally { await audio.close() }
  let expire!: () => void, cleared = 0, attempts = 0
  const coordinator = new SourceSeeks((callback) => { expire = callback; return () => { cleared++ } }), gate = deferred(),
    request = { id: 1, streamId: 1, serial: 1, position: 16384, frames: 4096 }
  const tracked = coordinator.track(request, gate.promise), pending = coordinator.run({ op: 'seekSource', id: 1, streamId: 1, position: 16391 },
    async (command) => {
      if (command.op === 'seekSource' && command.cancel) return { sourceReady: true, events: [] }
      attempts++; return { sourceReady: false, events: [] }
    })
  const rejected = assert.rejects(pending, /target page timed out/)
  expire(); await rejected; gate.resolve(); await tracked
  assert.equal(cleared, 1); assert.equal(attempts, 1)
  const sequence = new SourceSeeks(() => () => {}), delivery = deferred(),
    read = sequence.track(request, delivery.promise)
  let calls = 0
  const joined = sequence.run({ op: 'seekSource', id: 1, streamId: 1, position: 16391 }, async (): Promise<AudioResult> => {
    calls++
    return { sourceReady: calls > 1, events: [{ type: 'error', message: `preserved-result-${calls}` }] }
  })
  await turn(); delivery.resolve(); await read
  assert.deepEqual((await joined).events, [
    { type: 'error', message: 'preserved-result-1' }, { type: 'error', message: 'preserved-result-2' },
  ])
  // Real cache reads can finish before each command reply, including several
  // different pages needed by one conditional startup. Count completed reads
  // for this source instead of treating every empty queue as no progress.
  for (const mode of ['seek', 'play'] as const) {
    const fast = new SourceSeeks(() => () => {}), restarts: (boolean | undefined)[] = []
    let rounds = 0
    const result = await fast.run(mode === 'seek'
      ? { op: 'seekSource', id: 1, streamId: 1, position: 16391 }
      : { op: 'playSource', id: 1, streamId: 1 }, async (command) => {
      rounds++
      restarts.push(command.restart)
      if (rounds <= 3) await fast.track({ ...request, serial: rounds, position: rounds * 4096 }, Promise.resolve())
      return { sourceReady: rounds > 3, events: [] }
    })
    assert.equal(result.sourceReady, true); assert.equal(rounds, 4)
    assert.deepEqual(restarts, [true, undefined, undefined, undefined])
  }
  for (const other of [{ id: 2, streamId: 1 }, { id: 1, streamId: 2 }]) {
    const unrelated = new SourceSeeks(() => () => {})
    let rounds = 0
    await assert.rejects(unrelated.run({ op: 'playSource', id: 1, streamId: 1 }, async () => {
      rounds++
      await unrelated.track({ ...request, ...other, serial: rounds }, Promise.resolve())
      return { sourceReady: false, events: [] }
    }), /no pending page request/)
    assert.equal(rounds, 2, 'A different voice or retired stream cannot keep a stalled startup alive')
  }
})
