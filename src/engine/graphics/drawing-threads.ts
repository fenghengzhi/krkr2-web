import type { Rect } from '../ports/graphics.ts'
import { cancelable } from '../scheduler/cancelable.ts'
import type { ExecutionControl } from '../scheduler/control.ts'
import type { Bitmap } from './bitmap.ts'
import { blendColor } from './color.ts'

export interface ColorStrip {
  data: Uint8Array
  channels: readonly number[]
  opacity: number
  face: number
}

export interface DrawingWorkers {
  readonly processorNum: number
  /** Receives an owned, tightly packed strip. Never send the Layer buffer. */
  color(slot: number, strip: ColorStrip): Promise<Uint8Array>
  release(): void
}

export function colorStrip({ data, channels, opacity, face }: ColorStrip): Uint8Array {
  for (let at = 0; at < data.length; at += 4) blendColor(data, at, channels, opacity, face)
  return data
}

// LayerBitmapIntf.cpp uses distinct cutoffs for FillColor, BlendColor and
// RemoveConstOpacity. A thread count of zero selects the host processor count.
export function colorTasks(threads: number, processors: number, area: Rect, opacity: number, face: number): number {
  if (!opacity || face === 2 || face === 3 || (opacity < 0 && face !== 0)) return 1
  const full = Math.abs(opacity) >= 255
  const factor = opacity < 0 ? (full ? 83 : 50)
    : face === 1 ? (full ? 115 : 55)
    : full ? 148 : face === 0 ? 25 : 147
  if (area.width * area.height < factor * 1000) return 1
  return Math.max(1, Math.min(threads || processors, area.height, 8))
}

/** The Session worker computes one stripe while helpers process the others.
 * Keep the previous frame intact through asynchronous work and cancellation. */
export class DrawingThreads {
  readonly processorNum: number
  private setting = 1
  private unavailable = false

  constructor(private readonly control: ExecutionControl, private readonly workers?: DrawingWorkers) {
    const cores = workers?.processorNum ?? 1
    this.processorNum = Number.isInteger(cores) && cores > 0 && cores <= 0x7fffffff ? cores : 1
  }

  get count(): number { return this.setting }
  set count(value: number) {
    const requested = value | 0
    if (requested === this.setting) return
    this.setting = requested
    this.workers?.release()
  }
  release(): void { this.workers?.release() }

  color(bitmap: Bitmap, area: Rect, color: number, opacity: number, face: number): Promise<boolean> | undefined {
    if (!this.workers || this.unavailable || this.setting === 1 || bitmap.hasMutableView) return
    const tasks = colorTasks(this.setting, this.processorNum, area, opacity, face)
    if (tasks === 1 || area.x < 0 || area.y < 0 ||
        area.x + area.width > bitmap.width || area.y + area.height > bitmap.height) return
    return this.render(this.workers, bitmap, area, color, opacity, face, tasks)
  }

  private async render(workers: DrawingWorkers, bitmap: Bitmap, area: Rect, color: number,
    opacity: number, face: number, tasks: number): Promise<boolean> {
    this.control.check()
    bitmap.independ()
    const revision = bitmap.revision, source = bitmap.readPixels.data, rowBytes = area.width * 4
    const channels = [(color >>> 16) & 255, (color >>> 8) & 255, color & 255]
    const stripe = async (slot: number) => {
      const top = Math.floor(area.height * slot / tasks), bottom = Math.floor(area.height * (slot + 1) / tasks)
      const size = (bottom - top) * rowBytes, data = new Uint8Array(size)
      for (let y = top; y < bottom; y++) {
        const from = ((area.y + y) * bitmap.width + area.x) * 4
        data.set(source.subarray(from, from + rowBytes), (y - top) * rowBytes)
      }
      const request = { data, channels, opacity, face }
      const output = slot === tasks - 1 ? colorStrip(request) : await workers.color(slot, request)
      if (!(output instanceof Uint8Array) || output.length !== size) throw new Error('Invalid color strip')
      return output
    }
    let strips: Uint8Array[] | undefined
    try {
      strips = await cancelable(Promise.all(Array.from({ length: tasks }, (_, i) => stripe(i))), this.control)
    } catch {
      this.control.check()
      // Nested Workers may be disabled by this browser or its content policy.
      // Retry against the original pixels, never against partial worker output.
      this.unavailable = true
      workers.release()
    }
    await this.control.wait()
    this.control.check()
    if (bitmap.revision !== revision || bitmap.readPixels.data !== source)
      throw new Error('Color destination changed during drawing')
    if (!strips) return bitmap.color(area, color, opacity, face)
    bitmap.writeStrips(area, strips)
    return true
  }
}
