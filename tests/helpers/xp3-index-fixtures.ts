import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import { createDeflate, inflateSync } from 'node:zlib'

export function xp3Size(value: number) {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64LE(BigInt(value))
  return bytes
}

export function xp3Field(tag: string, bytes: Buffer) {
  return Buffer.concat([Buffer.from(tag), xp3Size(bytes.length), bytes])
}

/** Transform a test writer's single index independently of the player.
 * Preserve every member, offset, compression flag and payload byte. */
export function splitXp3Index(bytes: Buffer) {
  const offset = Number(bytes.readBigUInt64LE(11)), flag = bytes[offset]!
  if (flag !== 0 && flag !== 1) throw new Error('Expected one ordinary test index')
  const start = offset + (flag ? 17 : 9)
  if (start + Number(bytes.readBigUInt64LE(offset + 1)) !== bytes.length)
    throw new Error('Missing final XP3 index')
  const body = bytes.subarray(start)
  return { prefix: bytes.subarray(0, offset), table: flag ? inflateSync(body) : body }
}

/** A private extension within the first File separates its name from the
 * segment table. Even the fixture writer never needs the full expanded data. */
export async function largeXp3Index(bytes: Buffer, padding = 64 * 1024 * 1024 + 317) {
  const { prefix, table } = splitXp3Index(bytes)
  if (table.toString('ascii', 0, 4) !== 'File' || table.toString('ascii', 12, 16) !== 'info')
    throw new Error('Expected a File containing info first')
  const infoEnd = 24 + Number(table.readBigUInt64LE(16))
  const head = Buffer.concat([
    Buffer.from('File'), xp3Size(Number(table.readBigUInt64LE(4)) + 12 + padding),
    table.subarray(12, infoEnd), Buffer.from('xtra'), xp3Size(padding),
  ])
  const tail = table.subarray(infoEnd)
  function* plain() {
    yield head
    const page = Buffer.alloc(65536, 0x52)
    for (let left = padding; left > 0; left -= page.length) yield page.subarray(0, Math.min(page.length, left))
    yield tail
  }
  const parts: Buffer[] = []
  for await (const part of Readable.from(plain()).pipe(createDeflate({ level: 1 }))) parts.push(part)
  const packed = Buffer.concat(parts), expanded = head.length + padding + tail.length
  const archive = Buffer.concat([prefix, Buffer.from([1]), xp3Size(packed.length), xp3Size(expanded), packed])
  return { bytes: archive, evidence: {
    bytes: archive.length, sha256: createHash('sha256').update(archive).digest('hex'),
    offset: prefix.length, packed: packed.length, expanded, padding,
    originalTableSha256: createHash('sha256').update(table).digest('hex'),
    extension: 'xtra between first info and segm', zlibAdler32: packed.readUInt32BE(packed.length - 4),
  } }
}
