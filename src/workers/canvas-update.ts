import type { ExecutionControl } from '../engine/scheduler/control.ts'

interface FrameScheduler {
  requestAnimationFrame?(callback: () => void): number
  cancelAnimationFrame?(handle: number): void
}

/** OffscreenCanvas updates the DOM placeholder during rendering, after
 * animation callbacks. Resume on a subsequent task, without depending on a
 * page refresh in a suspended tab. This is not a compositor acknowledgement. */
export function afterCanvasUpdate(control: ExecutionControl, frames: FrameScheduler = globalThis as FrameScheduler): Promise<void> {
  control.check()
  return new Promise(resolve => {
    let frame: number | undefined, done = false
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(timer)
      if (frame !== undefined) frames.cancelAnimationFrame?.(frame)
      detach()
      resolve()
    }
    const detach = control.onCancel(finish)
    let timer = setTimeout(finish, 64)
    const posted = () => {
      if (done) return
      frame = undefined
      clearTimeout(timer)
      timer = setTimeout(finish, 0)
    }
    // Dedicated Workers can expose the method but have no supporting owner.
    if (!frames.requestAnimationFrame || !frames.cancelAnimationFrame) posted()
    else try { frame = frames.requestAnimationFrame(posted) } catch { posted() }
  })
}
