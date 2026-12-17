import assert from 'node:assert/strict'
import test from 'node:test'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { mixedCddaGame } from '../helpers/cdda-disc.ts'
import type { CddaPcmTrack } from '../../src/engine/ports/cdda.ts'

test('cross-file CD music preserves mono, silence and stereo at actual INDEX positions without adjacent samples', async t => {
  const files = mixedCddaGame(false), a = files['audio/first.wav'] as Uint8Array, b = files['audio/next.wav'] as Uint8Array,
    joined = Buffer.concat([a, b]), reads: [number, number][] = [],
    track = await openCddaPcmSource({ size: joined.length, async read(offset, length) {
      reads.push([offset, length])
      return joined.subarray(offset, offset + length)
    } }, { parts: [
      { kind: 'file', offset: 0, size: a.length, encoding: 'encoded', startFrame: 1 },
      { kind: 'silence', frames: 1 },
      { kind: 'file', offset: a.length, size: b.length, encoding: 'encoded', startFrame: 0, endFrame: 75 },
    ] }, {}, openPortablePcmSource)
  t.after(() => track.close())
  assert.deepEqual([track.info.sampleRate, track.info.channels, track.info.sampleCount], [44100, 2, 88200])
  reads.length = 0
  for (const [at, count] of [[0, 65536], [65536, 22664], [88199, 100], [43510, 600], [44099, 12], [0, 1]]) {
    const planes = await track.read(at, count)
    for (const [channel, plane] of planes.entries()) {
      const expected = Float32Array.from({ length: Math.min(count, 88200 - at) }, (_, i) =>
        at + i < 43512 ? .25 : at + i < 44100 ? 0 : channel ? .375 : -.5)
      assert.deepEqual(plane, expected)
    }
  }
  assert(reads.length > 0)
  for (const [offset, length] of reads) {
    assert(length <= 65536)
    if (offset < a.length) assert(offset >= 44 + 426 * 2 && offset + length <= a.length)
    else assert(offset >= a.length + 44 && offset + length <= a.length + 44 + 48000 * 4)
  }
})

const twoFiles: CddaPcmTrack = { parts: [
  { kind: 'file', offset: 0, size: 1, startFrame: 1, endFrame: 76, encoding: 'encoded' },
  { kind: 'file', offset: 1, size: 1, startFrame: 0, endFrame: 75, encoding: 'encoded' },
] }
const container = { size: 2, async read() { throw new Error('unexpected raw read') } }

test('CD resampling is phase-stable across random pages and rejects aliasing above the new Nyquist frequency', async t => {
  let opened = 0, closed = 0
  const ranges: [number, number][][] = [[], []]
  const track = await openCddaPcmSource(container, twoFiles, {}, async () => {
    const file = opened++, sampleRate = file ? 96000 : 32000, end = file ? 96000 : 32426
    return { info: { sampleRate, sampleCount: end + 300, channels: 2, bits: 16, loops: { links: [], labels: [] } },
      async read(position, count) {
        assert(position >= (file ? 0 : 426) && count <= 65536 && position + count <= end)
        ranges[file]!.push([position, position + count])
        return [1000, file ? 32000 : 4000].map(hz => Float32Array.from({ length: count }, (_, i) =>
          .25 * Math.sin(2 * Math.PI * hz * (i + position) / sampleRate)))
      }, async close() { closed++ } }
  })
  t.after(() => track.close())
  const first = await track.read(0, 44100), second = await track.read(44100, 44100)
  // A sequential conversion should not restart a decoder at each page to
  // read its filter overlap again.
  for (const file of ranges) {
    assert(file.length > 1)
    for (let i = 1; i < file.length; i++) assert.equal(file[i]![0], file[i - 1]![1])
  }
  for (let i = 200; i < 43900; i++) {
    const time = i / 44100 + 1 / 75
    assert(Math.abs(first[0]![i]! - .25 * Math.sin(2 * Math.PI * 1000 * time)) < .0001)
    assert(Math.abs(first[1]![i]! - .25 * Math.sin(2 * Math.PI * 4000 * time)) < .0001)
    assert(Math.abs(second[0]![i]! - .25 * Math.sin(2 * Math.PI * 1000 * i / 44100)) < .0001)
    assert(Math.abs(second[1]![i]!) < .0001, '32 kHz must not fold into the audible band')
  }
  for (const position of [43821, 982, 81071, 44100, 30303]) {
    const actual = await track.read(position, 2371)
    for (const [channel, plane] of actual.entries())
      assert.deepEqual([...plane], [...first[channel]!, ...second[channel]!].slice(position, position + 2371))
  }
  await track.close(); await track.close()
  assert.equal(closed, 2)
})

test('cancelling mixed-rate work retires both sources and rejects a queued seek', { timeout: 15000 }, async () => {
  let opened = 0, closed = 0, stop = false
  const signal = new AbortController()
  const track = await openCddaPcmSource(container, twoFiles, { signal: signal.signal, checkpoint() {
    if (stop) signal.abort()
  } }, async () => {
    const sampleRate = ++opened === 1 ? 48000 : 32000
    return { info: { sampleRate, sampleCount: sampleRate * 2, channels: 1, bits: 16, loops: { links: [], labels: [] } },
      async read(_position, count) { stop = true; return [new Float32Array(count)] }, async close() { closed++ } }
  })
  try {
    await Promise.all([assert.rejects(track.read(0, 44100), /closed/), assert.rejects(track.read(50000, 123), /closed/)])
  } finally { await track.close() }
  assert.equal(closed, 2)
})
