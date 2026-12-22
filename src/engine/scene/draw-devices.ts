import type { FrameProjection, Rect } from '../ports/graphics.ts'

function preferredDrawer(style: string | undefined): number {
  switch (style) {
    case 'gdi': return 2
    case 'ddraw': return 3
    case 'd3d': return 4
    default: return 0
  }
}

interface DrawTarget {
  zoomed: boolean
  main: boolean
}
interface Drawer {
  zoomed: boolean
  type: number
  backend: 'software' | 'accelerated'
  buffered: boolean
}
interface Device {
  identity: string
  preferred: number
  active?: Drawer
  window?: number
  unobserve?: () => void
}

/** Script-visible passthrough devices own Window presentation choices, not OS
 * pointers. Windows-only backends map to the supported Web CPU/WebGL paths. */
export class DrawDevices {
  private next = 1
  private disposed = false
  private devices = new Map<number, Device>()
  private windows = new Map<number, number>()
  constructor(
    private readonly reset: (window: number, recreate: boolean) => void,
    private readonly argument: (name: string) => string | undefined = () => undefined,
  ) {}
  create(identity: string, observe?: (retire: () => void) => () => void): number {
    if (this.disposed) throw new Error('Draw device service has been disposed')
    if (!Number.isSafeInteger(this.next)) throw new Error('Draw device identities are exhausted')
    const id = this.next++
    // PassThroughDrawDevice copies the current default to each new object.
    // A later change to -dbstyle must not overwrite an existing preference.
    this.devices.set(id, { identity, preferred: preferredDrawer(this.argument('-dbstyle')) })
    try {
      const unobserve = observe?.(() => this.destroy(id))
      const device = this.devices.get(id)
      if (device) device.unobserve = unobserve
      else unobserve?.()
    } catch (error) { this.devices.delete(id); throw error }
    return id
  }
  private get(id: number) {
    const device = this.devices.get(id)
    if (!device) throw new Error('Draw device has been invalidated')
    return device
  }
  preferred(id: number): number { return this.get(id).preferred }
  setPreferred(id: number, value: number): void { this.get(id).preferred = value | 0 }
  drawer(id: number): number { return this.get(id).active?.type ?? 0 }
  checkOwner(id: number, identity: string): void {
    if (this.get(id).identity !== identity) throw new Error('Draw device interface is not owned by this object')
  }
  attach(window: number, id: number, identity: string): void {
    this.checkOwner(id, identity)
    const device = this.get(id)
    if (device.window !== undefined && device.window !== window)
      throw new Error('A draw device cannot be shared by multiple Web windows')
    const previousId = this.windows.get(window)
    if (previousId === id) return
    const previous = previousId === undefined ? undefined : this.devices.get(previousId)
    if (previous) { previous.window = undefined; previous.active = undefined }
    device.window = window
    device.active = undefined
    this.windows.set(window, id)
    // Publish the complete ownership change before calling the output backend:
    // disposal/status callbacks may synchronously retire this Window.
    this.reset(window, previousId !== undefined)
  }
  attached(window: number): boolean { return this.windows.has(window) }
  checkAdditionalManager(window: number): void {
    // The abstract device accepts multiple managers, but the stock Window
    // constructs PassThroughDrawDevice (AddLayerManager, lines 2110-2120).
    // Retain the Web multiple-tree extension for explicit callers.
    if (this.attached(window) && this.argument('-webmultiroot') !== 'yes')
      throw new Error('"passthrough" device does not support layer manager more than 1')
  }
  detach(window: number): void {
    const id = this.windows.get(window)
    if (id === undefined) return
    this.windows.delete(window)
    const device = this.devices.get(id)
    if (device?.window === window) { device.window = undefined; device.active = undefined }
    this.reset(window, true)
  }
  private select(preferred: number, { zoomed, main }: DrawTarget): Drawer {
    // Keep the script-visible Windows type separate from the Web renderer.
    // Use the accelerated path for the native driver benchmark fallback.
    const software = preferred === 1 || preferred === 2
    const type = software ? (zoomed ? 2 : preferred)
      : preferred === 3 || preferred === 4 ? preferred
      : zoomed || (main && this.argument('-usedb') === 'yes') ? 4 : 1
    return { zoomed, type, backend: software ? 'software' : 'accelerated', buffered: zoomed || type >= 3 }
  }
  recreate(id: number, current: (window: number) => DrawTarget | undefined): void {
    const device = this.get(id), window = device.window
    if (window === undefined) return
    // SetToRecreateDrawer and EnsureDrawer run in the same script call,
    // including before the Window's first presentation.
    const target = current(window)
    device.active = target && this.select(device.preferred, target)
    this.reset(window, true)
  }
  prepare(window: number, target: DrawTarget | undefined): Drawer['backend'] | undefined {
    const id = this.windows.get(window)
    if (id === undefined) return
    const device = this.get(id)
    // A source-only resize reuses the previous type. A change in whether
    // scaling is required re-evaluates the current preferredDrawer.
    if (!target) device.active = undefined
    else if (device.active?.zoomed !== target.zoomed) device.active = this.select(device.preferred, target)
    return device.active?.backend
  }
  projection(window: number, destination: Rect, sourceWidth: number, sourceHeight: number): FrameProjection | undefined {
    const id = this.windows.get(window)
    if (id === undefined || !sourceWidth || !sourceHeight || !destination.width || !destination.height) return
    const device = this.get(id)
    if (!device.active?.buffered) return
    // Unlike the preferred drawer, interpolation is sampled at presentation.
    return { ...destination, sourceWidth, sourceHeight, smooth: this.argument('-smoothzoom') !== 'no' }
  }
  destroy(id: number): void {
    const device = this.devices.get(id)
    if (!device) return
    const window = device.window
    this.devices.delete(id)
    const errors: unknown[] = []
    try { device.unobserve?.() } catch (error) { errors.push(error) }
    if (window !== undefined && this.windows.get(window) === id) {
      this.windows.delete(window)
      try { this.reset(window, true) } catch (error) { errors.push(error) }
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Draw device retirement failed')
  }
  closeWindow(window: number): void {
    const id = this.windows.get(window)
    if (id === undefined) return
    this.windows.delete(window)
    const device = this.devices.get(id)
    if (device) { device.window = undefined; device.active = undefined }
  }
  dispose(): void {
    this.disposed = true
    this.windows.clear()
    const errors: unknown[] = []
    for (const id of [...this.devices.keys()]) try { this.destroy(id) } catch (error) { errors.push(error) }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Draw device cleanup failed')
  }
}
