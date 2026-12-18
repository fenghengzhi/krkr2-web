import type { AudioAsset, PcmAsset, SoundKind } from '../../engine/ports/audio.ts'
import { emptyLoops } from '../../engine/ports/audio.ts'
import { decodeWav } from '../../formats/audio/wav.ts'
import { decodeMidi } from '../../formats/audio/midi.ts'
import { firstOggStream } from '../../formats/audio/encoded-rate.ts'
import { vorbisLayout } from '../../formats/audio/vorbis-layout.ts'
import { openPortablePcmSource, pcmSourceLimits } from './pcm-source.ts'

const maxVorbisBytes = 128 * 1024 * 1024

async function decodeVorbisChain(bytes: Uint8Array): Promise<PcmAsset> {
  const source = await openPortablePcmSource({ size: bytes.length,
    async read(at, count) { return bytes.subarray(at, at + count) } })
  if (!source) throw new Error('Invalid chained Vorbis file')
  try {
    const { channels, sampleCount } = source.info
    if (sampleCount > maxVorbisBytes / 4 / channels) throw new Error('Vorbis exceeds the decoded PCM budget')
    const data = Array.from({ length: channels }, () => new Float32Array(sampleCount))
    for (let at = 0; at < sampleCount; at += pcmSourceLimits.readFrames) {
      const block = await source.read(at, Math.min(pcmSourceLimits.readFrames, sampleCount - at))
      data.forEach((plane, channel) => plane.set(block[channel]!, at))
    }
    return { kind: 'pcm', ...source.info, data }
  } finally { await source.close() }
}

/** Runs in the session Worker (or headless host), never the realtime worklet. */
export async function decodePortableAudio(
  bytes: Uint8Array,
  kind: SoundKind,
  options: { narrowS32?: boolean } = {},
): Promise<AudioAsset | undefined> {
  if (kind === 'midi') return decodeMidi(bytes)
  // WaveIntf's RIFF decoder reads fmt/data only. Sampler metadata belongs to
  // instrument editors, not the game's whole-file/explicit SLI loop policy.
  const wave = decodeWav(bytes, { samplerLoops: kind !== 'wave', narrowS32: options.narrowS32, nativeRiff: kind === 'wave' })
  if (wave) return wave
  if (bytes.length < 28 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'OggS') return
  const header = 27 + bytes[26]!
  if (
    bytes[header] !== 1 ||
    String.fromCharCode(...bytes.subarray(header + 1, header + 7)) !== 'vorbis'
  )
    return
  const first = firstOggStream(bytes)
  if (!first) throw new Error('Invalid Vorbis identification header')
  if (first.end < bytes.length) return decodeVorbisChain(bytes)
  const { rate: sampleRate, granule: expected } = first, channels = bytes[header + 11]!
  if (expected === undefined) throw new Error('Vorbis file has no end-of-stream position')
  if (
    channels < 1 ||
    channels > 8 ||
    expected < 1n ||
    expected * BigInt(channels) * 4n > BigInt(maxVorbisBytes)
  )
    throw new Error('Vorbis exceeds the channel or decoded PCM budget')
  const { OggVorbisDecoder } = await import('@wasm-audio-decoders/ogg-vorbis')
  const decoder = new OggVorbisDecoder()
  try {
    await decoder.ready
    const samples = Number(expected),
      decoded = Array.from({ length: channels }, () => new Float32Array(samples))
    let position = 0
    const append = (result: Awaited<ReturnType<typeof decoder.decode>>) => {
      if (result.errors.length)
        throw new Error(`Vorbis decode failed: ${result.errors[0]!.message}`)
      if (!result.samplesDecoded) return
      if (
        result.sampleRate !== sampleRate ||
        result.channelData.length !== channels ||
        position + result.samplesDecoded > samples
      )
        throw new Error('Vorbis decoded format disagrees with its stream header')
      for (let channel = 0; channel < channels; channel++)
        decoded[channel]!.set(result.channelData[channel]!, position)
      position += result.samplesDecoded
    }
    // Bounded input chunks avoid retaining a second full decoded file and
    // reject output beyond the advertised granule/memory budget while decoding.
    for (let at = 0; at < bytes.length; at += 16384)
      append(await decoder.decode(bytes.subarray(at, at + 16384)))
    append(await decoder.flush())
    if (position !== samples)
      throw new Error('Vorbis decoded length disagrees with its end position')
    // Convert Vorbis speaker order to the WAVE/Web Audio order used by the mixer.
    const { order, speakerMask } = vorbisLayout(channels),
      data = order?.map((index) => decoded[index]!) ?? decoded
    return {
      kind: 'pcm',
      sampleRate,
      sampleCount: samples,
      channels,
      bits: 16,
      data,
      ...(speakerMask === undefined ? {} : { speakerMask }),
      loops: emptyLoops(),
    }
  } finally {
    decoder.free()
  }
}
