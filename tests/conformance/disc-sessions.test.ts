import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { cueTrackParts } from '../../src/formats/audio/cue.ts'
import { parseCloneCd } from '../../src/formats/disc/ccd.ts'
import { readNeroLayout } from '../../src/formats/disc/nrg.ts'
import { openDiscFilesystem } from '../../src/formats/disc/filesystem.ts'
import { readDiscVolumeLabel } from '../../src/formats/disc/volume-label.ts'
import { sessionVolume } from '../../src/formats/disc/session-volume.ts'
import { discSessions } from '../helpers/disc-sessions.ts'
import { sessionLayout as layout, sessionSource as input } from '../helpers/session-sources.ts'

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
test('isoinfo and Linux read back the same project in each original and appended Joliet directory', () => {
  const { manifest } = discSessions(false, 'ETNF')
  const root = new URL('../../out/verification/disc-volumes/sessions/', import.meta.url)
  const base = readFileSync(new URL('base.iso', root))
  const expected = [{ lba: 0, readback: manifest.original, mode: 'base' }, ...manifest.images]
  assert.equal(manifest.directories.length, expected.length)
  for (const [index, { lba, readback, mode }] of expected.entries()) {
    const record = manifest.directories[index]!
    assert.equal(record.lba, lba)
    // Reconstruct the exact bytes seen by each reader from the two original
    // recordings. Only the descriptor set may differ, never inherited data.
    const track = readFileSync(new URL(mode + '.iso', root))
    const disc = Buffer.alloc(lba * 2048 + track.length)
    if (mode === 'source') base.copy(disc)
    track.copy(disc, lba * 2048)
    assert.equal(hash(disc), record.originalSha256)
    assert(Number.isInteger(record.descriptorSectors) && record.descriptorSectors >= 3 && record.descriptorSectors <= 64)
    const descriptors = track.subarray(16 * 2048, (16 + record.descriptorSectors) * 2048)
    assert.equal(descriptors[0], 1)
    assert.equal(descriptors.at(-2048), 255)
    assert.equal(hash(descriptors), record.descriptorSha256)
    descriptors.copy(disc, 16 * 2048)
    assert.equal(hash(disc), record.isoinfoImageSha256)
    assert.deepEqual(record.kernel, readback)
    assert.equal(record.kernelComplete, true)
    assert.deepEqual(record.isoinfo, readback, JSON.stringify({ lba, listing: record.listing }))
    assert.equal(record.isoinfoComplete, true)
  }
  assert.equal(manifest.kernelComplete, true)
  assert.equal(manifest.isoinfoComplete, true)
  assert.equal(manifest.complete, true)
})

for (const format of ['CCD', 'full CCD', 'DAOX', 'DAOI', 'ETNF', 'ETN2'] as const)
  for (const binary of [false, true]) test(`${format} ${binary ? 'CD Extra' : 'appended chapter'} reads old and new extents from the latest Joliet namespace`, async t => {
    const game = discSessions(binary, format), { row } = game, reads: number[][] = [],
      { sheet, open } = await layout(game.tracks, reads), music = binary ? 1 : 2,
      volume = await sessionVolume(sheet, open), { track, source } = volume
    assert.deepEqual(sheet.tracks.map(t => t.recording?.session), binary ? [1, 2] : [1, 1, 2])
    assert.deepEqual(sheet.tracks.map(t => t.recording?.lba), binary ? [0, row.lba] : [0, row.audioLba, row.lba])
    assert.equal(track.session?.lba, row.lba)
    assert.equal(source.size, row.lba * 2048 + row.bytes)
    assert.equal(await readDiscVolumeLabel(source, track), 'KRKR_STORY')
    assert.equal(cueTrackParts(sheet, music + 1), undefined)
    const parts = cueTrackParts(sheet, music)!
    assert.equal(parts.length, 1)
    const part = parts[0]!
    assert(part.kind === 'file')
    assert.equal(part.endFrame! - part.startFrame, 300, 'Music ends at the session lead-out')
    const before = reads.length
    for (const sector of [row.audioLba, row.leadOut, row.lba - 1])
      await assert.rejects(source.read(sector * 2048, 16), /outside a recorded data track/)
    await assert.rejects(source.read(row.lba * 2048 - 1, 2), /outside a recorded data track/)
    if (!binary) await assert.rejects(source.read(row.baseBytes - 3, 8), /outside a recorded data track/)
    assert.equal(reads.length, before, 'No reads in audio or inter-session gaps')
    const fs = await openDiscFilesystem(source, track)
    assert(fs)
    const root = await fs.list('discgame')
    assert(root?.some(item => item.name.toLowerCase() === 'data.xp3'))
    assert.equal(!!(await fs.file('DiscGame/Inherited.tjs')), !binary)
    const hashes: Record<string, string> = {}
    for (const [name, expected] of Object.entries(row.readback)) {
      const file = await fs.file(name)
      assert(file, name)
      const bytes = await file.read(0, file.size)
      assert.equal(hash(bytes), expected, name)
      hashes[name] = hash(bytes)
      if (name === 'DiscGame/data.xp3') {
        assert.equal(!!file.borrowBlob, !format.includes('CCD'))
        if (file.borrowBlob) {
          const view = await file.borrowBlob(1511, 3000)
          assert.deepEqual(new Uint8Array(await view.arrayBuffer()), bytes.slice(1511, 4511))
        }
      }
    }
    assert(reads.every(([, length]) => length! <= 65536))
    if (format.includes('CCD')) {
      const first = row.audioLba * 2352, limit = (format === 'CCD' ? row.leadOut + 150 : row.lba) * 2352
      assert(reads.every(([at, length]) => at! + length! <= first || at! >= limit), 'Data reads exclude CDDA and gaps')
    }
    t.diagnostic(JSON.stringify({ format, binary, row, hashes, reads: reads.length, parts }))
  })

test('CloneCD requires an ordered complete TOC and unambiguous recorded length for each session', async () => {
  const { tracks } = discSessions(false, 'CCD'), descriptor = tracks[0]!.buffer.toString(), image = input(tracks[1]!.buffer)
  for (const bad of [
    descriptor.replace('Sessions=2', 'Sessions=3'),
    descriptor.replace('Session=2', 'Session=1'),
    descriptor.replace('Point=162', 'Point=160'),
    descriptor.replace('Point=3', 'Point=2'),
    descriptor.replace('INDEX 1=150\r\n', 'INDEX 1=149\r\n'),
    descriptor.replace('INDEX 0=0\r\nINDEX 1=150', 'INDEX 0=151\r\nINDEX 1=150'),
  ]) {
    assert.notEqual(bad, descriptor)
    await assert.rejects(parseCloneCd(bad, 'Append.img', image), /Invalid CloneCD/)
  }
  await assert.rejects(parseCloneCd(descriptor, 'Append.img', { ...image, size: image.size - 2352 }), /session/)
})

test('Nero rejects overlapping session tables, inconsistent counts and a missing absolute DAO start', async () => {
  const bytes = discSessions(false, 'DAOX').tracks[0]!.buffer
  for (const damage of ['overlap', 'count', 'address', 'number']) {
    const broken = Buffer.from(bytes), second = broken.lastIndexOf('DAOX') + 8
    if (damage === 'overlap') broken.writeBigUInt64BE(0n, second + 22 + 18)
    if (damage === 'count') broken.writeUInt32BE(2, broken.lastIndexOf('SINF') + 8)
    if (damage === 'address') broken.write('JUNK', broken.lastIndexOf('CUEX'))
    if (damage === 'number') broken[second + 20] = broken[second + 21] = 2
    await assert.rejects(readNeroLayout(input(broken)), /Invalid Nero/)
  }
})

test('damaged current descriptors and gap-pointing directory records never select an older ISO', async () => {
  for (const damage of ['signature', 'extent', 'absolute-size'] as const) {
    const { row, tracks } = discSessions(false, 'ETN2')
    const image = tracks[0]!.buffer, table = image.lastIndexOf('ETN2') + 8,
      start = Number(image.readBigUInt64BE(table))
    assert.equal(image.toString('ascii', start + 16 * 2048 + 1, start + 16 * 2048 + 6), 'CD001')
    for (const sector of [16, 17]) {
      const at = start + sector * 2048
      if (damage === 'signature') image[at + 1] = 0
      else {
        const field = damage === 'extent' ? 158 : 80, value = damage === 'extent' ? row.audioLba : row.lba + row.bytes / 2048
        image.writeUInt32LE(value, at + field); image.writeUInt32BE(value, at + field + 4)
      }
    }
    const { sheet, open } = await layout(tracks), { source, track } = await sessionVolume(sheet, open)
    if (damage === 'extent') await assert.rejects(openDiscFilesystem(source, track), /outside a recorded data track/)
    else if (damage === 'signature') {
      assert.equal(await readDiscVolumeLabel(source, track), undefined)
      assert.equal(await openDiscFilesystem(source, track), undefined)
    } else {
      const file = await (await openDiscFilesystem(source, track))?.file('DiscGame/data.xp3')
      assert(file)
      assert.equal(hash(await file.read(0, file.size)), row.readback['DiscGame/data.xp3'])
    }
  }
})

test('three recorded sessions keep physical indexes, pregaps and the latest data start distinct', async () => {
  // The IMG omits both lead-outs. Its first data track begins after two
  // stored pregap sectors. The final session is a short audio-only bonus.
  const physical = [0, 5, 9], disc = [0, 11503, 18407], ends = [3, 11506, 18411]
  for (const addressing of ['session', 'image', 'disc']) {
    const lines = ['[CloneCD]', 'Version=3', '[Disc]', 'Sessions=3']
    for (let i = 0; i < 3; i++) {
      const gap = i === 0 ? 0 : i === 1 ? 2 : 1, index = addressing === 'session' ? gap
        : addressing === 'image' ? physical[i]! : disc[i]!
      lines.push(`[Entry ${i * 2}]`, 'Session=' + (i + 1), 'Point=' + (i + 1), 'Control=' + (i === 1 ? 4 : 0),
        'PLBA=' + disc[i], `[Entry ${i * 2 + 1}]`, 'Session=' + (i + 1), 'Point=0xa2', 'PLBA=' + ends[i],
        `[TRACK ${i + 1}]`, 'INDEX 00=' + (index - gap), 'INDEX 01=' + index)
    }
    const bytes = Buffer.alloc(13 * 2352)
    for (let frame = 5; frame < 8; frame++) {
      const pos = frame * 2352
      bytes.fill(255, pos + 1, pos + 11); bytes[pos + 15] = 1; bytes[pos + 16] = frame
    }
    const source = input(bytes), sheet = await parseCloneCd(lines.join('\n'), 'bonus.img', source)
    assert.deepEqual(sheet.tracks.map(t => t.indices.get(1)), physical)
    assert.deepEqual(cueTrackParts(sheet, 1), [{ kind: 'file', file: 0, startFrame: 0, endFrame: 3 }])
    assert.deepEqual(cueTrackParts(sheet, 3), [{ kind: 'file', file: 0, startFrame: 9, endFrame: 13 }])
    const volume = await sessionVolume(sheet, async () => source)
    assert.equal(volume.track.session?.lba, disc[1])
    assert.deepEqual(await volume.source.read(11504 * 2048, 1), Uint8Array.of(6))
  }
})
