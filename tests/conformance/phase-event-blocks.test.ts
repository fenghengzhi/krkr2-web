import assert from 'node:assert/strict'
import test from 'node:test'
import { installEventWriter, PhaseEventBlocks } from '../helpers/phase-event-blocks.ts'
import type { CapturedPhaseAudio, PhaseWindow } from '../helpers/phase-capture-page.ts'
import { defaultSoundSettings, type SoundSnapshot } from '../../src/engine/ports/audio.ts'

function rows(start: number, count: number): CapturedPhaseAudio['events'] {
  return Array.from({ length: count }, (_, i) => ({
    contextTime: (start + i) / 500,
    message: { type: 'reply' as const, serial: start + i },
  }))
}

function capture(gapStart: number, start: number, end: number, base: number): CapturedPhaseAudio {
  const split = Math.max(base, start)
  return {
    sampleRate: 48000, startFrame: 0, endFrame: 60000, channels: [],
    eventRange: { gapStart, start, end },
    gapEvents: rows(base, split - base), events: rows(split, end - split),
  }
}

test('audio blocks preserve every event as the recording boundary moves through a block', () => {
  for (const start of [0, 1, 255, 256, 257, 5000, 5119, 5120, 5121, 5155, 5156]) {
    const journal = new PhaseEventBlocks()
    for (let offset = 0; offset < 5120; offset += 256) journal.accept(offset, rows(offset, 256))
    // A block from the gap after the first reply can reach the driver before
    // the driver receives the first recording.
    journal.accept(5156, rows(5156, 256))
    const first = journal.complete(capture(0, start, 5156, 5120))
    assert.deepEqual(first.gapEvents, rows(0, start))
    assert.deepEqual(first.events, rows(start, 5156 - start))
    const second = journal.complete(capture(5156, 5179, 5500, 5412))
    assert.deepEqual(second.gapEvents, rows(5156, 23))
    assert.deepEqual(second.events, rows(5179, 321))
    const last = journal.complete(capture(5500, 5500, 5500, 5500))
    assert.deepEqual(last.events, [])
    assert.deepEqual(last.gapEvents, [])
  }
})

test('no recording can hide an omitted, repeated, out-of-order or overlapping event block', () => {
  const journal = new PhaseEventBlocks()
  assert.throws(() => journal.accept(-1, rows(0, 256)), /Invalid/)
  assert.throws(() => journal.accept(0, rows(0, 255)), /Invalid/)
  journal.accept(0, rows(0, 256))
  assert.throws(() => journal.accept(0, rows(0, 256)), /Invalid/)
  assert.throws(() => journal.accept(255, rows(255, 256)), /Invalid/)
  assert.throws(() => journal.complete(capture(0, 250, 539, 512)), /Missing phase/)
  assert.throws(() => journal.complete(capture(0, 0, 300, 255)), /Overlapping/)
  assert.throws(() => journal.complete(capture(1, 258, 300, 256)), /unordered/)
  const misplaced = capture(0, 258, 300, 256)
  misplaced.events.unshift(misplaced.gapEvents!.pop()!)
  assert.throws(() => journal.complete(misplaced), /suffix/)
  // Failed checks must not consume the valid prefix.
  assert.deepEqual(journal.complete(capture(0, 250, 300, 256)).events, rows(250, 50))
  assert.throws(() => journal.accept(256, rows(256, 256)), /Invalid/)
  assert.throws(() => journal.complete(capture(0, 250, 300, 256)), /unordered/)
})

test('dense label transfers retain coincident times, epochs, flags and independent snapshots', async () => {
  const journal = new PhaseEventBlocks()
  const root = globalThis as PhaseWindow & { __phaseWriteBlock?: typeof journal.receive }
  const oldWrite = root.__phaseWriteEvents, oldBlock = root.__phaseWriteBlock
  const make = (index: number): CapturedPhaseAudio['events'][number] => {
    if (index % 128 === 127) return { contextTime: 3, message: { type: 'reply', serial: -1 } }
    const snapshot: SoundSnapshot = {
      ...defaultSoundSettings(), id: 2, epoch: index < 256 ? 5 : 6, status: 'play',
      sampleRate: 8000, sampleCount: 32000, bits: 16, channels: 4, position: 8192,
      flags: Array(16).fill(0), fading: false,
    }
    if (index % 256 === 1) snapshot.flags[0] = 1
    if (index % 256 === 2) snapshot.pan = -0
    if (index % 256 === 3) snapshot.waveConversion = undefined
    return { contextTime: Math.floor(index / 2) / 250, message: {
      type: 'event', event: { type: 'label', id: snapshot.id, epoch: snapshot.epoch, label: '歌\0phrase', snapshot },
    } }
  }
  try {
    root.__phaseWriteBlock = journal.receive.bind(journal)
    installEventWriter()
    const original = Array.from({ length: 5120 }, (_, index) => make(index))
    for (let i = 0; i < original.length; i += 256) await root.__phaseWriteEvents!(i, original.slice(i, i + 256))
    assert.equal(journal.transfers.length, 20)
    assert(journal.transfers.every(row => row.messages === 6))
    const result = journal.complete(capture(0, 257, 5120, 5120))
    assert.deepEqual(result.gapEvents, original.slice(0, 257))
    assert.deepEqual(result.events, original.slice(257))
    const a = result.events[4]!.message, b = result.events[5]!.message
    assert(a.type === 'event' && a.event.type === 'label' && b.type === 'event' && b.event.type === 'label')
    assert.notEqual(a.event.snapshot.flags, b.event.snapshot.flags)
  } finally {
    if (oldWrite) root.__phaseWriteEvents = oldWrite
    else delete root.__phaseWriteEvents
    if (oldBlock) root.__phaseWriteBlock = oldBlock
    else delete root.__phaseWriteBlock
  }
})

test('reject missing message definitions, invented repetitions and invalid timestamps before accepting a block', () => {
  const journal = new PhaseEventBlocks(), messages = rows(0, 256).map(row => row.message)
  const pairs = messages.flatMap((_, index) => [index / 500, index])
  assert.throws(() => journal.receive(0, '[]', messages), /block/)
  assert.throws(() => journal.receive(0, JSON.stringify(pairs), messages.slice(1)), /index/)
  for (const [offset, value] of [[0, -1], [1, 1], [3, .5], [511, 0]] as const) {
    const bad = pairs.slice()
    bad[offset] = value
    assert.throws(() => journal.receive(0, JSON.stringify(bad), messages), /Invalid|Unexpected/)
  }
  assert.equal(journal.transfers.length, 0)
  journal.receive(0, JSON.stringify(pairs), messages)
  assert.deepEqual(journal.complete(capture(0, 0, 256, 256)).events, rows(0, 256))
})

test('packed recording preserves both Float32 planes and the original mixer barrier', async () => {
  const { beginCaptureInPage, endCaptureInPage, captureSeconds } = await import('../helpers/phase-capture-page.ts')
  const { unpackPhaseAudio } = await import('../helpers/phase-pcm.ts')
  const frames = 12000
  const left = Array.from(Float32Array.from({ length: frames }, (_, i) => Math.sin(i * .17)))
  left.splice(0, 7, -0, 0, Number.NaN, -Infinity, Infinity, 2 ** -149, Math.fround(.00003))
  const right = [...left].reverse()
  const record: CapturedPhaseAudio = { ...capture(0, 1, 3, 0), channels: [left, right],
    startFrame: 101248, endFrame: 113248, sampleRate: 48000, completedAt: 2.36, barrierAt: 2.362,
    bulkTransfer: { materializeStartedAt: 2.362, materializeFinishedAt: 2.366 } }
  const pending: Pick<NonNullable<PhaseWindow['__phaseCapture']>, 'pending' | 'frameLimit'> & {
    context: { currentTime: number; sampleRate: number }
  } = { frameLimit: record.sampleRate * captureSeconds, context: { currentTime: 2.37, sampleRate: record.sampleRate } }
  const key = '__phaseCapture', previous = Object.getOwnPropertyDescriptor(globalThis, key)
  try {
    Reflect.set(globalThis, key, pending)
    for (const seconds of [0, NaN, Infinity, 4 + 1 / record.sampleRate]) {
      await assert.rejects(beginCaptureInPage({ seconds, options: {} }), /frame budget/)
      assert.equal(pending.pending, undefined)
    }
    pending.pending = Promise.resolve(record)
    const packet = await endCaptureInPage(true)
    assert.equal(pending.pending, undefined)
    assert(!('channels' in packet))
    assert.equal(packet.frames, frames)
    assert.equal(packet.float32le.length, 2)
    assert.equal(packet.float32le[0]!.length, 64000)
    const restored = unpackPhaseAudio(packet, 9200)
    assert.deepEqual(restored, { ...record, bulkTransfer: { ...record.bulkTransfer,
      returnReadyAt: 2.37, pcmBytes: 96000, evaluateMs: 9200 } })
    assert.throws(() => unpackPhaseAudio({ ...packet, frames: frames + 1 }, 0), /plane/)
    assert.throws(() => unpackPhaseAudio({ ...packet, float32le: packet.float32le.slice(1) }, 0), /dimensions/)
    assert.throws(() => unpackPhaseAudio({ ...packet,
      float32le: ['!' + packet.float32le[0]!.slice(1), packet.float32le[1]!] }, 0), /plane/)
    pending.pending = Promise.resolve(record)
    assert.deepEqual((await endCaptureInPage()).channels, [left, right])
    for (const seconds of [3.25, 4]) {
      const length = record.sampleRate * seconds, plane = Array<number>(length).fill(.25)
      plane[length - 1] = -.75
      pending.pending = Promise.resolve({ ...record, endFrame: record.startFrame + length, channels: [plane, plane] })
      const long = await endCaptureInPage(true)
      assert.equal(long.frames, length)
      assert.deepEqual(unpackPhaseAudio(long, 0).channels, [plane, plane])
    }
    const excess = record.sampleRate * 4 + 1
    assert.throws(() => unpackPhaseAudio({ ...packet, frames: excess }, 0), /dimensions/)
    pending.pending = Promise.resolve({ ...record, channels: [Array(excess), Array(excess)] })
    await assert.rejects(endCaptureInPage(true), /plane size/)
  } finally {
    if (previous) Object.defineProperty(globalThis, key, previous)
    else Reflect.deleteProperty(globalThis, key)
  }
})
