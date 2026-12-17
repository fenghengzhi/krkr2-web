import assert from 'node:assert/strict'
import test from 'node:test'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { decodeWav } from '../../src/formats/audio/wav.ts'
import { adpcmReference } from '../helpers/cdda-ima.ts'
import { deferred } from '../helpers/http-server.ts'

function chunk(name: string, bytes: Buffer) {
  const result = Buffer.alloc(8 + bytes.length + (bytes.length & 1))
  result.write(name); result.writeUInt32LE(bytes.length, 4); bytes.copy(result, 8)
  return result
}
function wave(data: Buffer, channels = 2, align = 24, fact?: number) {
  const fmt = Buffer.alloc(20), head = Buffer.alloc(12), count = Buffer.alloc(4)
  fmt.writeUInt16LE(17); fmt.writeUInt16LE(channels, 2); fmt.writeUInt32LE(44100, 4)
  fmt.writeUInt16LE(align, 12); fmt.writeUInt16LE(4, 14); fmt.writeUInt16LE(2, 16)
  fmt.writeUInt16LE(1 + (align - 4 * channels) * 2 / channels, 18)
  count.writeUInt32LE(fact ?? 0)
  const body = Buffer.concat([chunk('JUNK', Buffer.from('odd')), ...(fact === undefined ? [] : [chunk('fact', count)]),
    chunk('fmt ', fmt), chunk('data', data)])
  head.write('RIFF'); head.writeUInt32LE(body.length + 4, 4); head.write('WAVE', 8)
  return Buffer.concat([head, body])
}
const source = (bytes: Buffer) => ({ size: bytes.length, async read(at: number, count: number) { return bytes.subarray(at, at + count) } })
const open = (bytes: Buffer) => openPortablePcmSource(source(bytes), { cddaFile: true })
const first = Buffer.from('e803000018fc00001032547698badcfe0000000088888888', 'hex')
const short = Buffer.from('d007000030f800000000000088888888', 'hex')
const expected = [1000, 1000, 1002, 1006, 1012, 1019, 1031, 1052, 1095, 1101, 1106, 1111, 1115, 1119, 1122, 1125, 1128]

test('IMA CD WAVE preserves nibble order, stereo four-byte groups, independent block predictors and fact tail', async () => {
  const data = Buffer.concat([first, short])
  for (const fact of [undefined, 0, 21, 26]) {
    const bytes = wave(data, 2, 24, fact), reader = await open(bytes); assert(reader)
    try {
      const count = fact || 26, values = [...expected, ...Array<number>(9).fill(2000)].slice(0, count)
      assert.equal(reader.info.sampleCount, count); assert.equal(reader.info.bits, 16)
      assert.deepEqual(await reader.read(0, 32), [Float32Array.from(values, n => n / 32768), Float32Array.from(values, n => -n / 32768)])
      assert.deepEqual(await reader.read(15, 8), [Float32Array.from(values.slice(15, 23), n => n / 32768),
        Float32Array.from(values.slice(15, 23), n => -n / 32768)])
      assert.deepEqual([...(await reader.read(1, 2))[0]!], [1000, 1002].map(n => n / 32768))
      assert.deepEqual(await reader.read(count, 4), [new Float32Array(), new Float32Array()])
      await assert.rejects(reader.read(count + 1, 1), /range/)
    } finally { await reader.close() }
    assert.equal(await openPortablePcmSource(source(bytes)), undefined, 'generic non-CD selection stays unchanged')
    assert.equal(await openPortablePcmSource(source(bytes), { waveNativeRiff: true }), undefined, 'stock Wave never accepted tag 17')
    assert.equal(decodeWav(bytes, { nativeRiff: true }), undefined)
  }
  const clipping = Buffer.from('ff7f58000080580077777777ffffffff', 'hex'), clipped = await open(wave(clipping, 2, 16, 9)); assert(clipped)
  try { assert.deepEqual(await clipped.read(0, 9), [new Float32Array(9).fill(32767 / 32768), new Float32Array(9).fill(-1)]) }
  finally { await clipped.close() }
  await assert.rejects(open(wave(data, 2, 24, 27)), /fact exceeds/)
  const trailing = await open(wave(data.subarray(0, -1), 2, 24, 18)); assert(trailing)
  try {
    assert.equal(trailing.info.sampleCount, 18)
    assert.deepEqual([...(await trailing.read(16, 9))[0]!], [1128, 2000].map(n => n / 32768))
  } finally { await trailing.close() }
  await assert.rejects(open(wave(data.subarray(0, -1), 2, 24, 19)), /fact exceeds/)
  await assert.rejects(open(wave(Buffer.concat([first, short.subarray(0, 7)]), 2, 24)), /block header/)
})

test('IMA CD WAVE reads the complete FFmpeg mono/stereo reference and exact 75 Hz CUE cuts', async () => {
  const { record, files, decoded } = adpcmReference('IMA')
  for (const item of record.variants) {
    const bytes = files.get(item.name)!, raw = decoded.get(item.name)!, reader = await open(bytes); assert(reader)
    try {
      assert.equal(reader.info.sampleCount, item.frames); assert.equal(reader.info.sampleRate, record.rate)
      assert.equal(reader.info.channels, item.channels)
      // Includes every block header, group and last declared sample.
      for (let start = 0; start < item.frames; start += 32003) {
        const planes = await reader.read(start, 32003)
        for (const [channel, plane] of planes.entries()) for (let frame = 0; frame < plane.length; frame++)
          assert.equal(plane[frame], raw.readInt16LE(((start + frame) * item.channels + channel) * 2) / 32768,
            `${item.name}: ${start + frame}/${channel}`)
      }
      for (const start of [item.frames - 31, 504, 505, 88007, 3]) {
        const planes = await reader.read(start, 97)
        for (const [channel, plane] of planes.entries()) for (let frame = 0; frame < plane.length; frame++)
          assert.equal(plane[frame], raw.readInt16LE(((start + frame) * item.channels + channel) * 2) / 32768)
      }
    } finally { await reader.close() }
    const track = await openCddaPcmSource(source(bytes), {
      parts: [{ kind: 'file', offset: 0, size: bytes.length, encoding: 'encoded', startFrame: 150 }],
    }, {}, openPortablePcmSource)
    try {
      assert.equal(track.info.sampleCount, item.frames - 88200)
      const planes = await track.read(0, 1200)
      for (const [channel, plane] of planes.entries()) for (let frame = 0; frame < plane.length; frame++)
        assert.equal(plane[frame], raw.readInt16LE(((88200 + frame) * item.channels + channel) * 2) / 32768)
    } finally { await track.close() }
  }
})

test('IMA CD seeks address one bounded block in a 128 MiB file and close cancels a held block without closing the import', async () => {
  const payload = 128 * 1024 * 1024, header = wave(Buffer.alloc(0), 2, 512), size = header.length + payload,
    reads: Array<[number, number]> = [], block = Buffer.alloc(512), gate = deferred<Uint8Array>(), entered = deferred()
  header.writeUInt32LE(size - 8, 4); header.writeUInt32LE(payload, header.length - 4)
  block.writeInt16LE(1000); block.writeInt16LE(-1000, 4)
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
    assert.deepEqual(await reader.read(end - 3, 8), [new Float32Array(3).fill(1000 / 32768), new Float32Array(3).fill(-1000 / 32768)])
    assert.deepEqual(reads, [[size - 512, 512]])
    await reader.read(end - 10, 4); assert.equal(reads.length, 1, 'same block is cached')
    held = true
    const cancelled = assert.rejects(reader.read(0, 8), /closed/)
    await entered.promise; await reader.close(); await cancelled
    held = false; gate.resolve(block)
    const reopened = await openPortablePcmSource(borrowed, { cddaFile: true }); assert(reopened)
    try { assert.equal((await reopened.read(0, 1))[0]![0], 1000 / 32768) } finally { await reopened.close() }
  } finally { await reader.close() }
})
