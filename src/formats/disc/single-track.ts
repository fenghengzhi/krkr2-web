import type { ByteSource } from '../../engine/ports/storage.ts'
import { isDataSector, type DiscVolumeTrack } from './track.ts'
import { form2SectorMap } from './xa-sector-map.ts'

// A BIN or IMG suffix alone does not identify a disc. Probe the same
// volume recognition sequence read by the ISO and UDF readers. A raw
// track can include the first CD's two-second pregap before INDEX 01.
const strides = [2048, 2352, 2336] as const
const descriptor = 16

export function possibleSingleTrack(size: number): boolean {
  return Number.isSafeInteger(size) &&
    strides.some(bytes => size % bytes === 0 && size / bytes > descriptor)
}

/** Infer only a single data track. The filesystem still has to validate
 * the volume, directory and every data sector before exposing its files. */
export async function readSingleTrack(source: ByteSource, file: string): Promise<DiscVolumeTrack | undefined> {
  if (!possibleSingleTrack(source.size)) return
  let found: DiscVolumeTrack | undefined
  for (const bytes of strides) {
    if (source.size % bytes) continue
    const length = bytes === 2048 ? 7 : bytes === 2336 ? 15 : 31
    for (const first of bytes === 2048 ? [0] : [0, 150]) {
      const sectors = source.size / bytes - first
      if (sectors <= descriptor) continue
      const header = await source.read((first + descriptor) * bytes, length)
      if (header.length !== length) throw new Error('Incomplete data track descriptor')
      const payload = bytes === 2048 ? 0 : bytes === 2336 ? 8 : header[15] === 1 ? 16 : 24
      const layout = { bytes, payload }
      if (!isDataSector(header, layout) || header[payload + 6] !== 1) continue
      const id = String.fromCharCode(...header.subarray(payload + 1, payload + 6))
      const type = header[payload]
      if (!(id === 'CD001' && type <= 3 || id === 'BEA01' && type === 0)) continue
      if (found) throw new Error('光盘数据轨有多个可能的起点或扇区布局，请使用配套的 CUE 或 CCD。')
      found = { file, first, layout }
      // A single MODE2/2336 track omits the sync and address header.
      // LBA 0 is frame 150, regardless of whether the pregap was stored.
      if (bytes === 2336) found.rawForm2 = form2SectorMap([
        { start: 0, end: sectors, byteOffset: first * bytes, source, stride: bytes },
      ], sectors, 150)
    }
  }
  return found
}
