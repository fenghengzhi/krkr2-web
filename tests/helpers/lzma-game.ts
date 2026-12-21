import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { customEntryDistribution } from './custom-entry-distribution.ts'
import { nativeSdkSaveFiles } from './native-saves.ts'
import { bzip2ExpectedRange, bzip2LargeSize, bzip2PatternBlock, bzip2PatternBytes } from './bzip2-game.ts'

// All independent Python authors use the same numbered 64 KiB blocks so
// range consumers can compare decoded data without retaining a 72 MiB file.
export const lzmaLargeSize = bzip2LargeSize
export const lzmaExpectedRange = bzip2ExpectedRange

type Codec = 'lzma' | 'xz'
export type LzmaMember = {
  name: string; size: number; packed: number; crc32: number; sha256: string
} & ({ method: 95; packedSha256: string } | {
  method: 14
  flags: number; localFlags: number
  zipLzma: { version: number[]; propertiesBytes: number; propertiesHex: string;
    lc: number; lp: number; pb: number; dictionaryBytes: number; eos: boolean }
})
export interface LzmaRecord { id: string; file: string; bytes: number; sha256: string; complete: boolean; entries: LzmaMember[] }
interface LzmaManifest {
  version: number; status: string; codec: string; method: number; commit: string; python: string
  records: LzmaRecord[]; large: { size: number; blockBytes: number; seedSha256: string }
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export async function lzmaReference(id: 'source' | 'bytecode' | 'native-saves' | 'large', codec: Codec = 'lzma') {
  const method = codec === 'xz' ? 95 : 14,
    directory = new URL('../../out/verification/' + codec + '-games/', import.meta.url),
    manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as LzmaManifest,
    record = manifest.records.find(row => row.id === id)
  if (manifest.version !== 1 || manifest.status !== 'complete' || manifest.codec !== codec || manifest.method !== method ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA ||
      manifest.records.length !== 4 || JSON.stringify(manifest.records.map(row => row.id).sort()) !==
        JSON.stringify(['bytecode', 'large', 'native-saves', 'source']) ||
      !record?.complete || record.file !== id + '.zip' || !record.entries.length ||
      record.entries.some(row => row.method !== method || !Number.isSafeInteger(row.size) || row.size < 0 ||
        !/^[a-f0-9]{64}$/.test(row.sha256) || (row.method === 95
        ? !Number.isSafeInteger(row.packed) || row.packed < 32 || !/^[a-f0-9]{64}$/.test(row.packedSha256)
        : !(row.flags & 2) || row.localFlags !== row.flags ||
        !row.zipLzma?.eos || row.zipLzma.propertiesBytes !== 5 || !/^[a-f0-9]{10}$/.test(row.zipLzma.propertiesHex) ||
        !Number.isSafeInteger(row.zipLzma.dictionaryBytes) || row.zipLzma.dictionaryBytes < 1 ||
        row.zipLzma.dictionaryBytes > 32 * 1024 ** 2)) ||
      new Set(record.entries.map(row => row.name)).size !== record.entries.length ||
      manifest.large.size !== lzmaLargeSize || manifest.large.blockBytes !== bzip2PatternBytes ||
      manifest.large.seedSha256 !== digest(bzip2PatternBlock()))
    throw new Error('Incomplete or mismatched independent ZIP reference for ' + codec)
  const bytes = await readFile(new URL(record.file, directory))
  if (bytes.length !== record.bytes || digest(bytes) !== record.sha256)
    throw new Error('Independent ' + codec + ' ZIP bytes changed: ' + id)
  return { bytes, record, manifest }
}

export async function lzmaGameInput(binary: boolean, codec: Codec = 'lzma') {
  const base = await customEntryDistribution(binary), reference = await lzmaReference(binary ? 'bytecode' : 'source', codec),
    expected = [...base.evidence.files, ...[...nativeSdkSaveFiles()].map(([name, bytes]) => ({
      name: 'Release/Reference/' + name, bytes: bytes.length, sha256: digest(bytes),
    }))]
  if (reference.record.entries.length !== expected.length || expected.some(file => {
    const member = reference.record.entries.find(row => row.name === file.name)
    return !member || member.size !== file.bytes || member.sha256 !== file.sha256
  })) throw new Error(codec + ' original KAG release differs from its author inputs')
  return { ...base, bytes: reference.bytes, name: 'custom-entry-' + codec + '.zip', mimeType: 'application/zip',
    evidence: { ...base.evidence, container: codec, inputSha256: reference.record.sha256, inputBytes: reference.bytes.length,
      zipSha256: reference.record.sha256, zipBytes: reference.bytes.length, files: expected,
      [codec + 'Reference']: { python: reference.manifest.python, ...reference.record } } }
}
