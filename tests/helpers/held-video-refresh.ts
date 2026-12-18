/** Withhold only page rAF delivery. The child uses its own native scheduler.
 * No video metadata, audio clock or decoded pixels are manufactured here. */
export function holdVideoRefresh() {
  const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame
  const callbacks = new Map<number, () => void>(), pending = new Set<number>()
  const records: { event: string; at: number; blank: boolean; inert: boolean }[] = []
  let stopped = false
  const record = (node: Node, event: string) => {
    if (node instanceof HTMLIFrameElement && node.classList.contains('video-refresh'))
      records.push({ event, at: performance.now(), blank: !node.hasAttribute('src') && !node.hasAttribute('srcdoc'),
        inert: node.inert && node.tabIndex === -1 && node.style.pointerEvents === 'none' && node.style.opacity === '0' })
  }
  const mutations = new MutationObserver(changes => {
    for (const change of changes) {
      change.addedNodes.forEach(node => record(node, 'attached'))
      change.removedNodes.forEach(node => record(node, 'removed'))
    }
  })
  mutations.observe(document.body, { childList: true })
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    const handle: number = request.call(window, (time: number) => {
      if (pending.has(handle)) callbacks.set(handle, () => callback(time))
    })
    pending.add(handle)
    return handle
  }
  window.cancelAnimationFrame = (handle: number) => {
    pending.delete(handle)
    cancel.call(window, handle)
  }
  return {
    records,
    get pending() { return pending.size },
    get late() { return callbacks.size },
    releaseLate() {
      for (const callback of callbacks.values()) callback()
      callbacks.clear()
    },
    restore() {
      if (stopped) return
      stopped = true
      window.requestAnimationFrame = request
      window.cancelAnimationFrame = cancel
      mutations.disconnect()
      for (const handle of pending) cancel.call(window, handle)
    },
  }
}
