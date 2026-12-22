import assert from 'node:assert/strict'

interface Box { at: number; end: number; size: number; type: string }
function boxes(bytes: Buffer, start = 0, end = bytes.length): Box[] {
  const rows: Box[] = []
  for (let at = start; at < end;) {
    assert(at + 8 <= end)
    const size = bytes.readUInt32BE(at), type = bytes.toString('ascii', at + 4, at + 8)
    assert(size >= 8 && at + size <= end, 'Expected ordinary 32-bit fixture boxes')
    rows.push({ at, size, end: at + size, type }); at += size
  }
  return rows
}
function movieVideoEntry(bytes: Buffer) {
  const moov = boxes(bytes).find(box => box.type === 'moov'); assert(moov)
  for (const trak of boxes(bytes, moov.at + 8, moov.end).filter(box => box.type === 'trak')) {
    const mdia = boxes(bytes, trak.at + 8, trak.end).find(box => box.type === 'mdia'); assert(mdia)
    const children = boxes(bytes, mdia.at + 8, mdia.end), hdlr = children.find(box => box.type === 'hdlr'); assert(hdlr)
    if (bytes.toString('ascii', hdlr.at + 16, hdlr.at + 20) !== 'vide') continue
    const minf = children.find(box => box.type === 'minf'); assert(minf)
    const stbl = boxes(bytes, minf.at + 8, minf.end).find(box => box.type === 'stbl'); assert(stbl)
    const stsd = boxes(bytes, stbl.at + 8, stbl.end).find(box => box.type === 'stsd'); assert(stsd)
    assert.equal(bytes.readUInt32BE(stsd.at + 12), 1)
    const [entry] = boxes(bytes, stsd.at + 16, stsd.end); assert(entry && entry.size >= 86)
    return { moov, entry, parents: [moov, trak, mdia, minf, stbl, stsd, entry],
      extensions: boxes(bytes, entry.at + 86, entry.end) }
  }
  throw new Error('Independent movie fixture has no video sample entry')
}
function atom(type: string, data: Buffer) {
  const header = Buffer.alloc(8); header.writeUInt32BE(data.length + 8); header.write(type, 4, 'ascii')
  return Buffer.concat([header, data])
}

/** Compare the original SPS/PPS and the entire decoder configuration even
 * when the container adds a display hint and converts the sound to AAC. */
export function movieAvcConfiguration(bytes: Uint8Array): Buffer {
  const input = Buffer.from(bytes), { entry, extensions } = movieVideoEntry(input)
  assert(['avc1', 'avc3'].includes(entry.type))
  const config = extensions.filter(box => box.type === 'avcC')
  assert.equal(config.length, 1)
  return input.subarray(config[0]!.at + 8, config[0]!.end)
}

/** Insert only a sample-description declaration. The mdat precedes the
 * final moov, so no media/chunk offsets are rewritten. */
export function declaredQuickTimeMovie(input: Buffer, declaration: 'nclc' | 'icc' | 'gamma' | 'unspecified',
  tag: 'rle ' | 'mp4v' | 'avc1') {
  const { moov, entry, parents, extensions } = movieVideoEntry(input)
  assert.equal(entry.type, tag); assert.equal(moov.end, input.length)
  assert(boxes(input).some(box => box.type === 'mdat' && box.end <= moov.at))
  assert(!extensions.some(box => box.type === 'colr' || box.type === 'gama'))
  const profile = declaration === 'icc' ? bitmapProfile() : undefined
  let extra: Buffer
  if (declaration === 'gamma') {
    const data = Buffer.alloc(4); data.writeUInt32BE(Math.round(2.2 * 65536)); extra = atom('gama', data)
  } else if (profile) extra = atom('colr', Buffer.concat([Buffer.from('prof'), profile]))
  else {
    const data = Buffer.alloc(10); data.write('nclc')
    for (const at of [4, 6, 8]) data.writeUInt16BE(declaration === 'unspecified' ? 2 : 1, at)
    extra = atom('colr', data)
  }
  const bytes = Buffer.concat([input.subarray(0, entry.end), extra, input.subarray(entry.end)])
  for (const parent of parents) bytes.writeUInt32BE(parent.size + extra.length, parent.at)
  return { bytes, profile }
}

/** Replace only the AVI stream format, borrowing
 * space from its adjacent JUNK reservation. All media and index offsets stay
 * at their original positions. Both extended DIBs carry explicit color data. */
export function extendedBitmapAvi(input: Buffer, declaration: 'avi-v4' | 'avi-v5',
  tag: 'MSVC' | 'DIV3' | 'XVID' | 'MP42' | 'RLE4' | 'RLE8' = 'MSVC') {
  assert.equal(input.toString('ascii', 0, 4), 'RIFF')
  assert.equal(input.toString('ascii', 8, 12), 'AVI ')
  const depth = tag === 'RLE4' ? 4 : tag === 'RLE8' ? 8 : tag === 'MSVC' ? 16 : 24
  const palette = depth <= 8 ? 4 * (1 << depth) : 0
  const stream = input.indexOf('vids' + (palette ? 'mrle' : tag))
  assert(stream >= 8 && input.toString('ascii', stream - 8, stream - 4) === 'strh')
  const at = stream + input.readUInt32LE(stream - 4), dib = at + 8, junk = dib + 40 + palette
  assert.equal(input.toString('ascii', at, at + 4), 'strf')
  assert.equal(input.readUInt32LE(at + 4), 40 + palette)
  assert.equal(input.readUInt32LE(dib), 40)
  assert.equal(input.readUInt16LE(dib + 14), depth)
  if (palette) assert.equal(input.readUInt32LE(dib + 16), depth === 8 ? 1 : 2)
  else assert.equal(input.toString('ascii', dib + 16, dib + 20), tag)
  assert.equal(input.toString('ascii', junk, junk + 4), 'JUNK')
  // Keep the palette at the end of strf. Both extended palette controls
  // explicitly use LCS_sRGB, so the reader never sees ICC bytes as colors.
  const profile = declaration === 'avi-v5' && !palette ? bitmapProfile() : undefined,
    header = declaration === 'avi-v5' ? 124 : 108, length = header + palette + (profile?.length ?? 0),
    remaining = input.readUInt32LE(junk + 4) - (length - 40 - palette)
  assert(remaining >= 0 && length % 2 === 0)
  const bytes = Buffer.from(input)
  bytes.fill(0, dib + 40, dib + length)
  if (palette) input.copy(bytes, dib + header, dib + 40, junk)
  bytes.writeUInt32LE(length, at + 4)
  bytes.writeUInt32LE(header, dib)
  bytes.writeUInt32LE(profile ? 0x4d424544 : 0x73524742, dib + 56) // PROFILE_EMBEDDED or LCS_sRGB
  if (profile) {
    bytes.writeUInt32LE(4, dib + 108) // LCS_GM_IMAGES
    bytes.writeUInt32LE(header, dib + 112)
    bytes.writeUInt32LE(profile.length, dib + 116)
    profile.copy(bytes, dib + header)
  }
  bytes.write('JUNK', dib + length, 'ascii')
  bytes.writeUInt32LE(remaining, dib + length + 4)
  return { bytes, profile }
}

/** Small authored ICC v2 RGB display profile with a gamma-2.2 curve and
 * D50-adapted RGB colorants. It is a profile-preservation negative control,
 * not a replacement color oracle for the untagged bitmap fixture. */
function bitmapProfile() {
  const xyz = (values: number[]) => {
    const out = Buffer.alloc(20); out.write('XYZ ')
    values.forEach((value, index) => out.writeInt32BE(Math.round(value * 65536), 8 + index * 4)); return out
  }, curve = Buffer.alloc(14), description = Buffer.from('KRKR authored RGB profile\0'),
    desc = Buffer.alloc(12 + description.length + 78), copyright = Buffer.from('text\0\0\0\0Author-created test profile\0')
  curve.write('curv'); curve.writeUInt32BE(1, 8); curve.writeUInt16BE(Math.round(2.2 * 256), 12)
  desc.write('desc'); desc.writeUInt32BE(description.length, 8); description.copy(desc, 12)
  const tags: Array<[string, Buffer]> = [
    ['desc', desc], ['cprt', copyright], ['wtpt', xyz([.9642, 1, .8249])],
    ['rXYZ', xyz([.4360747, .2225045, .0139322])], ['gXYZ', xyz([.3850649, .7168786, .0971045])],
    ['bXYZ', xyz([.1430804, .0606169, .7141733])], ['rTRC', curve], ['gTRC', curve], ['bTRC', curve],
  ], header = Buffer.alloc(132 + tags.length * 12), payload: Buffer[] = []
  header.writeUInt32BE(0x02100000, 8); header.write('mntr', 12); header.write('RGB ', 16); header.write('XYZ ', 20)
  ;[2026, 1, 1, 0, 0, 0].forEach((value, index) => header.writeUInt16BE(value, 24 + index * 2))
  header.write('acsp', 36); header.write('MSFT', 40); xyz([.9642, 1, .8249]).copy(header, 68, 8)
  header.write('KRKR', 80); header.writeUInt32BE(tags.length, 128)
  let offset = header.length
  tags.forEach(([name, bytes], index) => {
    const at = 132 + index * 12; header.write(name, at); header.writeUInt32BE(offset, at + 4)
    header.writeUInt32BE(bytes.length, at + 8)
    const aligned = Buffer.alloc((bytes.length + 3) & ~3); bytes.copy(aligned); payload.push(aligned); offset += aligned.length
  })
  header.writeUInt32BE(offset); return Buffer.concat([header, ...payload])
}

export interface MovieColorDeclaration {
  type: string; profile?: Buffer; primaries?: number; transfer?: number; matrix?: number; fullRange?: boolean
}
export function movieColorDeclaration(bytes: Uint8Array): MovieColorDeclaration | undefined {
  const buffer = Buffer.from(bytes), { extensions } = movieVideoEntry(buffer), colr = extensions.find(box => box.type === 'colr')
  if (!colr) return undefined
  const type = buffer.toString('ascii', colr.at + 8, colr.at + 12)
  if (type === 'prof' || type === 'rICC') return { type, profile: buffer.subarray(colr.at + 12, colr.end) }
  assert(type === 'nclc' || type === 'nclx'); assert(colr.size >= (type === 'nclx' ? 19 : 18))
  return { type, primaries: buffer.readUInt16BE(colr.at + 12), transfer: buffer.readUInt16BE(colr.at + 14),
    matrix: buffer.readUInt16BE(colr.at + 16), fullRange: type === 'nclx' && !!(buffer[colr.at + 18]! & 128) }
}
