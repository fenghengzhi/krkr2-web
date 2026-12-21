import assert from 'node:assert/strict'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { blockSize, dataView, descriptor, partitionStart, vatImage } from './udf-fixture.ts'

const at = (block: number) => block * blockSize

/** Independently author an open recording with a single anchor. Disc
 * descriptors use absolute LBAs while the two VATs keep relative tags. */
export function openRecording(revision: 0x150 | 0x201, options: {
  binary?: boolean; controls?: string; padding?: number; session?: number; anchor?: 256 | 512
} = {}) {
  const disc = vatImage(revision, options.binary, options.controls), latest = disc.versions[1]!
  const origin = options.session ?? 0, padding = options.padding ?? 0, anchor = options.anchor ?? 512
  const version = revision === 0x150 ? 2 : 3
  const tag = (block: number) => {
    const bytes = disc.regions.get(at(block))!, view = dataView(bytes)
    if (block === 258 || block === 289) {
      view.setUint32(188, origin + partitionStart, true)
      view.setUint32(192, Math.max(2048, latest.last + padding + 1 - partitionStart), true)
    }
    if (block === 259 || block === 290) view.setUint32(436, origin + 304, true)
    descriptor(view.getUint16(0, true), origin + block, bytes, version)
  }
  for (const base of [257, 288]) for (let i = 0; i < 5; i++) tag(base + i)
  tag(304); tag(305)
  const pointer = disc.regions.get(at(256))!
  dataView(pointer).setUint32(20, origin + 257, true)
  dataView(pointer).setUint32(28, origin + 288, true)
  disc.regions.delete(at(256)); disc.regions.delete(at(767))
  assert(!disc.regions.has(at(anchor)))
  disc.put(anchor, descriptor(2, origin + anchor, pointer, version))
  const bytes = Buffer.alloc(at(latest.last + padding + 1)), requests: [number, number][] = []
  for (const [offset, value] of disc.regions) bytes.set(value, offset)
  const source: ByteSource = { size: bytes.length, async read(offset, length) {
    assert(offset >= 0 && offset + length <= bytes.length)
    assert(length <= 65536)
    requests.push([offset, length])
    return bytes.subarray(offset, offset + length)
  } }
  return { source, bytes, latest, requests, anchor }
}
