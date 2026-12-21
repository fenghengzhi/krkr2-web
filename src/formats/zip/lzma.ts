/// <reference path="./lzma-module.d.ts" />
import type { ByteSource } from '../../engine/ports/storage.ts'
import { CompressionError } from '../binary/compression-error.ts'

const load = async () => (await import('../../../.generated/zip-lzma/zip-lzma.mjs')).default()
let instance: ReturnType<typeof load> | undefined
const pageSize = 65536
const invalid = (reason: string, codec: 'LZMA' | 'XZ' = 'LZMA') =>
  new CompressionError('inflate', 'Invalid ZIP ' + codec + ' stream: ' + reason)

async function decoder() {
  instance ??= load().catch((error: unknown) => { instance = undefined; throw error })
  return instance
}

/** APPNOTE 5.8: version(2), property-length(2), LZMA properties(5), raw stream.
 * The ZIP size and bit 1 select the SDK's normal size/EOS completion rules. */
export async function* inflateZipLzma(source: ByteSource, offset: number, length: number,
  check: () => void | Promise<void>, size: number, requireEnd: boolean) {
  await check()
  if (length < 9) throw invalid('missing properties')
  const header = await source.read(offset, 9)
  await check()
  if (header.length !== 9) throw new Error('Short compressed ZIP source read')
  // The version records the writer, not a decoder-version compatibility test.
  if (header[2] !== 5 || header[3] !== 0 || header[4]! >= 225) throw invalid('unsupported properties')
  const dictionary = new DataView(header.buffer, header.byteOffset, header.byteLength).getUint32(5, true)
  if (Math.min(size, Math.max(4096, dictionary)) > 32 * 1024 * 1024)
    throw new Error('ZIP LZMA dictionary exceeds 32 MiB budget')
  yield* pages(source, offset + 9, length - 9, check, 'LZMA',
    module => module._zip_lz_open(header[4]!, dictionary, size, Number(requireEnd)))
}

/** ZIP method 95 stores the complete XZ file, including its index and
 * footer. The LZMA property prefix and bit 1 EOS policy belong to 14 only. */
export async function* inflateZipXz(source: ByteSource, offset: number, length: number,
  check: () => void | Promise<void>, size: number) {
  await check()
  if (length < 32) throw invalid('missing container', 'XZ')
  yield* pages(source, offset, length, check, 'XZ', module => module._zip_xz_open(size))
}

async function* pages(source: ByteSource, offset: number, length: number, check: () => void | Promise<void>,
  codec: 'LZMA' | 'XZ', open: (module: Awaited<ReturnType<typeof load>>) => number) {
  const module = await decoder()
  await check()
  const handle = open(module)
  if (!handle) throw new Error('Insufficient memory for the ZIP ' + codec + ' decoder')
  let loaded = 0
  try {
    const input = module._zip_lz_input(handle), output = module._zip_lz_output(handle)
    for (;;) {
      await check()
      const remaining = module._zip_lz_remaining(handle)
      let added = 0
      if (!remaining && loaded < length) {
        added = Math.min(pageSize, length - loaded)
        const bytes = await source.read(offset + loaded, added)
        await check()
        if (bytes.length !== added) throw new Error('Short compressed ZIP source read')
        module.HEAPU8.set(bytes, input); loaded += added
      }
      const status = module._zip_lz_step(handle, added, Number(loaded === length))
      if (status === -2 && codec === 'XZ') throw new Error('ZIP XZ dictionary exceeds 32 MiB budget or allocation failed')
      if (status < 0) throw invalid('SDK status ' + -status, codec)
      const produced = module._zip_lz_produced(handle), unused = module._zip_lz_remaining(handle)
      if (produced) yield module.HEAPU8.slice(output, output + produced)
      if (status === 1) {
        if (loaded !== length || unused) throw invalid('unused compressed bytes', codec)
        return
      }
      if (!produced && remaining + added === unused) throw invalid('incomplete stream', codec)
    }
  } finally { module._zip_lz_close(handle) }
}
