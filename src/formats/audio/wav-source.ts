import { emptyLoops } from '../../engine/ports/audio.ts'
import { audioTag, audioView, OwnedPcmSource, PcmSourceContext, pcmSourceLimits, type PcmSource } from './pcm-source.ts'

import { readWaveFormat, waveInfo, copyWaveSamples, type WaveFormat } from './wav-format.ts'
import { nativeWaveLayout } from './wav-native.ts'
import { AdpcmWavePcmSource, type AdpcmWaveFormat } from './wav-adpcm-source.ts'
import { readImaWaveFormat } from './wav-ima-source.ts'
import { maxMsAdpcmFormatSize, readMsAdpcmFormat } from './wav-ms-adpcm.ts'

/** Range-based counterpart of decodeWav. Generic disc files can also contain
 * G.711, IMA or Microsoft ADPCM and smpl loops. Metadata reads skip data bodies until playback. */
export async function openWavePcmSource(context: PcmSourceContext, initial: Uint8Array,
  options: { samplerLoops?: boolean; narrowS32?: boolean; nativeRiff?: boolean; discAdpcm?: boolean } = {}): Promise<PcmSource | undefined> {
  if (initial.length < 12 || audioTag(initial, 0) !== 'RIFF' || audioTag(initial, 8) !== 'WAVE') return
  if (options.nativeRiff) {
    const task = nativeWaveLayout(context.source.size)
    let next = task.next()
    while (!next.done) next = task.next(await context.read(next.value.offset, next.value.length))
    const layout = next.value
    return layout && new WavePcmSource(context, layout.format, layout.data.offset, layout.data.length, emptyLoops(), options.narrowS32)
  }
  const end = audioView(initial).getUint32(4, true) + 8
  if (end < 12 || end > context.source.size) throw new Error('Truncated WAVE file')
  let format: WaveFormat | undefined, data: { offset: number; length: number } | undefined, chunks = 0, loopRecords = 0
  let adpcm: AdpcmWaveFormat | undefined, fact: number | undefined, formats = 0, payloads = 0, facts = 0
  const loops = emptyLoops()
  for (let at = 12; at + 8 <= end;) {
    if (++chunks > pcmSourceLimits.waveChunks) throw new Error('WAVE metadata chunk budget exceeded')
    const chunk = await context.read(at, 8), length = audioView(chunk).getUint32(4, true),
      start = at + 8, limit = start + length, tag = audioTag(chunk, 0)
    if (limit > end) throw new Error(`Truncated WAVE ${tag} chunk`)
    if (tag === 'fmt ') {
      const header = await context.read(start, Math.min(length, options.discAdpcm ? maxMsAdpcmFormatSize : 40))
      if (++formats > 1 && adpcm?.codec === 'Microsoft ADPCM') throw new Error('Duplicate Microsoft ADPCM WAVE format')
      format = readWaveFormat(header, 'generic')
      adpcm = options.discAdpcm ? readImaWaveFormat(header) ?? readMsAdpcmFormat(header, length) : undefined
    } else if (tag === 'data') {
      payloads++
      data = { offset: start, length }
    } else if (options.discAdpcm && tag === 'fact') {
      facts++
      if (length >= 4 && fact === undefined) fact = audioView(await context.read(start, 4)).getUint32(0, true)
    } else if (options.samplerLoops !== false && tag === 'smpl' && length >= 36) {
      const header = await context.read(start, 36), count = audioView(header).getUint32(28, true)
      if (count > (length - 36) / 24) throw new Error('Truncated WAVE sample loop')
      if (count > pcmSourceLimits.waveLoops - loopRecords) throw new Error('WAVE loop metadata budget exceeded')
      loopRecords += count
      for (let index = 0; index < count; index++) {
        const loop = audioView(await context.read(start + 36 + index * 24, 24))
        if (loop.getUint32(4, true) === 0) loops.links.push({
          from: loop.getUint32(12, true) + 1, to: loop.getUint32(8, true), smooth: false,
          condition: 'no', variable: 0, reference: 0, whenLooping: true,
        })
      }
    }
    at = limit + (length & 1)
  }
  if (!format && !adpcm) return
  if (!data) throw new Error('Unsupported WAVE PCM format')
  if (adpcm?.codec === 'Microsoft ADPCM' && (formats !== 1 || payloads !== 1 || !data.length || facts > 1 || (facts && fact === undefined)))
    throw new Error('Invalid Microsoft ADPCM WAVE chunk layout')
  if (adpcm) return new AdpcmWavePcmSource(context, adpcm, data.offset, data.length, fact, loops)
  return new WavePcmSource(context, format!, data.offset, data.length, loops, options.narrowS32)
}

class WavePcmSource extends OwnedPcmSource {
  constructor(context: PcmSourceContext, private readonly format: WaveFormat,
    private readonly dataOffset: number, dataBytes: number, loops: ReturnType<typeof emptyLoops>,
    private readonly narrowS32 = false) {
    super({ ...waveInfo(format, dataBytes), loops }, context)
  }
  protected async readFrames(position: number, frames: number): Promise<Float32Array[]> {
    const { channels, align } = this.format,
      result = Array.from({ length: channels }, () => new Float32Array(frames)),
      unit = Math.floor(pcmSourceLimits.readBytes / align)
    for (let written = 0; written < frames;) {
      const count = Math.min(unit, frames - written),
        bytes = await this.context.read(this.dataOffset + (position + written) * align, count * align)
      copyWaveSamples(this.format, bytes, result, written, this.narrowS32)
      written += count
    }
    return result
  }
}
