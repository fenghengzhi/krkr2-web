import assert from 'node:assert/strict'

export interface RawBox { kind: string; start: number; body: number; end: number }
export function words(...values: number[]) {
  const bytes = new Uint8Array(values.length * 4), view = new DataView(bytes.buffer)
  values.forEach((value, index) => view.setUint32(4 * index, value))
  return bytes
}
export const text = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
export function boxes(bytes: Uint8Array, start = 0, end = bytes.length): RawBox[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), result: RawBox[] = []
  for (let at = start; at < end;) {
    const short = view.getUint32(at), header = short === 1 ? 16 : 8,
      size = short === 1 ? Number(view.getBigUint64(at + 8)) : short || end - at
    assert(size >= header && size <= end - at)
    result.push({ kind: text(bytes, at + 4), start: at, body: at + header, end: at + size })
    at += size
  }
  return result
}
export const inside = (bytes: Uint8Array, box: RawBox) => boxes(bytes, box.body, box.end)
export function required(items: RawBox[], kind: string): RawBox {
  const found = items.filter((box) => box.kind === kind)
  assert.equal(found.length, 1, kind)
  return found[0]!
}
export function tracks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  return inside(bytes, required(boxes(bytes), 'moov')).filter((box) => box.kind === 'trak').map((box) => {
    const contents = inside(bytes, box), header = required(contents, 'tkhd'), version = bytes[header.body]!,
      media = inside(bytes, required(contents, 'mdia')), handler = required(media, 'hdlr')
    return { box, header, media, id: view.getUint32(header.body + (version ? 20 : 12)),
      kind: text(bytes, handler.body + 8), alternate: header.body + (version ? 46 : 34) }
  })
}
export function changeType(bytes: Uint8Array, box: RawBox, kind: string): void {
  bytes.set([...kind].map((character) => character.charCodeAt(0)), box.start + 4)
}
