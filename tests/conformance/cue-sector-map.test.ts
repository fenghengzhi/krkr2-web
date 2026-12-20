import assert from 'node:assert/strict'
import test from 'node:test'
import { parseCue } from '../../src/formats/audio/cue.ts'
import { cueForm2Sectors } from '../../src/formats/disc/cue-sectors.ts'
import { discVolumeTrack } from '../../src/formats/disc/volume-label.ts'
import { TrackReader } from '../../src/formats/disc/track.ts'
import { CddaDiscs } from '../../src/engine/storage/cdda.ts'
import { ExecutionCancelled } from '../../src/engine/scheduler/control.ts'
import { wave } from '../helpers/audio.ts'
import type { ByteSource, Resource } from '../../src/engine/ports/storage.ts'

function sectors(count: number, form2: (sector: number) => boolean = () => true, seed = 0) {
  const bytes = new Uint8Array(count * 2352)
  for (let sector = 0; sector < count; sector++) {
    const at = sector * 2352
    bytes.fill(255, at + 1, at + 11); bytes[at + 15] = 2
    bytes.set([1, 0, form2(sector) ? 0x62 : 8, 0], at + 16)
    bytes.set(bytes.subarray(at + 16, at + 20), at + 20)
    bytes.fill((sector + seed) & 255, at + 24, at + 2352)
  }
  return bytes
}
function source(bytes: Uint8Array) {
  const reads: [number, number][] = [], value: ByteSource = { size: bytes.length, async read(at, count) {
    reads.push([at, count]); return bytes.slice(at, at + count)
  } }
  return { value, reads }
}

test('same-BIN ISO XA addresses retain actual track INDEX 01 and exclude both recorded pregaps and audio', async () => {
  const cue = parseCue('FILE album.bin BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n' +
    'TRACK 02 MODE2/2352\nINDEX 00 00:00:10\nINDEX 01 00:00:12\n' +
    'TRACK 03 AUDIO\nINDEX 00 00:00:22\nINDEX 01 00:00:24'),
    bytes = sectors(30, sector => sector >= 10), file = source(bytes), raw = cueForm2Sectors(cue, [file.value]), track = discVolumeTrack(cue)
  assert(raw); assert(track && track !== 'audio')
  assert.equal(raw.sectors, 30)
  const reader = new TrackReader(file.value, { ...track, rawForm2: raw })
  assert.equal(reader.size, 10 * 2048); assert.equal(reader.rawSectorCount, 30)
  assert.deepEqual(await reader.read(2048, 2048), new Uint8Array(2048).fill(1))
  assert.deepEqual(await reader.readRawForm2(12, 10), bytes.slice(12 * 2352, 22 * 2352))
  for (const [start, count] of [[10, 1], [21, 2], [22, 1], [24, 1]] as const)
    await assert.rejects(reader.readRawForm2(start, count), /gap, audio track/)
  await assert.rejects(reader.read(12 * 2048, 2048), /outside/)
  assert(file.reads.every(([, count]) => count <= 65536))
  const single = new TrackReader(file.value, { file: 'album.bin', first: 12, end: 22, layout: { bytes: 2352, payload: 24 } })
  assert.equal(single.rawSectorCount, 10)
  assert.deepEqual(await single.readRawForm2(0, 1), bytes.slice(12 * 2352, 13 * 2352))
  await assert.rejects(single.read(0, 2048), /unsupported or incomplete data sector/)
})

test('multi-FILE ISO XA LBAs include generated gaps and a nonzero volume origin without using compressed audio byte lengths', async () => {
  const cue = parseCue('FILE lead.bin BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n' +
    'FILE data.bin BINARY\nTRACK 02 MODE2/2352\nPREGAP 00:00:03\nINDEX 01 00:00:02\n' +
    'FILE movie.bin BINARY\nTRACK 03 MODE2/2352\nPREGAP 00:00:05\nINDEX 01 00:00:01\nPOSTGAP 00:00:02\n' +
    'FILE music.bin BINARY\nTRACK 04 AUDIO\nINDEX 01 00:00:00'),
    data = source(sectors(20, () => false)), movieBytes = sectors(80, () => true, 100), movie = source(movieBytes),
    raw = cueForm2Sectors(cue, [source(sectors(4)).value, data.value, movie.value, source(sectors(6)).value]),
    track = discVolumeTrack(cue)
  assert(raw); assert(track && track !== 'audio')
  // Physical origin=4+3+2=9. Movie INDEX01=4+3+20+5+1=33;
  // movie ends at112, generated POSTGAP ends114, audio ends120.
  assert.equal(raw.sectors, 111)
  const reader = new TrackReader(data.value, { ...track, rawForm2: raw })
  assert.equal(reader.size, 18 * 2048); assert.equal(reader.rawSectorCount, 111)
  assert.deepEqual(await reader.readRawForm2(24, 40), movieBytes.slice(2352, 41 * 2352))
  assert.deepEqual(movie.reads, [[2352, 27 * 2352], [28 * 2352, 13 * 2352]])
  for (const at of [18, 23, 103, 104, 105, 110]) await assert.rejects(reader.readRawForm2(at, 1), /gap, audio track/)
  const unknown = parseCue('FILE data.bin BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE music.mp3 MP3\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n' +
    'FILE movie.bin BINARY\nTRACK 03 MODE2/2352\nINDEX 01 00:00:00')
  assert.equal(cueForm2Sectors(unknown, [data.value, { size: 1234567, read: async () => { throw new Error('No compressed audio probing') } }, movie.value])!.sectors, 20)
  const leading = parseCue('FILE lead.mp3 MP3\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n' +
    'FILE data.bin BINARY\nTRACK 02 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE movie.bin BINARY\nTRACK 03 MODE2/2352\nINDEX 01 00:00:00'),
    afterAudio = cueForm2Sectors(leading, [undefined, data.value, movie.value])
  assert(afterAudio); assert.equal(afterAudio.sectors, 100)
  assert.deepEqual(await afterAudio.read(20, 2), movieBytes.slice(0, 2352 * 2))
  const shortened = parseCue('FILE lead.mp3 MP3\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n' +
    'FILE movie.bin BINARY\nTRACK 02 MODE2/2336\nINDEX 01 00:00:00')
  const missingClock = cueForm2Sectors(shortened, [undefined, source(movieBytes.subarray(16, 2352)).value])
  assert(missingClock)
  await assert.rejects(missingClock.read(0, 1), /absolute address/)
  const form1 = new Uint8Array(2336); form1.set([1, 0, 8, 0, 1, 0, 8, 0]); form1.fill(7, 8, 2056)
  const old = new TrackReader(source(form1).value, { file: 'cooked.bin', first: 0, layout: { bytes: 2336, payload: 8 } })
  assert.deepEqual(await old.read(0, 2048), new Uint8Array(2048).fill(7))
  assert.equal(old.rawSectorCount, 0)
})

test('MODE2/2336 movies retain all stored bytes and recover the absolute BCD clock across a minute', async () => {
  const cue = parseCue('FILE intro.bin BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nPOSTGAP 00:00:03\n' +
    'FILE data.bin BINARY\nTRACK 02 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE movie.bin BINARY\nTRACK 03 MODE2/2336\nPREGAP 00:00:02\nINDEX 00 00:00:00\nINDEX 01 00:00:01')
  const audio = { size: 4338 * 2352, read: async () => { throw new Error('Only the audio duration is needed') } }
  const bodies = new Uint8Array(4 * 2336), raw = sectors(4)
  for (let i = 0; i < 4; i++) {
    bodies.set(raw.subarray(i * 2352 + 16, (i + 1) * 2352), i * 2336)
    bodies.set([0xff, i, 0x11, 0x22], (i + 1) * 2336 - 4)
  }
  const file = source(bodies), map = cueForm2Sectors(cue, [audio, source(sectors(5)).value, file.value]); assert(map)
  const reconstructed = await map.read(8, 3)
  assert.deepEqual(file.reads, [[2336, 3 * 2336]])
  const clocks = [[0x00, 0x59, 0x74], [0x01, 0x00, 0x00], [0x01, 0x00, 0x01]]
  for (const [i, clock] of clocks.entries()) {
    const sector = reconstructed.subarray(i * 2352, (i + 1) * 2352)
    assert.deepEqual([...sector.subarray(0, 16)], [0, ...Array(10).fill(255), 0, ...clock, 2])
    assert.deepEqual(sector.subarray(16), bodies.subarray((i + 1) * 2336, (i + 2) * 2336))
  }
  await assert.rejects(map.read(7, 1), /gap/)
  assert.equal((await map.read(11, 0)).length, 0)
})

test('stored and generated track-one pregaps supply the 00:02:00 address exactly once', async () => {
  for (const [indices, stored] of [['INDEX 00 00:00:00\nINDEX 01 00:02:00', 150],
    ['PREGAP 00:02:00\nINDEX 01 00:00:00', 0], ['INDEX 01 00:00:00', 0]] as const) {
    const cue = parseCue('FILE scene.bin BINARY\nTRACK 01 MODE2/2336\n' + indices)
    const movie = sectors(1).subarray(16), disc = new Uint8Array((stored + 1) * 2336)
    disc.set(movie, stored * 2336)
    const map = cueForm2Sectors(cue, [source(disc).value]); assert(map)
    assert.equal(map.sectors, 1)
    assert.deepEqual([...(await map.read(0, 1)).subarray(12, 16)], [0, 2, 0, 2])
    disc[stored * 2336 + 2] = disc[stored * 2336 + 6] = 8
    await assert.rejects(map.read(0, 1), /Form 2/)
  }
})

test('one mixed-width BIN supplies its data track, shortened movie sectors and subsequent full sectors at their byte offsets', async () => {
  const cue = parseCue('FILE disc.bin BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\n' +
    'TRACK 02 MODE2/2336\nINDEX 00 00:00:03\nINDEX 01 00:00:04\nTRACK 03 MODE2/2352\nINDEX 01 00:00:08')
  const compact = sectors(5, index => index === 4, 80), last = sectors(2)
  const bytes = Buffer.concat([Buffer.alloc(3 * 2352), ...Array.from({ length: 5 }, (_, i) =>
    compact.subarray(i * 2352 + 16, (i + 1) * 2352)), last])
  const file = source(bytes), track = discVolumeTrack(cue), map = cueForm2Sectors(cue, [file.value])
  assert(track && track !== 'audio' && map)
  const reader = new TrackReader(file.value, { ...track, rawForm2: map })
  assert.equal(reader.size, 4 * 2048)
  assert.deepEqual(await reader.read(0, 16), new Uint8Array(16).fill(81))
  const joined = await reader.readRawForm2(3, 3)
  assert.deepEqual([...joined.subarray(12, 16)], [0, 2, 7, 2])
  assert.deepEqual(joined.subarray(16, 2352), compact.subarray(4 * 2352 + 16))
  assert.deepEqual(joined.subarray(2352), last)
  assert.deepEqual(file.reads.map(([offset]) => offset), [3 * 2352 + 2336, 3 * 2352 + 4 * 2336, 3 * 2352 + 5 * 2336])
})

// Independent ECMA-119 records: one Form 1 directory BIN names four XA movie
// sectors in the next FILE. Both inserted discs deliberately share this BIN.
function xaDirectory() {
  const encode = (text: string) => new TextEncoder().encode(text)
  const both = (bytes: Uint8Array, at: number, value: number, width: 2 | 4) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (width === 2) { view.setUint16(at, value, true); view.setUint16(at + 2, value) }
    else { view.setUint32(at, value, true); view.setUint32(at + 4, value) }
  }
  const record = (name: string | number, block: number, size: number, directory = false, xa = false) => {
    const id = typeof name === 'number' ? Uint8Array.of(name) : encode(name),
      base = 33 + id.length + (id.length % 2 === 0 ? 1 : 0), bytes = new Uint8Array(base + (xa ? 14 : 0))
    bytes[0] = bytes.length; both(bytes, 2, block, 4); both(bytes, 10, size, 4)
    bytes[25] = directory ? 2 : 0; both(bytes, 28, 1, 2); bytes[32] = id.length; bytes.set(id, 33)
    if (xa) bytes.set([0, 0, 0, 0, 0x35, 0x55, 0x58, 0x41, 1, 0, 0, 0, 0, 0], base)
    return bytes
  }
  const pvd = new Uint8Array(2048), end = new Uint8Array(2048), directory = new Uint8Array(2048)
  pvd[0] = 1; pvd.set(encode('CD001'), 1); pvd[6] = 1
  pvd.fill(32, 40, 72); pvd.set(encode('SAME_DIRECTORY'), 40)
  both(pvd, 80, 36, 4); both(pvd, 120, 1, 2); both(pvd, 124, 1, 2); both(pvd, 128, 2048, 2)
  pvd.set(record(0, 20, 2048, true), 156); pvd[881] = 1; pvd.set(encode('CD-XA001'), 1024)
  end[0] = 255; end.set(encode('CD001'), 1); end[6] = 1
  let at = 0
  for (const entry of [record(0, 20, 2048, true), record(1, 20, 2048, true), record('SCENE.DAT;1', 32, 4 * 2048, false, true)]) {
    directory.set(entry, at); at += entry.length
  }
  const bytes = sectors(32, () => false)
  for (const [block, data] of [[16, pvd], [17, end], [20, directory]] as const) bytes.set(data, block * 2352 + 24)
  return bytes
}

test('changing CUE discs with a shared directory BIN refreshes the movie source while repeated mounts reuse its filesystem', async () => {
  const encode = (text: string) => new TextEncoder().encode(text), movieA = sectors(4, () => true, 50), movieB = sectors(4, () => true, 150),
    cue = (movie: string) => encode('FILE data.bin BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n' +
      `FILE ${movie} BINARY\nTRACK 02 MODE2/2352\nINDEX 01 00:00:00`),
    resources = new Map<string, Resource>(Object.entries({ 'first.cue': cue('first.bin'), 'second.cue': cue('second.bin'),
      'data.bin': xaDirectory(), 'first.bin': movieA, 'second.bin': movieB }).map(([name, bytes]) => [name,
      { name, size: bytes.length, source: source(bytes).value, read: async () => bytes.slice() }])),
    discs = new CddaDiscs({ currentDirectory: '', exists: async name => resources.has(name),
      exact: async name => resources.get(name), cues: async () => ['first.cue'], read: resource => resource.read(),
      decodeText: bytes => new TextDecoder().decode(bytes), checkpoint: async () => {} }, [{ drive: 'D', cue: 'first.cue' }])
  try {
    const first = await discs.filesystem('D'); assert(first)
    assert.equal(await discs.filesystem('D'), first)
    const old = await first.file('SCENE.DAT'); assert(old)
    assert.equal(old.size, 44 + movieA.length)
    assert.deepEqual(await old.read(44, movieA.length), movieA)
    assert.equal(await discs.searchVolume('SAME_DIRECTORY'), 'D')
    const changes: string[] = []
    await discs.change({ kind: 'insert', drive: 'D', cue: 'second.cue' }, undefined, drive => { changes.push(drive) })
    assert.deepEqual(changes, ['D'])
    const second = await discs.filesystem('D'); assert(second)
    assert.notEqual(second, first); assert.equal(await discs.filesystem('D'), second)
    const fresh = await second.file('scene.dat'); assert(fresh)
    assert.deepEqual(await fresh.read(0, 44), await old.read(0, 44))
    assert.deepEqual(await fresh.read(44, movieB.length), movieB)
    assert.deepEqual(await old.read(44, movieA.length), movieA, 'existing immutable readers keep their original bytes')
    await discs.change({ kind: 'reset', drive: 'D' }, undefined, drive => { changes.push(drive) })
    const reset = await discs.filesystem('D'); assert(reset)
    const restored = await reset.file('SCENE.DAT'); assert(restored)
    assert.deepEqual(await restored.read(44, movieA.length), movieA)
    assert.deepEqual(changes, ['D', 'D'])
  } finally { discs.dispose() }
})

test('encoded music locates only later XA files and never supplies movie bytes', async () => {
  const cue = parseCue('FILE data.bin BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE music.wav WAVE\nTRACK 02 AUDIO\nPREGAP 00:00:02\nINDEX 01 00:00:00\n' +
    'TRACK 03 AUDIO\nINDEX 00 00:00:08\nINDEX 01 00:00:10\nPOSTGAP 00:00:03\n' +
    'FILE scene.bin BINARY\nTRACK 04 MODE2/2336\nPREGAP 00:00:01\nINDEX 01 00:00:00')
  const opening = source(sectors(2)), music = source(new Uint8Array(500_000))
  const tails = sectors(2)
  const ending = source(Buffer.concat([tails.subarray(16, 2352), tails.subarray(2352 + 16)]))
  const files = [opening.value, music.value, ending.value]
  const map = cueForm2Sectors(cue, files, [undefined, 15])
  assert(map)
  // 2 sectors of data, 15 of music, 6 of generated gaps, then 2 of XA.
  assert.equal(map.sectors, 25)
  for (const first of [2, 3, 4, 11, 14, 21, 22]) await assert.rejects(map.read(first, 1), /gap, audio track/)
  await assert.rejects(map.read(1, 2), /gap, audio track/)
  const movie = await map.read(23, 2)
  assert.deepEqual([...movie.subarray(12, 16)], [0, 2, 0x23, 2])
  assert.deepEqual(movie.subarray(16, 2352), tails.subarray(16, 2352))
  assert.deepEqual(movie.subarray(2352 + 16), tails.subarray(2352 + 16))
  for (const frames of [undefined, 0, 5, 10, 10.5, Infinity, NaN]) {
    const partial = cueForm2Sectors(cue, files, [undefined, frames])
    assert(partial)
    assert.equal(partial.sectors, 2)
    assert.deepEqual(await partial.read(0, 2), sectors(2))
    await assert.rejects(partial.read(2, 1), /range/)
  }
  assert.equal(music.reads.length, 0)
})

test('the leading audio clock in a split CUE follows replacement, cancellation and recovery', async (t) => {
  const cue = Buffer.from('FILE lead.wav WAVE\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nPOSTGAP 00:00:02\n' +
    'FILE data.bin BINARY\nTRACK 02 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE movie.bin BINARY\nTRACK 03 MODE2/2336\nINDEX 01 00:00:00\n' +
    'FILE tail.wav WAVE\nTRACK 04 AUDIO\nINDEX 01 00:00:00')
  const movie = sectors(4), compact = Buffer.concat(Array.from({ length: 4 }, (_, i) =>
    movie.subarray(i * 2352 + 16, (i + 1) * 2352)))
  const files = new Map<string, Resource>()
  let audioReads = 0, tailLookups = 0, fail: Error | undefined
  const install = (name: string, bytes: Uint8Array, buffered = false) => {
    files.set(name, { name, size: bytes.length, read: async () => bytes.slice(),
      ...(!buffered && { source: { size: bytes.length, async read(at: number, length: number) {
        if (name === 'lead.wav') {
          audioReads++
          if (fail) throw fail
          assert(at + length <= 44)
        }
        return bytes.slice(at, at + length)
      } } }) })
  }
  install('album.cue', cue)
  install('data.bin', xaDirectory())
  install('movie.bin', compact)
  const discs = new CddaDiscs({ currentDirectory: '', cues: async () => ['album.cue'],
    exists: async name => files.has(name), exact: async name => {
      if (name === 'tail.wav') tailLookups++
      return files.get(name)
    }, read: file => file.read(), decodeText: bytes => new TextDecoder().decode(bytes), checkpoint: async () => {} })
  t.after(() => discs.dispose())
  const film = async () => {
    const file = await (await discs.filesystem('D'))?.file('SCENE.DAT')
    assert(file)
    return file
  }
  const absent = await film()
  await assert.rejects(absent.read(44, 16), /absolute address/)
  const samples = new Array<number>(48000).fill(0)
  install('lead.wav', wave(samples, 48000))
  fail = new ExecutionCancelled()
  await assert.rejects(film(), ExecutionCancelled)
  fail = new Error('temporary network error')
  const temporary = await film()
  await assert.rejects(temporary.read(44, 16), /absolute address/)
  fail = undefined
  const first = await film(), reads = audioReads
  // 150 + 75 + 2 + 32 = 259 = 00:03:34 in packed BCD.
  assert.deepEqual([...(await first.read(44 + 12, 4))], [0, 3, 0x34, 2])
  await film()
  assert.equal(audioReads, reads)
  install('lead.wav', wave(samples, 24000), true)
  const changed = await film()
  assert.deepEqual([...(await changed.read(44 + 12, 4))], [0, 4, 0x34, 2])
  assert.deepEqual([...(await first.read(44 + 12, 4))], [0, 3, 0x34, 2])
  assert.equal(tailLookups, 0)
})

test('a regular MODE2 ISO with a later music file never scans it while mounting its directory', async (t) => {
  const cue = Buffer.from('FILE data.bin BINARY\nTRACK 01 MODE2/2352\nINDEX 01 00:00:00\n' +
    'FILE extra.mp3 MP3\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n' +
    'FILE more.bin BINARY\nTRACK 03 MODE2/2352\nINDEX 01 00:00:00')
  const data = Buffer.concat([xaDirectory(), sectors(4, () => false, 80)])
  const signature = 16 * 2352 + 24 + 1024
  data.fill(0, signature, signature + 8)
  const files = new Map<string, Resource>()
  for (const [name, bytes] of [['album.cue', cue], ['data.bin', data], ['more.bin', sectors(2)]] as const)
    files.set(name, { name, size: bytes.length, source: source(bytes).value, read: async () => bytes.slice() })
  let readMusic = 0
  const unavailable = async (): Promise<Uint8Array> => { readMusic++; throw new Error('Offline track') }
  files.set('extra.mp3', { name: 'extra.mp3', size: 500_000, read: unavailable, source: { size: 500_000, read: unavailable } })
  const discs = new CddaDiscs({ currentDirectory: '', cues: async () => ['album.cue'],
    exists: async name => files.has(name), exact: async name => files.get(name),
    read: file => file.read(), decodeText: bytes => new TextDecoder().decode(bytes), checkpoint: async () => {} })
  t.after(() => discs.dispose())
  const file = await (await discs.filesystem('D'))?.file('SCENE.DAT')
  assert(file)
  assert.equal(file.size, 4 * 2048)
  assert.deepEqual([...(await file.read(2047, 3))], [80, 81, 81])
  assert.equal(readMusic, 0)
})
