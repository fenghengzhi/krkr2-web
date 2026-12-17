import assert from 'node:assert/strict'
import test from 'node:test'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { adpcmReference } from '../helpers/cdda-ima.ts'
import { deferred } from '../helpers/http-server.ts'

const source = (bytes: Buffer) => ({ size: bytes.length, async read(at: number, count: number) { return bytes.subarray(at, at + count) } })
const open = (bytes: Buffer) => openPortablePcmSource(source(bytes), { cddaFile: true })
const plane = (...values: number[]) => Float32Array.from(values, n => n / 32768)
function chunk(name: string, bytes: Buffer) {
  const result = Buffer.alloc(8 + bytes.length + (bytes.length & 1))
  result.write(name); result.writeUInt32LE(bytes.length, 4); bytes.copy(result, 8)
  return result
}
function format(channels: number, frames: number, extra: number[] = []) {
  const coefficients = [256, 0, 512, -256, 0, 0, 192, 64, 240, 0, 460, -208, 392, -232, ...extra],
    bytes = Buffer.alloc(22 + 2 * coefficients.length), align = 7 * channels + Math.ceil((frames - 2) * channels / 2)
  bytes.writeUInt16LE(2); bytes.writeUInt16LE(channels, 2); bytes.writeUInt32LE(44100, 4)
  bytes.writeUInt32LE(Math.floor(44100 * align / frames), 8); bytes.writeUInt16LE(align, 12)
  bytes.writeUInt16LE(4, 14); bytes.writeUInt16LE(bytes.length - 18, 16)
  bytes.writeUInt16LE(frames, 18); bytes.writeUInt16LE(coefficients.length / 2, 20)
  coefficients.forEach((value, index) => bytes.writeInt16LE(value, 22 + index * 2))
  return bytes
}
function wave(fmt: Buffer, data: Buffer, fact?: number, other = Buffer.alloc(0)) {
  const header = Buffer.alloc(12), count = Buffer.alloc(4)
  count.writeUInt32LE(fact ?? 0)
  const body = Buffer.concat([chunk('JUNK', Buffer.from('odd')), ...(fact === undefined ? [] : [chunk('fact', count)]),
    chunk('fmt ', fmt), other, chunk('data', data)])
  header.write('RIFF'); header.writeUInt32LE(body.length + 4, 4); header.write('WAVE', 8)
  return Buffer.concat([header, body])
}

const mono = Buffer.from('001000e80318fc1f78', 'hex')
const stereo = Buffer.from('0102100020009600fcfe640038ff1fe32080', 'hex')

test('Microsoft ADPCM plays two seeds, high nibble first, signed prediction, adaptation, clipping and mono padding', async () => {
  for (const [fmt, block, expected] of [
    [format(1, 6), mono, [plane(-1000, 1000, 1016, 1000, 1112, 808)]],
    [format(1, 5), mono, [plane(-1000, 1000, 1016, 1000, 1112)]],
    [format(2, 6), stereo, [plane(100, 150, 216, 250, 316, 254), plane(-200, -260, -32, 84, 0, 0)]],
    [format(1, 4, [128, -128]), Buffer.from('071000ffff020000', 'hex'), [plane(2, -1, -1, 0)]],
    [format(2, 3), Buffer.from('000010001000ff7f0080ff7f008078', 'hex'),
      [plane(32767, 32767, 32767), plane(-32768, -32768, -32768)]],
  ] as const) {
    const encoded = wave(fmt, block), reader = await open(encoded); assert(reader)
    try {
      assert.equal(reader.info.channels, expected.length)
      assert.equal(reader.info.sampleCount, expected[0].length); assert.equal(reader.info.bits, 16)
      assert.deepEqual(await reader.read(0, 32), expected)
      assert.deepEqual(await reader.read(1, 2), expected.map(values => values.slice(1, 3)))
    } finally { await reader.close() }
    assert.equal(await openPortablePcmSource(source(encoded)), undefined)
    assert.equal(await openPortablePcmSource(source(encoded), { waveNativeRiff: true, cddaFile: true }), undefined)
    assert.equal(decodeWav(encoded, { nativeRiff: true }), undefined)
  }
})

test('Microsoft ADPCM CD seeks restart from the target header and respect the final valid sample', async () => {
  const data = Buffer.concat([stereo, stereo.subarray(0, 15)]), fmt = format(2, 6)
  for (const fact of [undefined, 0, 7, 9]) {
    const reader = await open(wave(fmt, data, fact)); assert(reader)
    try {
      const frames = fact || 9
      assert.equal(reader.info.sampleCount, frames)
      const [ahead, behind] = await Promise.all([reader.read(4, 10), reader.read(1, 2)])
      assert.deepEqual(ahead, [plane(316, 254, 100, 150, 216), plane(0, 0, -200, -260, -32)].map(p => p.slice(0, frames - 4)))
      assert.deepEqual(behind, [plane(150, 216), plane(-260, -32)])
      behind[0]![0] = 1
      assert.deepEqual(await reader.read(1, 1), [plane(150), plane(-260)])
      assert.deepEqual(await reader.read(frames, 10), [plane(), plane()])
    } finally { await reader.close() }
  }
  await assert.rejects(open(wave(fmt, data, 10)), /fact exceeds/)
  await assert.rejects(open(wave(fmt, data.subarray(0, -2))), /block header/)
})

test('Microsoft ADPCM CD rejects invalid layouts, tables and block state without poisoning later random access', async () => {
  for (const [offset, value] of [[2, 0], [2, 3], [12, 15], [14, 8], [16, 30], [18, 0], [18, 500],
    [20, 6], [20, 8], [20, 257], [22, 0], [48, 42]] as const) {
    const fmt = format(2, 6)
    fmt.writeUInt16LE(value, offset)
    await assert.rejects(open(wave(fmt, stereo)), /Microsoft ADPCM/)
  }
  const fmt = format(2, 6)
  await assert.rejects(open(wave(fmt.subarray(0, 20), stereo)), /Truncated Microsoft ADPCM/)
  await assert.rejects(open(wave(fmt.subarray(0, 49), stereo)), /coefficient table/)
  for (const other of [chunk('fact', Buffer.alloc(2)), chunk('fmt ', fmt), chunk('data', stereo)])
    await assert.rejects(open(wave(fmt, stereo, 6, other)), /Microsoft ADPCM/)
  await assert.rejects(open(wave(fmt, stereo, undefined, chunk('fact', Buffer.alloc(2)))), /chunk layout/)
  for (const byte of [0, 1, 3, 5]) {
    const malformed = Buffer.from(stereo)
    malformed[byte] = 255
    const reader = await open(wave(fmt, Buffer.concat([stereo, malformed, stereo]))); assert(reader)
    try {
      await assert.rejects(reader.read(5, 3), /predictor|delta/)
      assert.deepEqual(await reader.read(12, 2), [plane(100, 150), plane(-200, -260)])
    } finally { await reader.close() }
  }
})

test('Microsoft ADPCM CD reads every FFmpeg sample, all seven predictor pairs and CUE boundaries inside blocks', async () => {
  const { record, files, decoded } = adpcmReference('Microsoft ADPCM')
  for (const item of record.variants) {
    const bytes = files.get(item.name)!, raw = decoded.get(item.name)!, reader = await open(bytes); assert(reader)
    const check = (planes: Float32Array[], start: number, count: number) => {
      assert.equal(planes.length, item.channels)
      for (const [channel, samples] of planes.entries()) {
        assert.equal(samples.length, count)
        const expected = Float32Array.from({ length: count }, (_, frame) =>
          raw.readInt16LE(((start + frame) * item.channels + channel) * 2) / 32768)
        assert.deepEqual(samples, expected, `${item.name}: sample ${start}, channel ${channel}`)
      }
    }
    try {
      assert.equal(reader.info.sampleCount, item.frames); assert.equal(reader.info.sampleRate, record.rate)
      if (item.name === 'predictors.wav') for (let i = 0; i < 7; i++) {
        const at = item.layout.data.offset + i * item.layout.align
        assert.deepEqual([...bytes.subarray(at, at + 2)], [i, (i + 3) % 7])
      }
      for (let start = 0; start < item.frames; start += 32003)
        check(await reader.read(start, 32003), start, Math.min(32003, item.frames - start))
      for (const start of [item.frames - 31, 499, 500, 88007, 3])
        check(await reader.read(start, 97), start, Math.min(97, item.frames - start))
    } finally { await reader.close() }
    const track = await openCddaPcmSource(source(bytes), {
      parts: [{ kind: 'file', offset: 0, size: bytes.length, encoding: 'encoded', startFrame: 75, endFrame: 150 }],
    }, {}, openPortablePcmSource)
    try {
      assert.equal(track.info.sampleCount, 44100)
      check(await track.read(0, 1234), 44100, 1234)
      check(await track.read(44067, 2000), 88167, 33)
    } finally { await track.close() }
  }
})

test('Microsoft ADPCM CD skips 128 MiB of encoded media, caches a single block and can cancel an in-flight seek', async () => {
  const header = wave(format(2, 500), Buffer.alloc(0)), size = header.length + 128 * 1024 * 1024,
    reads: Array<[number, number]> = [], block = Buffer.alloc(512), entered = deferred(), gate = deferred<Uint8Array>()
  header.writeUInt32LE(size - 8, 4); header.writeUInt32LE(size - header.length, header.length - 4)
  block.writeUInt16LE(16, 2); block.writeUInt16LE(16, 4)
  block.writeInt16LE(1000, 6); block.writeInt16LE(-1000, 8)
  let held = false
  const borrowed = { size, async read(at: number, count: number) {
    reads.push([at, count])
    if (at < header.length) return header.subarray(at, at + count)
    assert.equal(count, 512); assert.equal((at - header.length) % 512, 0)
    if (held) { entered.resolve(); return gate.promise }
    return block
  } }, reader = await openPortablePcmSource(borrowed, { cddaFile: true }); assert(reader)
  try {
    assert(reads.every(([at, count]) => at + count <= header.length))
    reads.length = 0
    const end = reader.info.sampleCount
    assert.deepEqual(await reader.read(end - 2, 4), [plane(1000, 1000), plane(-1000, -1000)])
    await reader.read(end - 10, 4)
    assert.deepEqual(reads, [[size - 512, 512]])
    held = true
    const cancelled = assert.rejects(reader.read(1, 8), /closed/)
    await entered.promise; await reader.close(); await cancelled
    held = false; gate.resolve(block)
    const reopened = await openPortablePcmSource(borrowed, { cddaFile: true }); assert(reopened)
    try { assert.deepEqual(await reopened.read(1, 1), [plane(1000), plane(-1000)]) }
    finally { await reopened.close() }
  } finally { await reader.close() }
})
