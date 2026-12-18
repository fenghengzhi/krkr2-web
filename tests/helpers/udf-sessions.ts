import assert from 'node:assert/strict'
import { sessionPositions, sessionTracks, type SessionFormat } from './disc-sessions.ts'
import { ascii, blockSize, concat, dataView, descriptor, directoryBytes, fileEntry, image, partitionStart, shortAd,
  type Entry } from './udf-fixture.ts'
import { discStoryFiles } from './udf-revisions.ts'

const blocks = 1024
export const sessionLabel = 'KRKR_CHAPTERS'
function materialize(disc: ReturnType<typeof image>) {
  const buffer = Buffer.alloc(disc.source.size)
  for (const [at, bytes] of disc.regions) buffer.set(bytes, at)
  return buffer
}

// Hand-authored ECMA-167 addresses. The partition origin remains on the
// first data track. Neither the closing session's first LBA nor the IMG
// offset of its contents is the origin of the file set or its allocations.
export function sessionStoryParts(binary: boolean) {
  const original = image(blocks, 'ORIGINAL'), last = image(blocks, sessionLabel),
    row = sessionPositions(blocks), start = row.lba, files = discStoryFiles(binary),
    get = (i: number) => last.regions.get(i * blockSize)!,
    tag = (id: number, i: number) => descriptor(id, start + i, get(i))
  const stale = ascii('throw new Exception("Original disc was mounted");')
  original.root([{ name: 'startup.tjs', icb: 4 }, { name: 'data.xp3', icb: 10 }])
  original.putFile(4, fileEntry(4, stale.length, stale, 3))

  // Write exactly two anchors, at S+256 and N-256. A reader probing just
  // LBA 256 or N will select the obsolete directory or miss both anchors.
  last.regions.delete((blocks - 1) * blockSize)
  for (const i of [256, blocks - 257]) {
    const v = dataView(get(i))
    v.setUint32(20, start + 257, true); v.setUint32(28, start + 270, true)
    tag(2, i)
  }
  const capacity = start + blocks - partitionStart - 300
  for (const i of [257, 270]) {
    const pd = dataView(get(i + 1)), lv = dataView(get(i + 2))
    pd.setUint32(192, capacity, true)
    lv.setUint32(252, start, true); lv.setUint32(436, start + 280, true)
    tag(1, i); tag(5, i + 1); tag(6, i + 2); tag(8, i + 3)
  }
  dataView(get(280)).setUint32(84, capacity, true)
  tag(9, 280); tag(8, 281)
  const fsd = get(partitionStart)
  dataView(fsd).setUint32(404, start + 1, true)
  descriptor(256, start, fsd)

  function folder(i: number, entries: Entry[]) {
    const block = start + i, data = directoryBytes(block, start + 1, entries, true)
    last.putFile(i, fileEntry(block, data.length, data, 3, true))
  }
  folder(1, [{ name: 'Release', icb: start + 2, directory: true }])
  const entries: Entry[] = []
  for (const [index, [path, data]] of Object.entries(files).entries()) {
    const name = path.slice('Release/'.length), i = 10 + index, icb = start + i
    if (name === 'data.xp3') {
      entries.push({ name, icb: 10 })
      assert(data.length < 80 * blockSize)
      original.putFile(10, fileEntry(10, data.length, shortAd(data.length, 100), 0))
      original.putFile(100, data)
    } else {
      entries.push({ name, icb })
      if (name === 'routes.xp3') {
        const runs = [shortAd(blockSize, 180), shortAd(data.length - blockSize, start + 150)]
        last.putFile(i, fileEntry(icb, data.length, concat(runs), 0))
        original.putFile(180, data.subarray(0, blockSize))
        last.putFile(150, data.subarray(blockSize))
      } else last.putFile(i, fileEntry(icb, data.length, data, 3))
    }
  }
  folder(2, entries)
  return { base: materialize(original), update: materialize(last), row, files }
}

export function sessionStory(binary: boolean, format: SessionFormat, zipped = false) {
  const { base, update } = sessionStoryParts(binary)
  return sessionTracks(base, update, format, zipped)
}
