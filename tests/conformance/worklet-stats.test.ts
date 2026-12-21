import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultSoundSettings, type AudioEvent, type MixerCommand } from '../../src/engine/ports/audio.ts'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { PortAudioBackend } from '../../src/backends/audio/port-backend.ts'
import type { AudioPacket, MixerRequest } from '../../src/protocol/audio.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { wave } from '../helpers/audio.ts'

test('the real Worklet reports silent output during pause while preserving the mixer playback clock', async t => {
  const messages: AudioPacket[] = []
  interface Processor {
    port: { onmessage: (event: { data: MixerRequest }) => void }
    process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean
  }
  let Registered: new () => Processor
  let outputFrame = 48000
  const names = ['sampleRate', 'currentFrame', 'AudioWorkletProcessor', 'registerProcessor']
  const previous = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
  Object.defineProperties(globalThis, {
    sampleRate: { configurable: true, value: 1000 },
    currentFrame: { configurable: true, get: () => outputFrame },
    AudioWorkletProcessor: {
      configurable: true,
      value: class {
        port = { postMessage: (message: AudioPacket) => messages.push(message) }
      },
    },
    registerProcessor: {
      configurable: true,
      value: (name: string, processor: typeof Registered) => {
        assert.equal(name, 'krkr2-mixer')
        Registered = processor
      },
    },
  })
  try {
    await import('../../src/backends/audio/web/mixer.worklet.ts')
    const processor = new Registered!()
    let serial = 0
    const command = (command: MixerCommand) =>
      processor.port.onmessage({ data: { serial: ++serial, command } })
    const left = new Float32Array(128),
      right = new Float32Array(128)
    const render = () => {
      assert.equal(processor.process([], [[left, right]]), true)
      outputFrame += left.length
    }
    const stats = () => messages.filter((message) => message.type === 'stats')
    command({
      op: 'load',
      id: 1,
      asset: decodeWav(wave(Array(2000).fill(0.5)))!,
      settings: defaultSoundSettings(),
    })
    command({ op: 'play', id: 1 })
    const initial = messages.at(-1)!
    assert(initial.type === 'reply')
    assert.equal(initial.renderCursor, undefined, 'No completed output block yet')
    render()
    render()
    assert.equal(stats().at(-1)?.peak, 0.5)
    assert.equal(stats().at(-1)?.frames, 256)
    command({ op: 'pauseAll', paused: true })
    for (let i = 0; i < 4; i++) {
      left.fill(1)
      right.fill(1)
      render()
      assert(left.every((value) => value === 0) && right.every((value) => value === 0))
    }
    assert.equal(stats().length, 3)
    assert.equal(stats().at(-1)?.peak, 0)
    assert.equal(stats().at(-1)?.frames, 256)
    command({ op: 'inspect', id: 1 })
    const inspect = messages.at(-1)!
    assert(inspect.type === 'reply')
    assert.equal(inspect.result?.snapshot?.position, 256)
    assert.deepEqual(inspect.renderCursor, { outputFrame: 48000 + 6 * 128, sourcePosition: 256 })
    command({ op: 'pauseAll', paused: false })
    render()
    render()
    assert.equal(stats().at(-1)?.frames, 512)
    assert.equal(stats().at(-1)?.peak, 0.5)
    command({ op: 'set', id: 1, property: 'position', value: 73.375 })
    command({ op: 'inspect', id: 1 })
    const fractional = messages.at(-1)!
    assert(fractional.type === 'reply')
    assert.equal(fractional.result?.snapshot?.position, 73)
    assert.deepEqual(fractional.renderCursor, { outputFrame: 48000 + 8 * 128, sourcePosition: 73.375 })
    command({ op: 'stop', id: 1 })
    command({ op: 'play', id: 1 })
    const play = messages.at(-1)!
    assert(play.type === 'reply')
    assert.deepEqual(play.renderCursor, { outputFrame: 48000 + 8 * 128, sourcePosition: 0 })
    // Separate play and fade by an entire render block. Only the subsequent
    // 120 output samples belong to the requested fade.
    render()
    command({ op: 'fade', id: 1, target: 0, time: 120, delay: 0 })
    const fade = messages.at(-1)!
    assert(fade.type === 'reply')
    assert.deepEqual(fade.renderCursor, { outputFrame: 48000 + 9 * 128, sourcePosition: 128 })
    render()
    assert(left[118]! > 0 && left.slice(119).every(value => value === 0))
    assert.equal(messages.filter(message => message.type === 'event' && message.event.type === 'fade').length, 1)

    await t.test('each quantum delivers independent ordered labels before fade, natural stop and inspect', async () => {
      const unit = new Registered!(), reference = new AudioMixer(1000)
      const asset = decodeWav(wave(Array(170).fill(.5)))!
      asset.loops.labels = [
        ...Array.from({ length: 257 }, (_, index) => ({
          position: 1, name: index % 2 ? ':[0]++' : 'at-' + index,
        })),
        ...[76, 116, 119, 122, 123, 127, 134, 151, 170].map(position => ({ position, name: 'frame-' + position })),
      ]
      const start = (command: MixerCommand) => {
        reference.command(structuredClone(command))
        unit.port.onmessage({ data: { serial: ++serial, command: structuredClone(command) } })
        assert.equal(messages.at(-1)?.type, 'reply')
      }
      start({ op: 'load', id: 7, asset, settings: defaultSoundSettings() })
      start({ op: 'play', id: 7 })
      start({ op: 'fade', id: 7, target: 50000, time: 120, delay: 0 })
      const channel = new MessageChannel(), audio = new PortAudioBackend(channel.port1)
      const received: AudioEvent[] = [], expected: AudioEvent[] = [], firstOnly: AudioEvent[] = []
      const unsubscribe = audio.listen(event => { firstOnly.push(event); unsubscribe() })
      audio.listen(event => received.push(event))
      channel.port2.onmessage = ({ data }: MessageEvent<MixerRequest>) => {
        unit.port.onmessage({ data })
        channel.port2.postMessage(messages.at(-1))
      }
      try {
        for (const index of [0, 1]) {
          messages.length = 0
          const a = new Float32Array(128), b = new Float32Array(128)
          const current = reference.render(a, b)
          expected.push(...current)
          assert.equal(unit.process([], [[left, right]]), true)
          outputFrame += left.length
          assert.deepEqual(left, a); assert.deepEqual(right, b)
          const packets = messages.filter(row => row.type === 'labels' || row.type === 'event')
          assert.deepEqual(packets.flatMap(row => row.type === 'labels' ? row.events : [row.event]), current)
          for (const row of packets) if (row.type === 'labels') {
            assert(row.events.length >= 2 && row.events.length <= 128)
            assert(row.events.every(event => event.type === 'label'))
          }
          if (index === 0) {
            assert(packets[0]?.type === 'labels' && packets[0].events.length === 128)
            assert(packets[1]?.type === 'labels' && packets[1].events.length === 128)
            assert(packets.some(row => row.type === 'event' && row.event.type === 'fade'))
          } else {
            const tail = packets.at(-1)
            assert(tail?.type === 'event' && tail.event.type === 'ended')
          }
          for (const packet of messages) channel.port2.postMessage(packet)
          const result = await audio.command({ op: 'inspect', id: 7 })
          assert.deepEqual(result.snapshot, reference.snapshot(7))
          assert.deepEqual(received, expected)
          assert.deepEqual(firstOnly, [expected[0]])
        }
        assert.equal(received.filter(row => row.type === 'label').length, asset.loops.labels.length)
        const labels = received.flatMap(row => row.type === 'label' ? [row] : [])
        assert.equal(labels[0]!.snapshot.flags[0], 0)
        assert.equal(labels[256]!.snapshot.flags[0], 128)
        assert.notEqual(labels[0]!.snapshot.flags, labels[1]!.snapshot.flags)
        assert.equal(labels.at(-1)!.label, 'frame-170')
      } finally {
        await audio.close()
        channel.port2.close()
      }
    })
  } finally {
    for (const [i, name] of names.entries()) {
      if (previous[i]) Object.defineProperty(globalThis, name, previous[i]!)
      else Reflect.deleteProperty(globalThis, name)
    }
  }
})
