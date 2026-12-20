import type { ByteSource } from '../../engine/ports/storage.ts'
import { openEncodedPcmSource } from '../../formats/audio/encoded-source.ts'
import type { PcmSource, PcmSourceOptions } from '../../formats/audio/pcm-source.ts'

export type { PcmSource, PcmSourceOptions, PcmCancellationSignal } from '../../formats/audio/pcm-source.ts'
export { pcmSourceLimits } from '../../formats/audio/pcm-source.ts'

export async function openPortablePcmSource(source: ByteSource, options: PcmSourceOptions = {}): Promise<PcmSource | undefined> {
  return openEncodedPcmSource(source, { ...options,
    yieldControl: options.yieldControl ?? (() => new Promise<void>((resolve) => { setTimeout(resolve, 0) })),
  })
}
