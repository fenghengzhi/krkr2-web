import type { ColorStrip, DrawingWorkers } from '../../engine/graphics/drawing-threads.ts'

interface Lane {
  worker: Worker
  cancel?: () => void
}

/** A Session owns at most seven helper Workers. There is one outstanding
 * color operation per slot, and the Session handles the last strip itself. */
export class BrowserDrawingWorkers implements DrawingWorkers {
  readonly processorNum = globalThis.navigator?.hardwareConcurrency ?? 1
  private readonly lanes = new Map<number, Lane>()

  async color(slot: number, strip: ColorStrip): Promise<Uint8Array> {
    const buffer = strip.data.buffer
    if (!Number.isInteger(slot) || slot < 0 || slot >= 7 || !(buffer instanceof ArrayBuffer))
      throw new Error('Invalid drawing request')
    let lane = this.lanes.get(slot)
    if (!lane) {
      lane = { worker: new Worker(new URL('./color.worker.ts', import.meta.url),
        { type: 'module', name: 'krkr-color' }) }
      this.lanes.set(slot, lane)
    }
    if (lane.cancel) throw new Error('Drawing worker is busy')
    const current = lane, worker = lane.worker, size = strip.data.length
    return new Promise<Uint8Array>((resolve, reject) => {
      const finish = (bytes?: Uint8Array) => {
        clearTimeout(timer)
        current.cancel = undefined
        worker.onmessage = worker.onerror = worker.onmessageerror = null
        if (bytes instanceof Uint8Array && bytes.length === size) resolve(bytes)
        else reject(new Error('Drawing worker did not return its strip'))
      }
      const timer = setTimeout(() => finish(), 10000)
      current.cancel = () => finish()
      worker.onerror = event => { event.preventDefault(); finish() }
      worker.onmessageerror = () => finish()
      worker.onmessage = event => finish(event.data)
      try { worker.postMessage(strip, [buffer]) }
      catch { finish() }
    })
  }

  release(): void {
    for (const lane of this.lanes.values()) {
      lane.cancel?.()
      lane.worker.terminate()
    }
    this.lanes.clear()
  }
}
