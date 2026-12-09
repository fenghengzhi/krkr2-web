import {
  decodeTextStream,
  encodeTextStream,
  modeOffset,
  type TextCodecs,
} from '../../formats/text/stream.ts'
import { decodePlainText, inflate } from './blob-source.ts'
import { strictTextDecoder } from './text-decoder.ts'
import { CompressionError } from '../../formats/binary/compression-error.ts'
import { BinaryWriter } from '../../formats/binary/writer.ts'
const codecs: TextCodecs = {
  narrow(bytes, encoding) {
    if (encoding) return strictTextDecoder(encoding).decode(bytes)
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      return new TextDecoder('shift_jis', { fatal: true }).decode(bytes)
    }
  },
  utf8: (text) => new TextEncoder().encode(text),
  inflate,
  async deflate(bytes, level) {
    const output = new BinaryWriter()
    if (level !== undefined) {
      // CompressionStream has no level option. Feed the zlib-compatible
      // encoder incrementally so large text saves yield to the Worker.
      const { Deflate } = await import('pako/browser/deflate')
      const encoder = new Deflate({ level, legacyHash: true })
      encoder.onData = (chunk) => output.append(chunk)
      const chunkBytes = 256 * 1024
      let offset = 0
      do {
        const end = Math.min(offset + chunkBytes, bytes.length)
        if (!encoder.push(bytes.subarray(offset, end), end === bytes.length))
          throw new CompressionError('deflate', encoder.msg || 'Compression failed')
        offset = end
        if (offset < bytes.length) await new Promise<void>((resume) => setTimeout(resume, 0))
      } while (offset < bytes.length)
      return output.finish()
    }
    const stream = new Blob([Uint8Array.from(bytes).buffer])
      .stream()
      .pipeThrough(new CompressionStream('deflate'))
    const reader = stream.getReader()
    let ended = false
    try {
      while (true) {
        const { value, done } = await reader.read().catch((error: unknown) => {
          throw new CompressionError('deflate', error instanceof Error ? error.message : 'Compression failed', { cause: error })
        })
        if (done) { ended = true; break }
        output.append(value)
      }
      return output.finish()
    } finally {
      // Only this private codec reader's rejection is classified above.
      // Allocation/budget errors and unsupported CompressionStream stay raw.
      if (!ended) await reader.cancel().catch(() => undefined)
    }
  },
}
export const readText = async (bytes: Uint8Array, mode = '', encoding?: string, format: 'tjs' | 'plain' = 'tjs') =>
  format === 'plain' ? encoding ? codecs.narrow(bytes, encoding) : decodePlainText(bytes)
    : decodeTextStream(bytes, codecs, mode, encoding)
export const writeText = (text: string, mode = '') => encodeTextStream(text, codecs, mode)
export async function readScript(
  bytes: Uint8Array,
  mode = '',
  encoding?: string,
): Promise<string | Uint8Array> {
  const offset = modeOffset(mode)
  if (offset > bytes.length) throw new Error('Script stream offset exceeds file length')
  const source = bytes.subarray(offset)
  if (source.length > 64 * 1024 * 1024) throw new Error('Script stream exceeds 64 MiB budget')
  const tag = String.fromCharCode(...source.subarray(0, 4))
  if (tag === 'TJS2' || tag === 'KBAD') return source
  return readText(bytes, mode, encoding)
}
