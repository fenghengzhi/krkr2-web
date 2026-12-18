import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

// Use the asymmetric, project-owned outlines and cmap in text-layout/fonts.json.
// Only the two layout tables are new. Keep every glyph at its original index.
export const lookupCases = ['flagged', 'filtered', 'reverse', 'wrapped', 'neighbours'] as const
export type LookupCase = typeof lookupCases[number]
const words = (...values: number[]) => {
  const bytes = Buffer.alloc(values.length * 2)
  values.forEach((value, i) => bytes.writeUInt16BE(value, i * 2))
  return bytes
}
const coverage = (...glyphs: number[]) => words(1, glyphs.length, ...glyphs)

function reverse(neighbour?: 'before' | 'after') {
  // Before and after deliberately give different answers for A. Only the
  // third, context-free rule is eligible on an isolated character.
  if (neighbour) return Buffer.concat([
    words(1, 14, ...(neighbour === 'before' ? [1, 20, 0] : [0, 1, 20]), 1, neighbour === 'before' ? 3 : 4),
    coverage(2), coverage(3),
  ])
  return Buffer.concat([words(1, 18, 0, 0, 4, 10, 7, 8, 9), coverage(2, 4, 5, 6)])
}

export function lookupTable(kind: LookupCase) {
  const single = kind === 'flagged' || kind === 'filtered', wrap = kind === 'wrapped' || kind === 'filtered'
  const items = single
    ? [Buffer.concat([words(2, 14, 4, 10, 7, 8, 9), coverage(2, 4, 5, 6)])]
    : [reverse('before'), reverse('after'), ...(kind === 'neighbours' ? [] : [reverse()])]
  const type = single ? 1 : 8, flags = kind === 'filtered' ? 0x10 : kind === 'flagged' ? 8 : kind === 'wrapped' ? 0x100 : 0
  const subtables = wrap ? items.map(item => Buffer.concat([words(1, type, 0, 8), item])) : items
  const filter = flags & 0x10 ? [0] : []
  let start = 6 + 2 * (items.length + filter.length)
  const offsets = subtables.map(table => { const at = start; start += table.length; return at })
  const script = Buffer.concat([words(1), Buffer.from('DFLT'), words(8, 4, 0, 0, 0xffff, 1, 0)])
  const feature = Buffer.concat([words(1), Buffer.from('vert'), words(8, 0, 1, 0)])
  return Buffer.concat([words(1, 0, 10, 10 + script.length, 10 + script.length + feature.length),
    script, feature, words(1, 4, wrap ? 7 : type, flags, items.length, ...offsets, ...filter), ...subtables])
}

const padded = (size: number) => (size + 3) & ~3
function checksum(bytes: Buffer) {
  let sum = 0
  for (let at = 0; at < bytes.length; at += 4) sum = (sum + bytes.readUInt32BE(at)) >>> 0
  return sum
}

export function lookupFont(kind: LookupCase, table = lookupTable(kind)) {
  const base = readFileSync(new URL('../fixtures/text-layout/vert.ttf', import.meta.url))
  if (createHash('sha256').update(base).digest('hex') !== 'd503dea64ad992dc9b42101d29800160c51b1cc9bac28ed4d70eb40585423906')
    throw new Error('Unexpected vertical outline font')
  const records = new Map<string, Buffer>()
  for (let i = 0; i < base.readUInt16BE(4); i++) {
    const at = 12 + i * 16, start = base.readUInt32BE(at + 8)
    records.set(base.toString('ascii', at, at + 4), base.subarray(start, start + base.readUInt32BE(at + 12)))
  }
  // Give glyph 9 a mark class, an attachment class and membership in set 0.
  records.set('GDEF', Buffer.concat([words(1, 2, 14, 0, 0, 30, 38),
    words(2, 2, 2, 8, 1, 9, 9, 3), words(1, 9, 1, 1), words(1, 1, 0, 8), coverage(9)]))
  records.set('GSUB', table)
  const count = records.size, power = Math.floor(Math.log2(count)), search = (1 << power) * 16
  let offset = 12 + count * 16, head = 0
  const out = Buffer.alloc(offset + [...records.values()].reduce((sum, item) => sum + padded(item.length), 0))
  words(1, 0, count, search, power, count * 16 - search).copy(out)
  for (const [i, tag] of [...records.keys()].sort().entries()) {
    const entry = 12 + i * 16, item = records.get(tag)!
    item.copy(out, offset)
    if (tag === 'head') { head = offset; out.writeUInt32BE(0, head + 8) }
    out.write(tag, entry, 4, 'ascii')
    out.writeUInt32BE(checksum(out.subarray(offset, offset + padded(item.length))), entry + 4)
    out.writeUInt32BE(offset, entry + 8)
    out.writeUInt32BE(item.length, entry + 12)
    offset += padded(item.length)
  }
  out.writeUInt32BE((0xb1b0afba - checksum(out)) >>> 0, head + 8)
  return out
}
