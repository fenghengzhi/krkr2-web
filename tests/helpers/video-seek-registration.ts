import type { Page } from '@playwright/test'

interface PageRefreshes {
  requested: number
  delivered: number
  cancelled: number
  lastRequest?: number
  lastDelivery?: number
}
export interface VideoSeekRegistrations {
  events: { identity: number; event: 'request' | 'cancel' | 'frame' | 'seek'; at: number;
    source: string; videoId: string | null;
    pending: number; handle?: number; from?: number; target?: number; staged?: boolean;
    muted?: boolean; rate?: number; covered?: boolean;
    presentationTime?: number; mediaTime?: number; presentedFrames?: number;
    callbackNow?: number; currentTime?: number; seeking?: boolean; readyState?: number }[]
  dropped: number
  refreshes?: PageRefreshes
  refreshAttempts?: { at: number; event: 'attached' | 'removed'; refreshes: PageRefreshes;
    visibility: string; focused: boolean; blank: boolean }[]
  warmups?: { identity: number; at: number; position: number; ready: number; pending: number; visibility: string;
    total?: number; dropped?: number; refreshes: PageRefreshes }[]
  omittedWarmups?: number
}
type ObservedWindow = Window & { videoSeekRegistrations(): VideoSeekRegistrations }

/** Pass through the actual DOM methods and callback metadata. This adds no
 * rVFC, seek, paint, timer or playback operation of its own. */
export async function installVideoSeekRegistrations(page: Page, recordRefreshes = false): Promise<void> {
  await page.addInitScript((recordRefreshes: boolean) => {
    const states = new WeakMap<HTMLVideoElement, { identity: number; pending: Set<number>; seen: boolean }>(),
      events: VideoSeekRegistrations['events'] = [], request = HTMLVideoElement.prototype.requestVideoFrameCallback,
      cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback,
      clock = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!
    const refreshes: PageRefreshes = { requested: 0, delivered: 0, cancelled: 0 },
      refreshAttempts: NonNullable<VideoSeekRegistrations['refreshAttempts']> = [],
      warmups: NonNullable<VideoSeekRegistrations['warmups']> = []
    let serial = 0, dropped = 0, omittedWarmups = 0
    ;(window as unknown as ObservedWindow).videoSeekRegistrations = () => ({
      events: events.map((event) => ({ ...event })), dropped,
      ...(recordRefreshes ? { refreshes: { ...refreshes }, refreshAttempts: refreshAttempts.slice(),
        warmups: warmups.slice(), omittedWarmups } : {}),
    })
    if (typeof request !== 'function' || typeof cancel !== 'function' || !clock?.set || !clock.get) return
    if (recordRefreshes) {
      document.addEventListener('DOMContentLoaded', () => {
        const record = (node: Node, event: 'attached' | 'removed') => {
          if (!(node instanceof HTMLIFrameElement) || !node.classList.contains('video-refresh')) return
          if (refreshAttempts.length >= 128) { dropped++; return }
          refreshAttempts.push({ event, at: performance.now(), refreshes: { ...refreshes },
            visibility: document.visibilityState, focused: document.activeElement === node,
            blank: !node.hasAttribute('src') && !node.hasAttribute('srcdoc') })
        }
        new MutationObserver(changes => {
          for (const change of changes) {
            change.addedNodes.forEach(node => record(node, 'attached'))
            change.removedNodes.forEach(node => record(node, 'removed'))
          }
        }).observe(document.body, { childList: true })
      }, { once: true })
      // Count the page's existing requests. Adding our own animation loop
      // could mask a stalled refresh or change when a real rVFC is delivered.
      const requestRefresh = window.requestAnimationFrame, cancelRefresh = window.cancelAnimationFrame
      window.requestAnimationFrame = function (this: Window, callback: FrameRequestCallback) {
        const handle = requestRefresh.call(this, function (this: unknown, time: number) {
          refreshes.delivered++
          refreshes.lastDelivery = performance.now()
          callback.call(this, time)
        })
        refreshes.requested++
        refreshes.lastRequest = performance.now()
        return handle
      }
      window.cancelAnimationFrame = function (this: Window, handle: number) {
        cancelRefresh.call(this, handle)
        refreshes.cancelled++
      }
      document.addEventListener('timeupdate', ({ target }) => {
        if (!(target instanceof HTMLVideoElement) || target.paused || !target.muted) return
        const value = states.get(target)
        if (!value || value.seen || !value.pending.size) return
        if (warmups.length >= 256) { omittedWarmups++; return }
        let quality: VideoPlaybackQuality | undefined
        try { quality = target.getVideoPlaybackQuality?.() } catch { /* optional observation */ }
        warmups.push({ identity: value.identity, at: performance.now(), position: target.currentTime, ready: target.readyState,
          pending: value.pending.size, visibility: document.visibilityState, total: quality?.totalVideoFrames,
          dropped: quality?.droppedVideoFrames, refreshes: { ...refreshes } })
      }, true)
    }
    const state = (video: HTMLVideoElement) => {
      let value = states.get(video)
      if (!value) { value = { identity: ++serial, pending: new Set<number>(), seen: false }; states.set(video, value) }
      return value
    }, record = (video: HTMLVideoElement, entry: Omit<VideoSeekRegistrations['events'][number], 'source' | 'videoId'>) => {
      if (events.length < 2048) events.push({ ...entry, source: video.currentSrc || video.src,
        videoId: video.getAttribute('data-video-id'), muted: video.muted, rate: video.playbackRate,
        covered: video.style.opacity === '0' && !!video.nextElementSibling?.classList.contains('video-seek-picture') })
      else dropped++
    }
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      const value = state(this)
      let handle = 0
      handle = request.call(this, (now, metadata) => {
        value.seen = true
        value.pending.delete(handle)
        record(this, { identity: value.identity, event: 'frame', handle, at: performance.now(), pending: value.pending.size,
          presentationTime: metadata.presentationTime, mediaTime: metadata.mediaTime, presentedFrames: metadata.presentedFrames,
          callbackNow: now, currentTime: clock.get!.call(this) as number, seeking: this.seeking, readyState: this.readyState })
        callback(now, metadata)
      })
      value.pending.add(handle)
      record(this, { identity: value.identity, event: 'request', handle, at: performance.now(), pending: value.pending.size })
      return handle
    }
    HTMLVideoElement.prototype.cancelVideoFrameCallback = function (handle) {
      const result = cancel.call(this, handle), value = state(this)
      value.pending.delete(handle)
      record(this, { identity: value.identity, event: 'cancel', handle, at: performance.now(), pending: value.pending.size })
      return result
    }
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
      ...clock,
      set(this: HTMLMediaElement, target: number) {
        if (this instanceof HTMLVideoElement) {
          const value = state(this)
          record(this, { identity: value.identity, event: 'seek', at: performance.now(), pending: value.pending.size,
            from: clock.get!.call(this) as number, target,
            staged: !this.hasAttribute('data-video-id') && !!this.closest('.video-parking') })
        }
        clock.set!.call(this, target)
      },
    })
  }, recordRefreshes)
}
export const observeVideoSeekRegistrations = (page: Page): Promise<VideoSeekRegistrations> =>
  page.evaluate(() => (window as unknown as ObservedWindow).videoSeekRegistrations())

/** Called after the player has stopped. An empty trace is normal on a
 * healthy document. The caller still checks real frame submissions. */
export function checkVideoRefreshCleanup(registrations: VideoSeekRegistrations) {
  if (registrations.dropped || !registrations.refreshAttempts) throw new Error('Incomplete page refresh history')
  const records = registrations.refreshAttempts
  if (records.length % 2 || records.some((record, i) => record.focused || !record.blank ||
      record.event !== (i % 2 ? 'removed' : 'attached')))
    throw new Error('Unexpected video refresh lifetime: ' + JSON.stringify(records))
}

/** Handles can have the same numeric value on different decoders. The final
 * pending count for each identity must reach zero before the page is closed. */
export function pendingVideoRequests(registrations: VideoSeekRegistrations) {
  if (registrations.dropped) throw new Error('Incomplete video callback history')
  const pending = new Map<number, number>()
  for (const event of registrations.events) {
    if (event.pending) pending.set(event.identity, event.pending)
    else pending.delete(event.identity)
  }
  return [...pending].map(([identity, count]) => ({ identity, count }))
}
