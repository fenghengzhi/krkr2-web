import assert from 'node:assert/strict'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import type { DiscVolumeTrack } from '../../src/formats/disc/volume-label.ts'

// Independent author bytes: ECMA-167 3/7.2, 3/10, 4/12, 4/14; OSTA UDF
// 1.02 2.1.1 (CS0). No production descriptor/writer or parsing helper is used.
// https://ecma-international.org/wp-content/uploads/ECMA-167_2nd_edition_december_1994.pdf
// https://ecma-international.org/wp-content/uploads/ECMA_TR-112-7_1st_edition_december_2023.pdf
export const blockSize = 2048, partitionStart = 320,
  ascii = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0)),
  dataView = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  track = (first = 0, bytes = 2048, payload = 0): DiscVolumeTrack => ({ file: 'story.udf', first, layout: { bytes, payload } })

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) { result.set(part, at); at += part.length }
  return result
}
export function cs0(value: string, wide = false): Uint8Array {
  const bytes = new Uint8Array(1 + value.length * (wide ? 2 : 1)); bytes[0] = wide ? 16 : 8
  for (let i = 0; i < value.length; i++) {
    if (wide) dataView(bytes).setUint16(1 + i * 2, value.charCodeAt(i))
    else bytes[1 + i] = value.charCodeAt(i)
  }
  return bytes
}
export function dstring(bytes: Uint8Array, at: number, length: number, text: string, wide = false) {
  const value = cs0(text, wide); assert(value.length < length)
  bytes.set(value, at); bytes[at + length - 1] = value.length
}
export function charset(bytes: Uint8Array, at: number) { bytes.set(ascii('OSTA Compressed Unicode'), at + 1) }
export function entity(bytes: Uint8Array, at: number, value: string) { bytes.set(ascii(value), at + 1) }
export function timestamp(bytes: Uint8Array, at: number) {
  const view = dataView(bytes)
  view.setUint16(at, 0x1000, true); view.setUint16(at + 2, 2020, true); bytes[at + 4] = 1; bytes[at + 5] = 1
}
export function descriptor(id: number, location: number, bytes: Uint8Array, version = 2): Uint8Array {
  const view = dataView(bytes)
  view.setUint16(0, id, true); view.setUint16(2, version, true); view.setUint16(6, 1, true)
  view.setUint16(10, bytes.length - 16, true); view.setUint32(12, location, true)
  let crc = 0
  for (let i = 16; i < bytes.length; i++) {
    crc ^= bytes[i]! << 8
    for (let bit = 0; bit < 8; bit++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 65535
  }
  view.setUint16(8, crc, true)
  bytes[4] = 0
  for (let i = 0; i < 16; i++) if (i !== 4) bytes[4] = (bytes[4]! + bytes[i]!) & 255
  return bytes
}
export function longAd(length: number, block: number, kind = 0, partition = 0): Uint8Array {
  const bytes = new Uint8Array(16), view = dataView(bytes)
  view.setUint32(0, length + kind * 0x40000000, true); view.setUint32(4, block, true); view.setUint16(8, partition, true)
  return bytes
}
export function shortAd(length: number, block: number, kind = 0): Uint8Array {
  return longAd(length, block, kind).slice(0, 8)
}
export function fileEntry(block: number, size: number, allocations: Uint8Array, format: 0 | 1 | 3, directory = false, links = 1,
  recordedBlocks = format === 3 ? 0 : Math.ceil(size / blockSize)): Uint8Array {
  const bytes = new Uint8Array(176 + allocations.length), view = dataView(bytes)
  assert(bytes.length <= blockSize)
  view.setUint16(20, 4, true); view.setUint16(24, 1, true); bytes[27] = directory ? 4 : 5
  view.setUint16(34, format, true); view.setUint32(36, 0xffffffff, true); view.setUint32(40, 0xffffffff, true)
  view.setUint32(44, 0x14a5, true); view.setUint16(48, links, true); view.setBigUint64(56, BigInt(size), true)
  view.setBigUint64(64, BigInt(recordedBlocks), true)
  for (const at of [72, 84, 96]) timestamp(bytes, at)
  view.setUint32(108, 1, true); entity(bytes, 128, '*KRKR authored fixture')
  view.setBigUint64(160, BigInt(block + 16), true); view.setUint32(172, allocations.length, true)
  bytes.set(allocations, 176)
  return descriptor(261, block, bytes)
}
// ECMA-167 third edition 4/14.17 adds Object Size and Creation Date before
// the allocation fields. It is not the 176-byte File Entry layout.
export function extendedEntry(block: number, size: number, allocations: Uint8Array, format: 1 | 3, directory = false): Uint8Array {
  const bytes = new Uint8Array(216 + allocations.length), view = dataView(bytes)
  view.setUint16(20, 4, true); view.setUint16(24, 1, true); bytes[27] = directory ? 4 : 5
  view.setUint16(34, format, true); view.setUint32(36, 0xffffffff, true); view.setUint32(40, 0xffffffff, true)
  view.setUint32(44, 0x14a5, true); view.setUint16(48, 1, true)
  view.setBigUint64(56, BigInt(size), true); view.setBigUint64(64, BigInt(size), true)
  view.setBigUint64(72, BigInt(format === 3 ? 0 : Math.ceil(size / blockSize)), true)
  for (const at of [80, 92, 104, 116]) timestamp(bytes, at)
  view.setUint32(128, 1, true); entity(bytes, 168, '*KRKR authored fixture')
  view.setBigUint64(200, BigInt(block + 16), true); view.setUint32(212, allocations.length, true)
  bytes.set(allocations, 216)
  return descriptor(266, block, bytes, 3)
}
export interface Entry { name: string; icb: number; partition?: number; directory?: boolean; wide?: boolean; deleted?: boolean; version?: number; pair?: boolean }
export function directoryBytes(block: number, parent: number, entries: readonly Entry[], inline = false, partition = 0, tagVersion = 2, parentPair = false): Uint8Array {
  const parts: Uint8Array[] = []
  let offset = inline ? 176 : 0
  for (const entry of [{ name: '', icb: parent, directory: true, partition, pair: parentPair }, ...entries]) {
    const name = entry.name ? cs0(entry.name, entry.wide) : new Uint8Array(),
      bytes = new Uint8Array(Math.ceil((38 + name.length) / 4) * 4), view = dataView(bytes)
    view.setUint16(16, entry.version ?? 1, true)
    bytes[18] = (entry.directory ? 2 : 0) | (!entry.name ? 8 : 0) | (entry.deleted ? 4 : 0)
    bytes[19] = name.length; bytes.set(longAd(entry.pair ? 2 * blockSize : blockSize, entry.icb, 0, entry.partition ?? partition), 20); bytes.set(name, 38)
    parts.push(descriptor(257, block + Math.floor(offset / blockSize), bytes, tagVersion)); offset += bytes.length
  }
  return concat(parts)
}

export function image(blocks = 1024, label = 'STORY_DISC', wideLabel = false) {
  const regions = new Map<number, Uint8Array>(), reads: [number, number][] = [],
    put = (block: number, bytes: Uint8Array) => { regions.set(block * blockSize, bytes) },
    putFile = (block: number, bytes: Uint8Array) => put(partitionStart + block, bytes)
  for (const [block, id] of [[16, 'BEA01'], [17, 'NSR02'], [18, 'TEA01']] as const) {
    const bytes = new Uint8Array(blockSize); bytes.set(ascii(id), 1); bytes[6] = 1; put(block, bytes)
  }
  for (const block of [256, blocks - 257, blocks - 1]) {
    const bytes = new Uint8Array(512), view = dataView(bytes)
    view.setUint32(16, 4 * blockSize, true); view.setUint32(20, 257, true)
    view.setUint32(24, 4 * blockSize, true); view.setUint32(28, 270, true)
    put(block, descriptor(2, block, bytes))
  }
  for (const base of [257, 270]) {
    const primary = new Uint8Array(512), pv = dataView(primary)
    pv.setUint32(16, 1, true); dstring(primary, 24, 32, 'STORY_DISC'); pv.setUint16(56, 1, true); pv.setUint16(58, 1, true)
    pv.setUint16(60, 2, true); pv.setUint16(62, 3, true); pv.setUint32(64, 1, true); pv.setUint32(68, 1, true)
    dstring(primary, 72, 128, '0000000000000001STORY'); charset(primary, 200); charset(primary, 264)
    timestamp(primary, 376); entity(primary, 388, '*KRKR authored fixture')
    put(base, descriptor(1, base, primary))
    const partition = new Uint8Array(512), pd = dataView(partition)
    pd.setUint32(16, 2, true); pd.setUint16(20, 1, true); pd.setUint16(22, 7, true)
    entity(partition, 24, '+NSR02'); pd.setUint32(184, 1, true)
    pd.setUint32(188, partitionStart, true); pd.setUint32(192, blocks - partitionStart - 300, true)
    entity(partition, 196, '*KRKR authored fixture'); put(base + 1, descriptor(5, base + 1, partition))
    const logical = new Uint8Array(446), lv = dataView(logical)
    lv.setUint32(16, 3, true); charset(logical, 20); dstring(logical, 84, 128, label, wideLabel)
    lv.setUint32(212, blockSize, true); entity(logical, 216, '*OSTA UDF Compliant'); lv.setUint16(240, 0x102, true)
    logical.set(longAd(blockSize, 0), 248); lv.setUint32(264, 6, true); lv.setUint32(268, 1, true)
    entity(logical, 272, '*KRKR authored fixture'); lv.setUint32(432, 2 * blockSize, true); lv.setUint32(436, 280, true)
    logical.set(Uint8Array.of(1, 6, 1, 0, 7, 0), 440); put(base + 2, descriptor(6, base + 2, logical))
    put(base + 3, descriptor(8, base + 3, new Uint8Array(512)))
  }
  const integrity = new Uint8Array(134), iv = dataView(integrity)
  timestamp(integrity, 16); iv.setUint32(28, 1, true); iv.setBigUint64(40, 256n, true)
  iv.setUint32(72, 1, true); iv.setUint32(76, 46, true); iv.setUint32(80, 0, true)
  iv.setUint32(84, blocks - partitionStart - 300, true); entity(integrity, 88, '*KRKR authored fixture')
  iv.setUint16(128, 0x102, true); iv.setUint16(130, 0x102, true); iv.setUint16(132, 0x102, true)
  put(280, descriptor(9, 280, integrity)); put(281, descriptor(8, 281, new Uint8Array(512)))
  const fileSet = new Uint8Array(512), fv = dataView(fileSet)
  timestamp(fileSet, 16); fv.setUint16(28, 3, true); fv.setUint16(30, 3, true)
  fv.setUint32(32, 1, true); fv.setUint32(36, 1, true); charset(fileSet, 48); charset(fileSet, 240)
  dstring(fileSet, 112, 128, label, wideLabel); dstring(fileSet, 304, 32, 'STORY')
  fileSet.set(longAd(blockSize, 1), 400); entity(fileSet, 416, '*OSTA UDF Compliant'); fv.setUint16(440, 0x102, true)
  putFile(0, descriptor(256, 0, fileSet))
  const source: ByteSource = { size: blocks * blockSize, async read(offset, length) {
    assert(offset >= 0 && length >= 0 && offset + length <= blocks * blockSize)
    assert(length <= 65536, 'The source is read in bounded sector batches')
    reads.push([offset, length]); const bytes = new Uint8Array(length)
    for (const [start, region] of regions) {
      const from = Math.max(start, offset), to = Math.min(start + region.length, offset + length)
      if (from < to) bytes.set(region.subarray(from - start, to - start), from - offset)
    }
    return bytes
  } }
  function root(entries: readonly Entry[]) {
    const bytes = directoryBytes(1, 1, entries, true)
    putFile(1, fileEntry(1, bytes.length, bytes, 3, true))
  }
  return { source, reads, regions, put, putFile, root }
}

// OSTA UDF 1.50/2.01 §§2.2.8, 2.2.10, 2.3.1.3. Virtual descriptor tags
// carry virtual locations; the VAT ICB itself carries its physical-partition
// location and ends the transaction. The 1.50 label EA follows the erratum's
// LVExtensionEA (also documented in the independent udftools osta_udf.h).
// https://13thmonkey.org/documentation/UDF/udf201.pdf
export function vatImage(revision: 0x150 | 0x201, binary = false, controls = '') {
  const disc = image(1024, 'VAT_ORIGINAL'), tagVersion = revision === 0x150 ? 2 : 3,
    oldLast = 735, latestLast = 1023, capacity = 2048, sector = (block: number) => block * blockSize,
    program = ascii(`System.exitOnNoWindowStartup=false;
var vatChapter=Scripts.evalStorage("chapter.tjs");
var vatPhysical=[].load("G:/Physical.txt").join("");
function vatSave(route=7){var b=%[];b.chapter=vatChapter;b.route=route;(Dictionary.saveStruct incontextof b)(System.dataPath+"vat-slot.tjs");}
function vatLoad(){var b=Scripts.evalStorage(System.dataPath+"vat-slot.tjs");return [b.chapter,b.route].join("|");}
` + controls), startup = ascii(binary
      ? 'Scripts.compileStorage("game.tjs",System.dataPath+"vat.cjs",false,true,false);Scripts.execStorage(System.dataPath+"vat.cjs");'
      : 'Scripts.execStorage("game.tjs");'), shared = new Uint8Array(blockSize).fill(17)
  disc.regions.get(sector(17))!.set(ascii(revision === 0x150 ? 'NSR02' : 'NSR03'), 1)
  // Separate 16-sector descriptor sequences precede the physical partition.
  // Its declared capacity deliberately exceeds the recorded image length.
  for (const at of [256, 767]) {
    const anchor = new Uint8Array(512), view = dataView(anchor)
    view.setUint32(16, 16 * blockSize, true); view.setUint32(20, 257, true)
    view.setUint32(24, 16 * blockSize, true); view.setUint32(28, 288, true)
    disc.put(at, descriptor(2, at, anchor, tagVersion))
  }
  const primary = disc.regions.get(sector(257))!.slice(), physical = disc.regions.get(sector(258))!.slice(),
    originalLogical = disc.regions.get(sector(259))!.slice(), fileSet = disc.regions.get(sector(partitionStart))!.slice()
  dataView(physical).setUint32(184, 2, true); dataView(physical).setUint32(192, capacity, true)
  physical.set(ascii(revision === 0x150 ? '+NSR02' : '+NSR03'), 25)
  for (const base of [257, 288]) {
    disc.put(base, descriptor(1, base, primary.slice(), tagVersion))
    disc.put(base + 1, descriptor(5, base + 1, physical.slice(), tagVersion))
    const logical = new Uint8Array(510), view = dataView(logical), at = 446
    logical.set(originalLogical); logical.set(longAd(blockSize, 0, 0, 1), 248)
    view.setUint16(240, revision, true); view.setUint32(264, 70, true); view.setUint32(268, 2, true)
    view.setUint32(436, 304, true)
    logical[at] = 2; logical[at + 1] = 64; entity(logical, at + 4, '*UDF Virtual Partition')
    view.setUint16(at + 28, revision, true); view.setUint16(at + 36, 1, true); view.setUint16(at + 38, 7, true)
    disc.put(base + 2, descriptor(6, base + 2, logical, tagVersion))
    const information = new Uint8Array(512), iv = dataView(information)
    iv.setUint32(16, 4, true); entity(information, 20, '*UDF LV Info'); iv.setUint16(44, revision, true)
    charset(information, 52); dstring(information, 116, 128, 'VAT_ORIGINAL'); entity(information, 352, '*KRKR authored fixture')
    disc.put(base + 3, descriptor(4, base + 3, information, tagVersion))
    disc.put(base + 4, descriptor(8, base + 4, new Uint8Array(512), tagVersion))
  }
  const integrity = new Uint8Array(142), iv = dataView(integrity)
  timestamp(integrity, 16); iv.setUint32(28, 0, true); iv.setBigUint64(40, 256n, true)
  iv.setUint32(72, 2, true); iv.setUint32(76, 46, true)
  for (const at of [80, 84, 92]) iv.setUint32(at, 0xffffffff, true)
  iv.setUint32(88, capacity, true); entity(integrity, 96, '*KRKR authored fixture')
  iv.setUint32(128, 5, true); iv.setUint32(132, 2, true)
  for (const at of [136, 138, 140]) iv.setUint16(at, revision, true)
  disc.put(304, descriptor(9, 304, integrity, tagVersion))
  disc.put(305, descriptor(8, 305, new Uint8Array(512), tagVersion))
  disc.regions.delete(sector(partitionStart))
  fileSet.set(longAd(blockSize, 1, 0, 1), 400); dataView(fileSet).setUint16(440, revision, true)
  const fe = (block: number, size: number, ad: Uint8Array, format: 0 | 1 | 3, directory = false) =>
    descriptor(261, block, fileEntry(block, size, ad, format, directory), tagVersion)
  // A physical ICB can reference virtual data; this same descriptor is valid
  // in both transactions. A separate mixed file uses physical then virtual ADs.
  const physicalText = ascii('physical-one')
  disc.putFile(200, fe(200, physicalText.length, longAd(physicalText.length, 12, 0, 1), 1))
  disc.putFile(210, shared)
  const versions: { source: ByteSource; chapter: string; label: string; chapterBytes: Uint8Array;
    physicalText: Uint8Array; mixed: Uint8Array; mapping: number[]; last: number }[] = []
  for (const [index, [start, end, suffix]] of ([[20, oldLast, 'one'], [500, latestLast, 'two']] as const).entries()) {
    const current = index === 1,
      mapping = Array.from({ length: 16 }, (_, n) => n < 14 ? start + n : 0xffffffff),
      chapter = 'chapter-' + suffix, chapterBytes = ascii(' '.repeat(blockSize) + JSON.stringify(chapter)),
      physicalBytes = ascii('physical-' + suffix), mixedTail = ascii((current ? 'new' : 'old') + '-mixed-end'),
      label = revision === 0x150 && !current ? 'VAT_ORIGINAL' : 'VAT_CHAPTER_' + suffix.toUpperCase(),
      putVirtual = (n: number, bytes: Uint8Array) => disc.putFile(mapping[n]!, bytes)
    mapping[8] = start + 40; mapping[9] = start + 60; mapping[11] = start + 70; mapping[12] = start + 80
    const root = directoryBytes(2, 1, [{ name: 'Data', icb: 3, directory: true },
      { name: 'Mixed.bin', icb: 10 }, { name: 'Physical.txt', icb: 200, partition: 0 }], false, 1, tagVersion),
      data = directoryBytes(4, 1, [{ name: 'startup.tjs', icb: 5 }, { name: 'chapter.tjs', icb: 7 },
        { name: 'game.tjs', icb: 13 }], false, 1, tagVersion)
    putVirtual(0, descriptor(256, 0, fileSet.slice(), tagVersion))
    putVirtual(1, fe(1, root.length, shortAd(root.length, 2), 0, true)); putVirtual(2, root)
    putVirtual(3, fe(3, data.length, shortAd(data.length, 4), 0, true)); putVirtual(4, data)
    putVirtual(5, fe(5, startup.length, shortAd(startup.length, 6), 0)); putVirtual(6, startup)
    putVirtual(7, fe(7, chapterBytes.length, longAd(chapterBytes.length, 8, 0, 1), 1))
    putVirtual(8, chapterBytes.slice(0, blockSize)); putVirtual(9, chapterBytes.slice(blockSize))
    putVirtual(10, fe(10, shared.length + mixedTail.length,
      concat([longAd(shared.length, 210, 0, 0), longAd(mixedTail.length, 11, 0, 1)]), 1))
    putVirtual(11, mixedTail); putVirtual(12, physicalBytes); putVirtual(13, fe(13, program.length, program, 3))
    const tableBytes = new Uint8Array(mapping.length * 4)
    for (const [n, physical] of mapping.entries()) dataView(tableBytes).setUint32(n * 4, physical, true)
    const block = end - partitionStart, previous = current ? oldLast - partitionStart : 0xffffffff
    let vat: Uint8Array, icb: Uint8Array
    if (revision === 0x150) {
      const trailer = new Uint8Array(36)
      entity(trailer, 0, '*UDF Virtual Alloc Tbl'); dataView(trailer).setUint16(24, revision, true)
      dataView(trailer).setUint32(32, previous, true); vat = concat([tableBytes, trailer])
      icb = fileEntry(block, vat.length, vat, 3); icb[27] = 0
      if (current) {
        const attributes = new Uint8Array(220), ea = dataView(attributes), at = 24
        ea.setUint32(16, at, true); ea.setUint32(20, 0xffffffff, true)
        descriptor(262, block, attributes.subarray(0, at))
        ea.setUint32(at, 2048, true); attributes[at + 4] = 1; ea.setUint32(at + 8, 196, true)
        ea.setUint32(at + 12, 146, true); entity(attributes, at + 16, '*UDF VAT LVExtension')
        let checksum = 0; for (const byte of attributes.subarray(at, at + 48)) checksum += byte
        ea.setUint16(at + 48, checksum, true); ea.setBigUint64(at + 50, BigInt(block + 16), true)
        ea.setUint32(at + 58, 5, true); ea.setUint32(at + 62, 2, true); dstring(attributes, at + 66, 128, label)
        const withLabel = new Uint8Array(icb.length + attributes.length)
        withLabel.set(icb.subarray(0, 176)); withLabel.set(attributes, 176); withLabel.set(vat, 176 + attributes.length)
        dataView(withLabel).setUint32(168, attributes.length, true); icb = withLabel
      }
    } else {
      const header = new Uint8Array(152), view = dataView(header)
      view.setUint16(0, header.length, true); dstring(header, 4, 128, label)
      view.setUint32(132, previous, true); view.setUint32(136, 5, true); view.setUint32(140, 2, true)
      for (const at of [144, 146, 148]) view.setUint16(at, revision, true)
      vat = concat([header, tableBytes]); disc.putFile(block - 1, vat)
      icb = extendedEntry(block, vat.length, longAd(vat.length, block - 1, 0, 0), 1); icb[27] = 248
    }
    disc.putFile(block, descriptor(revision === 0x150 ? 261 : 266, block, icb, tagVersion))
    const size = sector(end + 1), source: ByteSource = { size, async read(at, length) {
      assert(at + length <= size, 'A transaction cannot read a future append')
      return disc.source.read(at, length)
    } }
    versions.push({ source, chapter, label, chapterBytes, physicalText: physicalBytes,
      mixed: concat([shared, mixedTail]), mapping, last: end })
  }
  return { ...disc, versions }
}
