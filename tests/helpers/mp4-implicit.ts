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

/** Host-authored FFmpeg AAC fragments with no spare fields in the audio
 * traf. Leave the bytes gained by compacting its header outside the track.
 * The video keeps its long tfdt. Neither mdat nor moof changes position. */
export function compactSoundtracks(input: Uint8Array): Buffer {
  const bytes = Buffer.from(input)
  const rewrite = (kind: string, ...parts: Buffer[]) => {
    const result = Buffer.concat([Buffer.alloc(8), ...parts])
    result.writeUInt32BE(result.length)
    result.write(kind, 4, 'ascii')
    return result
  }
  let changed = 0
  for (const moof of boxes(bytes).filter(box => box.kind === 'moof')) {
    const tracks = inside(bytes, moof).filter(box => box.kind === 'traf')
    for (const track of tracks.slice(1)) {
      const items = inside(bytes, track), tfhd = required(items, 'tfhd'),
        tfdt = required(items, 'tfdt'), trun = required(items, 'trun')
      assert.deepEqual(items.map(box => box.kind), ['tfhd', 'tfdt', 'trun'])
      const header = Buffer.from(bytes.subarray(tfhd.body, tfhd.body + 8))
      const defaults = [header], runFlags = bytes.readUInt32BE(trun.body)
      let flags = header.readUInt32BE(0), at = tfhd.body + 8
      assert.equal(flags & 0x020003, 0)
      assert(runFlags & 1)
      assert.equal(bytes.readInt32BE(trun.body + 8), 0)
      for (const [bit, present] of [[8, 0x100], [16, 0x200], [32, 0x400]] as const) {
        if (!(flags & bit)) continue
        if (runFlags & present) flags ^= bit
        else defaults.push(bytes.subarray(at, at + 4))
        at += 4
      }
      assert.equal(at, tfhd.end)
      header.writeUInt32BE(flags)
      assert.equal(bytes.readUInt32BE(tfdt.body), 0x01000000)
      assert.equal(bytes.readUInt32BE(tfdt.body + 4), 0)
      const run = rewrite('trun', bytes.subarray(trun.body, trun.body + 8), bytes.subarray(trun.body + 12, trun.end))
      run[11] ^= 1
      const packed = rewrite('traf', rewrite('tfhd', ...defaults),
        rewrite('tfdt', Buffer.alloc(4), bytes.subarray(tfdt.body + 8, tfdt.end)), run)
      const space = track.end - track.start - packed.length
      assert(space >= 8)
      bytes.set(packed, track.start)
      bytes.set(rewrite('free', Buffer.alloc(space - 8)), track.start + packed.length)
      changed++
    }
  }
  assert(changed > 0)
  return bytes
}

/** A single language with no spare word in its own fragment, no long
 * clock to shorten and no trailing padding. Keep a duplicate description
 * on the preceding video. Moving the padding ahead of both tracks keeps
 * every original packet and random-access target at the same byte. */
export function compactPictureAndSound(input: Uint8Array): Buffer {
  const bytes = compactSoundtracks(input)
  let shared = 0
  for (const moof of boxes(bytes).filter(box => box.kind === 'moof')) {
    const parts = inside(bytes, moof)
    if (parts.filter(box => box.kind === 'traf').length === 1) continue
    assert.deepEqual(parts.map(box => box.kind), ['mfhd', 'traf', 'traf', 'free'])
    const [, picture, sound, pad] = parts
    const items = inside(bytes, picture!), header = required(items, 'tfhd'), clock = required(items, 'tfdt')
    assert.deepEqual(items.map(box => box.kind), ['tfhd', 'tfdt', 'trun'])
    assert.equal(bytes.readUInt32BE(header.body) & 0x020003, 0)
    assert.equal(bytes.readUInt32BE(clock.body), 0x01000000)
    assert.equal(bytes.readUInt32BE(clock.body + 4), 0)
    const tfhd = Buffer.concat([bytes.subarray(header.start, header.body + 8),
      Buffer.from([0, 0, 0, 1]), bytes.subarray(header.body + 8, header.end)])
    tfhd.writeUInt32BE(tfhd.length)
    tfhd[11] |= 2
    const tfdt = Buffer.from(bytes.subarray(clock.start, clock.end - 4))
    tfdt.writeUInt32BE(tfdt.length)
    tfdt[8] = 0
    tfdt.writeUInt32BE(bytes.readUInt32BE(clock.body + 8), 12)
    bytes.set(Buffer.concat([bytes.subarray(pad!.start, pad!.end), bytes.subarray(picture!.start, header.start),
      tfhd, tfdt, bytes.subarray(clock.end, sound!.end)]), picture!.start)
    shared++
  }
  assert(shared > 0)
  return bytes
}
