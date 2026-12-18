import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

interface UdfImage {
  name: string
  mode: 'source' | 'bytecode'
  revision: string
  volume: string
  bytes: number
  sha256: string
  complete: boolean
  layout: { blockSize: number; revision: number; partitionMapTypes: number[]; isoDescriptors: number }
  files: Array<{ name: string; bytes: number; sha256: string }>
  kernelReadback: boolean
  sevenZipReadback: boolean
  remapping?: { packetBlocks: number; originalPacketCleared: boolean; originalPacketSha256: string; mappedPacketSha256: string;
    originalLogicalPacket: number; originalPhysicalPacket: number; mappedPhysicalPacket: number; fsdLogicalBlock: number;
    tables: Array<{ location: number; sha256Before: string; sha256After: string }> }
}
interface UdfManifest { schema: 1; commit: string; complete: boolean; images: UdfImage[] }

/** These are original mkudffs + Linux-written UDF-only files, independently
 * extracted by the kernel and 7-Zip on the hosted authoring runner. */
export function udfGameDisc(binary: boolean) {
  const base = new URL('../../out/verification/disc-volumes/', import.meta.url),
    manifest = JSON.parse(readFileSync(new URL('udf-manifest.json', base), 'utf8')) as UdfManifest,
    name = binary ? 'boot-udf201-bytecode.iso' : 'boot-udf102-source.iso',
    row = manifest.images.find((image) => image.name === name)
  if (manifest.schema !== 1 || !manifest.complete || !row?.complete || !row.kernelReadback || !row.sevenZipReadback ||
      row.volume !== 'KRKR_STORY' || row.mode !== (binary ? 'bytecode' : 'source') || row.bytes !== 32 * 1024 ** 2 ||
      row.layout.blockSize !== 2048 || row.layout.revision !== (binary ? 0x0201 : 0x0102) ||
      row.layout.partitionMapTypes.join(',') !== '1' || row.layout.isoDescriptors !== 0 ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA)
    throw new Error('Incomplete or mismatched independent UDF game disc')
  const buffer = readFileSync(new URL(name, base))
  if (buffer.length !== row.bytes || createHash('sha256').update(buffer).digest('hex') !== row.sha256)
    throw new Error('UDF game disc bytes differ from the authoring manifest')
  return { files: [{ name, buffer, mimeType: 'application/octet-stream' }], manifest }
}

/** A separate DVD-RW formatter run. Its real FSD packet has been moved into
 * mkudffs' reserved sparing slot and the old packet cleared before the Linux
 * read-only tree/hash comparison. No production reader authors these bytes. */
export function udfSparableGameDisc() {
  const base = new URL('../../out/verification/disc-volumes/', import.meta.url),
    manifest = JSON.parse(readFileSync(new URL('udf-sparable-manifest.json', base), 'utf8')) as UdfManifest,
    name = 'boot-udf201-sparable-source.iso', row = manifest.images.find((image) => image.name === name),
    remapping = row?.remapping
  if (manifest.schema !== 1 || !manifest.complete || manifest.images.length !== 1 || !row?.complete || !row.kernelReadback ||
      row.volume !== 'KRKR_STORY' || row.mode !== 'source' || row.bytes !== 32 * 1024 ** 2 ||
      row.layout.blockSize !== 2048 || row.layout.revision !== 0x0201 || row.layout.partitionMapTypes.join(',') !== '2' ||
      row.layout.isoDescriptors !== 0 || !remapping || remapping.packetBlocks !== 16 || !remapping.originalPacketCleared ||
      remapping.originalPhysicalPacket === remapping.mappedPhysicalPacket ||
      remapping.fsdLogicalBlock < remapping.originalLogicalPacket || remapping.fsdLogicalBlock >= remapping.originalLogicalPacket + 16 ||
      remapping.originalPacketSha256 !== remapping.mappedPacketSha256 || remapping.tables.length !== 2 ||
      remapping.tables.some((table) => table.sha256Before === table.sha256After) ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA)
    throw new Error('Incomplete independent UDF sparable game disc')
  const buffer = readFileSync(new URL(name, base)), original = remapping.originalPhysicalPacket * 2048,
    mapped = remapping.mappedPhysicalPacket * 2048, packetBytes = 16 * 2048
  if (buffer.length !== row.bytes || createHash('sha256').update(buffer).digest('hex') !== row.sha256 ||
      original < 0 || mapped < 0 || original + packetBytes > buffer.length || mapped + packetBytes > buffer.length ||
      !buffer.subarray(original, original + packetBytes).every((byte) => byte === 0) ||
      createHash('sha256').update(buffer.subarray(mapped, mapped + packetBytes)).digest('hex') !== remapping.originalPacketSha256)
    throw new Error('UDF sparable bytes or relocated packet differ from the authoring manifest')
  return { files: [{ name, buffer, mimeType: 'application/octet-stream' }], manifest }
}

export function udfMetadataGameDisc(bridge: boolean) {
  const base = new URL('../../out/verification/disc-volumes/', import.meta.url)
  const manifest = JSON.parse(readFileSync(new URL(bridge ? 'udf-bridge-manifest.json' : 'udf-metadata-manifest.json', base), 'utf8')) as {
    name: string; complete: boolean; bridge: boolean; commit: string; revision: number; bytes: number; sha256: string;
    duplicate: boolean; primary: number; mirror: number; partitionMaps: string[]; tree: Record<string, string | null>; isoTree?: Record<string, string | null>
  }
  const name = bridge ? 'boot-udf250-bridge-source.iso' : 'boot-udf250-metadata-source.iso'
  if (!manifest.complete || manifest.name !== name || manifest.bridge !== bridge || manifest.revision !== 0x250 ||
      !manifest.duplicate || manifest.primary === manifest.mirror || manifest.partitionMaps.join(',') !== 'physical,metadata' ||
      !manifest.tree['DiscGame/data.xp3'] || !manifest.tree['Routes/開幕.tjs'] ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA)
    throw new Error('Incomplete IMAPI game disc or independent directory readback')
  const buffer = readFileSync(new URL(name, base))
  if (buffer.length !== manifest.bytes || createHash('sha256').update(buffer).digest('hex') !== manifest.sha256)
    throw new Error('IMAPI game disc bytes differ from the readback manifest')
  return { files: [{ name, buffer, mimeType: 'application/octet-stream' }], manifest }
}

/** Locate two independently readable copies using only the IMAPI layout.
 * Damage a private buffer after the original and 7-Zip manifest were checked.
 * Neither metadata file then contains a complete path to the root. */
export function damagedMetadataGameDisc(bridge: boolean) {
  const { files, manifest } = udfMetadataGameDisc(bridge)
  const original = files[0]!, bytes = Buffer.from(original.buffer), block = 2048
  const sector = (lba: number) => {
    assert(lba >= 0 && lba < bytes.length / block)
    return bytes.subarray(lba * block, (lba + 1) * block)
  }
  const anchor = sector(256), start = anchor.readUInt32LE(20)
  const sequence = Array.from({ length: Math.ceil(anchor.readUInt32LE(16) / block) }, (_, i) => sector(start + i))
  const lvd = sequence.find(s => s.readUInt16LE(0) === 6)
  assert(lvd)
  const pd = sequence.find(s => s.readUInt16LE(0) === 5 && s.readUInt16LE(22) === lvd.readUInt16LE(444))
  assert(pd)
  const base = pd.readUInt32LE(188)
  function metadataSector(copy: 'primary' | 'mirror', logical: number) {
    const entry = sector(base + manifest[copy]), id = entry.readUInt16LE(0)
    assert(id === 261 || id === 266)
    assert.equal(entry[27], copy === 'primary' ? 250 : 251)
    assert.equal(entry.readUInt16LE(34) & 7, 0)
    const header = id === 261 ? 176 : 216, first = header + entry.readUInt32LE(header - 8)
    const end = first + entry.readUInt32LE(header - 4)
    assert(end <= block)
    for (let at = first; at + 8 <= end; at += 8) {
      const extent = entry.readUInt32LE(at), count = (extent & 0x3fffffff) / block
      assert(Number.isInteger(count))
      if (logical < count) {
        assert.equal(extent >>> 30, 0)
        return base + entry.readUInt32LE(at + 4) + logical
      }
      logical -= count
    }
    throw new Error('Missing IMAPI metadata block')
  }
  assert.equal(lvd.readUInt16LE(256), 1)
  const fsd = lvd.readUInt32LE(252), fileSet = sector(metadataSector('primary', fsd))
  assert.equal(fileSet.readUInt16LE(0), 256)
  assert.equal(fileSet.readUInt16LE(408), 1)
  const root = fileSet.readUInt32LE(404)
  const erased = ([['fileSet', fsd], ['root', root]] as const).map(([record, logical]) => {
    const a = metadataSector('primary', logical), b = metadataSector('mirror', logical)
    assert.notEqual(a, b)
    for (const block of [sector(a), sector(b)]) {
      assert.equal(block.readUInt32LE(12), logical)
      if (record === 'fileSet') assert.equal(block.readUInt16LE(0), 256)
      else assert.equal(block[27], 4)
    }
    const primary = (record === 'fileSet') === bridge, lba = primary ? a : b
    return { record, logical, copy: primary ? 'primary' : 'mirror', lba, intactLba: primary ? b : a }
  })
  assert.equal(new Set(erased.flatMap(r => [r.lba, r.intactLba])).size, 4)
  for (const { lba } of erased) sector(lba).fill(0)
  const damage = { erased, sha256: createHash('sha256').update(bytes).digest('hex') }
  assert.notEqual(damage.sha256, manifest.sha256)
  return { files: [{ ...original, buffer: bytes }], manifest: { ...manifest, damage } }
}
