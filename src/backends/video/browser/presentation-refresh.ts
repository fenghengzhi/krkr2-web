const refreshWaitMs = 350

/** A paused decoder can have submitted its picture before the warmup timer
 * but still be waiting to dispatch its video callback. Let that rendering
 * update finish, including callbacks delivered after rAF in the same update.
 * This only defers play(). Neither path certifies a picture. */
export function deferVideoWarmup(
  view: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>,
  schedule: (run: () => void, delay: number) => () => void,
  retry: () => void,
  waitForMetadata = false,
): () => void {
  let paint: number | undefined, retired = false
  const cancel = () => {
    if (retired) return
    retired = true
    cancelTask()
    if (paint !== undefined) {
      try { view.cancelAnimationFrame(paint) } catch { /* The document may have closed. */ }
    }
  }
  const finish = () => {
    if (retired) return
    cancel()
    retry()
  }
  let cancelTask = schedule(finish, refreshWaitMs)
  if (waitForMetadata) return cancel
  try {
    paint = view.requestAnimationFrame(() => {
      if (retired || paint === undefined) return
      paint = undefined
      cancelTask()
      cancelTask = schedule(finish, 0)
    })
  } catch {
    // Keep the bounded fallback even in a document that denies rAF.
  }
  return cancel
}

// In the Firefox captures a visible document stopped delivering both the
// outstanding animation callback and all video callbacks after a track switch.
// A fresh about:blank document can request one rendering opportunity on its
// own queue. No media, code, URL, focus or player state goes into that document.
const active = new WeakMap<Document, { users: number; release(): void }>()

function requestSeparateRefresh(doc: Document): () => void {
  if (!doc.body) return () => {}
  let shared = active.get(doc)
  if (!shared) {
    try { shared = { users: 0, release: createRefreshFrame(doc) } }
    catch { return () => {} }
    active.set(doc, shared)
  }
  const request = shared
  request.users++
  return () => {
    if (--request.users !== 0) return
    active.delete(doc)
    request.release()
  }
}

function createRefreshFrame(doc: Document): () => void {
  const frame = doc.createElement('iframe')
  frame.className = 'video-refresh'
  frame.inert = true
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none'
  let handle: number | undefined, view: Window | null = null, closed = false
  const release = () => {
    if (closed) return
    closed = true
    if (handle !== undefined) {
      try { view?.cancelAnimationFrame(handle) } catch { /* The document may have closed. */ }
      handle = undefined
    }
    frame.remove()
  }
  try {
    doc.body.append(frame)
    view = frame.contentWindow
    if (!view) release()
    else handle = view.requestAnimationFrame(() => { handle = undefined })
  } catch {
    // Embedded players can disallow child frames. Leave the original
    // request armed, subject to its existing media deadline.
    release()
  }
  return release
}

/** One watch per decoder. A refresh or timer can permit a new registration
 * on a moving decoder, but can never supply a frame or complete a media wait. */
export class PresentationRefresh {
  private pending?: { cancel(): void; update(): void }
  constructor(private paused = false) {}

  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    this.pending?.update()
  }

  cancel(): void { this.pending?.cancel() }

  watch(video: HTMLVideoElement, retry?: () => void): () => void {
    this.cancel()
    const doc = video.ownerDocument, view: Window | null = doc.defaultView
    if (!view) return () => {}
    let generation = 0, tried = false, paint: number | undefined, timer: number | undefined
    let release: (() => void) | undefined
    const reset = () => {
      generation++
      if (timer !== undefined) view.clearTimeout(timer)
      timer = undefined
      if (paint !== undefined) {
        try { view.cancelAnimationFrame(paint) } catch { /* The old token is already invalid. */ }
        paint = undefined
      }
      const stop = release
      release = undefined
      stop?.()
    }
    const cancel = (): void => {
      if (this.pending !== job) return
      this.pending = undefined
      doc.removeEventListener('visibilitychange', update)
      reset()
    }
    const visible = () => !this.paused && doc.visibilityState === 'visible'
    const update = (): void => {
      if (this.pending !== job) return
      reset()
      if (!visible()) return
      const token = generation
      const finish = (): void => {
        if (generation !== token) return
        cancel()
        if (visible() && video.isConnected && !video.error) retry?.()
      }
      try {
        paint = view.requestAnimationFrame(() => {
          if (generation !== token) return
          paint = undefined
          finish()
        })
      } catch {
        // A denied animation API cannot invalidate a real media callback.
        timer = view.setTimeout(finish, refreshWaitMs)
        return
      }
      // A slow decode alone cannot create an iframe. The page must miss
      // its own refresh for 350 ms while the decoder already has data.
      timer = view.setTimeout(() => {
        if (generation !== token) return
        if (tried || !visible() || !video.isConnected || video.error || video.readyState < 2) return finish()
        tried = true
        timer = view.setTimeout(finish, refreshWaitMs)
        const stop = requestSeparateRefresh(doc)
        if (generation !== token) stop()
        else release = stop
      }, refreshWaitMs)
    }
    const job = this.pending = { cancel, update }
    doc.addEventListener('visibilitychange', update)
    update()
    return cancel
  }
}
