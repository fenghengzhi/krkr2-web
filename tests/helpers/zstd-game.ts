import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { customEntryDistribution } from './custom-entry-distribution.ts'
import { nativeSdkSaveFiles } from './native-saves.ts'
import { bzip2ExpectedRange, bzip2LargeSize, bzip2PatternBlock, bzip2PatternBytes } from './bzip2-game.ts'

export const zstdLargeSize = bzip2LargeSize
export const zstdExpectedRange = bzip2ExpectedRange
type ZstdFixtureId = 'source' | 'bytecode' | 'native-saves' | 'large'
export interface ZstdMember {
  name: string; size: number; packed: number; crc32: number; sha256: string; method: 20 | 93
  flags: number; localFlags: number; packedSha256: string
  frame: { windowBytes: number; contentSize: number | null; dictionaryId: number; checksum: boolean }
}
export interface ZstdRecord {
  id: ZstdFixtureId; method: 20 | 93; file: string; bytes: number; sha256: string; complete: boolean; entries: ZstdMember[]
  readback: string
  derivedFrom?: { file: string; sha256: string; methodFields: number }
}
interface ZstdManifest {
  version: number; status: string; codec: string; methods: number[]; commit: string; python: string; zstdVersion: number[]
  records: ZstdRecord[]; large: { size: number; blockBytes: number; seedSha256: string }
}
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const fixtureName = (id: ZstdFixtureId, method: 20 | 93) => id + (method === 93 ? '' : '-method20') + '.zip'

export async function zstdReference(id: ZstdFixtureId, method: 20 | 93 = 93) {
  const directory = new URL('../../out/verification/zstd-games/', import.meta.url),
    manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as ZstdManifest,
    record = manifest.records.find(row => row.id === id && row.method === method),
    expected = ['source', 'bytecode', 'native-saves', 'large'].flatMap(id => [id + '/20', id + '/93']).sort()
  if (manifest.version !== 1 || manifest.status !== 'complete' || manifest.codec !== 'zstd' ||
      JSON.stringify(manifest.methods) !== JSON.stringify([93, 20]) ||
      process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA ||
      manifest.records.length !== 8 || JSON.stringify(manifest.records.map(row => row.id + '/' + row.method).sort()) !== JSON.stringify(expected) ||
      !record?.complete || record.file !== fixtureName(id, method) || !record.entries.length ||
      record.readback !== (method === 93 ? 'zipfile' : 'zipfile directory + compression.zstd.ZstdFile payload') ||
      record.entries.some(row => row.method !== method || !Number.isSafeInteger(row.size) || row.size < 0 ||
        !Number.isSafeInteger(row.packed) || row.packed <= 0 || !/^[a-f0-9]{64}$/.test(row.sha256) ||
        !/^[a-f0-9]{64}$/.test(row.packedSha256) || row.localFlags !== row.flags || !!(row.flags & 1) ||
        !row.frame || row.frame.dictionaryId !== 0 || !Number.isSafeInteger(row.frame.windowBytes) ||
        row.frame.windowBytes < 0 || row.frame.windowBytes > 64 * 1024 ** 2 ||
        row.frame.contentSize !== null && row.frame.contentSize !== row.size) ||
      new Set(record.entries.map(row => row.name)).size !== record.entries.length ||
      manifest.large.size !== zstdLargeSize || manifest.large.blockBytes !== bzip2PatternBytes ||
      manifest.large.seedSha256 !== digest(bzip2PatternBlock()))
    throw new Error('Incomplete or mismatched independent Zstandard ZIP reference')
  if (method === 20) {
    const original = manifest.records.find(row => row.id === id && row.method === 93), derived = record.derivedFrom
    if (!original?.complete || !derived || derived.file !== original.file || derived.sha256 !== original.sha256 ||
        derived.methodFields !== record.entries.length * 2 || record.entries.length !== original.entries.length ||
        record.entries.some(row => {
          const first = original.entries.find(item => item.name === row.name)
          return !first || row.size !== first.size || row.crc32 !== first.crc32 || row.sha256 !== first.sha256 ||
            row.packed !== first.packed || row.packedSha256 !== first.packedSha256
        })) throw new Error('Method-20 input changed the independently authored Zstandard payloads')
  }
  const bytes = await readFile(new URL(record.file, directory))
  if (bytes.length !== record.bytes || digest(bytes) !== record.sha256)
    throw new Error('Independent Zstandard ZIP bytes changed: ' + id + '/' + method)
  return { bytes, record, manifest }
}

export async function zstdGameInput(binary: boolean, method: 20 | 93 = 93) {
  const base = await customEntryDistribution(binary), reference = await zstdReference(binary ? 'bytecode' : 'source', method),
    expected = [...base.evidence.files, ...[...nativeSdkSaveFiles()].map(([name, bytes]) => ({
      name: 'Release/Reference/' + name, bytes: bytes.length, sha256: digest(bytes),
    }))]
  if (reference.record.entries.length !== expected.length || expected.some(file => {
    const entry = reference.record.entries.find(row => row.name === file.name)
    return !entry || entry.size !== file.bytes || entry.sha256 !== file.sha256
  })) throw new Error('Zstandard original KAG release differs from its author inputs')
  return { ...base, bytes: reference.bytes, name: 'custom-entry-zstd-' + method + (binary ? '.zip' : '.zipx'), mimeType: 'application/zip',
    evidence: { ...base.evidence, container: 'zstd', method, inputSha256: reference.record.sha256, inputBytes: reference.bytes.length,
      zipSha256: reference.record.sha256, zipBytes: reference.bytes.length, files: expected,
      zstdReference: { python: reference.manifest.python, zstdVersion: reference.manifest.zstdVersion, ...reference.record } } }
}
