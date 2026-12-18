import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { neroTrackSource, readNeroLayout } from '../../src/formats/disc/nrg.ts'
import { legacyZip } from '../helpers/legacy-zip-names.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const chunk = (id: string, bytes: Buffer) => {
  const head = Buffer.alloc(8)
  head.write(id, 0, 4, 'ascii'); head.writeUInt32BE(bytes.length, 4)
  return Buffer.concat([head, bytes])
}

test('a 64-bit Nero track past 4 GiB strips the 96 subchannel bytes from every audio sector', async () => {
  const start = 2 ** 32 + 33, sectors = 64, stride = 2448,
    raw = Buffer.alloc(sectors * stride, 0xee), expected = Buffer.alloc(sectors * 2352)
  for (let i = 0; i < sectors; i++) {
    expected.fill(i, i * 2352, (i + 1) * 2352)
    raw.fill(i, i * stride, i * stride + 2352)
  }
  const row = Buffer.alloc(32), footer = Buffer.alloc(12)
  row.writeBigUInt64BE(BigInt(start)); row.writeBigUInt64BE(BigInt(raw.length), 8); row.writeUInt32BE(16, 16)
  footer.write('NER5'); footer.writeBigUInt64BE(BigInt(start + raw.length), 4)
  const bytes = Buffer.concat([raw, chunk('ETN2', row), chunk('END!', Buffer.alloc(0)), footer])
  const reads: number[] = []
  const source: ByteSource = { size: start + bytes.length, async read(at, length) {
    assert(at >= start && length <= 65536)
    reads.push(at); return bytes.subarray(at - start, at - start + length)
  } }
  const image = await readNeroLayout(source)
  assert(reads.every(at => at >= start + raw.length))
  const track = neroTrackSource(source, image.files.get('1')!)
  assert.equal(track.size, expected.length); assert.equal(track.borrowBlob, undefined)
  assert.deepEqual(Buffer.from(await track.read(2349, 105001)), expected.subarray(2349, 107350))
  assert.deepEqual(Buffer.from(await track.read(track.size - 31, 31)), expected.subarray(-31))
})

test('old DAOI track offsets retain contiguous ISO Blob slices after a recorded pregap', async () => {
  const raw = Buffer.alloc(12 * 2048)
  for (let i = 0; i < 12; i++) raw.fill(i, i * 2048, (i + 1) * 2048)
  const table = Buffer.alloc(52), footer = Buffer.alloc(8), end = chunk('END!', Buffer.alloc(0))
  table.writeUInt32BE(table.length, 0); table[20] = table[21] = 1
  table.writeUInt16BE(2048, 34); table.writeUInt32BE(2048, 40)
  table.writeUInt32BE(3 * 2048, 44); table.writeUInt32BE(raw.length, 48)
  footer.write('NERO'); footer.writeUInt32BE(raw.length, 4)
  const bytes = Buffer.concat([raw, chunk('DAOI', table), end, footer]), backing = new Blob([bytes])
  const source: ByteSource = { size: bytes.length,
    read: async (at, len) => bytes.subarray(at, at + len), borrowBlob: async (at, len) => backing.slice(at, at + len) }
  const image = await readNeroLayout(source)
  const track = neroTrackSource(source, image.files.get('1')!)
  assert.deepEqual([...image.sheet.tracks[0]!.indices], [[0, 0], [1, 2]])
  assert.equal(track.size, 11 * 2048)
  const slice = await track.borrowBlob!(2 * 2048 + 99, 5000)
  assert.deepEqual(Buffer.from(await slice.arrayBuffer()), raw.subarray(3 * 2048 + 99, 3 * 2048 + 5099))
})

test('legacy twelve-byte TINF rows preserve the track length and recorded mode', async () => {
  const raw = Buffer.alloc(4 * 2352, 0x52), row = Buffer.alloc(12), footer = Buffer.alloc(8)
  row.writeUInt32BE(raw.length, 4); row.writeUInt32BE(7, 8)
  footer.write('NERO'); footer.writeUInt32BE(raw.length, 4)
  const bytes = Buffer.concat([raw, chunk('TINF', row), chunk('END!', Buffer.alloc(0)), footer])
  const source: ByteSource = { size: bytes.length, read: async (at, n) => bytes.subarray(at, at + n) }
  const image = await readNeroLayout(source)
  assert.equal(image.sheet.tracks[0]!.mode, 'AUDIO')
  assert.equal(neroTrackSource(source, image.files.get('1')!).size, raw.length)
})

test('compressed ZIP and XP3 extents on a zipped ETNF track can refill and stop through one session reader',
  { timeout: 10000 }, async (t) => {
    // Address two known extents directly to isolate decoder scheduling from
    // ISO lookup, scripting and audio. The full game exercises those together.
    const scenes = legacyZip([{ name: 'Bonus.tjs', bytes: '9*9' }]),
      voices = xp3Fixture({ 'voice.bin': 'voice' }, { compressed: true }).bytes,
      data = Buffer.alloc(3 * 2048), row = Buffer.alloc(20), footer = Buffer.alloc(8)
    assert(scenes.length < 2048 && voices.length < 2048)
    scenes.copy(data, 0); voices.copy(data, 2048); data[4096] = 77
    row.writeUInt32BE(data.length, 4)
    footer.write('NERO'); footer.writeUInt32BE(data.length, 4)
    const disc = Buffer.concat([data, chunk('ETNF', row), chunk('END!', Buffer.alloc(0)), footer]),
      release = legacyZip([{ name: 'Story.nrg', bytes: disc }]), reader = createSessionArchiveReader(),
      checkpoint = async () => {}, whole = async (): Promise<never> => { throw new Error('Whole archive read') }
    let reads = 0, stall: (() => Promise<void>) | undefined
    t.after(() => reader.dispose())
    const outer = await reader.open({ name: 'release.zip', size: release.length, read: whole,
      source: { size: release.length, async read(at, length) {
        reads++; await stall?.()
        return release.subarray(at, at + length)
      } } }, checkpoint)
    const image = outer!.entries[0]!.source!, layout = await readNeroLayout(image),
      track = neroTrackSource(image, layout.files.get('1')!)
    const extent = async (name: string, start: number, size: number) => {
      const index = await reader.open({ name: 'file://./d/' + name, size, read: whole,
        source: { size, read: (at, n) => track.read(start + at, n) } }, checkpoint)
      return index!.entries[0]!
    }
    const bonus = await extent('scenes.zip', 0, scenes.length), voice = await extent('voices.xp3', 2048, voices.length)
    const readBoth = async () => {
      const [script, sample, marker] = await Promise.all([bonus.read(), voice.source!.read(1, 3), track.read(4096, 1)])
      assert.equal(Buffer.from(script).toString(), '9*9')
      assert.equal(Buffer.from(sample).toString(), 'oic')
      assert.equal(marker[0], 77)
    }
    const warm = reads
    await readBoth()
    assert.equal(reads, warm)
    reader.compact()
    await readBoth()
    assert(reads > warm)
    reader.compact()
    let signal!: () => void, releaseInput!: () => void
    const started = new Promise<void>(resolve => { signal = resolve }),
      gate = new Promise<void>(resolve => { releaseInput = resolve })
    stall = () => { signal(); return gate }
    const active = bonus.read(), queued = voice.source!.read(1, 3)
    try {
      await started
      reader.dispose()
      await Promise.all([assert.rejects(active, /disposed/), assert.rejects(queued, /disposed/)])
    } finally { releaseInput() }
  })

test('a Nero DAO data track following music includes the audio and stored pregap once in its XA clock', async () => {
  const music = 10 * 2352, start = music + 150 * 2336, raw = Buffer.alloc(start + 2 * 2336, 0xab)
  raw.set([1, 1, 8, 0, 1, 1, 8, 0], start)
  raw.set([1, 1, 0x62, 0x80, 1, 1, 0x62, 0x80], start + 2336)
  const table = Buffer.alloc(82), footer = Buffer.alloc(8)
  table.writeUInt32BE(table.length); table[20] = 1; table[21] = 2
  table.writeUInt16BE(2352, 34); table[36] = 7; table.writeUInt32BE(music, 48)
  table.writeUInt16BE(2336, 64); table[66] = 3; table.writeUInt32BE(music, 70)
  table.writeUInt32BE(start, 74); table.writeUInt32BE(raw.length, 78)
  footer.write('NERO'); footer.writeUInt32BE(raw.length, 4)
  const cue = Buffer.from([1, 1, 1, 0, 0, 0, 2, 0, 0x41, 2, 1, 0, 0, 0, 4, 10])
  async function layout(entries?: Buffer) {
    const bytes = Buffer.concat([raw, ...(entries ? [chunk('CUES', entries)] : []), chunk('DAOI', table),
      chunk('END!', Buffer.alloc(0)), footer])
    return readNeroLayout({ size: bytes.length, read: async (at, length) => bytes.subarray(at, at + length) })
  }
  const { rawForm2 } = await layout(cue)
  assert(rawForm2)
  assert.equal(rawForm2.sectors, 2)
  await assert.rejects(rawForm2.read(0, 1), /Form 2/)
  const sector = await rawForm2.read(1, 1)
  assert.deepEqual([...sector.subarray(12, 16)], [0, 4, 0x11, 2])
  assert.deepEqual(Buffer.from(sector.subarray(16)), raw.subarray(start + 2336))
  for (const missing of [undefined, cue.subarray(0, 8), Buffer.concat([cue, cue])]) {
    const image = await layout(missing)
    assert.equal(image.rawForm2, undefined)
    assert.equal(image.sheet.tracks[1]!.indices.get(1), 150)
  }
  cue[15] = 9
  assert.equal((await layout(cue)).rawForm2, undefined, 'overlapping stored pregap')
  cue[15] = 75
  assert.equal((await layout(cue)).rawForm2, undefined, 'invalid frame within the second')
})
