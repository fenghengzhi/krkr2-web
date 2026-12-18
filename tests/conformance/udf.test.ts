import assert from 'node:assert/strict'
import test from 'node:test'
import type { ByteSource, ImmutableBlob } from '../../src/engine/ports/storage.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { archiveReader } from '../../src/backends/files/archive-reader.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { blockSize, partitionStart, ascii, dataView, track, concat, cs0, entity, descriptor,
  longAd, shortAd, fileEntry, extendedEntry, directoryBytes, image, vatImage, type Entry } from '../helpers/udf-fixture.ts'

async function contents(file: ByteSource | undefined) { assert(file); return file.read(0, file.size) }

for (const revision of [0x150, 0x201] as const)
  test(`UDF ${revision.toString(16)} VAT selects the recorded transaction's game and joins virtual and physical allocations`, async () => {
    const authored = vatImage(revision)
    for (const version of authored.versions) {
      const before = authored.reads.length
      assert.equal(await readDiscVolumeLabel(version.source, track()), version.label)
      const fs = await openDiscFilesystem(version.source, track()); assert(fs)
      assert.deepEqual((await fs.list())?.map(({ name, directory }) => [name, directory]),
        [['Data', true], ['Mixed.bin', false], ['Physical.txt', false]])
      assert.deepEqual((await fs.list('data'))?.map(({ name }) => name), ['startup.tjs', 'chapter.tjs', 'game.tjs'])
      const chapter = await fs.file('DATA/Chapter.TJS'); assert(chapter)
      assert.equal(chapter.size, version.chapterBytes.length)
      assert.deepEqual(await contents(chapter), version.chapterBytes)
      assert.deepEqual(await chapter.read(blockSize - 2, 9), version.chapterBytes.slice(blockSize - 2, blockSize + 7))
      assert.deepEqual(await contents(await fs.file('Physical.txt')), version.physicalText)
      assert.deepEqual(await contents(await fs.file('Mixed.bin')), version.mixed)
      assert.equal(version.mapping[14], 0xffffffff, 'Unused VAT entries do not prevent normal game reads')
      assert.notEqual(version.mapping[9], version.mapping[8]! + 1, 'The authored chapter really spans noncontiguous sectors')
      const reads = authored.reads.slice(before)
      assert(reads.some(([at]) => at === (partitionStart + version.mapping[0]!) * blockSize), 'Read the selected virtual FSD')
      assert(reads.some(([at]) => at === version.last * blockSize), 'Read the last recorded VAT ICB')
      assert(reads.every(([at, length]) => at + length <= version.source.size))
      assert(reads.reduce((sum, [, length]) => sum + length, 0) < 512 * 1024, 'Opening and reading this game never materializes the disc')
    }
  })

test('UDF inline directories preserve CS0 names, relative paths, empty entries and cached file identity', async () => {
  const authored = image(1024, '物語DISC', true), story = Uint8Array.of(255, 254, 54, 0, 42, 0, 55, 0)
  authored.root([{ name: 'Routes', icb: 2, directory: true }, { name: 'Empty.dat', icb: 4 },
    { name: 'Empty', icb: 5, directory: true }, { name: 'Unused', icb: 6, directory: true }])
  const routes = directoryBytes(2, 1, [{ name: '開幕.tjs', icb: 3, wide: true }], true), empty = directoryBytes(5, 1, [], true)
  authored.putFile(2, fileEntry(2, routes.length, routes, 3, true)); authored.putFile(3, fileEntry(3, story.length, story, 3))
  authored.putFile(4, fileEntry(4, 0, new Uint8Array(), 3)); authored.putFile(5, fileEntry(5, empty.length, empty, 3, true))
  // Unused is a real directory, but its body need not be fetched to list root.
  authored.putFile(6, fileEntry(6, 40, shortAd(40, 90), 0, true)); authored.putFile(90, directoryBytes(90, 1, []))
  assert.equal(await readDiscVolumeLabel(authored.source, track()), '物語DISC')
  const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
  assert.deepEqual((await fs.list(''))?.map(({ name, directory }) => [name, directory]),
    [['Routes', true], ['Empty.dat', false], ['Empty', true], ['Unused', true]])
  assert(!authored.reads.some(([at, length]) => at <= (partitionStart + 90) * blockSize && at + length > (partitionStart + 90) * blockSize))
  const file = await fs.file('routes/開幕.TJS'); assert(file)
  assert.deepEqual(await contents(file), story)
  assert.equal(await fs.file('./Routes/../Routes\\開幕.tjs'), file)
  assert.equal(await fs.file('Routes'), undefined); assert.equal(await fs.list('Routes/開幕.tjs'), undefined)
  assert.equal(await fs.list('missing'), undefined); assert.deepEqual(await fs.list('Empty'), [])
  assert.deepEqual(await contents(await fs.file('EMPTY.DAT')), new Uint8Array())
  const before = authored.reads.length
  await fs.list('routes'); assert.equal(await fs.file('Routes/開幕.tjs'), file)
  assert.equal(authored.reads.length, before, 'Cached directory and ICB metadata do not reread the image')
  const mutable = await file.read(0, file.size); mutable.fill(0)
  assert.deepEqual(await contents(file), story, 'Read buffers do not mutate cached inline file bytes')
})

test('UDF short and long allocation descriptors join recorded extents and zero-fill both sparse forms', async () => {
  const authored = image(), shortSize = 3 * blockSize + 7, longSize = blockSize + 5
  authored.root([{ name: 'Short.bin', icb: 2 }, { name: 'Long.bin', icb: 3 }])
  authored.putFile(2, fileEntry(2, shortSize, concat([shortAd(blockSize, 70), shortAd(blockSize, 71, 1),
    shortAd(blockSize, 0, 2), shortAd(7, 72)]), 0, false, 1, 2))
  authored.putFile(3, fileEntry(3, longSize, concat([longAd(blockSize, 73), longAd(5, 74)]), 1))
  authored.putFile(70, new Uint8Array(blockSize).fill(17)); authored.putFile(71, new Uint8Array(blockSize).fill(99))
  authored.putFile(72, Uint8Array.of(1, 2, 3, 4, 5, 6, 7)); authored.putFile(73, new Uint8Array(blockSize).fill(34))
  authored.putFile(74, Uint8Array.of(41, 42, 43, 44, 45))
  const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
  const short = await fs.file('SHORT.BIN'), long = await fs.file('long.bin'); assert(short); assert(long)
  assert.equal(short.size, shortSize); assert.equal(long.size, longSize)
  assert.deepEqual(await short.read(blockSize - 2, 6), Uint8Array.of(17, 17, 0, 0, 0, 0))
  const before = authored.reads.length
  assert.deepEqual(await short.read(blockSize, 2 * blockSize), new Uint8Array(2 * blockSize))
  assert.equal(authored.reads.length, before, 'Unrecorded extents never read stale physical bytes')
  assert.deepEqual(await short.read(3 * blockSize - 2, 9), Uint8Array.of(0, 0, 1, 2, 3, 4, 5, 6, 7))
  assert.deepEqual(await long.read(blockSize - 2, 7), Uint8Array.of(34, 34, 41, 42, 43, 44, 45))
  assert.deepEqual(await short.read(short.size, 0), new Uint8Array())
})

test('UDF allocation continuation descriptors preserve file order for short and long lists', async () => {
  for (const format of [0, 1] as const) {
    const authored = image(), ad = format === 0 ? shortAd : longAd, tail = concat([ad(blockSize, 0, 2), ad(5, 74)]),
      continuation = new Uint8Array(24 + tail.length), cv = dataView(continuation)
    authored.root([{ name: 'Scene.bin', icb: 2 }])
    authored.putFile(2, fileEntry(2, 2 * blockSize + 5, concat([ad(blockSize, 70), ad(blockSize, 20, 3)]), format, false, 1, 2))
    cv.setUint32(16, 0, true); cv.setUint32(20, tail.length, true); continuation.set(tail, 24)
    authored.putFile(20, descriptor(258, 20, continuation))
    authored.putFile(70, new Uint8Array(blockSize).fill(19)); authored.putFile(74, Uint8Array.of(7, 8, 9, 10, 11))
    const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
    const file = await fs.file('scene.bin'); assert(file)
    assert.equal(file.size, 2 * blockSize + 5)
    assert.deepEqual(await file.read(blockSize - 1, blockSize + 6), concat([Uint8Array.of(19), new Uint8Array(blockSize), Uint8Array.of(7, 8, 9, 10, 11)]))
    assert.equal(file.borrowBlob, undefined)
  }
})

test('UDF directory records may cross blocks and deleted/parent identifiers are omitted', async () => {
  const authored = image(), names = Array.from({ length: 28 }, (_, i) => String(i).padStart(3, '0') + '-'.repeat(22)),
    crossing = 'chapter-' + 'x'.repeat(173), entries: Entry[] = names.map((name) => ({ name, icb: 2 })),
    directory = directoryBytes(30, 1, [...entries, { name: crossing, icb: 2 }, { name: 'Deleted.tjs', icb: 2, deleted: true }, { name: 'Last.tjs', icb: 3 }])
  // Parent = 40 bytes, then 28 * 64 bytes: the 220-byte name record begins
  // at 1832 and ends at 2052, across the first directory block boundary.
  assert.equal(crossing.length, 181)
  authored.putFile(1, fileEntry(1, directory.length, longAd(directory.length, 30), 1, true))
  authored.putFile(30, directory); authored.putFile(2, fileEntry(2, 1, Uint8Array.of(42), 3, false, 29))
  authored.putFile(3, fileEntry(3, 2, Uint8Array.of(7, 9), 3))
  const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
  assert.deepEqual((await fs.list(''))?.map((entry) => entry.name), [...names, crossing, 'Last.tjs'])
  assert.deepEqual(await contents(await fs.file(crossing.toUpperCase())), Uint8Array.of(42))
  assert.deepEqual(await contents(await fs.file('last.tjs')), Uint8Array.of(7, 9))
  assert.equal(await fs.file('Deleted.tjs'), undefined)
})

test('UDF sparse files retain 64-bit lengths and distant physical range reads', async () => {
  const authored = image(3_000_000), hole = 0x3ffff800, beforeTail = 4 * hole, tailBlock = 2_500_000,
    ads = concat([shortAd(hole, 0, 2), shortAd(hole, 0, 2), shortAd(hole, 0, 2), shortAd(hole, 0, 2), shortAd(16384, tailBlock)])
  authored.root([{ name: 'Movie.bin', icb: 2 }]); authored.putFile(2, fileEntry(2, beforeTail + 16384, ads, 0, false, 1, 8))
  authored.putFile(tailBlock, Uint8Array.of(11, 22, 33, 44))
  const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
  const file = await fs.file('movie.bin'); assert(file); assert(file.size > 0xffffffff)
  const before = authored.reads.length
  assert.deepEqual(await file.read(beforeTail - 100, 6), new Uint8Array(6))
  assert.equal(authored.reads.length, before)
  // The recorded tail's physical sector is beyond 4 GiB. Read across its
  // sparse boundary, then address its remaining zeros past 32-bit file offsets.
  assert.deepEqual(await file.read(beforeTail - 2, 6), Uint8Array.of(0, 0, 11, 22, 33, 44))
  assert.deepEqual(await file.read(0x100000000, 6), new Uint8Array(6))
  assert(authored.reads.slice(before).some(([at]) => at > 0xffffffff))
  assert(authored.reads.reduce((sum, [, length]) => sum + length, 0) < 128 * 1024)
})

test('UDF uses the selected cooked/raw track and nonzero CUE INDEX for every file extent', async () => {
  for (const [stride, payload] of [[2048, 0], [2352, 16], [2336, 8], [2352, 24]] as const) {
    const authored = image(), first = 150, body = ascii('Scene from the selected data track')
    authored.root([{ name: 'Scene.txt', icb: 2 }]); authored.putFile(2, fileEntry(2, body.length, shortAd(body.length, 70), 0)); authored.putFile(70, body)
    const physical: ByteSource = { size: (first + authored.source.size / blockSize) * stride, async read(offset, length) {
      assert.equal(offset % stride, 0); assert(length <= 65536)
      const result = new Uint8Array(length)
      for (let at = 0; at < length; at += stride) {
        const logical = (offset + at) / stride - first, data = await authored.source.read(logical * blockSize, blockSize),
          raw = new Uint8Array(stride)
        if (stride === 2352) { raw.fill(255, 1, 11); raw[15] = payload === 16 ? 1 : 2 }
        if (payload === 8 || payload === 24) { raw[payload - 6] = 8; raw[payload - 2] = 8 }
        raw.set(data, payload); result.set(raw.subarray(0, Math.min(stride, length - at)), at)
      }
      return result
    } }, fs = await openDiscFilesystem(physical, track(first, stride, payload)); assert(fs)
    assert.deepEqual(await contents(await fs.file('SCENE.TXT')), body)
  }
})

test('UDF 2.01 extended file entries read embedded scripts and external media from their own allocation offsets', async () => {
  const authored = image(), script = Uint8Array.of(255, 254, 57, 0, 42, 0, 57, 0), media = Uint8Array.of(82, 73, 70, 70, 7, 8)
  authored.regions.get(17 * blockSize)!.set(ascii('NSR03'), 1)
  for (const [offset, bytes] of authored.regions) {
    if (offset < 256 * blockSize) continue
    const view = dataView(bytes), id = view.getUint16(0, true)
    if (id === 5) bytes.set(ascii('+NSR03'), 25)
    if (id === 6) view.setUint16(240, 0x201, true)
    if (id === 256) view.setUint16(440, 0x201, true)
    if (id === 9) for (const at of [128, 130, 132]) view.setUint16(at, 0x201, true)
    descriptor(id, view.getUint32(12, true), bytes, 3)
  }
  const root = directoryBytes(1, 1, [{ name: '章.tjs', icb: 2, wide: true }, { name: 'Sound.wav', icb: 3 }], true)
  authored.putFile(1, extendedEntry(1, root.length, root, 3, true))
  authored.putFile(2, extendedEntry(2, script.length, script, 3))
  authored.putFile(3, extendedEntry(3, media.length, longAd(media.length, 70), 1)); authored.putFile(70, media)
  const fs = await openDiscFilesystem(authored.source, track()); assert(fs)
  assert.deepEqual(await fs.list(''), [{ name: '章.tjs', size: script.length, directory: false }, { name: 'Sound.wav', size: media.length, directory: false }])
  assert.deepEqual(await contents(await fs.file('章.tjs')), script)
  assert.deepEqual(await contents(await fs.file('sound.WAV')), media)
})

test('UDF borrows a single cooked movie extent without copying its media or losing cancellation', async () => {
  const authored = image(500_000), size = 256 * 1024 * 1024, first = 150, borrowed: [number, number][] = [],
    immutable = (length: number): ImmutableBlob => ({ size: length, slice: (at = 0, end = length) => immutable(end - at),
      arrayBuffer: async () => { throw new Error('Movie bytes must remain borrowed') } })
  authored.root([{ name: 'Movie.mpg', icb: 2 }]); authored.putFile(2, fileEntry(2, size, longAd(size, 100), 1))
  const source: ByteSource = { size: authored.source.size + first * blockSize,
    read: (at, length) => authored.source.read(at - first * blockSize, length),
    borrowBlob: async (at, length) => { borrowed.push([at, length]); return immutable(length) } },
    fs = await openDiscFilesystem(source, track(first)); assert(fs)
  const file = await fs.file('movie.mpg'); assert(file?.borrowBlob)
  const before = authored.reads.length; let checks = 0
  const blob = await file.borrowBlob(11, size - 11, () => { checks++ })
  assert.equal(blob.size, size - 11); assert(checks >= 2)
  assert.deepEqual(borrowed, [[(first + partitionStart + 100) * blockSize + 11, size - 11]])
  assert.equal(authored.reads.length, before)
  const cancelled = new Error('Movie request cancelled')
  await assert.rejects(file.borrowBlob(0, 1, () => { throw cancelled }), (error) => error === cancelled)
  assert.equal(borrowed.length, 1)
})

test('a rewritable game disc follows its newest sparing table for the root, scene data and borrowed movie', async () => {
  const disc = image(1644), packet = 16, rootSpare = 1456, sceneSpare = 1472
  for (const base of [257, 270]) {
    const logical = new Uint8Array(504), view = dataView(logical)
    logical.set(disc.regions.get((base + 2) * blockSize)!.subarray(0, 440))
    view.setUint16(240, 0x201, true); view.setUint32(264, 64, true)
    logical[440] = 2; logical[441] = 64; entity(logical, 444, '*UDF Sparable Partition')
    view.setUint16(476, 1, true); view.setUint16(478, 7, true)
    view.setUint16(480, packet, true); logical[482] = 2
    view.setUint32(484, 80, true); view.setUint32(488, 288, true); view.setUint32(492, 304, true)
    disc.put(base + 2, descriptor(6, base + 2, logical))
  }
  for (const [block, sequence, active] of [[288, 3, false], [304, 4, true]] as const) {
    const data = new Uint8Array(80), view = dataView(data)
    entity(data, 16, '*UDF Sparing Table'); view.setUint16(48, 3, true); view.setUint32(52, sequence, true)
    for (const [index, [logical, physical]] of [[0, rootSpare], [80, sceneSpare], [0xffffffff, 1488]].entries()) {
      view.setUint32(56 + index * 8, active ? logical! : 0xffffffff, true)
      view.setUint32(60 + index * 8, physical!, true)
    }
    disc.put(block, descriptor(0, block, data))
  }

  const scene = Uint8Array.from({ length: 18 * blockSize + 3 }, (_, i) => (i + Math.floor(i / blockSize) * 7) % 251)
  disc.root([{ name: 'Scene.dat', icb: 2 }, { name: 'Movie.mpg', icb: 3 }])
  disc.putFile(2, fileEntry(2, scene.length, shortAd(scene.length, 79), 0))
  disc.putFile(3, fileEntry(3, 3 * blockSize, longAd(3 * blockSize, 82), 1))
  for (let i = 0; i < packet; i++) {
    const old = (partitionStart + i) * blockSize, bytes = disc.regions.get(old)
    if (bytes) { disc.put(rootSpare + i, bytes); disc.regions.delete(old) }
  }
  for (let i = 0; i * blockSize < scene.length; i++) {
    const logical = 79 + i, physical = logical >= 80 && logical < 96 ? sceneSpare + logical - 80 : partitionStart + logical
    disc.put(physical, scene.subarray(i * blockSize, (i + 1) * blockSize))
  }
  const source: ByteSource = { ...disc.source, borrowBlob: async (at, n) =>
    new Blob([Uint8Array.from(await disc.source.read(at, n))]) }
  assert.equal(await readDiscVolumeLabel(source, track()), 'STORY_DISC')
  const fs = await openDiscFilesystem(source, track()); assert(fs)
  const file = await fs.file('scene.dat'); assert(file)
  assert.deepEqual(await contents(file), scene)
  for (const boundary of [blockSize, 17 * blockSize])
    assert.deepEqual(await file.read(boundary - 3, 9), scene.slice(boundary - 3, boundary + 6))
  assert.equal(file.borrowBlob, undefined)
  const movie = await fs.file('movie.mpg'); assert(movie?.borrowBlob)
  const clip = await movie.borrowBlob(7, 2 * blockSize)
  assert.deepEqual(new Uint8Array(await clip.arrayBuffer()), scene.slice(3 * blockSize + 7, 5 * blockSize + 7))
  const joinedFs = await openDiscFilesystem(source, track(), archiveReader.joinBlobs)
  const joined = await joinedFs?.file('scene.dat'); assert(joined?.borrowBlob)
  const crossing = await joined.borrowBlob(8, scene.length - 16)
  assert(crossing instanceof Blob)
  assert.deepEqual(new Uint8Array(await crossing.arrayBuffer()), scene.slice(8, -8))
  assert.equal((await joined.borrowBlob(joined.size, 0)).size, 0)
  let checks = 0
  await assert.rejects(joined.borrowBlob(0, scene.length, () => {
    if (++checks === 4) throw new Error('Game stopped during disc read')
  }), /Game stopped during disc read/)
  assert(!disc.reads.some(([at]) => at >= (partitionStart + 80) * blockSize && at < (partitionStart + 96) * blockSize))
})

function mirroredStory(duplicate = true) {
  const disc = image(), sector = (n: number) => n * blockSize
  for (const base of [257, 270]) {
    const lvd = new Uint8Array(510), view = dataView(lvd), at = 446
    lvd.set(disc.regions.get(sector(base + 2))!)
    lvd.set(longAd(blockSize, 0, 0, 1), 248)
    view.setUint16(240, 0x250, true); view.setUint32(264, 70, true); view.setUint32(268, 2, true)
    lvd[at] = 2; lvd[at + 1] = 64; entity(lvd, at + 4, '*UDF Metadata Partition')
    view.setUint16(at + 36, 1, true); view.setUint16(at + 38, 7, true)
    view.setUint32(at + 40, 4, true); view.setUint32(at + 44, 5, true); view.setUint32(at + 48, 0xffffffff, true)
    view.setUint32(at + 52, 32, true); view.setUint16(at + 56, 16, true); lvd[at + 58] = duplicate ? 1 : 0
    disc.put(base + 2, descriptor(6, base + 2, lvd, 3))
  }
  // Logical blocks 0..31 and 32..63 occupy different runs. The mirror
  // has one contiguous run elsewhere. The chapter body uses the physical partition.
  const primary = concat([shortAd(sector(32), 64), shortAd(sector(32), 160)]),
    mirror = shortAd(sector(64), 224)
  for (const [location, type, ad] of [[4, 250, primary], [5, 251, mirror]] as const) {
    const entry = fileEntry(location, sector(64), ad, 0)
    entry[27] = type; disc.putFile(location, descriptor(261, location, entry, 3))
  }
  const fsd = disc.regions.get(sector(partitionStart))!.slice()
  disc.regions.delete(sector(partitionStart))
  fsd.set(longAd(blockSize, 1, 0, 1), 400); descriptor(256, 0, fsd, 3)
  const name = cs0('Chapter.tjs'), fid = new Uint8Array(Math.ceil((38 + name.length) / 4) * 4)
  fid[19] = name.length; dataView(fid).setUint16(16, 1, true)
  fid.set(longAd(blockSize, 33, 0, 1), 20); fid.set(name, 38)
  descriptor(257, 32, fid, 3)
  const chapter = ascii('The lantern is lit.'), body = fileEntry(33, chapter.length, longAd(chapter.length, 300), 1),
    root = fileEntry(1, fid.length, shortAd(fid.length, 32), 0, true)
  for (const [logical, bytes] of [[0, fsd], [1, root], [32, fid], [33, body]] as const) {
    disc.putFile(logical < 32 ? 64 + logical : 160 + logical - 32, bytes)
    disc.putFile(224 + logical, bytes.slice())
  }
  disc.putFile(300, chapter)
  const at = (n: number) => sector(partitionStart + n)
  const erase = (...blocks: number[]) => { for (const n of blocks) disc.regions.delete(at(n)) }
  const reached = (n: number) => disc.reads.some(([start, len]) => start <= at(n) && at(n) < start + len)
  return { ...disc, chapter, sector, erase, reached, at }
}

test('UDF metadata offsets follow separate file extents and recover a chapter entry from its mirror', async () => {
  const disc = mirroredStory(), { chapter, sector } = disc
  const healthy = await openDiscFilesystem(disc.source, track()); assert(healthy)
  assert.deepEqual(await contents(await healthy.file('chapter.tjs')), chapter)
  assert(!disc.reads.some(([at]) => at === sector(partitionStart + 5)), 'Do not read the mirror on a healthy disc')

  disc.regions.delete(sector(partitionStart + 161))
  const recovered = await openDiscFilesystem(disc.source, track()); assert(recovered)
  assert.deepEqual(await recovered.list(), [{ name: 'Chapter.tjs', size: chapter.length, directory: false }])
  assert.deepEqual(await contents(await recovered.file('CHAPTER.TJS')), chapter)

  disc.regions.delete(sector(partitionStart + 4))
  const fromMirror = await openDiscFilesystem(disc.source, track()); assert(fromMirror)
  assert.deepEqual(await contents(await fromMirror.file('Chapter.tjs')), chapter)
})

test('an intact primary root recovers its directory and chapter without mounting the damaged mirror root', async () => {
  const disc = mirroredStory()
  disc.erase(224, 225, 160, 161) // backup FSD and root, main FID and chapter ICB
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  const file = await fs.file('Chapter.tjs'); assert(file)
  assert(!disc.reached(224)); assert(!disc.reached(225))
  assert(disc.reached(256)); assert(disc.reached(257))
  assert(!disc.reached(300), 'Resolving the chapter must not read its body')
  const before = disc.reads.length
  assert.deepEqual(await fs.list(), [{ name: 'Chapter.tjs', directory: false, size: disc.chapter.length }])
  assert.equal(await fs.file('CHAPTER.TJS'), file)
  assert.equal(disc.reads.length, before)
  assert.deepEqual(await contents(file), disc.chapter)
})

test('directory identifiers use intact records from both copies across a fragmented metadata boundary', async () => {
  const disc = mirroredStory(), crossing = '街角の灯りを追って.tjs'
  const deleted = Array.from({ length: 41 }, () => ({ name: 'line_0000', deleted: true, icb: 33 }))
  const bytes = directoryBytes(31, 1, [...deleted, { name: crossing, wide: true, icb: 33 },
    { name: 'Chapter.tjs', icb: 33 }], false, 1, 3)
  const offset = 40 + 41 * 48, last = bytes.length - 52
  assert.equal(dataView(bytes).getUint16(offset, true), 257)
  assert(offset < blockSize && last > blockSize)
  assert.equal(dataView(bytes).getUint16(last, true), 257)
  const primary = bytes.slice(), mirror = bytes.slice()
  dataView(primary).setUint16(offset + 36, 65535, true) // a bogus length must not advance the cursor
  mirror[last + 38] ^= 1 // the second visible name only survives in the primary
  disc.putFile(65, fileEntry(1, bytes.length, shortAd(bytes.length, 31), 0, true))
  disc.erase(225, 256)
  disc.putFile(95, primary.subarray(0, blockSize))
  disc.putFile(160, primary.subarray(blockSize))
  disc.putFile(255, mirror)
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  assert.deepEqual((await fs.list())?.map(row => row.name), [crossing, 'Chapter.tjs'])
  const chapter = await fs.file('chapter.tjs'); assert(chapter)
  assert.equal(await fs.file(crossing), chapter)
  assert.deepEqual(await contents(chapter), disc.chapter)
  assert(disc.reached(95) && disc.reached(160) && disc.reached(255) && disc.reached(256))
  assert(!disc.reached(225))

  mirror[offset + 39] ^= 1
  const damaged = await openDiscFilesystem(disc.source, track()); assert(damaged)
  await assert.rejects(damaged.file(crossing), /CRC mismatch/)
  await assert.rejects(damaged.list(), /CRC mismatch/)
})

test('a contradictory directory flag is recoverable only for the same checked logical chapter', async () => {
  for (const redirect of [false, true]) {
    const disc = mirroredStory(), primary = disc.regions.get(disc.at(160))!
    primary[18] = 2
    descriptor(257, 32, primary, 3)
    if (redirect) {
      const mirror = disc.regions.get(disc.at(256))!
      mirror.set(longAd(blockSize, 34, 0, 1), 20)
      descriptor(257, 32, mirror, 3)
    }
    const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
    if (redirect) {
      await assert.rejects(fs.list(), /inconsistent directory flag/)
      await assert.rejects(fs.file('Chapter.tjs'), /inconsistent directory flag/)
      assert(!disc.reached(162) && !disc.reached(258) && !disc.reached(300))
    } else {
      const file = await fs.file('Chapter.tjs'); assert(file)
      const before = disc.reads.length
      assert.deepEqual(await fs.list(), [{ name: 'Chapter.tjs', size: file.size, directory: false }])
      assert.equal(disc.reads.length, before)
      assert.deepEqual(await contents(file), disc.chapter)
    }
  }
})

test('metadata recovery needs a declared duplicate with matching bounds and valid descriptors', async () => {
  for (const kind of ['undeclared', 'short', 'both']) {
    const disc = mirroredStory(kind !== 'undeclared')
    disc.erase(161)
    if (kind === 'both') disc.erase(257)
    if (kind === 'short') {
      const entry = fileEntry(5, 32 * blockSize, shortAd(32 * blockSize, 224), 0)
      entry[27] = 251
      disc.putFile(5, descriptor(261, 5, entry, 3))
    }
    const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
    await assert.rejects(fs.file('Chapter.tjs'), kind === 'short' ? /mirror size/ : /inconsistent descriptor tag/)
    assert.equal(disc.reached(5), kind !== 'undeclared')
    assert.equal(disc.reached(257), kind === 'both')
    assert(!disc.reached(300))
  }
})

test('source cancellation never selects another copy and a failed mirror load is retriable', async () => {
  const disc = mirroredStory(), cancelled = new Error('Disc ejected')
  let failAt = disc.at(161)
  const fs = await openDiscFilesystem({ size: disc.source.size, async read(at, length) {
    if (at === failAt) throw cancelled
    return disc.source.read(at, length)
  } }, track())
  assert(fs)
  await assert.rejects(fs.file('chapter.tjs'), error => error === cancelled)
  assert(!disc.reached(5))
  disc.erase(161)
  failAt = disc.at(5)
  await assert.rejects(fs.list(), error => error === cancelled)
  assert(!disc.reached(257))
  failAt = -1
  const [file, entries] = await Promise.all([fs.file('chapter.tjs'), fs.list()])
  assert.equal(disc.reads.filter(([at]) => at === disc.at(5)).length, 1)
  assert.equal(entries?.[0]?.name, 'Chapter.tjs')
  assert.deepEqual(await contents(file), disc.chapter)
})

test('a recovered chapter ICB follows separate allocation tables on alternating copies without revisiting either address', async () => {
  const disc = mirroredStory()
  disc.erase(161) // only the mirror holds the file entry
  disc.putFile(257, fileEntry(33, disc.chapter.length, longAd(blockSize, 34, 3, 1), 1))
  function table(block: number, next: Uint8Array) {
    const bytes = new Uint8Array(24 + next.length)
    dataView(bytes).setUint32(20, next.length, true)
    bytes.set(next, 24)
    return descriptor(258, block, bytes, 3)
  }
  disc.putFile(162, table(34, longAd(blockSize, 35, 3, 1))) // main only
  disc.putFile(259, table(35, longAd(disc.chapter.length, 300))) // mirror only
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  assert.deepEqual(await contents(await fs.file('chapter.tjs')), disc.chapter)
  assert(disc.reached(162) && disc.reached(163) && disc.reached(259))
  assert(!disc.reached(258), 'Prefer a valid main allocation table after recovering the file entry')
  const loop = table(35, longAd(blockSize, 34, 3, 1))
  disc.putFile(259, loop)
  disc.reads.length = 0
  const circular = await openDiscFilesystem(disc.source, track()); assert(circular)
  await assert.rejects(circular.file('chapter.tjs'), /repeated allocation extent continuation/)
  assert.equal(disc.reads.filter(([at]) => at === disc.at(162)).length, 1)
  assert(!disc.reached(258) && !disc.reached(300))
})

test('two consistent identifiers can recover a wrong file type before its first cached lookup', async () => {
  const disc = mirroredStory()
  disc.putFile(161, fileEntry(33, 0, new Uint8Array(), 3, true))
  const fs = await openDiscFilesystem(disc.source, track()); assert(fs)
  assert.equal(await fs.list('Chapter.tjs'), undefined)
  assert(disc.reached(256) && disc.reached(257))
  assert(!disc.reached(300))
  const before = disc.reads.length
  const chapter = await fs.file('chapter.tjs'); assert(chapter)
  assert.deepEqual(await fs.list(), [{ name: 'Chapter.tjs', directory: false, size: chapter.size }])
  assert.equal(disc.reads.length, before)
  assert.deepEqual(await contents(chapter), disc.chapter)
})
