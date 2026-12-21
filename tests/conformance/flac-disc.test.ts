import assert from 'node:assert/strict'
import test from 'node:test'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import { isDiscMedium, isDriveMedium } from '../../src/engine/ports/cdda.ts'
import { AudioResourceSources } from '../../src/engine/storage/audio-sources.ts'
import { CddaDiscs, openCddaSelection } from '../../src/engine/storage/cdda.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { cueTrackParts } from '../../src/formats/audio/cue.ts'
import { flacCueTag, parseFlacCdSheet, maxFlacCdSheet } from '../../src/formats/audio/flac-cuesheet.ts'
import { PcmSourceContext } from '../../src/formats/audio/pcm-source.ts'
import { readFlacDisc } from '../../src/formats/audio/flac-source.ts'
import { flacAlbum } from '../helpers/cdda-flac.ts'

const rate = 44100, sector = 588
const memory = (data: Uint8Array) => ({ size: data.length, async read(at: number, length: number) {
  return data.subarray(at, at + length)
} })

test('metaflac CD indices use track offsets, never physical lead-in or a seekpoint', async () => {
  const { bytes, album } = flacAlbum(), reads: [number, number][] = []
  const sheet = await readFlacDisc({ size: bytes.length, async read(at, length) {
    reads.push([at, length]); return bytes.subarray(at, at + length)
  } }, 'album.flac')
  assert(reads.every(([at, length]) => length <= 65536 && at + length <= album.metadata.audioOffset))
  assert.deepEqual(sheet.tracks.map(track => [track.number, track.flags, [...track.indices]]), [
    [1, [], [[0, 0], [1, 6]]],
    [2, ['PRE'], [[0, 2325], [1, 2400], [2, 3385]]],
    [3, [], [[1, 4800]]],
  ])
  assert.deepEqual(cueTrackParts(sheet, 1), [
    { kind: 'file', file: 0, startFrame: 6, endFrame: 2325 },
    { kind: 'file', file: 0, startFrame: 2325, endFrame: 2400, preEmphasis: true },
  ])
  assert.deepEqual(cueTrackParts(sheet, 2), [
    { kind: 'file', file: 0, startFrame: 2400, endFrame: 4800, preEmphasis: true },
  ])
  assert.deepEqual(cueTrackParts(sheet, 3), [{ kind: 'file', file: 0, startFrame: 4800, endFrame: 7200 }])
  for (const number of [0, 4, 170]) assert.equal(cueTrackParts(sheet, number), undefined)
  // A recorder may leave total samples unknown. The same lead-out must
  // then be proven by the CRC-checked last frame, never by its own value.
  const unknown = Buffer.from(bytes)
  unknown.writeBigUInt64BE(unknown.readBigUInt64BE(18) & 0xfffffff000000000n, 18)
  assert.deepEqual(await readFlacDisc(memory(unknown), 'album.flac'), sheet)
  await assert.rejects(readFlacDisc(memory(unknown.subarray(0, -1)), 'album.flac'), /FLAC/)
})

test('an external CUE keeps its own boundaries and a loose FLAC is not an automatic boot candidate', async () => {
  const { bytes } = flacAlbum()
  assert.equal(isDiscMedium('Album.FLAC'), false)
  assert.equal(isDriveMedium('Album.FLAC'), true)
  const cue = Buffer.from('FILE "album.flac" FLAC\nTRACK 01 AUDIO\nINDEX 01 00:01:00\nTRACK 02 AUDIO\nINDEX 01 00:02:00\n')
  const files = new Map<string, Resource>([['music.cue', { name: 'music.cue', size: cue.length, read: async () => cue }],
    ['album.flac', { name: 'album.flac', size: bytes.length, source: memory(bytes),
      async read() { throw new Error('Whole FLAC read') } }]])
  const discs = new CddaDiscs({ currentDirectory: '', exists: async () => false,
    exact: async name => files.get(name), cues: async () => ['music.cue'],
    read: entry => entry.read(), decodeText: data => new TextDecoder().decode(data), checkpoint: async () => {} })
  try {
    const selected = await discs.prepare('D:1')
    assert.deepEqual(selected?.parts, [{ kind: 'file', resource: files.get('album.flac'), encoding: 'encoded',
      startFrame: 75, endFrame: 150 }])
    assert.equal((await discs.prepare('D:3'))?.parts, undefined)
  } finally { discs.dispose() }
})

test('reject malformed FLAC CD tables without confusing ordinary audio or external CUE playback', async () => {
  const { bytes, sheet, album } = flacAlbum()
  const original = bytes.subarray(sheet.offset, sheet.offset + sheet.bytes)
  const first = 396, second = first + 36 + 2 * 12, third = second + 36 + 3 * 12, last = third + 36 + 12
  assert.equal(original.length, last + 36)
  const parse = (value: Uint8Array) => parseFlacCdSheet(value, album.frames, album.file)
  for (const [at, value] of [
    [136, 0], [137, 1], [395, 101], [first + 8, 0], [first + 21, 128], [first + 35, 0],
    [first + 22, 1], [first + 36 + 9, 1], [first + 36 + 8, 2], [first + 48 + 8, 3],
    [second + 8, 1], [second + 35, 101], [third + 44, 0], [last + 8, 255], [last + 35, 1],
  ] as const) {
    const invalid = Buffer.from(original)
    invalid[at] = value
    assert.throws(() => parse(invalid), /FLAC CD cuesheet/, String(at))
  }
  for (const [at, value] of [
    [128, 0n], [128, 88201n], [second, 1n], [second, 0xffffffffffffffffn],
    [second + 36, 588n], [second + 48, 0n], [third, BigInt(40 * rate)], [last, BigInt(95 * rate)],
  ] as const) {
    const invalid = Buffer.from(original)
    invalid.writeBigUInt64BE(value, at)
    assert.throws(() => parse(invalid), /FLAC CD cuesheet/, String(at))
  }
  for (const length of [0, 395, 406, second + 40, third, last + 35])
    assert.throws(() => parse(original.subarray(0, length)), /FLAC CD cuesheet/)
  assert.throws(() => parse(Buffer.concat([original, Buffer.alloc(1)])), /lead-out/)
  const corrupted = Buffer.from(bytes)
  corrupted[sheet.offset + 136] = 0
  await assert.rejects(readFlacDisc(memory(corrupted), album.file), /CD-DA/)
  const ordinary = await openPortablePcmSource(memory(corrupted), { cddaFile: true })
  assert(ordinary)
  try { assert.equal(ordinary.info.sampleCount, album.frames) }
  finally { await ordinary.close() }
  const absent = Buffer.from(bytes)
  absent[sheet.offset - 4] = (absent[sheet.offset - 4]! & 128) | 1
  await assert.rejects(readFlacDisc(memory(absent), album.file), /embedded CD cuesheet/)
})

test('maximum CD index count stays within bounded reads even with large cover art and cancels mid-table', async () => {
  const { bytes } = flacAlbum()
  const prefix = Buffer.from(bytes.subarray(0, 42))
  prefix[4] = 0
  const tracks = 99, points = 100, samples = tracks * points * sector
  prefix.writeBigUInt64BE(((prefix.readBigUInt64BE(18) >> 36n) << 36n) | BigInt(samples), 18)
  const table = Buffer.alloc(4 + maxFlacCdSheet)
  table[0] = 0x85
  table.writeUIntBE(maxFlacCdSheet, 1, 3)
  table.writeBigUInt64BE(88200n, 132)
  table[140] = 128; table[399] = 100
  let at = 400
  for (let t = 0; t <= tracks; t++) {
    table.writeBigUInt64BE(BigInt(t * points * sector), at)
    table[at + 8] = t === tracks ? 170 : t + 1
    table[at + 35] = t === tracks ? 0 : points
    at += 36
    if (t < tracks) for (let i = 0; i < points; i++, at += 12) {
      table.writeBigUInt64BE(BigInt(i * sector), at)
      table[at + 8] = i
    }
  }
  assert.equal(at, table.length)
  const pictureSize = 0xfffffe, begin = prefix.length + 4 + pictureSize
  const calls: [number, number][] = []
  const source = { size: begin + table.length + 1, async read(offset: number, length: number) {
    assert(length <= 65536)
    calls.push([offset, length])
    if (offset < prefix.length) return prefix.subarray(offset, offset + length)
    if (offset === prefix.length && length === 4) return Buffer.from([6, 255, 255, 254])
    assert(offset >= begin && offset + length <= begin + table.length, 'artwork or music payload read')
    return table.subarray(offset - begin, offset - begin + length)
  } }
  const result = await readFlacDisc(source, 'large.flac')
  assert.equal(result.tracks.length, 99)
  assert.equal(result.tracks[98]!.indices.get(99), 9899)
  assert.equal(result.leadOut, 9900)
  assert.deepEqual(calls.filter(([offset]) => offset >= begin + 4).map(row => row[1]), [65536, maxFlacCdSheet - 65536])
  const control = new AbortController()
  await assert.rejects(readFlacDisc({ ...source, async read(offset, length) {
    if (offset === begin + 4) control.abort()
    return source.read(offset, length)
  } }, 'large.flac', { signal: control.signal }), /closed/)
  table.writeUIntBE(maxFlacCdSheet + 1, 1, 3)
  await assert.rejects(readFlacDisc(source, 'large.flac'), /oversized/)
  table[0] = 5; table.writeUIntBE(maxFlacCdSheet, 1, 3)
  await assert.rejects(readFlacDisc({ ...source, size: begin + table.length + 5, async read(offset, length) {
    if (offset === begin + table.length) return Buffer.from([0x85, 0, 0, 0])
    return source.read(offset, length)
  } }, 'duplicate.flac'), /Duplicate/)
})

// Compute a direct-form response from the reference samples. The live
// decoder carries a single transposed state across pages and primes seeks.
function filtered(samples: Float32Array[], begin = 0) {
  const pole = Math.sqrt((1 + (Math.PI * rate * 50e-6) ** 2) / 3)
  const zero = Math.sqrt((1 + (Math.PI * rate * 15e-6) ** 2) / 3)
  return samples.map(raw => {
    const out = raw.slice()
    let previous = 0, result = 0
    for (let i = begin; i < out.length; i++) {
      result = ((1 + zero) * raw[i]! + (1 - zero) * previous + (pole - 1) * result) / (1 + pole)
      previous = raw[i]!
      out[i] = result
    }
    return out
  })
}
function compare(actual: Float32Array[], expected: Float32Array[]) {
  assert.deepEqual(actual.map(plane => plane.length), expected.map(plane => plane.length))
  for (let channel = 0; channel < expected.length; channel++) {
    let worst = 0
    for (let i = 0; i < actual[channel]!.length; i++)
      worst = Math.max(worst, Math.abs(actual[channel]![i]! - expected[channel]![i]!))
    assert(worst < 1e-7, 'Largest error on channel ' + channel + ': ' + worst)
  }
}

test('a bound single-FLAC disc plays exact indexed stereo, switches emphasis in the gap and shares one lease',
  { timeout: 90000 }, async t => {
    const { bytes, windows, album } = flacAlbum()
    const reads: [number, number][] = []
    const name = 'Score/Orchestra.FLAC', resource: Resource = { name, size: bytes.length, source: {
      size: bytes.length, async read(at, length) {
        reads.push([at, length])
        return bytes.subarray(at, at + length)
      },
    }, async read() { throw new Error('Whole-file FLAC read') } }
    const discs = new CddaDiscs({ currentDirectory: '', exists: async () => false, cues: async () => [],
      exact: async path => path.toLowerCase() === name.toLowerCase() ? resource : undefined,
      read: file => file.read(), decodeText: () => { throw new Error('Binary CD sheet treated as text') },
      checkpoint: async () => {},
    }, [{ drive: 'F', cue: name, volumeLabel: 'ORCHESTRA' }])
    const pool = new AudioResourceSources(async () => {})
    try {
      assert.equal(await discs.searchVolume('orchestra'), 'F')
      assert.equal(await discs.filesystem('F'), undefined)
      const first = await discs.prepare('F:1')
      assert(first)
      assert.equal((await discs.prepare('F:170'))?.parts, undefined)
      assert(reads.every(([at, length]) => at + length <= album.metadata.audioOffset))
      assert.equal(reads.filter(([at]) => at === 0).length, 1, 'Index should be shared across track selections')
      for (const number of [1, 2, 3]) {
        const selection = number === 1 ? first : (await discs.prepare('F:' + number))!
        const lease = await openCddaSelection(selection, pool, () => true)
        try {
          assert.deepEqual(pool.inspect(), { leases: 1, bufferedBytes: 0 })
          assert.equal(lease.source.size, bytes.length)
          const pcm = await openCddaPcmSource(lease.source, lease.cdda, {}, openPortablePcmSource)
          try {
            const length = 32 * rate - (number === 1 ? 6 * sector : 0)
            assert.equal(pcm.info.sampleCount, length)
            const reference = windows.get(['first', 'second', 'third'][number - 1]!)!
            if (number === 2) {
              const expected = filtered(reference)
              compare(await pcm.read(0, 8192), expected)
              compare(await pcm.read(1550, 4410), expected.map(plane => plane.slice(1550, 5960)))
            } else assert.deepEqual(await pcm.read(0, 8192), reference)
            if (number === 1) {
              const gap = filtered(windows.get('gap')!, 512)
              compare(await pcm.read(length - 512 - rate, rate + 640), gap)
              compare(await pcm.read(length - 1011, 2000), gap.map(plane => plane.slice(-1011)))
            }
            if (number === 3) assert.deepEqual(await pcm.read(length - 8192, 9000), windows.get('tail'))
            assert.deepEqual((await pcm.read(length, 2)).map(plane => plane.length), [0, 0])
            t.diagnostic(JSON.stringify({ number, length, album: album.sha256, parts: lease.cdda.parts }))
          } finally { await pcm.close() }
        } finally { lease.release() }
        assert.deepEqual(pool.inspect(), { leases: 0, bufferedBytes: 0 })
      }
      assert(reads.every(([, length]) => length <= 65536))
    } finally { pool.dispose(); discs.dispose() }
  })

test('CUESHEET text stays inside its own FLAC and recognizes the independent track layout', async () => {
  const { bytes, tagged, album, sheet } = flacAlbum()
  const contents = await readFlacDisc(memory(tagged), 'live.flac')
  assert.deepEqual(contents.files, [{ name: 'live.flac', type: 'FLAC' }])
  assert.deepEqual(cueTrackParts(contents, 2), [
    { kind: 'file', file: 0, startFrame: 2415, endFrame: 4800, preEmphasis: true },
  ])
  assert.deepEqual(cueTrackParts(contents, 3), [{ kind: 'file', file: 0, startFrame: 4800 }])

  const image = (fields: (string | Buffer)[], binary?: Buffer, mutate?: (payload: Buffer) => void) => {
    const le = (value: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b }
    const header = (type: number, length: number) => {
      const h = Buffer.alloc(4); h[0] = type; h.writeUIntBE(length, 1, 3); return h
    }
    const payload = Buffer.concat([le(3), Buffer.from('tag'), le(fields.length), ...fields.flatMap(field => {
      const data = typeof field === 'string' ? Buffer.from(field) : field
      return [le(data.length), data]
    })])
    mutate?.(payload)
    const info = Buffer.from(bytes.subarray(0, 42))
    info[4] = 0
    return Buffer.concat([info, header(binary ? 4 : 132, payload.length), payload,
      ...(binary ? [header(133, binary.length), binary] : []), bytes.subarray(album.metadata.audioOffset)])
  }
  const tracks = 'TRACK 01 AUDIO\nINDEX 01 00:00:02\n'
  const entry = 'cUesHeet=' + tracks
  const large = image(['ARTIST=' + 'x'.repeat(90000), entry, 'TITLE=score'])
  const reads: [number, number][] = []
  const partial = await readFlacDisc({ size: large.length, async read(at, length) {
    reads.push([at, length]); return large.subarray(at, at + length)
  } }, 'borrowed.flac')
  assert.equal(partial.tracks[0]!.indices.get(1), 2)
  assert(reads.every(([at, length]) => at + length <= 8192 || at >= 90000))
  const single = 'CUESHEET=FILE "../../original.wav" WAVE\n' + tracks
  const bound = await readFlacDisc(memory(image([single])), 'owned.flac')
  assert.deepEqual(bound.files, [{ name: 'owned.flac', type: 'FLAC' }])
  // Split a four-byte code point across two reads of the tag payload.
  const label = 'REM ' + 'a'.repeat(65535 - 3 - 4) + '🎼 曲目\nFILE "音楽.wav" WAVE\n' + tracks
  const splitUtf8 = image(['CUESHEET=\ufeff' + label])
  const payload = splitUtf8.subarray(46, 46 + splitUtf8.readUIntBE(43, 3))
  const context = new PcmSourceContext(memory(payload), {})
  try { assert.equal(await flacCueTag(context, 0, payload.length), label) }
  finally { context.close() }
  assert.deepEqual(await readFlacDisc(memory(splitUtf8), 'owned.flac'), bound)
  const cancelled = new Error('cancel during tag decoding')
  let remaining = 0
  const interrupt = new PcmSourceContext({ size: payload.length, async read(at, length) {
    if (at + length === payload.length) remaining = 2 // end of read, then decoder yield
    return payload.subarray(at, at + length)
  } }, { checkpoint() { if (remaining && !--remaining) throw cancelled } })
  try { await assert.rejects(flacCueTag(interrupt, 0, payload.length), (e) => e === cancelled) }
  finally { interrupt.close() }
  for (const tail of [[0xf0, 0x9f, 0x8e], [0xc0, 0x80], [0xed, 0xa0, 0x80]]) {
    const field = Buffer.concat([Buffer.from(entry + 'REM '), Buffer.from(tail)])
    await assert.rejects(readFlacDisc(memory(image([field])), 'bad.flac'), /CUESHEET tag must be UTF-8/)
  }
  for (const fields of [[entry, entry], [single + 'FILE "other.wav" WAVE\nTRACK 02 AUDIO\nINDEX 01 00:00:00\n'],
    ['CUESHEET=TRACK 01 MODE1/2352\nINDEX 01 00:00:00\n'], ['CUESHEET=TRACK 01 AUDIO\nINDEX 01 01:36:00\n'],
    [Buffer.concat([Buffer.from('CUESHEET='), Buffer.from([0xff])])], ['CUESHEET=' + 'x'.repeat(1048577)]])
    await assert.rejects(readFlacDisc(memory(image(fields)), 'bad.flac'), /FLAC CD cuesheet/)
  await assert.rejects(readFlacDisc(memory(image([entry], undefined, data => data.writeUInt32LE(0xffffffff, 0))), 'bad.flac'),
    /truncated comment/)
  const native = Buffer.from(bytes.subarray(sheet.offset, sheet.offset + sheet.bytes))
  const preferred = await readFlacDisc(memory(image([entry], native)), 'both.flac')
  assert.equal(preferred.tracks[0]!.indices.get(1), 6)
  native[136] = 0
  await assert.rejects(readFlacDisc(memory(image([entry], native)), 'both.flac'), /CD-DA/)
})
