/// <reference path="./zstd-module.d.ts" />
import type { ByteSource } from '../../engine/ports/storage.ts'
import { CompressionError } from '../binary/compression-error.ts'

const load = async () => (await import('../../../.generated/zip-zstd/zip-zstd.mjs')).default()
let instance: ReturnType<typeof load> | undefined
const pageSize = 65536

/** Both ZIP method numbers carry the same Zstandard frames. Each range
 * cursor owns its decoder until the ZIP CRC pass or the cursor ends. */
export async function* inflateZipZstd(source: ByteSource, offset: number, length: number,
  check: () => void | Promise<void>) {
  await check()
  instance ??= load().catch((error: unknown) => { instance = undefined; throw error })
  const module = await instance
  await check()
  const handle = module._zip_zstd_open()
  if (!handle) throw new Error('Insufficient memory for the ZIP Zstandard decoder')
  try {
    const input = module._zip_zstd_input(handle), output = module._zip_zstd_output(handle)
    let loaded = 0
    for (;;) {
      await check()
      const remaining = module._zip_zstd_remaining(handle)
      let added = 0
      if (!remaining && loaded < length) {
        added = Math.min(pageSize, length - loaded)
        const bytes = await source.read(offset + loaded, added)
        await check()
        if (bytes.length !== added) throw new Error('Short compressed ZIP source read')
        module.HEAPU8.set(bytes, input)
        loaded += added
      }
      const status = module._zip_zstd_step(handle, added)
      if (status === -2) throw new Error('Insufficient memory for the ZIP Zstandard decoder')
      if (status === -3) throw new Error('ZIP Zstandard window exceeds 64 MiB budget')
      if (status < 0) throw new CompressionError('inflate', 'Invalid ZIP Zstandard stream')
      const produced = module._zip_zstd_produced(handle), unused = module._zip_zstd_remaining(handle)
      if (produced) yield module.HEAPU8.slice(output, output + produced)
      if (status === 1 && loaded === length && !unused) return
      if (!produced && !status && unused === remaining + added)
        throw new CompressionError('inflate', 'Incomplete ZIP Zstandard stream')
    }
  } finally { module._zip_zstd_close(handle) }
}
