import type { MixerCommand, PhaseVocoderFilter, SoundSettings, WaveAsset, WaveConversion } from '../ports/audio.ts'
import type { AudioFilterChain } from './audio-filter-chain.ts'
import type { StreamPcm } from './stream-pcm.ts'
import { waveUnitFrames } from './wave-buffers.ts'
import { convertWaveOutput } from './wave-output.ts'

interface WavePlayback {
  settings: SoundSettings
  stream?: StreamPcm
  expandedQuad?: boolean
  smoothLinks?: boolean
  outputConversion?: WaveConversion
  decodeUnitFrames?: number
  filterChain?: AudioFilterChain
  filters?: readonly PhaseVocoderFilter[]
}

// With a fixed route the source itself is the backing PCM. Walk the same
// unconditional hard links without asking the decoder for a missing page.
function copyFixed(asset: WaveAsset, voice: WavePlayback, dest: Float32Array[], ahead: number): number {
  const { links } = asset.loops, { looping } = voice.settings
  let position = Math.floor(voice.settings.position), written = 0, work = 65536
  while (written < dest[0]!.length && --work >= 0) {
    let lo = 0, hi = links.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (links[mid]!.from < position) lo = mid + 1
      else hi = mid
    }
    while (!looping && links[lo]?.whenLooping) {
      if (--work < 0) return written
      lo++
    }
    const link = links[lo]
    if (link && link.from === position) { position = link.to; continue }
    if (position >= asset.sampleCount) {
      if (!looping) break
      position %= asset.sampleCount
      continue
    }
    const span = Math.min(asset.sampleCount, link?.from ?? asset.sampleCount) - position
    if (span <= 0) break
    if (ahead >= span) { ahead -= span; position += span; continue }
    position += ahead
    const count = Math.min(dest[0]!.length - written, span - ahead)
    ahead = 0
    if (asset.kind === 'stream') {
      const read = voice.stream?.copyResident(position, count, dest, written) ?? 0
      written += read
      if (read < count) break
    } else {
      for (let c = 0; c < dest.length; c++)
        dest[c]!.set(asset.data[c]!.subarray(position, position + count), written)
      written += count
    }
    position += count
  }
  return written
}

/** WaveImpl::CopyVisBuffer reads the secondary buffer before speaker
 * gains, volume, pan or device-rate interpolation. Bound the worklet copy
 * and return only available frames without advancing the playing source. */
export function waveVisualization(asset: WaveAsset, voice: WavePlayback,
  request: Extract<MixerCommand, { op: 'waveSamples' }>): Int16Array | undefined {
  const { frames, channels, ahead } = request
  const layout = voice.expandedQuad ? 4 : voice.outputConversion === 'i16m' ? 1 : asset.channels
  if (!Number.isSafeInteger(frames) || frames <= 0 || !Number.isSafeInteger(ahead) || ahead < 0 ||
      (channels !== layout && channels !== 1)) return
  const capacity = (voice.settings.waveL1Units ?? 8) * waveUnitFrames(asset.sampleRate)
  const count = Math.min(frames, capacity, Math.floor(16384 / Math.max(asset.channels, layout)))
  const planes = Array.from({ length: asset.channels }, () => new Float32Array(count))
  const offset = ahead % capacity
  const buffered = !!voice.decodeUnitFrames || !!voice.filters?.length || voice.smoothLinks
  const available = buffered ? voice.filterChain?.copyQueued(planes, offset) ?? 0
    : copyFixed(asset, voice, planes, offset)
  if (!available) return
  if (!buffered && voice.outputConversion)
    convertWaveOutput(planes, available, voice.outputConversion, asset.pcmEncoding)
  // A converted mono plane and expanded quad both use the device layout.
  // Duplicating left/right into a quad does not change the mono average.
  const source = voice.outputConversion === 'i16m' ? [planes[0]!] : planes
  convertWaveOutput(source, available, channels === 1 ? 'i16m' : 'i16',
    voice.outputConversion ? 's16' : voice.filters?.length ? 'f32' : asset.pcmEncoding)
  const output = new Int16Array(channels * available)
  for (let frame = 0; frame < available; frame++)
    for (let channel = 0; channel < channels; channel++)
      output[frame * channels + channel] = source[channel % source.length]![frame]! * 32768
  return output
}
