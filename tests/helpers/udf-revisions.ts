import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { launchExpected, launcherStory, sceneExpected } from './launcher-story.ts'
import { ascii, blockSize, concat, dataView, descriptor, directoryBytes, fileEntry, image, longAd, partitionStart,
  shortAd, type Entry } from './udf-fixture.ts'
import { xp3Fixture } from './xp3-fixtures.ts'

// Independently authored UDF 1.02 §6.6 strategy 4096 pairs. Directory
// identifiers point at the first generation, even after later appends.
function pairTag(bytes: Uint8Array, prior: number, parent: number) {
  const view = dataView(bytes)
  view.setUint32(16, prior, true); view.setUint16(20, 4096, true)
  view.setUint16(22, 1, true); view.setUint16(24, 2, true); view.setUint32(28, parent, true)
}

export function revisionSlot(block: number, next: number | undefined, prior = 1, partition = 0, length = 2 * blockSize) {
  const bytes = new Uint8Array(next === undefined ? 36 : 52)
  pairTag(bytes, prior, block - 1)
  bytes[27] = next === undefined ? 11 : 3
  if (next !== undefined) bytes.set(longAd(length, next, 0, partition), 36)
  return descriptor(next === undefined ? 260 : 259, block, bytes)
}

export function revisionEntry(block: number, bytes: Uint8Array, prior = 0, parent = 0) {
  pairTag(bytes, prior, parent)
  dataView(bytes).setBigUint64(160, BigInt((parent || block) + 16), true)
  return descriptor(261, block, bytes)
}

export const recordedLabel = 'KRKR_REVISIONS'
export const discLaunchExpected = launchExpected.replaceAll('game://./Release/', 'file://./g/release/')
export const discSceneExpected = (route: string) => sceneExpected(route).replaceAll('game://./Release/', 'file://./g/release/')

export function discStoryFiles(binary: boolean) {
  const artwork = Buffer.concat(Array.from({ length: 128 }, (_, i) => createHash('sha256').update(String(i)).digest())),
    files = launcherStory(binary, { 'gallery.bin': artwork })
  assert(files['Release/routes.xp3']!.length > 2 * blockSize)
  return files
}

export function revisedStory(binary: boolean) {
  const disc = image(1024, recordedLabel), files = discStoryFiles(binary)
  const sector = (block: number) => (partitionStart + block) * blockSize
  for (const base of [257, 270]) {
    const pd = disc.regions.get((base + 1) * blockSize)!
    dataView(pd).setUint32(184, 2, true)
    descriptor(5, base + 1, pd)
  }
  const fsd = disc.regions.get(sector(0))!
  fsd.set(longAd(2 * blockSize, 1), 400); descriptor(256, 0, fsd)
  function directory(block: number, entries: Entry[], previous = 0) {
    const bytes = directoryBytes(block, 1, entries, true, 0, 2, true)
    disc.putFile(block, revisionEntry(block, fileEntry(block, bytes.length, bytes, 3, true), previous ? 1 : 0, previous))
  }
  // The stale root would boot a different game if its successor is missed.
  directory(1, [{ name: 'startup.tjs', icb: 4 }])
  disc.putFile(2, revisionSlot(2, 12))
  const stale = ascii('throw new Exception("Launched original directory");')
  disc.putFile(4, fileEntry(4, stale.length, stale, 3))
  directory(12, [{ name: 'Release', icb: 20, directory: true, pair: true }], 1)
  disc.putFile(13, revisionSlot(13, undefined))

  const children: Entry[] = [], updates = new Map<string, number>()
  for (const [index, [path, data]] of Object.entries(files).entries()) {
    const name = path.slice('Release/'.length), start = 32 + index * 2, latest = 96 + index * 2
    children.push({ name, icb: start, pair: true })
    if (name === 'data.xp3' || name === 'routes.xp3') {
      const old = xp3Fixture({ 'startup.tjs': stale, 'route.ks': '*east\n@scene value=obsolete\n' }).bytes,
        interim = 64 + index * 2
      updates.set(name, start)
      for (const [generation, at, next] of [[0, start, interim], [1, interim, latest]] as const) {
        disc.putFile(at, revisionEntry(at, fileEntry(at, old.length, shortAd(old.length, 150 + index), 0),
          generation, generation ? start : 0))
        disc.putFile(at + 1, revisionSlot(at + 1, next, generation + 1))
      }
      disc.putFile(150 + index, old)
      const first = 180 + index, second = 220 + index * 8
      assert(data.length < 9 * blockSize)
      const runs = [shortAd(Math.min(blockSize, data.length), first)]
      disc.putFile(first, data.subarray(0, blockSize))
      if (data.length > blockSize) {
        runs.push(shortAd(data.length - blockSize, second))
        disc.putFile(second, data.subarray(blockSize))
      }
      disc.putFile(latest, revisionEntry(latest, fileEntry(latest, data.length, concat(runs), 0), 2, interim))
      disc.putFile(latest + 1, revisionSlot(latest + 1, undefined, 3))
    } else {
      disc.putFile(start, revisionEntry(start, fileEntry(start, data.length, data, 3)))
      // An untouched WORM slot reads as an all-zero logical sector.
    }
  }
  directory(20, children)
  return { ...disc, sector, files, updates }
}

export function recordedStoryBytes(binary: boolean) {
  const disc = revisedStory(binary), buffer = Buffer.alloc(disc.source.size)
  for (const [at, bytes] of disc.regions) buffer.set(bytes, at)
  return buffer
}
