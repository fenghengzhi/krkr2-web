import type { FrameLayer, FrameProjection, Renderer, RendererStatus } from '../../engine/ports/graphics.ts'
import { frameByteCount, SoftwareFrame } from './software-frame.ts'

/** The Worker owns each output directly. A single temporary RGBA image and
 * one primary buffer serve all Windows. putImageData copies the final pixels
 * synchronously so no window depends on the next one's scratch contents. */
export class SoftwareWindowPool {
  private readonly frame = new SoftwareFrame()
  private readonly outputs = new Set<SoftwareWindow>()
  private readonly projected = new Set<SoftwareWindow>()
  private image?: ImageData
  private drawing = false
  private disposed = false

  constructor(private onFirstOutput?: () => void) {}

  attach(canvas: OffscreenCanvas): Renderer {
    if (this.disposed) throw new Error('Window software renderer is disposed')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Window presentation requires WebGL2 or an OffscreenCanvas 2D context')
    this.onFirstOutput?.()
    this.onFirstOutput = undefined
    const output = new SoftwareWindow(this, canvas, context)
    this.outputs.add(output)
    return output
  }

  present(output: SoftwareWindow, layers: FrameLayer[], width: number, height: number, projection?: FrameProjection): boolean {
    if (this.disposed || this.drawing || !this.outputs.has(output)) return false
    this.drawing = true
    try {
      const { canvas, context } = output
      frameByteCount(width, height)
      if (!this.image || this.image.width !== width || this.image.height !== height)
        this.image = context.createImageData(width, height)
      const { data } = this.image
      if (!(data instanceof Uint8ClampedArray)) throw new Error('Window presentation requires RGBA8 image data')
      if (this.frame.draw({ width, height, data }, layers, projection)) this.projected.add(output)
      else this.projected.delete(output)
      if (canvas.width !== width) canvas.width = width
      if (canvas.height !== height) canvas.height = height
      context.putImageData(this.image, 0, 0)
      return this.outputs.has(output)
    } finally {
      this.drawing = false
      if (!this.projected.size) this.frame.releasePrimary()
    }
  }

  retire(output: SoftwareWindow): void {
    this.outputs.delete(output)
    this.projected.delete(output)
    if (!this.projected.size) this.frame.releasePrimary()
    if (!this.outputs.size) this.image = undefined
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const errors: unknown[] = []
    for (const output of [...this.outputs]) {
      try { output.dispose() } catch (error) { errors.push(error) }
    }
    if (errors.length) throw new AggregateError(errors, 'Software Window cleanup failed')
  }
}

class SoftwareWindow implements Renderer {
  private status: RendererStatus = { state: 'restoring', generation: 0 }
  private readonly listeners = new Set<(status: RendererStatus) => void>()
  private disposed = false

  // Keep default 2D context restoration enabled. The deferred surface will
  // replay its latest frame on 'restoring', even when script is paused.
  private readonly lost = () => this.publish('lost')
  private readonly restored = () => this.publish('restoring')

  constructor(private readonly pool: SoftwareWindowPool, readonly canvas: OffscreenCanvas,
    readonly context: OffscreenCanvasRenderingContext2D & { isContextLost?(): boolean }) {
    canvas.addEventListener('contextlost', this.lost)
    canvas.addEventListener('contextrestored', this.restored)
  }

  subscribe(listener: (status: RendererStatus) => void): () => void {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    try { listener({ ...this.status }) }
    catch (error) { this.listeners.delete(listener); throw error }
    return () => { this.listeners.delete(listener) }
  }

  private publish(state: RendererStatus['state'], message?: string): void {
    if (this.disposed || (this.status.state === state && this.status.message === message)) return
    const next = { state, generation: this.status.generation + 1, ...(message ? { message } : {}) }
    this.status = next
    for (const listener of [...this.listeners]) {
      if (this.disposed || this.status !== next) break
      if (this.listeners.has(listener)) listener({ ...next })
    }
  }

  present(layers: FrameLayer[], width: number, height: number, _windowId?: number, projection?: FrameProjection): boolean {
    const previous = this.status
    if (this.disposed || previous.state === 'failed' || previous.state === 'lost') return false
    try {
      if (this.context.isContextLost?.()) { this.lost(); return false }
      if (!this.pool.present(this, layers, width, height, projection) || previous !== this.status) return false
      if (this.context.isContextLost?.()) { this.lost(); return false }
    } catch (error) {
      if (this.status === previous) this.publish('failed', error instanceof Error ? error.message : String(error))
      return false
    }
    this.publish('ready')
    return !this.disposed && this.status.state === 'ready'
  }

  retry(): void {
    if (this.disposed || this.status.state === 'ready') return
    // Older implementations may expose events without an isContextLost
    // query. A no-op putImageData on a lost context would look successful.
    const lost = this.context.isContextLost?.()
    if (lost || (this.status.state === 'lost' && lost === undefined)) return
    this.restored()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.listeners.clear()
    this.pool.retire(this)
    this.canvas.removeEventListener('contextlost', this.lost)
    this.canvas.removeEventListener('contextrestored', this.restored)
    this.canvas.width = 0
    this.canvas.height = 0
  }
}
