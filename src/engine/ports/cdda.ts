export const isDiscSheet = (name: string): boolean => /\.(?:cue|ccd)$/i.test(name)
export const isDiscImage = (name: string): boolean => /\.(?:iso|nrg)$/i.test(name)
export const isDiscMedium = (name: string): boolean => isDiscSheet(name) || isDiscImage(name)
// FLAC can carry a complete CD-DA cuesheet. Only consider it for an
// explicit drive, never as a boot image or by scanning ordinary music.
export const isFlacDiscCandidate = (name: string): boolean => /\.flac$/i.test(name)
export const isDriveMedium = (name: string): boolean => isDiscMedium(name) || isFlacDiscCandidate(name)

/** A CUE/CCD track list, ISO/NRG image or FLAC with an embedded CD cuesheet. */
export interface CddaDisc { readonly drive: string; readonly cue: string; readonly volumeLabel?: string }
export type DiscChange = ({ kind: 'insert' } & CddaDisc) | { kind: 'eject' | 'reset'; drive: string }
export function copyCddaDiscs(value?: readonly CddaDisc[]): readonly CddaDisc[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 26) throw new Error('Invalid virtual CDDA disc bindings')
  const drives = new Set<string>()
  return Object.freeze(value.map((disc) => {
    if (!disc || typeof disc.drive !== 'string' || !/^[a-z]$/i.test(disc.drive) ||
        typeof disc.cue !== 'string' || !disc.cue || disc.cue.length > 4096 || disc.cue.includes('\0'))
      throw new Error('Invalid virtual CDDA disc binding')
    const drive = disc.drive.toUpperCase()
    if (drives.has(drive)) throw new Error('Duplicate virtual CDDA drive')
    const { volumeLabel } = disc
    if (volumeLabel !== undefined && (typeof volumeLabel !== 'string' || volumeLabel.length > 255 || /[\0\r\n]/.test(volumeLabel)))
      throw new Error('Invalid virtual CD volume label')
    drives.add(drive)
    return Object.freeze({ drive, cue: disc.cue, ...(volumeLabel !== undefined && { volumeLabel }) })
  }))
}
/** Local decoder metadata; ByteSource and these ranges never cross a worklet. */
export type CddaPcmPart = ({ kind: 'silence'; frames: number } | {
  kind: 'file'; offset: number; size: number; encoding: 'encoded' | 's16le' | 's16be'
  startFrame: number; endFrame?: number
}) & { preEmphasis?: true }
export interface CddaPcmTrack { readonly parts: readonly CddaPcmPart[] }
