import { cueLimits, type CueSheet, type CueTrack } from '../audio/cue.ts'
import type { ByteSource } from '../../engine/ports/storage.ts'
import { descrambleCdSectors } from './cd-scrambler.ts'

const invalid = (message: string): never => { throw new Error('Invalid CloneCD image: ' + message) }
const integerField = (fields: Map<string, string>, key: string): number => {
  const value = fields.get(key)
  if (value === undefined || !/^(?:-?\d+|0x[\da-f]+)$/i.test(value) || !Number.isSafeInteger(Number(value)))
    return invalid('missing or invalid ' + key)
  return Number(value)
}

interface TocEntry { session: number; control: number; start: number }
interface Recording { first: number; end: number; session: number; lba: number }

// PLBA is disc-relative, while INDEX may be session-relative. Many IMG
// files concatenate just the recorded sectors, omitting the space between
// sessions. Require a consistent index origin within each session and an
// exact fit to the entire IMG before using any computed byte offset.
function recordings(ids: number[], count: number, sectors: number, toc: Map<number, TocEntry>,
  ends: Map<number, number>, tracks: Map<number, Map<string, string>>) {
  const groups = Array.from({ length: count }, () => [] as number[])
  let last = 0, previous = -1
  for (const id of ids) {
    const row = toc.get(id)
    if (!row || row.session < last || row.start < 0 || row.start <= previous ||
        (ends.get(row.session) ?? 0) > 0x100000000 || row.start >= (ends.get(row.session) ?? 0)) return invalid('missing or inconsistent session TOC')
    if (row.session !== last && last && row.start < ends.get(last)!) return invalid('overlapping sessions')
    groups[row.session - 1]!.push(id)
    last = row.session; previous = row.start
  }
  if (groups.some(group => !group.length)) return invalid('session has no tracks')
  const complete = ends.get(count) === sectors
  const map = (imageIndices: boolean) => {
    const result = new Map<number, Recording>()
    let written = 0
    for (const group of groups) {
      const first = group[0]!, { start, session } = toc.get(first)!, header = tracks.get(first)
      const index = header?.has('index 1') ? integerField(header, 'index 1') : undefined
      const zero = header?.has('index 0') ? integerField(header, 'index 0') : undefined
      // Physical pregap at the start of a stored session. INDEX 0 is
      // sometimes absent even when the file contains a recorded pregap.
      const gap = index === undefined ? 0 : zero !== undefined ? index - Math.max(0, zero)
        : index === start ? (session === 1 ? start : 0) : imageIndices ? index - written : index
      if (gap < 0 || gap > start - (ends.get(session - 1) ?? 0)) return
      const offset = complete ? 0 : written + gap - start
      if (index !== undefined && index !== start && index !== start + offset && index !== gap) return
      const end = ends.get(session)! + offset
      if (!Number.isSafeInteger(end) || end > sectors || end <= written) return
      for (const id of group) {
        const lba = toc.get(id)!.start, fields = tracks.get(id)
        if (fields?.has('index 1') && integerField(fields, 'index 1') !== (index ?? start) + lba - start) return
        result.set(id, { session, lba, first: lba + offset, end })
      }
      written = end
    }
    if (written === sectors) return result
  }
  const relative = map(false), physical = map(true)
  if (relative && physical && ids.some(id => relative.get(id)!.first !== physical.get(id)!.first))
    return invalid('ambiguous recorded session offsets')
  return relative ?? physical ?? invalid('session indices do not match the length of the IMG')
}

/** For a single session, track INDEX positions and TOC PLBAs address the
 * companion IMG in 2352-byte sectors. CONTROL identifies data tracks and
 * the recorded sector header distinguishes Mode 1 from Mode 2. */
export async function parseCloneCd(text: string, imageName: string, image: ByteSource): Promise<CueSheet> {
  if (text.length > cueLimits.bytes || text.includes('\0')) return invalid('descriptor exceeds the text limit or contains NUL')
  const lines = text.split(/\r\n?|\n/)
  if (lines.length > cueLimits.lines) return invalid('descriptor exceeds the line limit')
  if (!Number.isSafeInteger(image.size) || image.size <= 0 || image.size % 2352) return invalid('incomplete IMG sectors')
  const sections = new Map<string, Map<string, string>>()
  let fields: Map<string, string> | undefined
  for (const raw of lines) {
    const line = raw.split(';', 1)[0]!.trim()
    if (!line) continue
    const heading = /^\[([^\]]+)\]$/.exec(line)
    if (heading) {
      const name = heading[1]!.trim().toLowerCase().replace(/\s+/g, ' ')
      if (sections.has(name)) return invalid('duplicate section ' + name)
      fields = new Map(); sections.set(name, fields)
      continue
    }
    const at = line.indexOf('=')
    if (!fields || at < 1) return invalid('expected section or property')
    const key = line.slice(0, at).trim().toLowerCase().replace(/\s+/g, ' ').replace(/^index 0(\d)$/, 'index $1')
    if (fields.has(key)) return invalid('duplicate property ' + key)
    fields.set(key, line.slice(at + 1).trim())
  }
  const header = sections.get('clonecd'), disc = sections.get('disc')
  if (!header || !disc || ![2, 3].includes(integerField(header, 'version'))) return invalid('unsupported CCD version')
  const sessions = integerField(disc, 'sessions')
  if (sessions < 1 || sessions > cueLimits.tracks) return invalid('invalid session count')
  const scrambled = disc.has('datatracksscrambled') ? integerField(disc, 'datatracksscrambled') : 0
  if (scrambled !== 0 && scrambled !== 1) return invalid('invalid DataTracksScrambled flag')
  const toc = new Map<number, TocEntry>(), ends = new Map<number, number>(), trackFields = new Map<number, Map<string, string>>()
  let leadOut = image.size / 2352
  for (const [section, values] of sections) {
    const track = /^track (\d+)$/.exec(section)
    if (track) {
      const id = Number(track[1])
      if (id < 1 || id > 99 || trackFields.has(id)) return invalid('invalid TRACK number')
      trackFields.set(id, values)
    } else if (/^entry \d+$/.test(section)) {
      const session = integerField(values, 'session'), point = integerField(values, 'point')
      if (session < 1 || session > sessions) return invalid('entry outside the declared sessions')
      if (point === 0xa2) {
        if (ends.has(session)) return invalid('duplicate session lead-out')
        ends.set(session, integerField(values, 'plba'))
        if (sessions === 1) leadOut = ends.get(1)!
      }
      if (point < 1 || point > 99 || (values.has('adr') && integerField(values, 'adr') !== 1)) continue
      if (toc.has(point)) return invalid('duplicate TOC track')
      toc.set(point, { session, control: integerField(values, 'control'), start: integerField(values, 'plba') })
    }
  }
  const tracks: CueTrack[] = [], ids = [...new Set([...toc.keys(), ...trackFields.keys()])].sort((a, b) => a - b)
  if (!ids.length || leadOut <= 0 || leadOut > image.size / 2352) return invalid('empty disc or invalid lead-out')
  const mapping = sessions === 1 ? undefined : recordings(ids, sessions, leadOut, toc, ends, trackFields)
  let previous = -1
  for (const id of ids) {
    const entry = toc.get(id), values = trackFields.get(id), indices = new Map<number, number>()
    if (values) for (const key of values.keys()) {
      const index = /^index (\d{1,2})$/.exec(key)
      if (index) indices.set(Number(index[1]), integerField(values, key))
    }
    const recorded = mapping?.get(id), first = recorded?.first ?? indices.get(1) ?? entry?.start
    if (first === undefined || first < 0 || (!recorded && entry && entry.start !== first)) return invalid('inconsistent track start')
    if (recorded) {
      const delta = first - (indices.get(1) ?? recorded.lba)
      for (const [number, value] of indices) indices.set(number, value + delta)
      const last = tracks.at(-1)?.recording
      if (last && last.session !== recorded.session) previous = last.endFrame - 1
    }
    indices.set(1, first)
    if (!tracks.length && (indices.get(0) ?? 0) < 0) indices.delete(0) // pregap before physical sector zero
    let last = previous
    for (const [, frame] of [...indices].sort(([a], [b]) => a - b)) {
      if (frame <= previous || frame < last || frame >= (recorded?.end ?? leadOut)) return invalid('overlapping or out-of-range track index')
      last = frame
    }
    previous = last
    if (entry && (entry.control < 0 || entry.control > 15)) return invalid('invalid TOC control')
    let mode = values?.has('mode') ? integerField(values, 'mode') : undefined
    const data = entry ? !!(entry.control & 4) : mode === 1 || mode === 2
    if (data) {
      // Some writers put the wrong MODE in an otherwise readable descriptor.
      // A real sector identifies its geometry, also for older TOC-only sheets.
      const raw = await image.read(first * 2352, 16)
      if (raw.length !== 16) return invalid('truncated IMG sector header')
      const sector = scrambled ? descrambleCdSectors(raw) : raw
      if (sector[0] === 0 && sector[11] === 0 && sector.subarray(1, 11).every((byte) => byte === 255))
        mode = sector[15]
      if (mode !== 1 && mode !== 2) return invalid('unrecognized data track in the IMG')
    } else if (entry) mode = 0
    if (mode !== 0 && mode !== 1 && mode !== 2) return invalid('unsupported track mode')
    const flags = new Set(values?.get('flags')?.toUpperCase().split(/\s+/).filter(Boolean))
    if (entry && mode === 0) {
      if (entry.control & 1) flags.add('PRE')
      if (entry.control & 2) flags.add('DCP')
      if (entry.control & 8) flags.add('4CH')
    }
    const lastTrack = tracks.at(-1)?.recording
    if (recorded && lastTrack?.session === recorded.session) lastTrack.endFrame = indices.get(0) ?? first
    tracks.push({ number: id, file: 0, mode: mode === 0 ? 'AUDIO' : `MODE${mode}/2352`,
      indices, flags: [...flags], pregap: 0, postgap: 0,
      ...(recorded && { recording: { session: recorded.session, lba: recorded.lba, endFrame: recorded.end } }) })
  }
  return { files: [{ name: imageName, type: 'BINARY' }], tracks, leadOut, ...(scrambled ? { scrambledData: true } : {}) }
}
