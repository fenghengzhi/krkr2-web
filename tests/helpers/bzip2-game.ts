import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { customEntryDistribution } from './custom-entry-distribution.ts'
import { nativeSdkSaveFiles } from './native-saves.ts'

export const bzip2LargeSize = 72 * 1024 ** 2 + 257
export const bzip2PatternBytes = 65536
export function bzip2PatternBlock() {
  const block = Buffer.alloc(bzip2PatternBytes)
  for (let at = 0; at < block.length; at += 32)
    createHash('sha256').update('krkr-bzip2-pattern:' + at).digest().copy(block, at)
  return block
}
/** Independent author pattern, including a distinct number at every 64KiB
 * boundary. A wrong seek to an equal offset in a different block is visible. */
export function bzip2ExpectedRange(offset: number, length: number) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 0 ||
      offset + length > bzip2LargeSize || length > 64 * 1024 ** 2) throw new Error('Invalid BZIP2 reference range')
  const output = Buffer.alloc(length), seed = bzip2PatternBlock()
  for (let written = 0; written < length;) {
    const position = offset + written, blockNumber = Math.floor(position / seed.length), within = position % seed.length,
      count = Math.min(length - written, seed.length - within), block = Buffer.from(seed)
    block.writeUInt32LE(blockNumber, 0); block.writeUInt32LE((blockNumber ^ 0xa5a5a5a5) >>> 0, 4)
    block.copy(output, written, within, within + count); written += count
  }
  return output
}

export interface Bzip2Member { name: string; size: number; packed: number; crc32: number; sha256: string; method: number; blockMarkers: number[] }
export interface Bzip2Record { id: string; file: string; bytes: number; sha256: string; complete: boolean; entries: Bzip2Member[] }
interface Bzip2Manifest { version: number; status: string; commit: string; python: string;
  records: Bzip2Record[]; large: { size: number; blockBytes: number; seedSha256: string };
  concatenated: { file: string; bytes: number; sha256: string; plainFile: string; plainBytes: number; plainSha256: string; streams: number[] } }
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export async function bzip2Reference(id: 'source' | 'bytecode' | 'native-saves' | 'large') {
  const directory = new URL('../../out/verification/bzip2-games/', import.meta.url),
    manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as Bzip2Manifest,
    record = manifest.records.find(row => row.id === id)
  if (manifest.version !== 1 || manifest.status !== 'complete' ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA ||
      manifest.records.length !== 4 || JSON.stringify(manifest.records.map(row => row.id).sort()) !==
        JSON.stringify(['bytecode', 'large', 'native-saves', 'source']) ||
      !record?.complete || record.file !== id + '.zip' || !record.entries.length ||
      record.entries.some(row => row.method !== 12 || !Number.isSafeInteger(row.size) || row.size < 0 || !/^[a-f0-9]{64}$/.test(row.sha256)) ||
      new Set(record.entries.map(row => row.name)).size !== record.entries.length ||
      manifest.large.size !== bzip2LargeSize || manifest.large.blockBytes !== bzip2PatternBytes ||
      manifest.large.seedSha256 !== digest(bzip2PatternBlock()))
    throw new Error('Incomplete or mismatched independent BZIP2 reference')
  const bytes = await readFile(new URL(record.file, directory))
  if (bytes.length !== record.bytes || digest(bytes) !== record.sha256)
    throw new Error('Independent BZIP2 ZIP bytes changed: ' + id)
  return { bytes, record, manifest }
}

export async function bzip2Concatenated() {
  const { manifest } = await bzip2Reference('native-saves'), row = manifest.concatenated,
    directory = new URL('../../out/verification/bzip2-games/', import.meta.url)
  if (!row || row.file !== 'concatenated.bz2' || row.plainFile !== 'concatenated.bin' ||
      JSON.stringify(row.streams) !== JSON.stringify([372, 0, 768])) throw new Error('Missing independent concatenated BZIP2 reference')
  const packed = await readFile(new URL(row.file, directory)), plain = await readFile(new URL(row.plainFile, directory))
  if (packed.length !== row.bytes || digest(packed) !== row.sha256 || plain.length !== row.plainBytes || digest(plain) !== row.plainSha256)
    throw new Error('Concatenated BZIP2 reference changed')
  return { packed, plain }
}

export async function bzip2GameInput(binary: boolean) {
  const base = await customEntryDistribution(binary), reference = await bzip2Reference(binary ? 'bytecode' : 'source'),
    expected = [...base.evidence.files, ...[...nativeSdkSaveFiles()].map(([name, bytes]) => ({
      name: 'Release/Reference/' + name, bytes: bytes.length, sha256: digest(bytes),
    }))]
  if (reference.record.entries.length !== expected.length || expected.some(file => {
    const member = reference.record.entries.find(row => row.name === file.name)
    return !member || member.size !== file.bytes || member.sha256 !== file.sha256
  })) throw new Error('BZIP2 original KAG release differs from its author inputs')
  return { ...base, bytes: reference.bytes, name: 'custom-entry-bzip2.zip', mimeType: 'application/zip',
    evidence: { ...base.evidence, container: 'bzip2', inputSha256: reference.record.sha256, inputBytes: reference.bytes.length,
      zipSha256: reference.record.sha256, zipBytes: reference.bytes.length, files: expected,
      bzip2Reference: { python: reference.manifest.python, ...reference.record } } }
}
