import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { videoCdPayload } from '../../src/formats/video/video-cd.ts'

test('arbitrary seeks in raw and Windows CDXA movies return the original MPEG pack bytes', () => {
  const directory = resolve('out/verification/video-tracks')
  const original = readFileSync(resolve(directory, 'legacy-vcd.mpg'))
  const raw = readFileSync(resolve(directory, 'legacy-vcd-raw.dat'))
  const wrapped = readFileSync(resolve(directory, 'legacy-vcd#opening.DAT'))
  const source = (bytes: Buffer) => videoCdPayload(bytes.length, (buffer, offset, length, position) =>
    bytes.copy(buffer, offset, position, position + length))
  assert.equal(source(original), undefined)
  assert.equal(raw.length / 2352 * 2324, original.length)
  const withPadding = Buffer.concat([wrapped.subarray(0, 12),
    Buffer.from([74, 85, 78, 75, 1, 0, 0, 0, 42, 0]), wrapped.subarray(12)])
  withPadding.writeUInt32LE(withPadding.length - 8, 4)
  for (const file of [raw, wrapped, withPadding]) {
    const payload = source(file)
    assert(payload)
    assert.equal(payload.size, original.length)
    // Seek forwards, backwards, across two physical reads, and past EOF.
    for (const [position, length] of [[2323, 36 * 2324], [200, 32], [0, 2324],
      [original.length - 1, 16], [original.length, 16], [original.length + 4, 16]] as const) {
      const buffer = Buffer.alloc(length + 4, 0xcc)
      const expected = original.subarray(position, position + length)
      assert.equal(payload.read(buffer, 2, length, position), expected.length)
      assert.deepEqual(buffer.subarray(2, 2 + expected.length), expected)
      assert(buffer.subarray(0, 2).every(value => value === 0xcc))
      assert(buffer.subarray(2 + expected.length).every(value => value === 0xcc))
    }
  }
})
