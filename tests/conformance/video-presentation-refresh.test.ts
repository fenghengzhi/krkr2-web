import test from 'node:test'
import assert from 'node:assert/strict'
import { PresentationRefresh } from '../../src/backends/video/browser/presentation-refresh.ts'
import { waitForClockPresentation } from '../../src/backends/video/browser/clock-seek.ts'

function fixture() {
  let next = 0, attached = 0, created = 0, denied = false
  const timers = new Map<number, () => void>(), frames = new Map<number, () => void>(),
    children = new Map<number, () => void>()
  const take = (queue: Map<number, () => void>) => {
    const entry = queue.entries().next().value
    assert(entry)
    queue.delete(entry[0])
    return entry[1]
  }
  function schedule(queue: Map<number, () => void>) {
    return (callback: () => void) => {
      const id = next++
      queue.set(id, callback)
      return id
    }
  }
  const view = {
    setTimeout(callback: () => void, delay: number) {
      assert.equal(delay, 350)
      return schedule(timers)(callback)
    },
    clearTimeout(id: number) { timers.delete(id) },
    requestAnimationFrame: schedule(frames),
    cancelAnimationFrame(id: number) { frames.delete(id) },
  }
  const doc = Object.assign(new EventTarget(), {
    defaultView: view, visibilityState: 'visible',
    body: { append(node: { connected: boolean }) { attached++; node.connected = true } },
    createElement(tag: string) {
      assert.equal(tag, 'iframe')
      created++
      return {
        style: {}, connected: false, setAttribute() {},
        get contentWindow() {
          if (denied) throw new Error('Child window unavailable')
          return {
            requestAnimationFrame: schedule(children),
            cancelAnimationFrame(id: number) { children.delete(id) },
          }
        },
        remove() { if (this.connected) attached--; this.connected = false },
      }
    },
  })
  const video = { ownerDocument: doc, readyState: 2, isConnected: true, error: null as Error | null }
  return {
    watch: new PresentationRefresh(), video, element: video as unknown as HTMLVideoElement,
    deny() { denied = true },
    get created() { return created },
    get active() { return [timers.size, frames.size, children.size, attached] },
    tick() { take(timers)() }, paint() { take(frames)() }, child() { take(children)() },
    stale() { return [...timers.values(), ...frames.values(), ...children.values()] },
    visible(show: boolean) {
      doc.visibilityState = show ? 'visible' : 'hidden'
      doc.dispatchEvent(new Event('visibilitychange'))
    },
  }
}

test('a normal paint or a movie that lost data cannot request a child refresh', () => {
  for (const mode of ['normal', 'no data', 'detached', 'error']) {
    const f = fixture()
    f.watch.watch(f.element)
    assert.deepEqual(f.active, [1, 1, 0, 0])
    if (mode === 'normal') f.paint()
    else {
      if (mode === 'no data') f.video.readyState = 1
      if (mode === 'detached') f.video.isConnected = false
      if (mode === 'error') f.video.error = new Error('decode failed')
      f.tick()
    }
    assert.deepEqual(f.active, [0, 0, 0, 0])
    assert.equal(f.created, 0)
  }
})

test('a lost paint gives one opportunity to register again, including when a child is denied or also stalls', () => {
  for (const mode of ['timeout', 'denied', 'parent', 'child']) {
    let retries = 0
    const f = fixture()
    if (mode === 'denied') f.deny()
    const cancel = f.watch.watch(f.element, () => { retries++ })
    f.tick()
    const stale = f.stale()
    assert.equal(f.created, 1)
    assert.deepEqual(f.active, mode === 'denied' ? [1, 1, 0, 0] : [1, 1, 1, 1])
    if (mode === 'child') f.child()
    assert.equal(retries, 0)
    if (mode === 'parent') f.paint()
    else f.tick()
    assert.equal(retries, 1)
    cancel()
    for (const fire of stale) fire()
    assert.equal(retries, 1)
    assert.deepEqual(f.active, [0, 0, 0, 0])
  }
})

test('overlapping movies share one child until the last user leaves, stale cleanup cannot retire the successor', () => {
  const f = fixture(), second = new PresentationRefresh()
  const old = f.watch.watch(f.element, () => assert.fail('superseded'))
  second.watch(f.element)
  f.tick(); f.tick()
  assert.deepEqual(f.active, [2, 2, 1, 1])
  f.watch.watch(f.element)
  old()
  assert.deepEqual(f.active, [2, 2, 1, 1])
  second.cancel()
  assert.deepEqual(f.active, [1, 1, 0, 0])
  f.tick()
  assert.equal(f.created, 2)
  f.watch.cancel()
  assert.deepEqual(f.active, [0, 0, 0, 0])
})

test('page visibility and game pause suspend independently without a second child or a late retry', () => {
  const f = fixture()
  let retries = 0
  f.visible(false)
  f.watch.watch(f.element, () => { retries++ })
  assert.deepEqual(f.active, [0, 0, 0, 0])
  f.visible(true)
  f.tick()
  const stale = f.stale()
  f.watch.setPaused(true)
  f.visible(false)
  f.watch.setPaused(false)
  assert.deepEqual(f.active, [0, 0, 0, 0])
  f.visible(true)
  for (const fire of stale) fire()
  assert.equal(retries, 0)
  assert.deepEqual(f.active, [1, 1, 0, 0])
  f.tick()
  assert.equal(f.created, 1)
  assert.equal(retries, 1)
  assert.deepEqual(f.active, [0, 0, 0, 0])
})

test('a finished seek needs a fresh picture even after both refresh timers expire', async () => {
  for (const close of [false, true]) {
    const f = fixture(), abort = new AbortController()
    let callback!: VideoFrameRequestCallback, finishSeek!: () => void, pending = false, accepted = 0, done = false
    const video = Object.assign(f.video, {
      currentTime: 3, seeking: false, paused: true,
      requestVideoFrameCallback(fn: VideoFrameRequestCallback) { callback = fn; pending = true; return 0 },
      cancelVideoFrameCallback(id: number) { assert.equal(id, 0); pending = false },
    }) as unknown as HTMLVideoElement
    const result = waitForClockPresentation(video, 3000, 1, abort.signal, () => {},
      () => new Promise<void>(resolve => { finishSeek = resolve }), undefined, () => accepted++, undefined,
      { exact: time => time === 3000, contains: time => time === 3000 }, undefined,
      () => f.watch.watch(video)).finally(() => { done = true })
    assert.deepEqual(f.active, [0, 0, 0, 0])
    finishSeek()
    await Promise.resolve()
    f.tick()
    assert.deepEqual(f.active, [1, 1, 1, 1])
    if (close) {
      abort.abort()
      await assert.rejects(result, /cancelled/)
      assert.equal(pending, false)
      callback(0, { mediaTime: 3, presentedFrames: 2 } as VideoFrameCallbackMetadata)
      assert.equal(accepted, 0)
    } else {
      f.tick()
      await Promise.resolve()
      assert.equal(done, false)
      assert.equal(pending, true)
      callback(0, { mediaTime: 0, presentedFrames: 2 } as VideoFrameCallbackMetadata)
      assert.equal(accepted, 0)
      callback(0, { mediaTime: 3, presentedFrames: 3 } as VideoFrameCallbackMetadata)
      await result
      assert.equal(accepted, 1)
    }
    assert.deepEqual(f.active, [0, 0, 0, 0])
  }
})
