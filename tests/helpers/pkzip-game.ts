import { readFile } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { customEntryDistribution } from './custom-entry-distribution.ts'
import { nativeSaveZipFiles, nativeSdkSaveFiles, saveBytesDigest } from './native-saves.ts'

export const hwzipSource = 'https://www.hanshq.net/files/hwzip/hwzip-2.4.zip'
export const hwzipDigest = '5a3fecfaf362972673d40ca0611622cfa94170c70029fbd8c9aa64a9e7d387ac'
export const pkzipModes = [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0], [6, 2], [6, 4], [6, 6]] as const

// The first six are actually opened by the running game. Reversing their
// methods also exercises the two largest members in different decoders.
export async function pkzipInputs(binary: boolean) {
  const base = await customEntryDistribution(binary), files = nativeSaveZipFiles(base.bytes)
  for (const [name, bytes] of nativeSdkSaveFiles()) files.set('Release/Reference/' + name, bytes)
  const played = ['Release/data/engine.xp3', 'Release/data/boot.tjs', 'Release/data/first.ks',
    'Release/observer.tjs', 'Release/AfterInit2.tjs', 'Release/Reference/native-bookmark.tjs']
  const inputs = [...files].map(([name, bytes]) => {
    const pos = played.indexOf(name), method = pos < 0 ? 6 : binary ? 6 - pos : pos + 1
    return { name, bytes, method, flags: method === 6 ? (binary ? 0 : 6) : 0 }
  })
  if (played.some(name => !files.has(name))) throw new Error('Missing PKZIP game input')
  return { base, inputs }
}

// Repeatable high-entropy bytes force partial clears, input refills, and
// unaligned code boundaries. A repeated suffix also exercises long matches.
export function pkzipPattern() {
  const bytes = Buffer.alloc(192 * 1024 + 43)
  let value = 0x3124cde
  for (let i = 0; i < 128 * 1024 + 7; i++) {
    value ^= value << 13; value ^= value >>> 17; value ^= value << 5
    bytes[i] = value & 255
  }
  for (let i = 128 * 1024 + 7; i < bytes.length; i++) bytes[i] = bytes[i - 301]
  return bytes
}

interface Entry {
  name: string; size: number; packed: number; method: number; flags: number
  crc: number; sha256: string; packedSha256: string
}
interface RecordInfo { id: string; file: string; bytes: number; sha256: string; entries: Entry[] }
export async function pkzipReference(id: 'source' | 'bytecode' | 'patterns' | 'routes-source' | 'routes-bytecode') {
  const directory = new URL('../../out/verification/pkzip-games/', import.meta.url),
    manifest = JSON.parse(await readFile(new URL('manifest.json', directory), 'utf8')) as {
      commit: string; status: string; source: string; digest: string; archives: RecordInfo[]
    }, record = manifest.archives.find(row => row.id === id)
  if (manifest.status !== 'complete' || manifest.source !== hwzipSource || manifest.digest !== hwzipDigest ||
      (process.env.GITHUB_SHA && manifest.commit !== process.env.GITHUB_SHA) ||
      !record || record.file !== id + '.zip' || !record.entries.length || manifest.archives.length !== 5)
    throw new Error('Missing or incomplete HWZip reference')
  const bytes = await readFile(new URL(record.file, directory))
  if (bytes.length !== record.bytes || saveBytesDigest(bytes) !== record.sha256)
    throw new Error('HWZip fixture bytes changed')
  return { bytes, record }
}

export async function pkzipGameInput(binary: boolean) {
  const { base, inputs } = await pkzipInputs(binary),
    { bytes, record } = await pkzipReference(binary ? 'bytecode' : 'source')
  if (record.entries.length !== inputs.length || inputs.some((input, i) => {
    const row = record.entries[i]
    return row.name !== input.name || row.size !== input.bytes.length || row.crc !== crc32(input.bytes) ||
      row.sha256 !== saveBytesDigest(input.bytes) || row.method !== input.method || row.flags !== input.flags
  })) throw new Error('HWZip release differs from original KAG inputs')
  return { ...base, name: 'custom-entry-pkzip.zip', bytes, evidence: {
    ...base.evidence, container: 'pkzip', zipBytes: bytes.length, zipSha256: record.sha256,
    inputBytes: bytes.length, inputSha256: record.sha256,
    files: record.entries.map(row => ({ name: row.name, bytes: row.size, sha256: row.sha256 })),
    pkzipReference: { source: hwzipSource, digest: hwzipDigest, ...record },
  } }
}

// Only the saved bookmark is imported. The called and calling scenarios
// must still resolve inside the game's compressed Reference/ directory.
export const pkzipResume = String.raw`(function(){
 Storages.addAutoPath(System.exePath+"Reference/");
 var p=new KAGParser();p.debugLevel=tkdlNone;
 p.restore(Scripts.evalStorage(System.dataPath+"native-bookmark.tjs"));
 var command=p.getNextTag(),result=[command.actor,p.callStackDepth,p.macroParams.actor,p.macroParams.extra];
 result.add(p.getNextTag().tagname);result.add(p.callStackDepth);result.add(int(p.macroParams===null));
 invalidate p;
 return result.join("|");
})()`
