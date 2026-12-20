import assert from 'node:assert/strict'
import { boxes, inside, required } from './mp4-test-boxes.ts'

/** Turn the hosted FFmpeg fixture's zero displacements into omitted fields.
 * Preserve every box boundary above traf level, so the original ffprobe
 * packet inventory and independent decoder remain valid references. */
export function omitFirstOffsets(input: Uint8Array): Buffer {
  const bytes = Buffer.from(input)
  let count = 0
  for (const moof of boxes(bytes).filter(box => box.kind === 'moof')) {
    const parts = inside(bytes, moof).filter(box => box.kind === 'traf')
    for (const [index, part] of parts.entries()) {
      if (!index) continue
      const items = inside(bytes, part), header = required(items, 'tfhd'),
        clock = required(items, 'tfdt'), run = required(items, 'trun')
      assert.deepEqual(items.map(box => box.kind), ['tfhd', 'tfdt', 'trun'])
      assert.equal(bytes.readUInt32BE(header.body) & 0x020003, 0)
      assert.equal(bytes[clock.body], 1)
      assert.equal(bytes.readUInt32BE(clock.body + 4), 0)
      assert.equal(bytes.readUInt32BE(run.body) & 1, 1)
      assert.equal(bytes.readInt32BE(run.body + 8), 0)
      const trun = Buffer.concat([bytes.subarray(run.start, run.body + 8), bytes.subarray(run.body + 12, run.end)])
      trun.writeUInt32BE(trun.length)
      trun[11] &= 0xfe
      if (index === 1) {
        // Encode the existing single sample description explicitly. A player
        // can reclaim four bytes by representing the decode time in 32 bits.
        const tfhd = Buffer.concat([bytes.subarray(header.start, header.body + 8),
          Buffer.from([0, 0, 0, 1]), bytes.subarray(header.body + 8, header.end)])
        tfhd.writeUInt32BE(tfhd.length)
        tfhd[11] |= 2
        bytes.set(Buffer.concat([tfhd, bytes.subarray(clock.start, clock.end), trun]), part.body)
      } else {
        // The second language already uses the shortest tfdt. An empty free
        // header offers no spare payload. Removing language one must supply it.
        const tfdt = Buffer.from(bytes.subarray(clock.start, clock.end - 4))
        tfdt.writeUInt32BE(tfdt.length)
        tfdt[8] = 0
        tfdt.writeUInt32BE(bytes.readUInt32BE(clock.body + 8), 12)
        bytes.set(Buffer.concat([tfdt, trun, Buffer.from([0, 0, 0, 8, 102, 114, 101, 101])]), clock.start)
      }
      count++
    }
  }
  assert(count > 0, 'Expected a shared moof with a following soundtrack')
  return bytes
}
