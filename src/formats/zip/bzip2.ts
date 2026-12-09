/// <reference path="./bzip2-module.d.ts" />
import type { ByteSource } from '../../engine/ports/storage.ts'
import { CompressionError } from '../binary/compression-error.ts'

const load = async () => (await import('../../../.generated/zip-bzip2/zip-bzip2.mjs')).default()
let instance: ReturnType<typeof load> | undefined
const pageSize = 65536

function codecError(status: number): Error {
  if (status === -3) return new Error('Insufficient memory for the bzip2 decoder')
  return new CompressionError('inflate', 'Invalid bzip2 stream (libbz2 status ' + status + ')')
}

/** All cursors in a realm share the bounded Wasm heap. Each owns its bz_stream
 * and two I/O pages until the range pool finishes, evicts or cancels it. */
export async function* inflateBzip2(source: ByteSource, offset: number, length: number, check: () => void | Promise<void>) {
  await check()
  instance ??= load().catch((error: unknown) => { instance = undefined; throw error })
  const module = await instance
  await check()
  const handle = module._zip_bz_open()
  if (!handle) throw codecError(-3)
  let loaded = 0
  try {
    const input = module._zip_bz_input(handle), output = module._zip_bz_output(handle)
    for (;;) {
      await check()
      const remaining = module._zip_bz_remaining(handle)
      let added = 0
      if (remaining === 0 && loaded < length) {
        added = Math.min(pageSize, length - loaded)
        const page = await source.read(offset + loaded, added)
        await check()
        if (page.length !== added) throw new Error('Short compressed ZIP source read')
        module.HEAPU8.set(page, input)
        loaded += added
      }
      const status = module._zip_bz_step(handle, added)
      if (status !== 0 && status !== 4) throw codecError(status)
      const produced = module._zip_bz_produced(handle), unused = module._zip_bz_remaining(handle)
      // A different cursor may grow the module memory before the next pull.
      if (produced) yield module.HEAPU8.slice(output, output + produced)
      if (status === 4) { // BZ_STREAM_END, including the last block CRC.
        if (loaded === length && !unused) return
        const restart = module._zip_bz_next(handle)
        if (restart !== 0) throw codecError(restart)
      } else if (!produced && remaining + added === unused) {
        throw new CompressionError('inflate', 'Incomplete bzip2 stream')
      }
    }
  } finally { module._zip_bz_close(handle) }
}
