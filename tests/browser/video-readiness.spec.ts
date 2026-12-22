import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'

interface OpeningRequest {
  handle: number
  registeredAt: number
  offeredAt?: number
  cancelledAt?: number
  mediaTime?: number
}

interface OpeningReceipt {
  handle: number
  at: number
  offeredAt: number
  ready: number
  active: number
  connected: boolean
  published: boolean
}

declare global {
  interface Window {
    frameGate?: {
      hold: boolean
      requests: OpeningRequest[]
      receipt?: OpeningReceipt
      received: Promise<OpeningReceipt>
      stopping?: { active: number; published: boolean; trusted: boolean }
      peak: number
      deliverRetired(): number
    }
  }
}

test.afterEach(async ({ page }, info) => {
  if (page.isClosed()) return
  const state = await page.evaluate(() => {
    const opening = window.frameGate
    return {
      status: document.querySelector('#status')?.textContent, logs: document.querySelector('#logs')?.textContent,
      playback: Reflect.get(window, 'playbackFrameGate'),
      opening: opening && { requests: opening.requests, peak: opening.peak, hold: opening.hold,
        receipt: opening.receipt, stopping: opening.stopping },
      videos: [...document.querySelectorAll('video')].map(video => ({
        position: video.currentTime, duration: video.duration, ready: video.readyState, paused: video.paused,
        muted: video.muted, seeking: video.seeking, error: video.error?.message,
        privateSurface: !!video.closest('.video-presentation-surface'),
      })),
    }
  })
  await info.attach('readiness-and-callbacks', { body: JSON.stringify(state), contentType: 'application/json' })
})

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: media clock delivers period and EOF segment loops when presentation callbacks are withheld`, async ({
    page,
  }, testInfo) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      const gate = { playing: false, registered: 0, withheld: 0, primed: 0, warmups: 0 }
      Reflect.set(window, 'playbackFrameGate', gate)
      const play = HTMLMediaElement.prototype.play
      const request = HTMLVideoElement.prototype.requestVideoFrameCallback
      const cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback
      const pending = new WeakMap<HTMLVideoElement, Set<number>>()
      HTMLMediaElement.prototype.play = function () {
        if (this instanceof HTMLVideoElement) {
          // The host may first play a muted, private decoder to obtain the
          // opening or paused seek image. Withhold the game's playback only.
          if (!gate.playing && this.muted && (this.closest('.video-presentation-surface') ||
              this.nextElementSibling?.classList.contains('video-seek-picture'))) {
            gate.warmups++
            return play.call(this)
          }
          gate.playing = true
          // Revoke real registrations at the start of playback. Waiting for a
          // native callback to arrive before dropping it makes the fault setup
          // depend on the presentation timing which this case excludes.
          for (const id of pending.get(this) ?? []) {
            cancel.call(this, id)
            gate.withheld++
          }
          pending.get(this)?.clear()
        }
        return play.call(this)
      }
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
        const entries = pending.get(this) ?? new Set<number>()
        pending.set(this, entries)
        const id = request.call(this, (now, metadata) => {
          entries.delete(id)
          if (!gate.playing) {
            gate.primed++
            callback(now, metadata)
          }
        })
        gate.registered++
        if (gate.playing) {
          cancel.call(this, id)
          gate.withheld++
        } else entries.add(id)
        return id
      }
      HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
        pending.get(this)?.delete(id)
        cancel.call(this, id)
      }
    })
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles([
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(`
var w=new Window();w.visible=true;w.setInnerSize(80,60);
class Movie extends VideoOverlay {
  function Movie(w){super.VideoOverlay(w);}
  function onPeriod(reason){Debug.message("clock-period="+reason);}
}
var movie=new Movie(w);movie.visible=true;movie.setBounds(0,0,64,48);
movie.open("colors-sound.mp4");movie.frame=6;movie.setSegmentLoop(6,18);
movie.setPeriodEvent(8);movie.play();Debug.message("clock-play-ready");
`),
      },
      {
        name: 'colors-sound.mp4',
        mimeType: 'video/mp4',
        buffer: readFileSync(new URL('../fixtures/video/colors-sound.mp4', import.meta.url)),
      },
    ])
    await expect(page.getByText('clock-play-ready', { exact: true })).toBeVisible()
    await page.locator('canvas').scrollIntoViewIfNeeded()
    const activate = page.getByRole('button', { name: '播放视频', exact: true })
    await expect(async () => {
      if (await activate.isVisible()) await activate.click({ timeout: 500 })
      await expect(page.getByText('clock-period=3', { exact: true }).first()).toBeVisible({
        timeout: 500,
      })
    }).toPass({ timeout: 12000 })
    await expect(page.getByText('clock-period=1', { exact: true })).toBeVisible()
    const gate = await page.evaluate(() => Reflect.get(window, 'playbackFrameGate'))
    await testInfo.attach('playback-frame-gate', {
      body: JSON.stringify(gate),
      contentType: 'application/json',
    })
    expect(gate.playing).toBe(true)
    expect(gate.primed).toBeGreaterThan(0)
    expect(gate.withheld).toBeGreaterThan(0)
    expect(gate.registered).toBeGreaterThan(gate.withheld)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('video')).toHaveCount(0)
    expect(errors).toEqual([])
  })

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: video open waits for its first frame and stop releases the pending callback`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript(() => {
      const withheld: Array<() => void> = []
      const pending = new WeakMap<HTMLVideoElement, Map<number, OpeningRequest>>()
      let report!: (value: OpeningReceipt) => void
      const gate: NonNullable<Window['frameGate']> = {
        hold: true, requests: [], peak: 0,
        received: new Promise<OpeningReceipt>(resolve => { report = resolve }),
        deliverRetired() {
          const old = withheld.splice(0)
          for (const deliver of old) deliver()
          return old.length
        },
      }
      window.frameGate = gate
      const snapshot = () => ({
        active: gate.requests.filter(r => r.cancelledAt === undefined).length,
        published: document.querySelector('#logs')?.textContent?.includes('frame-open-ready') ?? false,
      })
      document.addEventListener('click', event => {
        if (gate.hold && event.target instanceof Element && event.target.closest('#stop'))
          gate.stopping = { ...snapshot(), trusted: event.isTrusted }
      }, true)
      const request = HTMLVideoElement.prototype.requestVideoFrameCallback
      const cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
        if (!gate.hold) return request.call(this, callback)
        const active = pending.get(this) ?? new Map<number, OpeningRequest>()
        pending.set(this, active)
        const registration: OpeningRequest = { handle: -1, registeredAt: performance.now() }
        const id = request.call(this, (now, metadata) => {
          registration.offeredAt = performance.now()
          registration.mediaTime = metadata.mediaTime
          withheld.push(() => callback(now, metadata))
          // Record readiness while this exact registration is still live.
          // WebKit offered the first frame only 58 ms before EOF replay
          // cancelled it. A poll from the test process can miss this window.
          const offer = () => {
            if (gate.receipt || active.get(id) !== registration || registration.cancelledAt !== undefined ||
                registration.offeredAt === undefined || this.readyState < 2) return
            gate.receipt = { handle: id, at: performance.now(), offeredAt: registration.offeredAt,
              ready: this.readyState, connected: this.isConnected, ...snapshot() }
            report(gate.receipt)
          }
          if (this.readyState >= 2) offer()
          else this.addEventListener('loadeddata', offer, { once: true })
        })
        registration.handle = id
        gate.requests.push(registration)
        active.set(id, registration)
        gate.peak = Math.max(gate.peak, gate.requests.filter(r => r.cancelledAt === undefined).length)
        return id
      }
      HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
        const active = pending.get(this), registration = active?.get(id)
        if (registration) {
          registration.cancelledAt = performance.now()
          active!.delete(id)
        }
        cancel.call(this, id)
      }
    })
    await page.goto('/?backend=' + backend)
    const files = [
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'var w=new Window();w.visible=true;var movie=new VideoOverlay(w);movie.visible=true;movie.setBounds(0,0,64,48);movie.open("colors.mp4");Debug.message("frame-open-ready");',
        ),
      },
      {
        name: 'colors.mp4',
        mimeType: 'video/mp4',
        buffer: readFileSync(new URL('../fixtures/video/colors.mp4', import.meta.url)),
      },
    ]
    await page.locator('#files').setInputFiles(files)
    const receipt = await page.evaluate(() => new Promise<OpeningReceipt>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No live opening frame was offered')), 12000)
      void window.frameGate!.received.then(value => { clearTimeout(timer); resolve(value) })
    }))
    expect(receipt).toMatchObject({ active: 1, connected: true, published: false })
    expect(receipt.ready).toBeGreaterThanOrEqual(2)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('video')).toHaveCount(0)
    const stopped = await page.evaluate(() => {
      const gate = window.frameGate!
      gate.hold = false
      return { requests: gate.requests, peak: gate.peak, stopping: gate.stopping }
    })
    expect(stopped.stopping).toEqual({ active: 1, published: false, trusted: true })
    expect(stopped.requests.some(r => r.handle === receipt.handle && r.offeredAt === receipt.offeredAt &&
      r.cancelledAt !== undefined && r.cancelledAt >= receipt.at)).toBe(true)
    expect(stopped.peak).toBe(1)
    expect(stopped.requests.length).toBeGreaterThan(0)
    // One initial request, at most one private refresh and one EOF replay.
    expect(stopped.requests.length).toBeLessThanOrEqual(3)
    for (const [i, request] of stopped.requests.entries()) {
      expect(request.cancelledAt).toBeDefined()
      if (i) expect(stopped.requests[i - 1]!.cancelledAt!).toBeLessThanOrEqual(request.registeredAt)
    }
    await expect(page.getByText('frame-open-ready', { exact: true })).toHaveCount(0)
    await page.locator('#files').setInputFiles(files)
    await expect(page.getByText('frame-open-ready', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => window.frameGate!.deliverRetired())).toBeGreaterThan(0)
    await expect(page.getByText('frame-open-ready', { exact: true })).toHaveCount(1)
    await expect(page.locator('video')).toHaveCount(1)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('video, .video-presentation-surface, .video-refresh')).toHaveCount(0)
    await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
    expect(errors).toEqual([])
  })
