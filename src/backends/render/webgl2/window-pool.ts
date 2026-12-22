import type { FrameLayer, FrameProjection, Renderer, RendererStatus } from '../../../engine/ports/graphics.ts'
import { WebGLRenderer } from './renderer.ts'

/** One GPU context per Session, with independently committed Window bitmaps.
 * Chromium limits a worker to four live WebGL contexts. Output canvases never
 * acquire WebGL and retain their own last frame when another Window draws. */
export class WindowGpuPool {
  private readonly outputs = new Set<WindowBitmapRenderer>()
  private readonly buffered = new Set<WindowBitmapRenderer>()
  private status: RendererStatus = { state: 'restoring', generation: 0 }
  private unsubscribe?: () => void
  private transition = 0
  private drawing = false
  private retrying = false
  private disposed = false

  /** Select a backend once, before transferring any Window into a drawing
   * mode. A lost context or failed shader must keep its normal retry path. */
  static create(): WindowGpuPool | undefined {
    const canvas = new OffscreenCanvas(1, 1)
    if (typeof canvas.transferToImageBitmap !== 'function') return
    let gl: WebGL2RenderingContext | null
    try { gl = canvas.getContext('webgl2', { alpha: false, antialias: false }) }
    catch { return }
    if (gl) return new WindowGpuPool(canvas, new WebGLRenderer(canvas, gl))
  }

  constructor(
    private readonly canvas: OffscreenCanvas,
    private readonly renderer: Renderer & { releasePrimary?(): void },
  ) {
    this.unsubscribe = renderer.subscribe?.((status) => this.changed(status))
  }

  attach(canvas: OffscreenCanvas): Renderer {
    if (this.disposed) throw new Error('Window GPU pool is disposed')
    const output = new WindowBitmapRenderer(this, canvas)
    this.outputs.add(output)
    output.update(this.status.state === 'ready' ? 'restoring' : this.status.state, this.status.message)
    return output
  }

  private changed(status: RendererStatus): void {
    if (this.disposed) return
    this.status = { ...status }
    // A successful scratch draw is not a successful commit to any output yet.
    if (status.state === 'ready') return
    const transition = ++this.transition, outputs = [...this.outputs]
    // Invalidate every output before a subscriber can reenter and replay one.
    for (const output of outputs) output.update(status.state, status.message)
    for (const output of outputs) {
      if (this.disposed || this.transition !== transition) break
      if (this.outputs.has(output)) this.publish(output)
    }
  }

  private publish(output: WindowBitmapRenderer): void {
    // A restoring notification replays the deferred Window synchronously.
    // Do not drop that replay if a lost/restored pair interrupted a draw.
    if (this.drawing && output.restoring)
      queueMicrotask(() => { if (!this.disposed && this.outputs.has(output)) output.notify() })
    else output.notify()
  }

  surfaceChanged(output: WindowBitmapRenderer): void {
    if (this.disposed || !this.outputs.has(output)) return
    output.update(this.drawable() ? 'restoring' : this.status.state, this.status.message)
    this.publish(output)
  }

  present(output: WindowBitmapRenderer, layers: FrameLayer[], width: number, height: number, projection?: FrameProjection): boolean {
    if (this.disposed || !this.outputs.has(output) || this.drawing || !this.drawable()) return false
    let failed = false
    const buffered = this.buffered.size > 0 || !!projection, generation = output.generation
    this.drawing = true
    try {
      if (!output.available(generation)) return false
      if (projection && layers.length) this.buffered.add(output)
      else this.buffered.delete(output)
      if (this.renderer.present(layers, width, height, undefined, projection) === false || !output.available(generation))
        return false
      // Both commit variants consume/close their bitmap, including failures.
      output.commit(this.canvas.transferToImageBitmap(), width, height, generation)
    } catch (error) {
      if (!this.disposed && this.outputs.has(output) && this.drawable() && output.available(generation)) {
        failed = true
        output.update('failed', error instanceof Error ? error.message : String(error))
      }
      return false
    } finally {
      this.drawing = false
      if (buffered && !this.buffered.size && !this.disposed) this.renderer.releasePrimary?.()
      // Publish only after releasing the drawing guard. A ready notification
      // may synchronously request another Window's frame.
      if (failed && !this.disposed && this.outputs.has(output)) output.notify()
    }
    // A 2D draw can silently discard the copy while its context is lost.
    if (this.disposed || !this.outputs.has(output) || !this.drawable() || !output.available(generation)) return false
    output.update('ready')
    output.notify()
    return !this.disposed && this.outputs.has(output) && output.ready
  }

  private drawable(): boolean { return this.status.state === 'ready' || this.status.state === 'restoring' }

  retry(output: WindowBitmapRenderer): void {
    if (this.disposed || !this.outputs.has(output)) return
    if ((this.status.state === 'lost' || this.status.state === 'failed') && !this.retrying) {
      // Registry.retry visits every failed output in this turn. A shared GPU
      // failure must cause one rebuild attempt, even when that attempt fails.
      this.retrying = true
      queueMicrotask(() => { this.retrying = false })
      this.renderer.retry?.()
    }
    if (this.drawable() && !output.ready) this.surfaceChanged(output)
  }

  retire(output: WindowBitmapRenderer): void {
    this.outputs.delete(output)
    if (this.buffered.delete(output) && !this.buffered.size && !this.drawing && !this.disposed)
      this.renderer.releasePrimary?.()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const errors: unknown[] = []
    for (const output of [...this.outputs]) {
      try { output.dispose() } catch (error) { errors.push(error) }
    }
    try { this.unsubscribe?.() } catch (error) { errors.push(error) }
    this.unsubscribe = undefined
    try { this.renderer.dispose() } catch (error) { errors.push(error) }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Shared Window GPU cleanup failed')
  }
}

class WindowBitmapRenderer implements Renderer {
  private readonly bitmap: ImageBitmapRenderingContext | null
  private readonly context: (OffscreenCanvasRenderingContext2D & { isContextLost?(): boolean }) | null
  private readonly listeners = new Set<(status: RendererStatus) => void>()
  private status: RendererStatus = { state: 'restoring', generation: 0 }
  private notified = -1
  private disposed = false
  private surfaceLost = false
  get generation(): number { return this.status.generation }
  get restoring(): boolean { return this.status.state === 'restoring' }
  get ready(): boolean { return !this.disposed && this.status.state === 'ready' }

  private readonly lost = () => {
    if (this.disposed || this.surfaceLost) return
    this.surfaceLost = true
    this.pool.surfaceChanged(this)
  }
  private readonly restored = () => {
    if (this.disposed || !this.surfaceLost || this.context?.isContextLost?.()) return
    this.surfaceLost = false
    this.pool.surfaceChanged(this)
  }

  constructor(private readonly pool: WindowGpuPool, private readonly canvas: OffscreenCanvas) {
    this.bitmap = canvas.getContext('bitmaprenderer')
    this.context = this.bitmap ? null : canvas.getContext('2d', { alpha: false })
    if (!this.bitmap && !this.context) throw new Error('Window bitmap presentation is unavailable')
    canvas.addEventListener('contextlost', this.lost)
    canvas.addEventListener('contextrestored', this.restored)
  }

  available(generation: number): boolean {
    if (this.disposed || this.surfaceLost || generation !== this.status.generation) return false
    if (this.context?.isContextLost?.()) { this.lost(); return false }
    return true
  }

  update(state: RendererStatus['state'], message?: string): void {
    // A shared GPU retry cannot repair a separate output canvas. Keep
    // shared program failures visible so the player can still retry them.
    if (this.surfaceLost && state !== 'failed') { state = 'lost'; message = undefined }
    if (this.disposed || (state === this.status.state && message === this.status.message)) return
    this.status = { state, generation: this.status.generation + 1, ...(message === undefined ? {} : { message }) }
  }
  notify(): void {
    if (this.disposed || this.notified === this.status.generation) return
    const status = this.status
    this.notified = status.generation
    for (const listener of [...this.listeners]) {
      if (this.disposed || this.status !== status) break
      if (this.listeners.has(listener)) listener({ ...status })
    }
  }
  subscribe(listener: (status: RendererStatus) => void): () => void {
    if (this.disposed) return () => {}
    this.listeners.add(listener)
    try { listener({ ...this.status }) }
    catch (error) { this.listeners.delete(listener); throw error }
    return () => { this.listeners.delete(listener) }
  }
  commit(bitmap: ImageBitmap, width: number, height: number, generation: number): void {
    // transferFromImageBitmap consumes the source. The 2D path borrows it only
    // until the synchronous copy returns, and closes it even on draw failure.
    let consumed = false
    try {
      if (this.disposed || generation !== this.status.generation) return
      if (this.canvas.width !== width) this.canvas.width = width
      if (this.canvas.height !== height) this.canvas.height = height
      if (!this.available(generation)) return
      if (this.bitmap) {
        this.bitmap.transferFromImageBitmap(bitmap)
        consumed = true
      } else {
        const context = this.context!
        context.imageSmoothingEnabled = false
        context.globalCompositeOperation = 'copy'
        context.drawImage(bitmap, 0, 0)
      }
    } finally { if (!consumed) bitmap.close() }
  }
  present(layers: FrameLayer[], width: number, height: number, _windowId?: number, projection?: FrameProjection): boolean {
    if (this.disposed || this.status.state === 'failed' || this.status.state === 'lost') return false
    return this.pool.present(this, layers, width, height, projection)
  }
  retry(): void {
    if (this.disposed || this.ready) return
    // Some browsers expose only events. In that case a retry cannot prove
    // that the output has returned, so wait for contextrestored.
    if (this.surfaceLost && this.context?.isContextLost?.() === false) this.surfaceLost = false
    this.pool.retry(this)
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
