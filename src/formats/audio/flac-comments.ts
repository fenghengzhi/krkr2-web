import { audioView, pcmSourceLimits, type PcmSourceContext } from './pcm-source.ts'

export class FlacCommentError extends Error {}

// RFC 9639 §8.6. Lengths use little endian. Return only the ranges of
// matching values so a large embedded picture or a text cuesheet can be
// skipped without allocating its body while opening an audio track.
export async function* flacCommentValues(context: PcmSourceContext, start: number, length: number,
  key: 'CUESHEET=' | 'WAVEFORMATEXTENSIBLE_CHANNEL_MASK=') {
  const end = start + length
  let windowAt = start, bytes: Uint8Array = new Uint8Array(), at = start
  const peek = async (count: number) => {
    if (count > end - at) throw new FlacCommentError('truncated comment')
    if (at + count > windowAt + bytes.length) {
      windowAt = at
      bytes = await context.read(at, Math.min(end - at, 4096))
    }
    return bytes.subarray(at - windowAt, at - windowAt + count)
  }
  const integer = async () => {
    const size = audioView(await peek(4)).getUint32(0, true)
    at += 4
    return size
  }
  const vendor = await integer()
  at += vendor
  const fields = await integer()
  if (fields > 32768 || fields > (end - at) / 4) throw new FlacCommentError('comment count')
  for (let i = 0; i < fields; i++) {
    if (i && i % 256 === 0) await context.checkpoint()
    const size = await integer()
    if (size > end - at) throw new FlacCommentError('comment size')
    if (size >= key.length && String.fromCharCode(...await peek(key.length)).toUpperCase() === key)
      yield { offset: at + key.length, length: size - key.length }
    at += size
  }
  if (at !== end) throw new FlacCommentError('unexpected comment trailer')
}

// RFC 9639 §8.6.2 permits zero padding and case-insensitive hexadecimal.
// Retain explicit zero: unlike an absent tag, it assigns no speakers.
export async function flacSpeakerMask(context: PcmSourceContext, start: number, length: number) {
  let mask: number | undefined
  try {
    for await (const field of flacCommentValues(context, start, length, 'WAVEFORMATEXTENSIBLE_CHANNEL_MASK=')) {
      if (field.length < 3) return
      let value = 0
      for (let pos = 0; pos < field.length; pos += pcmSourceLimits.readBytes) {
        const bytes = await context.read(field.offset + pos, Math.min(field.length - pos, pcmSourceLimits.readBytes))
        if (!pos && (bytes[0] !== 48 || (bytes[1]! | 32) !== 120)) return
        for (let i = pos ? 0 : 2; i < bytes.length; i++) {
          const code = bytes[i]!, lower = code | 32
          if (code >= 48 && code <= 57) value = 16 * value + code - 48
          else if (lower >= 97 && lower <= 102) value = 16 * value + lower - 87
          else return
          if (value > 0x3ffff) return
        }
      }
      if (mask !== undefined && value !== mask) return
      mask = value
    }
    return mask
  } catch (error) {
    // Invalid optional comments keep the ordinary FLAC layout. Read
    // failures, cancellation, and disc table errors must reach the caller.
    if (!(error instanceof FlacCommentError)) throw error
  }
}
