import assert from 'node:assert/strict'
import type { ByteSource, Resource } from '../../src/engine/ports/storage.ts'
import { parseCloneCd } from '../../src/formats/disc/ccd.ts'
import { neroTrackSource, readNeroLayout } from '../../src/formats/disc/nrg.ts'

export function sessionSource(buffer: Buffer, reads: number[][] = []): ByteSource {
  return { size: buffer.length, async read(at, length) {
    assert(at >= 0 && length <= 65536 && length >= 0 && at + length <= buffer.length)
    reads.push([at, length])
    return buffer.subarray(at, at + length)
  }, borrowBlob: async (at, length) => new Blob([Uint8Array.from(buffer.subarray(at, at + length)).buffer]) }
}
export async function sessionLayout(files: readonly { buffer: Buffer }[], reads: number[][] = []) {
  if (files.length === 2) {
    const image = sessionSource(files[1]!.buffer, reads)
    const sheet = await parseCloneCd(files[0]!.buffer.toString(), 'Append.img', image)
    return { sheet, open: async (name: string) => { assert.equal(name, 'Append.img'); return image } }
  }
  const image = sessionSource(files[0]!.buffer, reads), { sheet, files: extents } = await readNeroLayout(image)
  return { sheet, open: async (name: string) => neroTrackSource(image, extents.get(name)!) }
}

export function sessionResources(files: readonly { name: string; buffer: Buffer }[]): Resource[] {
  return files.map(({ name, buffer }) => ({ name, size: buffer.length,
    source: { size: buffer.length, async read(at, length) {
      if (!name.endsWith('.zip')) assert(length <= 65536, 'Expected a bounded track read')
      return buffer.subarray(at, at + length)
    } },
    async read() {
      assert(name.endsWith('.ccd'), 'Only the CCD text descriptor needs a complete read')
      return buffer
    },
  }))
}
