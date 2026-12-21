import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ImageCache,
  autoImageCacheBytes,
  maximumImageCacheBytes,
} from '../../src/engine/storage/image-cache.ts'
import { ImageLoader } from '../../src/engine/storage/images.ts'
import { StorageResolver } from '../../src/engine/storage/resolver.ts'
import { SaveOverlay } from '../../src/engine/storage/save-overlay.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'
import type { DecodedImage } from '../../src/engine/ports/graphics.ts'
import type { ImageDecodeSelection } from '../../src/formats/image/selection.ts'
import { noColorKey } from '../../src/engine/graphics/loading.ts'

const resource = (name: string, value = 1): Resource => ({
  name,
  cacheToken: {},
  size: 1,
  read: async () => Uint8Array.of(value),
})
const pixels = (value = 1): DecodedImage => ({
  width: 1,
  height: 1,
  data: Uint8Array.of(value, 2, 3, 64),
})
async function finish<T>(work: Generator<void, T>): Promise<T> {
  let next = work.next()
  while (!next.done) next = work.next()
  return next.value
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}
function loaderFixture() {
  const storage = new StorageResolver(),
    reads: string[] = []
  for (const name of ['a', 'b', 'c', 'd'])
    storage.mount([resource(name + '.png', name.charCodeAt(0))])
  let now = 0,
    cancelled = false,
    yields = 0
  const loader = new ImageLoader(
    (name) => {
      try {
        return storage.resolve(name)
      } catch {
        return undefined
      }
    },
    async (bytes) => {
      const name = String.fromCharCode(bytes[0]!)
      reads.push(name)
      now += 4
      return pixels(bytes[0])
    },
    finish,
    {
      now: () => now,
      check: () => {
        if (cancelled) throw new Error('Cancelled')
      },
      yield: async () => {
        yields++
      },
    },
  )
  return {
    loader,
    storage,
    reads,
    cancel: () => {
      cancelled = true
    },
    get yields() {
      return yields
    },
  }
}

test('decoded image LRU obeys payload bytes, resizing and disabled/automatic limits', async () => {
  const reads: string[] = [],
    cache = new ImageCache(async (r) => {
      reads.push(r.name)
      return pixels()
    })
  const a = resource('a'),
    b = resource('b'),
    c = resource('c')
  cache.setLimit(8)
  await cache.read(a)
  await cache.read(b)
  await cache.read(a)
  await cache.read(c)
  assert.deepEqual(reads, ['a', 'b', 'c'])
  await cache.read(a)
  await cache.read(b)
  assert.deepEqual(reads, ['a', 'b', 'c', 'b'])
  assert.equal(cache.snapshot().imageCacheBytes, 8)
  cache.setLimit(4)
  assert.equal(cache.snapshot().imageCacheEntries, 1)
  cache.setLimit(0)
  await cache.read(a)
  await cache.read(a)
  assert.equal(cache.snapshot().imageCacheEntries, 0)
  assert.deepEqual(reads.slice(-2), ['a', 'a'])
  cache.setLimit(-1)
  assert.equal(cache.limit, autoImageCacheBytes)
  cache.setLimit(Number.MAX_SAFE_INTEGER)
  assert.equal(cache.limit, maximumImageCacheBytes)
  for (const invalid of [-2, 0.5, NaN, Infinity])
    assert.throws(() => cache.setLimit(invalid), /Invalid/)
  cache.setLimit(3)
  await cache.read(a)
  assert.equal(cache.snapshot().imageCacheBytes, 0)
})

test('cache payload accounting includes indices and tags; consumer mutations cannot poison it', async () => {
  const cache = new ImageCache(async () => ({
      ...pixels(),
      indices: Uint8Array.of(7),
      metadata: new Map([['k', 'xy']]),
    })),
    r = resource('a')
  const first = await cache.read(r)
  first.data.fill(0)
  first.indices![0] = 99
  first.metadata!.set('k', 'changed')
  const second = await cache.read(r)
  assert.deepEqual([...second.data], [1, 2, 3, 64])
  assert.equal(second.indices![0], 7)
  assert.equal(second.metadata!.get('k'), 'xy')
  assert.equal(cache.snapshot().imageCacheBytes, 11)
  cache.setLimit(10)
  assert.equal(cache.snapshot().imageCacheEntries, 0)
  const invalid = new ImageCache(async () => ({ ...pixels(), indices: new Uint8Array(2) }))
  await assert.rejects(invalid.read(r), /Invalid decoded/)
  assert.equal(invalid.snapshot().imageCachePending, 0)
})

test('cache caps entry count even when tiny images fit the byte budget', async () => {
  let reads = 0
  const cache = new ImageCache(async () => {
      reads++
      return pixels()
    }),
    resources = Array.from({ length: 4097 }, (_, i) => resource(String(i)))
  for (const r of resources.slice(0, 4096)) await cache.read(r)
  cache.setLimit(-1)
  assert.equal(cache.snapshot().imageCacheEntries, 4096)
  await cache.read(resources[4096]!)
  await cache.read(resources[0]!)
  assert.equal(reads, 4098)
  assert.equal(cache.snapshot().imageCacheEntries, 4096)
})

test('concurrent reads coalesce, keep separate results and retry decoding failures', async () => {
  const gate = deferred<DecodedImage>(),
    r = resource('same')
  let reads = 0
  const cache = new ImageCache(async () => {
    reads++
    return gate.promise
  })
  const first = cache.read(r),
    second = cache.read({ ...r })
  await Promise.resolve()
  assert.equal(reads, 1)
  assert.equal(cache.snapshot().imageCachePending, 1)
  gate.resolve(pixels())
  const [a, b] = await Promise.all([first, second])
  a.data[0] = 0
  assert.equal(b.data[0], 1)
  let attempts = 0
  const failed = new ImageCache(async () => {
    if (++attempts === 1) throw new Error('Broken')
    return pixels()
  })
  await assert.rejects(failed.read(r), /Broken/)
  await failed.read(r)
  assert.equal(attempts, 2)
})

test('clear, invalidation and resource replacement cannot resurrect stale pending entries', async () => {
  for (const action of ['clear', 'invalidate'] as const) {
    const old = deferred<DecodedImage>(),
      fresh = deferred<DecodedImage>(),
      a = resource('same'),
      b = resource('same'),
      cache = new ImageCache((r) => (r === a ? old.promise : fresh.promise))
    const first = cache.read(a)
    if (action === 'clear') cache.clear()
    else cache.invalidate('same')
    const second = cache.read(b)
    old.resolve(pixels(1))
    await first
    assert.equal(cache.snapshot().imageCachePending, 1)
    assert.equal(cache.snapshot().imageCacheEntries, 0)
    fresh.resolve(pixels(9))
    await second
    assert.equal((await cache.read(b)).data[0], 9)
    assert.equal(cache.snapshot().imageCacheMisses, 2)
  }
  const gate = deferred<DecodedImage>(),
    cache = new ImageCache(() => gate.promise),
    pending = cache.read(resource('a'))
  cache.dispose()
  gate.resolve(pixels())
  await assert.rejects(pending, /disposed/)
  assert.equal(cache.snapshot().imageCacheBytes, 0)
  await assert.rejects(cache.read(resource('a')), /disposed/)
})

test('mounted and saved resource versions stay stable until replacement and preserve captured bytes', async () => {
  const storage = new StorageResolver(),
    a = resource('Art/a.png')
  storage.mount([a])
  storage.addAutoPath('Art/')
  const before = storage.resolve('A.PNG')
  assert.equal(before, storage.resolve('Art/a.png'))
  assert.throws(() => storage.mount([resource('Art/a.png'), resource('../invalid')]))
  assert.equal(before, storage.resolve('a.png'))
  storage.mount([a])
  assert.notEqual(before.cacheToken, storage.resolve('a.png').cacheToken)
  const changed: string[] = [],
    overlay = new SaveOverlay(new MemorySaveStore(), (name) => changed.push(name))
  await overlay.initialize()
  overlay.write('save/a.png', Uint8Array.of(1))
  const saved = overlay.resource('SAVE/A.PNG')!
  assert.equal(saved, overlay.resource('save/a.png'))
  overlay.write('save/a.png', Uint8Array.of(2))
  assert.notEqual(saved.cacheToken, overlay.resource('save/a.png')!.cacheToken)
  assert.deepEqual([...(await saved.read())], [1])
  assert.deepEqual([...(await overlay.resource('save/a.png')!.read())], [2])
  const current = overlay.resource('save/a.png')
  assert.throws(() => overlay.write('save/a.png', new Uint8Array(64 * 1024 * 1024 + 1)), /budget/)
  assert.equal(current, overlay.resource('save/a.png'))
  assert.deepEqual(changed, ['save/a.png', 'save/a.png'])
})

test('processed preloading charges duplicate results and retouches the attempted prefix within a soft limit', async () => {
  for (const limit of [8, -4, 0]) {
    const f = loaderFixture()
    f.loader.setLimit(12)
    const report = await f.loader.touch(['a', 'a', 'b', 'c'], limit)
    assert.equal(report, limit === 0
      ? '(info) Touching a, a, b ... aborted [limit bytes exceeded] (elapsed 8ms)'
      : '(info) Touching a, a ... aborted [limit bytes exceeded] (elapsed 4ms)')
    // Each successful 1x1 result charges four bytes, even when the second a
    // is a hit. The two-image allowance is exhausted before b is attempted.
    assert.deepEqual(f.reads, limit === 0 ? ['a', 'b'] : ['a'])
    assert.equal(f.loader.snapshot().imageCacheBytes, limit === 0 ? 8 : 4)
    assert.equal(f.loader.snapshot().imageCacheMisses, limit === 0 ? 2 : 1)
    if (limit !== 0) {
      await f.loader.load('c', noColorKey)
      await f.loader.load('d', noColorKey)
      await f.loader.load('a', noColorKey)
      assert.equal(f.reads.filter((n) => n === 'a').length, 1)
    }
  }
  const f = loaderFixture()
  f.loader.setLimit(8)
  assert.equal(await f.loader.touch(['a'], -8), undefined)
  assert.deepEqual(f.reads, [])
  f.loader.setLimit(0)
  assert.equal(await f.loader.touch(['a']), undefined)
  assert.deepEqual(f.reads, [])
  f.loader.setLimit(3)
  await f.loader.touch(['a', 'b'])
  assert.deepEqual(f.reads, ['a'])
  assert.equal(f.loader.snapshot().imageCacheBytes, 4, 'A successful image may overshoot the native soft limit')
  await f.loader.load('b', noColorKey)
  await f.loader.load('a', noColorKey)
  assert.deepEqual(f.reads, ['a', 'b', 'a'], 'A later miss evicts the old overshoot; retouch cannot protect or resurrect it')
  assert.equal(f.loader.snapshot().imageCacheBytes, 4)
})

test('preload timeout finishes the current image, ignores missing/broken images and checks cancellation', async () => {
  const f = loaderFixture()
  f.loader.setLimit(32)
  assert.equal(await f.loader.touch(['missing', 'a', 'b', 'c'], 4, 3, () => 'missing image'),
    '(info) Touching missing(error!:missing image), a ... aborted [timed out] (elapsed 4ms)')
  assert.deepEqual(f.reads, ['a'])
  assert.equal(f.loader.snapshot().imageCacheEntries, 1)
  assert.equal(f.loader.snapshot().imageCacheMisses, 2, 'A missing processed request is still a miss')
  await f.loader.touch(['missing', 'b', 'c'])
  assert.deepEqual(f.reads, ['a', 'b', 'c'])
  assert.ok(f.yields > 0)
  const broken = resource('broken.png')
  f.storage.mount([
    {
      ...broken,
      read: async () => {
        throw new Error('Broken file')
      },
    },
  ])
  assert.match((await f.loader.touch(['broken', 'd']))!, /broken\(error!:.*\), d \(elapsed /)
  await assert.rejects(f.loader.rule('broken'), /Broken file/)
  f.cancel()
  await assert.rejects(f.loader.touch(['a']), /Cancelled/)
  await assert.rejects(f.loader.touch(['a'], 0, -1), /Invalid/)
})

test('processed keys isolate mutations and retain AutoPath hits until clear while resource mutations invalidate dependencies', async () => {
  const storage = new StorageResolver(),
    reads: number[] = [],
    lookups: string[] = [],
    decode = async (bytes: Uint8Array) => {
      const n = bytes[0]!
      reads.push(n)
      return { ...pixels(n), indices: Uint8Array.of(n), metadata: new Map([['source', String(n)]]) }
    }
  storage.mount([
    resource('base/a.png', 7),
    resource('patch/a.png', 9),
    resource('base/a_p.png', 4),
  ])
  storage.addAutoPath('base/')
  const loader = new ImageLoader(
    (name) => {
      lookups.push(name)
      try {
        return storage.resolve(name)
      } catch {
        return undefined
      }
    },
    decode,
    finish,
    { now: () => 0, check() {}, yield: async () => {} },
  )
  await loader.touch(['a'])
  // TouchImages may discover the province name, but never reads its pixels.
  assert.deepEqual(reads, [7])
  const keyed = await loader.load('a', 0x03000007)
  assert.equal(keyed.image.data[3], 64, 'PNG handler alpha is not replaced by generic index masking')
  assert.equal(keyed.image.indices, undefined, 'Source palette indices are not retained in normal output')
  keyed.image.data.fill(0)
  keyed.image.metadata!.set('source', 'changed')
  const again = await loader.load('a', 0x03000007)
  assert.deepEqual([...again.image.data], [7, 2, 3, 64])
  assert.equal(again.image.metadata!.get('source'), '7')
  const plain = await loader.load('a.png', noColorKey)
  assert.equal(plain.image.data[3], 64)
  assert.equal(plain.province![0], 4)
  assert.equal(loader.snapshot().imageCacheBytes, 13, 'Three RGBA requests plus one packed province byte; metadata is resident-only')
  assert.deepEqual(reads, [7, 7, 4, 7], 'Bare name, explicit suffix and color key are independent processed requests')
  storage.mount([resource('base/a_p.png', 5)])
  loader.invalidate('base/a_p.png') // Same explicit mutation notification used by Session.
  assert.equal((await loader.load('a', noColorKey)).province![0], 5)
  storage.addAutoPath('patch/')
  loader.namespaceChanged()
  assert.equal(storage.resolve('a.png').name, 'patch/a.png')
  const beforeHit = lookups.length
  assert.equal((await loader.load('a', noColorKey)).image.data[0], 7)
  assert.equal(lookups.length, beforeHit, 'A processed hit does not resolve the new namespace or rediscover companions')
  loader.clear()
  assert.equal((await loader.load('a', noColorKey)).image.data[0], 9)
  storage.removeAutoPath('patch/')
  loader.namespaceChanged()
  assert.equal((await loader.load('a', noColorKey)).image.data[0], 9)
  loader.clear()
  assert.equal((await loader.load('a', noColorKey)).image.data[0], 7)
  assert.deepEqual(reads, [7, 7, 4, 7, 7, 5, 9, 5, 7, 5])
  loader.dispose()
  assert.equal(loader.snapshot().imageCacheEntries, 0)
  assert.equal(loader.snapshot().imageCacheBytes, 0)
  assert.equal(loader.snapshot().imageCachePending, 0)
})

test('canonical invalidation revokes every selected-mode flight without letting late results repopulate', async () => {
  const normal: ImageDecodeSelection = { format: 'png', mode: 'normal' },
    gray: ImageDecodeSelection = { format: 'png', mode: 'grayscale' },
    oldNormal = deferred<DecodedImage>(), oldGray = deferred<DecodedImage>(),
    freshNormal = deferred<DecodedImage>(), freshGray = deferred<DecodedImage>(),
    old = resource('art/same.png'), fresh = resource('art/same.png'),
    cache = new ImageCache((r, selection) => r === old
      ? (selection?.mode === 'normal' ? oldNormal.promise : oldGray.promise)
      : (selection?.mode === 'normal' ? freshNormal.promise : freshGray.promise))
  const firstNormal = cache.read(old, normal), firstGray = cache.read(old, gray)
  assert.equal(cache.snapshot().imageCachePending, 2)
  cache.invalidate('art/same.png')
  assert.equal(cache.snapshot().imageCachePending, 0)
  const nextNormal = cache.read(fresh, normal), nextGray = cache.read(fresh, gray)
  oldNormal.resolve(pixels(1)); oldGray.resolve(pixels(2))
  await Promise.all([firstNormal, firstGray])
  assert.equal(cache.snapshot().imageCachePending, 2)
  assert.equal(cache.snapshot().imageCacheEntries, 0)
  freshNormal.resolve(pixels(8)); freshGray.resolve(pixels(9))
  await Promise.all([nextNormal, nextGray])
  assert.equal((await cache.read(fresh, normal)).data[0], 8)
  assert.equal((await cache.read(fresh, gray)).data[0], 9)
  assert.equal(cache.snapshot().imageCacheEntries, 2)
  cache.invalidate('art/same.png')
  assert.equal(cache.snapshot().imageCacheEntries, 0)
  assert.equal(cache.snapshot().imageCacheBytes, 0)
})

test('resource token replacement is checked independently for every cached decode mode', async () => {
  const normal: ImageDecodeSelection = { format: 'bmp', mode: 'normal' },
    palette: ImageDecodeSelection = { format: 'bmp', mode: 'palettized' },
    original = resource('same.bmp', 1), replacement = resource('same.bmp', 9),
    cache = new ImageCache(async (r, selection) => ({
      ...pixels((await r.read())[0]),
      ...(selection?.mode === 'palettized' ? { indices: Uint8Array.of(7) } : {}),
    }))
  const oldNormal = await cache.read(original, normal), oldPalette = await cache.read(original, palette)
  assert.equal((await cache.read(replacement, normal)).data[0], 9)
  assert.equal((await cache.read(replacement, palette)).data[0], 9)
  assert.equal(oldNormal.data[0], 1)
  assert.equal(oldPalette.data[0], 1)
  assert.equal(cache.snapshot().imageCacheMisses, 4)
  assert.equal(cache.snapshot().imageCacheEntries, 2)
})

test('disposing the cache rejects every selected-mode reader and retains no late source pixels', async () => {
  const gate = deferred<DecodedImage>(), r = resource('same.png'), cache = new ImageCache(() => gate.promise),
    normal = cache.read(r, { format: 'png', mode: 'normal' }),
    grayscale = cache.read(r, { format: 'png', mode: 'grayscale' }),
    assertions = [assert.rejects(normal, /disposed/), assert.rejects(grayscale, /disposed/)]
  assert.equal(cache.snapshot().imageCachePending, 2)
  cache.dispose()
  gate.resolve(pixels())
  await Promise.all(assertions)
  assert.equal(cache.snapshot().imageCacheEntries, 0)
  assert.equal(cache.snapshot().imageCachePending, 0)
  assert.equal(cache.snapshot().imageCacheBytes, 0)
})
