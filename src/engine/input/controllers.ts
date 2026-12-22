import { InputController, type InputOwnershipStep, type InputOperation } from './controller.ts'
import type { LayerTree } from '../scene/layers.ts'
import { WindowState, type WindowView } from '../scene/window.ts'

/** Host-only manager state. Script role references remain in the single Input
 * pump Dictionary; neither live nor retired controllers own a VM reference. */
export class InputControllers {
  private readonly registered = new Map<number, InputController>()
  private readonly secondary = new Map<number, InputController>()
  private managerRevision = -1
  private readonly retired = new Set<InputController>()
  private readonly fallback: InputController
  private legacy = false

  constructor(
    readonly layers: LayerTree,
    private readonly activeWindowId: () => number = () => 0,
  ) {
    const empty = new WindowState()
    this.fallback = new InputController(
      layers,
      () => empty,
      () => 0,
    )
  }

  static single(controller: InputController): InputControllers {
    const registry = new InputControllers(controller.layers, () => controller.sourceWindowId)
    registry.registered.set(controller.sourceWindowId, controller)
    registry.legacy = true
    return registry
  }

  create(id: number, view: WindowView | (() => WindowView), drawDeviceEnabled?: () => boolean): InputController {
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid input Window identifier')
    if (this.registered.has(id)) throw new Error('Input Window is already registered')
    const controller = new InputController(
      this.layers,
      typeof view === 'function' ? view : () => view,
      () => id,
      drawDeviceEnabled,
    )
    this.registered.set(id, controller)
    this.managerRevision = -1
    return controller
  }

  private retire(controller: InputController): void {
    controller.clear()
    if (controller.ownershipPending) this.retired.add(controller)
  }

  /** Window input follows the first registered manager. A game can build
   * another primary tree in that Window, focus its buttons and make a panel
   * modal before the old tree goes away. Promote those same manager slots
   * when it becomes visible. Only physical key state belongs to the Window. */
  private syncManagers(): void {
    if (this.legacy || this.managerRevision === this.layers.managerRevision) return
    this.managerRevision = this.layers.managerRevision
    for (const [windowId, active] of this.registered) {
      const root = this.layers.firstPrimary(windowId)
      const manager = root ? this.layers.get(root).managerId : 0
      if (active.managerId === manager) continue
      if (!active.managerId) active.attachManager(manager)
      else {
        const next = this.secondary.get(manager) ?? active.forManager(manager)
        this.secondary.delete(manager)
        next.keys = new Set(active.keys)
        next.shift = active.shift
        this.registered.set(windowId, next)
        this.retire(active)
      }
    }
    for (const [id, controller] of this.secondary) {
      if (this.layers.managerRoot(id)) continue
      this.secondary.delete(id)
      this.retire(controller)
    }
  }

  get(id: number): InputController | undefined {
    this.syncManagers()
    return (
      this.registered.get(id) ?? (this.legacy ? this.registered.values().next().value : undefined)
    )
  }

  get active(): InputController {
    return this.get(this.activeWindowId()) ?? this.fallback
  }

  forLayer(id: number): InputController {
    if (!this.layers.has(id)) return this.legacy ? this.active : this.fallback
    const { windowId, managerId } = this.layers.get(id)
    const controller = this.get(windowId)
    if (!controller) return this.fallback
    if (this.legacy || controller.managerId === managerId) return controller
    if (!this.layers.managerRoot(managerId)) return this.fallback
    let other = this.secondary.get(managerId)
    if (!other) {
      other = controller.forManager(managerId)
      this.secondary.set(managerId, other)
    }
    return other
  }

  /** Only displayed managers receive physical input. */
  values(): InputController[] {
    this.syncManagers()
    return [...this.registered.values()]
  }

  clearWindow(id: number): void {
    this.get(id)?.clear()
    for (const controller of this.secondary.values())
      if (controller.sourceWindowId === id) controller.clear()
  }

  /** Immediately exclude the window from routing, but keep its queued releases
   * until the cooperative pump has delivered them to the ownership Dictionary. */
  remove(id: number): void {
    this.syncManagers()
    const controller = this.registered.get(id)
    if (!controller) return
    this.retire(controller)
    this.registered.delete(id)
    for (const [manager, other] of this.secondary) {
      if (other.sourceWindowId !== id) continue
      this.secondary.delete(manager)
      this.retire(other)
    }
  }

  private all(): InputController[] {
    this.syncManagers()
    return [...this.registered.values(), ...this.secondary.values(), ...this.retired, this.fallback]
  }

  takeOwnership(): InputOwnershipStep | undefined {
    for (const controller of this.all()) {
      const command = controller.takeOwnership()
      if (!controller.ownershipPending) this.retired.delete(controller)
      if (command) return command
    }
    return undefined
  }

  get ownershipPending(): boolean {
    return this.all().some((controller) => controller.ownershipPending)
  }

  *synchronize(): InputOperation {
    return undefined
  }

  /** Native registration releases capture on every existing window, without
   * discarding independent focused/modal manager slots. */
  releaseCaptures(): void {
    for (const controller of this.values()) controller.release()
  }

  resetTransient(): void {
    for (const controller of this.all()) controller.resetTransient()
  }

  clear(): void {
    for (const controller of this.all()) controller.clear()
  }

  dispose(): void {
    for (const controller of this.all()) controller.dispose()
    this.registered.clear()
    this.secondary.clear()
    this.retired.clear()
  }
}
