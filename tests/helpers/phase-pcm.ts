import { captureSeconds, type CapturedPhaseAudio, type PackedPhaseAudio } from './phase-capture-page.ts'

/** Decode only the PCM planes. Event, pause and position evidence stays at
 * the original mixer reply barrier, even if delivery took several seconds. */
export function unpackPhaseAudio(packet: PackedPhaseAudio, evaluateMs: number): CapturedPhaseAudio {
  const { frames, float32le, ...metadata } = packet
  if (!Number.isSafeInteger(frames) || frames < 1 || !Number.isFinite(packet.sampleRate) ||
      frames > packet.sampleRate * captureSeconds || float32le.length !== 2)
    throw new Error('Invalid capture dimensions')
  const channels = float32le.map(encoded => {
    if (encoded.length !== Math.ceil(frames * 4 / 3) * 4) throw new Error('Truncated capture plane')
    const bytes = Buffer.from(encoded, 'base64')
    if (bytes.length !== frames * 4 || bytes.toString('base64') !== encoded)
      throw new Error('Invalid capture plane')
    return Array.from({ length: frames }, (_, i) => bytes.readFloatLE(i * 4))
  })
  const bulkTransfer = metadata.bulkTransfer && { ...metadata.bulkTransfer, evaluateMs, pcmBytes: frames * 8 }
  return { ...metadata, bulkTransfer, channels }
}
