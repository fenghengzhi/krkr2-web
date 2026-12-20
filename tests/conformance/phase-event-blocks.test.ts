import assert from 'node:assert/strict'
import test from 'node:test'
import { PhaseEventBlocks } from '../helpers/phase-event-blocks.ts'
import type { CapturedPhaseAudio } from '../helpers/phase-capture-page.ts'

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
