import type { ByteSource } from '../../engine/ports/storage.ts'
import { audioTag, PcmSourceContext, type PcmSource, type PcmSourceOptions } from './pcm-source.ts'
import { openWavePcmSource } from './wav-source.ts'
import { openAiffPcmSource } from './aiff-source.ts'
import { openVorbisPcmSource } from './vorbis-source.ts'
import { openMp3PcmSource } from './mp3-source.ts'
import { openFlacPcmSource } from './flac-source.ts'

/** Unsupported encodings return undefined for the existing bounded fallback.
 * Recognized malformed PCM/Vorbis rejects rather than silently changing codecs. */
export async function openEncodedPcmSource(source: ByteSource, options: PcmSourceOptions = {}): Promise<PcmSource | undefined> {
  const context = new PcmSourceContext(source, options)
  try {
    const prefix = await context.read(0, Math.min(12, source.size))
    const signature = audioTag(prefix, 0)
    const result = options.cddaFile && signature === 'FORM' ? await openAiffPcmSource(context, prefix)
      : options.cddaFile && signature === 'fLaC' ? await openFlacPcmSource(context)
      : signature === 'OggS' ? await openVorbisPcmSource(context)
      : options.cddaFile && signature !== 'RIFF' ? await openMp3PcmSource(context)
      : await openWavePcmSource(context, prefix, { samplerLoops: options.waveSamplerLoops, narrowS32: options.waveNarrowS32,
        nativeRiff: options.waveNativeRiff, discAdpcm: options.cddaFile })
    if (!result) context.close()
    else context.assertOpen()
    return result
  } catch (error) { context.close(); throw error }
}

/** CUE addresses the full playable FILE at 75 frames/second, including any
 * recorded INDEX 00. Only the end of the FILE is padded to a sector boundary.
 * Opening parses the same timing metadata as CDDA, without requesting PCM. */
export async function encodedCdFrames(source: ByteSource, checkpoint: () => Promise<void>): Promise<number | undefined> {
  const audio = await openEncodedPcmSource(source, { cddaFile: true, waveSamplerLoops: false, checkpoint })
  if (!audio) return
  try {
    const { sampleCount, sampleRate } = audio.info
    if (!Number.isSafeInteger(sampleCount) || sampleCount <= 0 ||
        !Number.isSafeInteger(sampleRate) || sampleRate <= 0) return
    const rate = BigInt(sampleRate)
    const frames = Number((BigInt(sampleCount) * 75n + rate - 1n) / rate)
    return Number.isSafeInteger(frames) ? frames : undefined
  } finally { await audio.close() }
}
