import type { Mp4Data } from './mp4-source.ts'

interface Extent { body: number; end: number }
type Children = (start: number, end: number) => (Extent & { kind: string })[]

function need(box: Extent, at: number, size: number) {
  if (at < box.body || size > box.end - at) throw new Error('Truncated MP4 timed text metadata')
}

/** Nero chapter list in movie udta. Times are unsigned 100 ns ticks.
 * Chapter labels are length-prefixed bytes, never storage addresses. */
export function checkChapterList(bytes: Mp4Data, box: Extent, version: number): void {
  let at = box.body + 4
  if (version === 1) {
    need(box, at, 4)
    if (bytes.getUint32(at)) throw new Error('Invalid MP4 chapter list prefix')
    at += 4
  }
  need(box, at, 1)
  const count = bytes.getUint8(at++)
  let previous = 0n
  for (let i = 0; i < count; i++) {
    need(box, at, 9)
    const start = bytes.getBigUint64(at)
    if (start < previous) throw new Error('MP4 chapters are out of order')
    previous = start
    const length = bytes.getUint8(at + 8)
    at += 9
    need(box, at, length)
    at += length
  }
  if (at !== box.end) throw new Error('Invalid MP4 chapter list length')
}

/** Track classification consists of a scheme URI and an optional value.
 * Both are inert metadata. Never resolve the scheme or fetch a resource. */
export function checkTrackKind(bytes: Mp4Data, box: Extent): void {
  const start = box.body + 4, length = box.end - start
  if (length < 2 || length > 4096 || !bytes.getUint8(start) || bytes.getUint8(box.end - 1))
    throw new Error('Invalid MP4 track kind')
  let terminators = 0
  for (let at = start; at < box.end; at++) if (!bytes.getUint8(at) && ++terminators > 2)
    throw new Error('Invalid MP4 track kind fields')
}

/** FFmpeg movenc.c uses the same text sample description layout for tx3g
 * subtitles and its QuickTime chapter track. After the basic SampleEntry
 * come 10 display bytes, an 8-byte box and a 12-byte style record. */
export function checkTimedTextEntry(bytes: Mp4Data, box: Extent, children: Children): void {
  need(box, box.body, 38)
  let fonts = false, rate = false
  for (const child of children(box.body + 38, box.end)) {
    if (child.kind === 'btrt') {
      if (rate || child.end - child.body !== 12) throw new Error('Invalid MP4 timed text bitrate')
      rate = true
    } else if (child.kind === 'ftab') {
      if (fonts) throw new Error('Duplicate MP4 timed text font table')
      fonts = true
      need(child, child.body, 2)
      const count = bytes.getUint16(child.body)
      let at = child.body + 2
      for (let i = 0; i < count; i++) {
        need(child, at, 3)
        const length = bytes.getUint8(at + 2)
        at += 3
        need(child, at, length)
        at += length
      }
      if (at !== child.end) throw new Error('Invalid MP4 timed text font table length')
    } else if (!['free', 'skip', 'wide'].includes(child.kind)) {
      throw new Error(`Unsupported or encrypted MP4 timed text property ${child.kind}`)
    }
  }
  if (!fonts) throw new Error('Missing MP4 timed text font table')
}
