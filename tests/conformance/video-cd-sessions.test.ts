import assert from 'node:assert/strict'
import test from 'node:test'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { CddaDiscs } from '../../src/engine/storage/cdda.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { readNeroLayout } from '../../src/formats/disc/nrg.ts'
import { sessionVolume } from '../../src/formats/disc/session-volume.ts'
import { videoCdPayload } from '../../src/formats/video/video-cd.ts'
import { sessionLayout, sessionResources, sessionSource } from '../helpers/session-sources.ts'
import { vcdDiscInput } from '../helpers/vcd-disc.ts'
import { vcdNero, vcdSessions } from '../helpers/vcd-sessions.ts'

function mount(resources: Resource[]) {
  const files = new Map(resources.map(resource => [resource.name.toLowerCase(), resource]))
  const discs = new CddaDiscs({ currentDirectory: '', cues: async () => [resources[0]!.name],
    exact: async path => files.get(path.toLowerCase()), exists: async path => files.has(path.toLowerCase()),
    read: resource => resource.read(), decodeText: bytes => new TextDecoder().decode(bytes), checkpoint: async () => {} })
  return { discs, resolver: new StorageResolver('', true, undefined, undefined, discs) }
}

for (const [format, stride, split] of [
  ['CCD', 2352, true], ['full CCD', 2352, false], ['DAOI', 2352, true], ['DAOX', 2352, true],
  ['ETNF', 2336, false], ['ETN2', 2336, true],
] as const) test(format + ' plays XA sectors from ' + (split ? 'two recordings' : 'an earlier recording') + ' through D:', async t => {
  const original = vcdDiscInput(), { movie } = original.manifest.layout,
    bin = original.files.find(file => file.name.endsWith('.bin'))!.buffer,
    disc = vcdSessions(stride === 2352 ? original : vcdDiscInput(stride), format, split),
    { discs, resolver } = mount(sessionResources(disc.files))
  t.after(() => { resolver.dispose(); discs.dispose() })
  assert.equal(await discs.searchVolume('APPEND_XA'), 'D')
  assert.equal(await discs.searchVolume('KRKR_VCD'), '')
  const fs = await discs.filesystem('D'), marker = await fs?.file('disc.dat')
  assert(marker)
  assert.equal(Buffer.from(await marker.read(0, marker.size)).toString(), 'second recording')
  assert.equal((await discs.prepare('D:2'))?.track, 2)
  const resource = await resolver.findAsync(await resolver.qualifyDrive('D:/' + movie.path))
  assert(resource?.source)
  const size = 44 + movie.sectors * 2352
  assert.equal(resource.size, size)
  assert.equal((await fs?.list('MPEGAV'))?.[0]?.size, size)
  const file = Buffer.from(await resource.read())
  assert.equal(file.toString('ascii', 8, 16), 'CDXAfmt ')
  assert.equal(file.readUInt32LE(4), size - 8)
  assert.equal(file.readUInt16BE(24), movie.attributes)
  assert.equal(file[28], movie.fileNumber)
  assert.equal(file.readUInt32LE(40), size - 44)
  const payload = videoCdPayload(size, (buf, off, len, pos) => file.copy(buf, off, pos, pos + len))
  assert(payload)
  assert.equal(payload.size, movie.sectors * 2324)
  const packs = Buffer.alloc(payload.size)
  assert.equal(payload.read(packs, 0, packs.length, 0), packs.length)
  for (let i = 0; i < movie.sectors; i++) {
    const from = (movie.extent + i) * 2352, at = 44 + i * 2352
    assert.deepEqual(packs.subarray(i * 2324, (i + 1) * 2324), bin.subarray(from + 24, from + 2348))
    if (i < disc.kept) assert.deepEqual(file.subarray(at, at + 2352), bin.subarray(from, from + 2352))
    else {
      const frame = disc.start + i - disc.kept + 150
      assert.deepEqual(file.subarray(at, at + 12), bin.subarray(from, from + 12))
      assert.equal(file.toString('hex', at + 12, at + 15),
        [Math.floor(frame / 4500), Math.floor(frame / 75) % 60, frame % 75].map(n => String(n).padStart(2, '0')).join(''))
      assert.deepEqual(file.subarray(at + 15, at + 2352), bin.subarray(from + 15, from + 2352))
    }
  }
  for (const at of [size - 41, 44 + disc.kept * 2352 - 13, 39, 44 + 28 * 2352 - 1]) {
    const expected = file.subarray(at, at + 41)
    assert.deepEqual(Buffer.from(await resource.source.read(at, expected.length)), expected)
  }
})

test('a single Nero recording keeps the physical TAO gap out of full and ranged movie reads', async () => {
  const original = vcdDiscInput(), { movie } = original.manifest.layout,
    reference = original.files.find(file => file.name.endsWith('.bin'))!.buffer
  for (const stride of [2352, 2336] as const) {
    const image = vcdNero(stride === 2352 ? original : vcdDiscInput(stride))
    for (const buffered of [false, true]) {
      let opened = 0
      const { discs, resolver } = mount(buffered ? [{ name: image.name, size: image.buffer.length,
        async read() { opened++; return image.buffer } }] : sessionResources([image]))
      try {
        assert.equal(await discs.searchVolume('KRKR_VCD'), 'D')
        const file = await resolver.findAsync(await resolver.qualifyDrive('D:/' + movie.path))
        assert(file?.source)
        const expected = reference.subarray(movie.extent * 2352, (movie.extent + movie.sectors) * 2352)
        assert.deepEqual(Buffer.from(await file.source.read(44 + 2330, 77)), expected.subarray(2330, 2407))
        assert.deepEqual(Buffer.from(await file.read()).subarray(44), expected)
        assert.equal(opened, Number(buffered))
      } finally { resolver.dispose(); discs.dispose() }
    }
    const { rawForm2 } = await readNeroLayout(sessionSource(image.buffer))
    assert(rawForm2)
    await assert.rejects(rawForm2.read(original.manifest.layout.tracks[1]!.index1 - 1, 1), /gap, audio track/)
    image.buffer.writeUInt32BE(0, image.buffer.lastIndexOf('ETNF') + 40)
    const incomplete = await readNeroLayout(sessionSource(image.buffer))
    assert.equal(incomplete.rawForm2, undefined)
    assert.equal(incomplete.sheet.tracks.length, 2)
  }
})

test('a later directory cannot turn a gap, music, Form 1 or a damaged XA subheader into movie data', async () => {
  const input = vcdDiscInput(2336), { movie } = input.manifest.layout,
    disc = vcdSessions(input, 'ETNF'), image = disc.tracks[0]!.buffer,
    added = image.readUInt32BE(image.lastIndexOf('ETNF') + 8),
    directory = added + 21 * 2336 + 8, first = directory + 2 * 34,
    second = first + image[first]!, boundary = 44 + disc.kept * 2352
  const open = async () => {
    const { sheet, open } = await sessionLayout(disc.tracks), { source, track } = await sessionVolume(sheet, open)
    const fs = await openDiscFilesystem(source, track)
    assert(fs)
    return fs
  }
  function point(at: number, lba: number) {
    image.writeUInt32LE(lba, at + 2); image.writeUInt32BE(lba, at + 6)
  }
  for (const start of [disc.row.audioLba - 1, disc.row.audioLba, disc.row.leadOut, disc.row.lba - 1]) {
    point(second, start)
    const fs = await open()
    await assert.rejects(fs.file(movie.path), /extent outside a recorded data track/)
  }
  point(second, disc.start)
  point(first, movie.extent + 1)
  await assert.rejects((await open()).file(movie.path), /extent outside a recorded data track/)
  point(first, movie.extent)
  point(second, disc.row.lba + 22)
  const form1 = await (await open()).file(movie.path)
  assert(form1)
  await assert.rejects(form1.read(boundary, 1), /not recorded Mode 2 Form 2/)
  point(second, disc.start)
  const subheader = added + 32 * 2336 + 4
  image[subheader]! ^= 1
  const damaged = await (await open()).file(movie.path)
  assert(damaged)
  assert.equal((await damaged.read(boundary - 40, 40)).length, 40)
  await assert.rejects(damaged.read(boundary - 1, 2), /not recorded Mode 2 Form 2/)
  image[subheader]! ^= 1
  image[added + 16 * 2336 + 8 + 1024] = 0
  const ordinary = await (await open()).file(movie.path)
  assert(ordinary)
  assert.equal(ordinary.size, movie.dataLength)
  await assert.rejects(ordinary.read(0, 1), /unsupported or incomplete data sector/)
})
