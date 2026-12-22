import type { InputPacket, InputView, PhysicalPointerScreen } from '../../engine/ports/input.ts'
import type { WindowPopupMessage } from '../../engine/ports/window-popup.ts'
import type { WindowView } from '../../engine/scene/window.ts'
import { BrowserInput, virtualKey, type BrowserCursorState, type BrowserInputHooks } from './browser.ts'
import { isCompositionKey } from './composition.ts'
import { hasModifierSide, keyboardState, physicalKey } from './modifier-keys.ts'
import type { CursorScene, SelectedCursorAsset } from './cursor.ts'
import { BrowserGamepad, type BrowserGamepadSource } from './gamepad-browser.ts'
import type { GamepadSample } from './gamepad.ts'
import { MouseKeyTicker, type MouseKeyClock } from '../../engine/input/mouse-key.ts'
import type { BrowserDropTree } from '../../protocol/storage-drop.ts'
import type { WindowFileDropIdentity } from '../../engine/ports/window-file-drop.ts'

const pointerKeys = [[1, 1], [2, 2], [4, 4], [5, 8], [6, 16]] as const

interface SurfaceInput {
  readonly id: number
  readonly epoch: number
  readonly input: BrowserInput
  readonly focusRoot?: HTMLElement
  visible: boolean
  focusable: boolean
  blocked: boolean
  menuActive: boolean
  revision: number
  resumingFromModal: boolean
}
type QueuedInput = {
  readonly surface: SurfaceInput
  readonly settled?: (admitted: boolean) => void
} & ({ readonly packet: InputPacket; readonly drop?: undefined } | {
  readonly packet?: undefined
  readonly drop: { readonly sequence: number; readonly abort: AbortController
    readonly acquire: (signal: AbortSignal) => Promise<BrowserDropTree> }
})

export interface BrowserInputCoordinatorOptions {
  /** Resource registration and event admission, not script callback completion. */
  dropFiles?(identity: WindowFileDropIdentity, tree: BrowserDropTree, signal: AbortSignal): Promise<boolean>
  /** Observe the global screen point without moving any Window-local cursor. */
  screenPointer?(screen: PhysicalPointerScreen): Promise<void> | void
  /** Omit for the real browser Gamepad API. false disables device sampling. */
  gamepad?: BrowserGamepadSource | false
  /** A monotonic clock boundary; default uses the browser animation clock. */
  mouseKeyClock?: MouseKeyClock
  /** Temporary page controls such as owned menu popups preserve Window focus. */
  isTransientFocus?(target: EventTarget | null): boolean
  /** Page-only window messages, independent of physical key state. */
  windowPopup?(message: WindowPopupMessage): void
  /** An owned menu overlay can lie outside its Window's DOM focus root. */
  popupWindow?(target: EventTarget | null, includeRemoved?: boolean, touchId?: number): number | undefined
  cursor?: {
    resolve(id: number): SelectedCursorAsset | undefined
    scene(windowId: number, epoch: number): CursorScene | undefined
  }
}

/** One DOM-order queue and physical keyboard for all surfaces in a Session. */
export class BrowserInputCoordinator {
  private readonly abort = new AbortController()
  private readonly surfaces = new Map<number, SurfaceInput>()
  private readonly views = new Map<number, WindowView>()
  private readonly inputs = new Map<number, InputView>()
  private readonly pressed = new Set<number>()
  private readonly padKeys = new Set<number>()
  private readonly gamepad: BrowserGamepad
  private readonly mouseKeyTicker: MouseKeyTicker
  private pagePointer?: { x: number; y: number }
  private pageScreen?: PhysicalPointerScreen
  private readonly eventScreens = new WeakMap<MouseEvent, PhysicalPointerScreen>()
  private pointerObservation = 0
  private readonly mouseKeyObservations = new Map<number, number>()
  private gamepadEnabled = true
  private readonly physicalOwners = new Map<number, number>()
  private readonly hostKeys = new Set<number>()
  private readonly menuShortcuts = new Set<number>()
  private readonly hostKeyEvents = new WeakSet<KeyboardEvent>()
  private readonly popupHideKeyEvents = new WeakSet<KeyboardEvent>()
  private readonly popupHideAdmissions = new WeakMap<KeyboardEvent, Promise<boolean>>()
  private publishedKeys = ''
  private queue: QueuedInput[] = []
  private active?: SurfaceInput
  private mouseOwner?: SurfaceInput
  private sending = false
  private sendingEntry?: QueuedInput
  private suspended = false
  private closed = false
  private generation = 0
  private focusVersion = 0
  private hostMoving = false
  private remainingMoveButtons = 0
  private nextDropSequence = 1
  private readonly cursorStates = new Map<number, BrowserCursorState>()

  constructor(
    private readonly send: (packet: InputPacket) => Promise<void>,
    private readonly sendKeys: (keys: number[]) => Promise<void>,
    private readonly sendPointer: (x: number, y: number, windowId: number, sequence?: number, screen?: PhysicalPointerScreen) => Promise<void> | void,
    private readonly error: (error: unknown) => void,
    private readonly options: BrowserInputCoordinatorOptions = {},
  ) {
    const clock = options.mouseKeyClock ?? (typeof window.requestAnimationFrame === 'function' ? {
      now: () => performance.now(),
      request: (callback: () => void) => window.requestAnimationFrame(callback),
      cancel: (handle: number) => window.cancelAnimationFrame(handle),
    } : undefined)
    this.mouseKeyTicker = new MouseKeyTicker(clock, () => this.tickMouseKeys())
    // Window movement takes capture from the canvas. A cancelled pointer
    // need not produce a mouseup, and a chord can release left on a move.
    // Update getKeyState before the host completes the suspended TJS call.
    for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const)
      window.addEventListener(type, (event) => {
        if ((!this.hostMoving && !this.remainingMoveButtons) || this.closed || this.suspended ||
            !event.isPrimary || event.pointerType !== 'mouse') return
        this.observeMouseButtons(type === 'pointercancel' ? 0 : event.buttons, this.hostMoving,
          this.hostMoving ? undefined : this.remainingMoveButtons)
      }, { signal: this.abort.signal, capture: true, passive: true })
    for (const type of ['mousemove', 'mousedown', 'mouseup', 'wheel'] as const)
      window.addEventListener(type, (event) => {
        if (this.closed || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
        if (!Number.isSafeInteger(this.pointerObservation + 1)) {
          this.error(new Error('Physical screen observation identity exhausted')); return
        }
        this.pagePointer = { x: event.clientX, y: event.clientY }
        this.pointerObservation++
        const restore = type === 'mousemove' ? this.screenRestoreSurface(event) : undefined,
          screen: PhysicalPointerScreen | undefined = Number.isFinite(event.screenX) && Number.isFinite(event.screenY)
            ? { x: event.screenX, y: event.screenY, sequence: this.pointerObservation,
                ...(restore ? { restoreWindowId: restore.id } : {}) } : undefined
        this.pageScreen = screen
        if (screen) this.eventScreens.set(event, screen)
        if (screen && !this.suspended) {
          const generation = this.generation
          try {
            void Promise.resolve(this.options.screenPointer?.({ ...screen })).catch((error) => {
              if (!this.closed && generation === this.generation) this.error(error)
            })
          } catch (error) { this.error(error) }
        }
        if (type === 'mousedown' && !this.suspended && !this.hostMoving) {
          const source = this.popupSource(event.target)
          if (!source) this.options.windowPopup?.({ type: 'application', active: false })
        }
        if (this.hostMoving && !this.suspended) this.observeMouseButtons(event.buttons, true)
        // A real OS pointer is global, including when a trap-key Window is
        // not the physical target. Retire its Web cursor immediately instead
        // of waiting for a later keyboard packet or a delayed Worker view.
        const menuWindow = this.options.popupWindow?.(event.target)
        for (const [id, surface] of this.surfaces) {
          // A body-mounted popup consumes normal canvas input. Its actual
          // pointer events must still retire its owner's virtual cursor; the
          // overlay's mere insertion must not manufacture such an observation.
          const menuPointer = surface.menuActive && id === menuWindow
          if ((!this.views.get(id)?.useMouseKey && !menuPointer) ||
              !surface.visible || surface.blocked || this.suspended) continue
          try { surface.input.mouseKeyObservation(id, this.pagePointer, true, screen) }
          catch (error) { this.error(error) }
          this.mouseKeyObservations.set(id, this.pointerObservation)
        }
      }, { signal: this.abort.signal, capture: true, passive: true })
    document.addEventListener(
      'focusin',
      (event) => {
        if (this.closed) return
        this.focusVersion++
        this.observeFocus(event.target)
      },
      { signal: this.abort.signal, capture: true },
    )
    // A host control can close itself and restore game focus on keydown. Its
    // matching keyup still belongs to that host action. Record only observed
    // host keydowns: isolated game keyups retain the native trap-key contract.
    window.addEventListener(
      'keydown',
      (event) => {
        if (this.closed) return
        const key = virtualKey(event)
        if (!key) return
        const physical = physicalKey(event, key)
        if (!event.repeat) this.menuShortcuts.delete(physical)
        // Enter can close the IME before the matching keyup. The game
        // must not receive that release as a confirmation on a new Layer.
        if (isCompositionKey(event)) {
          if (!this.pressed.has(physical)) this.hostKeys.add(physical)
          return
        }
        if (!this.suspended && !this.hostMoving &&
            event.repeat && this.hostKeys.has(physical) && this.active?.input.ownsFocus(event.target)) {
          // A held host key can repeat after focus returns to the textarea.
          // Suppress the Form prelude, default edit and game callback.
          this.hostKeyEvents.add(event)
          event.preventDefault()
          return
        }
        if (!this.suspended && !this.hostMoving && (event.altKey || key === 18 || key === 121)) {
          const source = this.popupSource(event.target)
          if (source) {
            let settle!: (admitted: boolean) => void
            this.popupHideAdmissions.set(event, new Promise<boolean>((resolve) => { settle = resolve }))
            try {
              if (this.enqueue(source, { type: 'popupHide' }, settle)) this.popupHideKeyEvents.add(event)
            } catch (error) { settle(false); this.error(error) }
          }
        }
        if (this.hostMoving && !this.suspended) {
          this.pressed.add(physical)
          if (this.active) this.physicalOwners.set(physical, this.active.id)
          this.hostKeys.add(physical)
          this.keys()
          return
        }
        const game =
          !this.suspended &&
          this.active?.visible &&
          !this.active.blocked &&
          this.active.input.ownsFocus(event.target)
        if (game) this.hostKeys.delete(physical)
        else this.hostKeys.add(physical)
      },
      { signal: this.abort.signal, capture: true },
    )
    // A key may be released over a menu or another page control after canvas blur.
    // This observer only releases previously observed physical keys; script events
    // still originate from the active surface's textarea/canvas.
    window.addEventListener(
      'keyup',
      (event) => {
        if (this.closed) return
        const key = virtualKey(event), physical = physicalKey(event, key)
        this.menuShortcuts.delete(physical)
        if (this.hostKeys.delete(physical)) this.hostKeyEvents.add(event)
        if (this.suspended) return
        this.physicalOwners.delete(physical)
        this.physicalOwners.delete(key)
        const removed = this.pressed.delete(physical)
        if (this.pressed.delete(key) || removed) this.keys()
      },
      { signal: this.abort.signal, capture: true },
    )
    window.addEventListener(
      'mouseup',
      (event) => {
        if (this.closed || this.suspended) return
        this.observeMouseButtons(event.buttons, false)
      },
      { signal: this.abort.signal, capture: true },
    )
    window.addEventListener(
      'blur',
      (event) => {
        if (this.closed || event.target !== window) return
        this.options.windowPopup?.({ type: 'application', active: false })
        this.focusVersion++
        this.setActive(undefined)
        this.clearPhysical()
      },
      { signal: this.abort.signal },
    )
    this.gamepad = new BrowserGamepad((sample) => this.observeGamepad(sample), this.error, options.gamepad,
      () => this.tickMouseKeys())
    document.addEventListener('visibilitychange', () => this.syncGamepad(), { signal: this.abort.signal })
    window.addEventListener('focus', (event) => {
      if (event.target !== window) return
      if (!this.closed && !document.hidden) {
        this.options.windowPopup?.({ type: 'application', active: true })
        // Returning from another application need not hide this page or
        // refocus its textarea. WM_SETFOCUS reactivates the native Window;
        // reconcile the current DOM owner without moving focus or restoring
        // keys/capture that were released on blur. The serial queue keeps its
        // previous deactivation ahead of this activation and the next key.
        this.focusVersion++
        this.observeFocus(document.activeElement)
      }
      this.syncGamepad()
    }, { signal: this.abort.signal })
  }

  get focusRevision(): number {
    return this.focusVersion
  }
  /** A game shortcut may enter showModal before keyup. A repeated Escape
   * belongs to the command that opened the dialog, never to its No button. */
  consumeMenuShortcut(event: KeyboardEvent): void {
    if (this.closed || this.suspended || event.type !== 'keydown' || !event.defaultPrevented ||
        !this.active?.input.ownsFocus(event.target)) return
    const key = virtualKey(event)
    if (key) this.menuShortcuts.add(physicalKey(event, key))
  }
  private retireMenuShortcuts(): void {
    for (const key of this.menuShortcuts) this.hostKeys.add(key)
    this.menuShortcuts.clear()
  }
  /** A consumed menu shortcut must not overtake its own queued Form prelude. */
  popupHideAdmission(event: KeyboardEvent): Promise<boolean> | undefined {
    return this.popupHideAdmissions.get(event)
  }

  attach(
    windowId: number,
    epoch: number,
    canvas: HTMLCanvasElement,
    focusRoot?: HTMLElement,
  ): void {
    if (this.closed) return
    if (
      !Number.isSafeInteger(windowId) ||
      windowId <= 0 ||
      !Number.isSafeInteger(epoch) ||
      epoch < 0
    )
      throw new Error('Invalid input surface identity')
    const previous = this.surfaces.get(windowId)
    if (previous && previous.epoch >= epoch) return
    if (previous) this.remove(previous)
    let surface: SurfaceInput
    const current = () =>
      !!surface && this.current(surface) && !this.suspended && surface.visible && !surface.blocked
    const hooks: BrowserInputHooks = {
      enqueue: (packet) => {
        if (current()) this.enqueue(surface, packet)
      },
      screen: (event) => {
        const observation = this.eventScreens.get(event)
        return observation ? { ...observation } : undefined
      },
      pointer: (x, y, sequence, screen) => {
        if (!current()) return
        this.mouseKeyObservations.set(windowId, this.pointerObservation)
        const generation = this.generation,
          revision = surface.revision
        try {
          // Physical cursor reads must keep working while an earlier TJS callback
          // awaits input, storage, or a timer; they do not enter the script queue.
          void Promise.resolve(this.sendPointer(x, y, windowId, sequence, screen)).catch((error) => {
            if (
              this.current(surface) &&
              generation === this.generation &&
              revision === surface.revision
            )
              this.error(error)
          })
        } catch (error) {
          if (
            this.current(surface) &&
            generation === this.generation &&
            revision === surface.revision
          )
            this.error(error)
        }
      },
      key: (key, down) => {
        if (!current() || this.active !== surface || !key) return
        if (down) {
          this.pressed.add(key)
          this.physicalOwners.set(key, surface.id)
        } else {
          this.pressed.delete(key)
          this.physicalOwners.delete(key)
        }
      },
      modifiers: (shift, pointer) => {
        if (!current()) return
        for (const [key, mask] of [
          [16, 1],
          [18, 2],
          [17, 4],
          [1, 8],
          [2, 16],
          [4, 32],
          [5, 256],
          [6, 512],
        ] as const) {
          if (!pointer && mask >= 8) continue
          if ((shift & mask) && !hasModifierSide(this.pressed, key)) {
            this.pressed.add(key)
            this.physicalOwners.set(key, surface.id)
          } else {
            this.pressed.delete(key)
            this.physicalOwners.delete(key)
          }
        }
        this.keys()
      },
      activate: () => {
        if (!current() || !surface.focusable || surface.resumingFromModal) return false
        this.setActive(surface)
        return true
      },
      deactivate: (pageBlur, nextTarget) => {
        if (this.mouseOwner === surface) this.mouseOwner = undefined
        if (this.active !== surface) return
        if (pageBlur) {
          this.setActive(undefined)
          this.clearPhysical()
        } else this.observeFocus(nextTarget)
      },
      keyboard: (event) =>
        current() && this.active === surface && (!event || !this.hostKeyEvents.has(event)),
      popupHidePosted: (event) => this.popupHideKeyEvents.has(event),
      menuCover: (target, touchId) => current() &&
        this.options.popupWindow?.(target, touchId === undefined, touchId) === windowId,
      mouse: (type, buttons) => {
        if (!current() || (this.mouseOwner && this.mouseOwner !== surface)) return false
        if (type === 'down') this.mouseOwner = surface
        else if (type === 'up' && !buttons) this.mouseOwner = undefined
        return true
      },
      cancelTouchClick: (modifiers) => {
        if (!current()) return
        // A second finger can land on another game Window while the first
        // Window still owns the emulated left button.
        for (const target of this.surfaces.values()) target.input.cancelTouchClick(modifiers)
      },
    }
    let cursorState = this.cursorStates.get(windowId)
    if (!cursorState) {
      cursorState = { physicalSequence: 0, highestRevision: 0, retiredRevision: 0 }
      this.cursorStates.set(windowId, cursorState)
    }
    const input = new BrowserInput(
      canvas,
      this.send,
      this.sendKeys,
      async (x, y, sequence, screen) => this.sendPointer(x, y, windowId, sequence, screen),
      this.error,
      hooks,
      cursorState,
      this.options.cursor && {
        resolve: (id) => this.options.cursor!.resolve(id),
        scene: () => this.current(surface) ? this.options.cursor!.scene(windowId, epoch) : undefined,
      },
    )
    surface = {
      id: windowId,
      epoch,
      input,
      focusRoot,
      visible: this.views.get(windowId)?.visible ?? true,
      focusable: this.views.get(windowId)?.focusable ?? true,
      blocked: !!this.views.get(windowId)?.blocked,
      menuActive: false,
      revision: 0,
      resumingFromModal: false,
    }
    this.surfaces.set(windowId, surface)
    const view = this.views.get(windowId),
      state = this.inputs.get(windowId)
    if (view) input.setWindow(view)
    if (state) input.setInput(state, windowId)
    input.setSuspended(this.suspended || !surface.visible || surface.blocked)
    input.setHostMoving(this.hostMoving)
  }

  /** An asset event can arrive after the input snapshot that references it. */
  refreshCursors(): void {
    if (this.closed) return
    for (const surface of this.surfaces.values()) surface.input.refreshCursor()
  }
  setMenuActive(windowId: number, epoch: number, active: boolean): void {
    const surface = this.surfaces.get(windowId)
    if (this.closed || !surface || surface.epoch !== epoch ||
        (active && (!surface.visible || surface.blocked))) return
    if (surface.menuActive === active) return
    surface.menuActive = active
    // An App resume snapshot renders its menus before syncInput releases the
    // coordinator pause. Retain that current-epoch DOM fact and apply it when
    // resumed, rather than losing a deduplicated GameMenus notification.
    surface.input.setMenuActive(active && !this.suspended)
    // Native TickBeat uses showingmenu independently of keyboard focus.
    // Focus returned by an embedding host cannot restart either sampler while
    // this Window still owns an actual open menu.
    this.syncGamepad()
  }
  setHostMoving(moving: boolean): void {
    if (this.closed || this.hostMoving === moving) return
    this.hostMoving = moving
    this.remainingMoveButtons = 0
    if (moving) {
      this.mouseOwner = undefined
      // Already admitted VM work retains its native lifetime. DOM work still
      // waiting for admission now belongs to the host's movement loop.
      this.discardQueued((entry) => entry.packet?.type !== 'activate' && entry.packet?.type !== 'deactivate')
    } else {
      // Escape or a left-first release can leave other buttons down. Watch
      // for their physical release even if no compatibility mouseup follows.
      for (const [key, mask] of pointerKeys)
        if (this.pressed.has(key)) this.remainingMoveButtons |= mask
    }
    for (const surface of this.surfaces.values()) surface.input.setHostMoving(moving)
    this.syncMouseKeyTicker()
  }

  detach(windowId: number, epoch: number): void {
    const surface = this.surfaces.get(windowId)
    if (!surface || surface.epoch !== epoch) return
    this.remove(surface)
    this.views.delete(windowId)
    this.inputs.delete(windowId)
  }

  focus(windowId: number, epoch?: number): boolean {
    const surface = this.surfaces.get(windowId)
    if (
      this.closed ||
      this.suspended ||
      !surface?.visible ||
      !surface.focusable ||
      surface.blocked ||
      (epoch !== undefined && surface.epoch !== epoch)
    )
      return false
    if (
      document.activeElement &&
      surface.focusRoot?.contains(document.activeElement) &&
      !surface.input.ownsFocus(document.activeElement)
    ) {
      this.setActive(surface)
      return true
    }
    return surface.input.focus()
  }

  /** DOM activation is authoritative for immediate browser shortcuts; an
   * earlier script callback may still be delaying the Worker's roster reply. */
  isActive(windowId: number, epoch?: number): boolean {
    const surface = this.active
    return !!(
      surface &&
      this.current(surface) &&
      !this.suspended &&
      surface.visible &&
      !surface.blocked &&
      surface.id === windowId &&
      (epoch === undefined || surface.epoch === epoch)
    )
  }

  /** A window blur releases keyboard routing before a hidden dialog's DOM
   * focus necessarily changes. Exclude menus, title buttons and host UI. */
  ownsInputFocus(windowId: number, epoch: number): boolean {
    const surface = this.surfaces.get(windowId)
    return !!surface && surface.epoch === epoch && surface.input.ownsFocus(document.activeElement)
  }

  setWindow(windowId: number, view: WindowView): void {
    if (this.closed) return
    const previous = this.views.get(windowId),
      blocked = !!view.blocked,
      blockingChanged = !!previous?.blocked !== blocked
    this.views.set(windowId, { ...view })
    // An activation awaiting a Worker reply or a replacement canvas must not
    // regain focus after its modal access was revoked, even if no DOM blur ran.
    if (blockingChanged) this.focusVersion++
    const surface = this.surfaces.get(windowId)
    if (!surface) return
    const resumingFromModal = surface.blocked && !blocked
    surface.input.setWindow(view)
    surface.focusable = view.focusable
    if (surface.blocked !== blocked) {
      surface.blocked = blocked
      surface.revision++
      if (blocked) {
        this.discardQueued((entry) => entry.surface === surface)
        if (this.active === surface) this.setActive(undefined)
        if (this.mouseOwner === surface) this.mouseOwner = undefined
        // Applying inert may already have blurred the DOM before this roster
        // arrives here. Physical ownership survives that blur until released.
        for (const [key, owner] of this.physicalOwners)
          if (owner === surface.id) {
            this.physicalOwners.delete(key)
            this.pressed.delete(key)
          }
        this.keys()
      }
    }
    // A change to focusable prevents the next focus acquisition. The
    // already focused edit control still owns its keys until actual blur.
    if (surface.visible !== view.visible) {
      surface.visible = view.visible
      if (!view.visible) {
        this.discardQueued((entry) => entry.surface === surface)
        if (this.active === surface) {
          this.setActive(undefined)
        }
        if (this.mouseOwner === surface) this.mouseOwner = undefined
      }
    }
    surface.resumingFromModal = resumingFromModal
    if (!view.visible || blocked) {
      surface.menuActive = false
      surface.input.setMenuActive(false)
    }
    try {
      surface.input.setSuspended(this.suspended || !view.visible || blocked)
    } finally {
      surface.resumingFromModal = false
    }
    this.syncGamepad()
  }

  setInput(windowId: number, view: InputView): void {
    if (this.closed) return
    this.inputs.set(windowId, view)
    this.surfaces.get(windowId)?.input.setInput(view, windowId)
    if (view.gamepad) {
      this.gamepadEnabled = view.gamepad.enabled
      this.gamepad.setRepeat(view.gamepad.delay, view.gamepad.interval)
    }
    this.syncGamepad()
  }

  setSuspended(suspended: boolean): void {
    if (this.closed || suspended === this.suspended) return
    this.suspended = suspended
    this.gamepad.setSuspended(suspended)
    if (suspended) {
      this.generation++
      this.discardQueued(() => true)
      this.active = undefined
      this.mouseOwner = undefined
      this.clearPhysical()
    }
    for (const surface of this.surfaces.values()) {
      if (suspended) this.setMenuActive(surface.id, surface.epoch, false)
      surface.input.setSuspended(suspended || !surface.visible || surface.blocked)
      if (!suspended) surface.input.setMenuActive(surface.menuActive && surface.visible && !surface.blocked)
    }
    this.syncGamepad()
  }

  private current(surface: SurfaceInput): boolean {
    return !this.closed && this.surfaces.get(surface.id) === surface
  }

  private observeFocus(target: EventTarget | null): void {
    if (this.closed || this.suspended) return
    if (this.options.isTransientFocus?.(target)) {
      this.gamepad.setActive(false)
      this.mouseKeyTicker.setActive(false)
      return
    }
    const surface = [...this.surfaces.values()].find(
      (surface) =>
        surface.visible &&
        (surface.focusable || this.active === surface) &&
        !surface.blocked &&
        (surface.input.ownsFocus(target) ||
          (!!target && surface.focusRoot?.contains(target as Node))),
    )
    this.setActive(surface)
  }

  private popupSource(target: EventTarget | null): SurfaceInput | undefined {
    const menuWindow = this.options.popupWindow?.(target),
      node = !!target && (typeof Node === 'undefined' || target instanceof Node)
    return [...this.surfaces.values()].find((surface) => this.current(surface) &&
      surface.visible && !surface.blocked && (surface.id === menuWindow || surface.input.ownsFocus(target) ||
        (node && !!surface.focusRoot?.contains(target as Node))))
  }
  private screenRestoreSurface(event: MouseEvent): SurfaceInput | undefined {
    if (this.suspended || this.hostMoving || this.options.isTransientFocus?.(event.target)) return undefined
    const eligible = (surface: SurfaceInput) => this.current(surface) && surface.visible && !surface.blocked
    if (this.mouseOwner && eligible(this.mouseOwner)) return this.mouseOwner
    return [...this.surfaces.values()].find((surface) => {
      if (!eligible(surface)) return false
      const geometry = this.views.get(surface.id)?.geometry, root = surface.focusRoot
      if (!root || geometry?.platform !== 'dom') return surface.input.ownsFocus(event.target)
      if (!event.target || (typeof Node !== 'undefined' && !(event.target instanceof Node)) ||
          !root.contains(event.target as Node)) return false
      const bounds = root.getBoundingClientRect(), sx = bounds.width / geometry.outer.width,
        sy = bounds.height / geometry.outer.height, client = geometry.client
      return sx > 0 && sy > 0 && event.clientX >= bounds.left + client.x * sx &&
        event.clientX < bounds.left + (client.x + client.width) * sx &&
        event.clientY >= bounds.top + client.y * sy &&
        event.clientY < bounds.top + (client.y + client.height) * sy
    })
  }

  private setActive(surface: SurfaceInput | undefined): void {
    const previous = this.active
    if (surface === previous) { this.syncGamepad(); return }
    // Release against the old Window before switching routes. Like native
    // suspended polling, a held key must become neutral before readmission.
    this.gamepad.setActive(false)
    this.active = surface
    if (previous) {
      this.retireMenuShortcuts()
      if (this.mouseOwner === previous) this.mouseOwner = undefined
      previous.input.setWindowActive(false)
      this.enqueue(previous, { type: 'deactivate' })
    }
    if (surface) {
      surface.input.setWindowActive(true)
      this.enqueue(surface, { type: 'activate' })
    }
    this.syncGamepad()
  }

  private syncGamepad(): void {
    const surface = this.active
    this.gamepad.setActive(!!(this.gamepadEnabled && surface && this.current(surface) && !this.suspended &&
      surface.visible && !surface.blocked && !surface.menuActive && !document.hidden &&
      (typeof document.hasFocus !== 'function' || document.hasFocus()) &&
      surface.input.ownsFocus(document.activeElement)))
    this.syncMouseKeyTicker()
  }
  private syncMouseKeyTicker(): void {
    // Native TickBeat moves the cursor before polling DirectInput. When the
    // Gamepad driver owns that 50 ms beat, its beforeSample hook supplies the
    // tick; keyboard-only configurations retain a separate clock owner.
    this.mouseKeyTicker.setActive(!this.gamepad.sampling && !!this.active && this.mouseKeyEligible(this.active))
  }
  private tickMouseKeys(): void {
    const surface = this.active
    if (!surface || !this.mouseKeyEligible(surface)) return
    try { this.enqueue(surface, { type: 'mouseKeyTick', mouseKeyKeys: [...this.observedKeys()] }) }
    catch (error) { this.error(error) }
  }
  private mouseKeyEligible(surface: SurfaceInput): boolean {
    return this.current(surface) && !this.suspended && !this.hostMoving && surface.visible &&
      !surface.blocked && !surface.menuActive && !!this.views.get(surface.id)?.useMouseKey && !document.hidden &&
      (typeof document.hasFocus !== 'function' || document.hasFocus()) &&
      surface.input.ownsFocus(document.activeElement)
  }
  private observeGamepad(sample: GamepadSample): void {
    if (this.closed) return
    this.padKeys.clear()
    for (const key of sample.keys) this.padKeys.add(key)
    // Physical state bypasses a blocked script callback just like keyboard
    // observation; the ordered script events still use the common queue.
    this.keys()
    const surface = this.active
    if (!surface || !this.current(surface) || this.suspended) return
    const route = this.inputs.get(surface.id)?.keyboardRoute
    let shift = 0
    const keyboard = keyboardState(this.pressed)
    for (const [key, flag] of [[16, 1], [18, 2], [17, 4], [1, 8], [2, 16], [4, 32], [5, 256], [6, 512]] as const)
      if (keyboard.has(key)) shift |= flag
    for (const event of sample.events)
      this.enqueue(surface, { type: event.type, key: event.key, shift: shift | (event.repeat ? 128 : 0),
        ...(route ? { keyboardRouteRevision: route.revision,
          ...(route.inputRevision !== undefined ? { keyboardInputRevision: route.inputRevision } : {}) } : {}) })
    this.syncMouseKeyTicker()
  }

  private remove(surface: SurfaceInput): void {
    if (this.active === surface) this.gamepad.setActive(false)
    this.surfaces.delete(surface.id)
    this.mouseKeyObservations.delete(surface.id)
    this.discardQueued((entry) => entry.surface === surface)
    if (this.active === surface) {
      this.retireMenuShortcuts()
      this.active = undefined
    }
    if (this.mouseOwner === surface) this.mouseOwner = undefined
    surface.input.close()
    this.syncGamepad()
  }

  private observeMouseButtons(buttons: number, includePresses: boolean, observed?: number): void {
    this.remainingMoveButtons &= buttons
    for (const [key, mask] of pointerKeys) {
      if (observed !== undefined && !(observed & mask)) continue
      if (!(buttons & mask)) {
        this.pressed.delete(key)
        this.physicalOwners.delete(key)
      } else if (includePresses) this.pressed.add(key)
    }
    this.keys()
  }

  private clearPhysical(): void {
    if (this.closed) return
    this.remainingMoveButtons = 0
    this.hostKeys.clear()
    this.menuShortcuts.clear()
    this.pressed.clear()
    this.padKeys.clear()
    this.physicalOwners.clear()
    this.keys()
  }

  private observedKeys(): Set<number> {
    const observed = keyboardState(this.pressed)
    for (const key of this.padKeys) observed.add(key)
    return observed
  }
  private keys(): void {
    const keys = [...this.observedKeys()].sort((a, b) => a - b),
      signature = keys.join(',')
    if (signature === this.publishedKeys) return
    this.publishedKeys = signature
    const generation = this.generation
    try {
      void this.sendKeys(keys).catch((error) => {
        if (!this.closed && generation === this.generation) this.error(error)
      })
    } catch (error) {
      if (!this.closed && generation === this.generation) this.error(error)
    }
  }

  private discardQueued(matches: (entry: QueuedInput) => boolean): void {
    const discarded = this.queue.filter(matches)
    this.queue = this.queue.filter((entry) => !matches(entry))
    for (const entry of discarded) { entry.drop?.abort.abort(); entry.settled?.(false) }
    if (this.sendingEntry && matches(this.sendingEntry)) {
      this.sendingEntry.drop?.abort.abort()
      this.sendingEntry.settled?.(false)
    }
  }
  canDropFiles(windowId: number, epoch: number): boolean {
    const surface = this.surfaces.get(windowId)
    return !!this.options.dropFiles && !!surface && surface.epoch === epoch && this.current(surface) &&
      surface.visible && !surface.blocked && !this.suspended && !this.hostMoving
  }
  /** Capture DOM file capabilities before this call. Enumeration occupies the
   * same FIFO slot as input, so a later click cannot overtake a slow directory. */
  queueFileDrop(windowId: number, epoch: number,
    acquire: (signal: AbortSignal) => Promise<BrowserDropTree>, settled?: (admitted: boolean) => void): boolean {
    if (!this.canDropFiles(windowId, epoch)) { settled?.(false); return false }
    if (!Number.isSafeInteger(this.nextDropSequence)) throw new Error('File drop sequence exhausted')
    if (this.queue.length >= 256) throw new Error('Input queue budget exceeded')
    let completed = false
    const finish = settled && ((admitted: boolean) => {
      if (completed) return
      completed = true
      settled(admitted)
    })
    this.queue.push({ surface: this.surfaces.get(windowId)!, settled: finish,
      drop: { sequence: this.nextDropSequence++, abort: new AbortController(), acquire } })
    if (!this.sending) void this.flush()
    return true
  }
  private async acquireDrop(entry: QueuedInput): Promise<BrowserDropTree> {
    if (!entry.drop) throw new Error('Expected file drop queue entry')
    const { signal } = entry.drop.abort
    signal.throwIfAborted()
    let cancel!: () => void
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => reject(new Error('File drop was cancelled'))
      signal.addEventListener('abort', cancel, { once: true })
    })
    try { return await Promise.race([entry.drop.acquire(signal), cancelled]) }
    finally { signal.removeEventListener('abort', cancel) }
  }
  private enqueue(surface: SurfaceInput, packet: InputPacket, settled?: (admitted: boolean) => void): boolean {
    if (!this.current(surface) || this.suspended || surface.blocked ||
        (this.hostMoving && packet.type !== 'activate' && packet.type !== 'deactivate')) {
      settled?.(false)
      return false
    }
    if (packet.type === 'keyDown' || packet.type === 'keyUp' || packet.type === 'text' || packet.type === 'mouseKeyTick') {
      const targetId = packet.type === 'mouseKeyTick' ? surface.id :
        this.inputs.get(surface.id)?.keyboardRoute?.windowId ?? surface.id,
        target = this.surfaces.get(targetId)
      if (target && this.views.get(targetId)?.useMouseKey) {
        const observation = target.input.mouseKeyObservation(targetId, this.pagePointer,
          this.mouseKeyObservations.get(targetId) !== this.pointerObservation, this.pageScreen)
        this.mouseKeyObservations.set(targetId, this.pointerObservation)
        if (observation) packet = { ...packet, mouseKeyObservation: observation }
      }
    }
    const entry: QueuedInput = { surface, packet: { ...packet, windowId: surface.id }, settled },
      last = this.queue.at(-1)
    if (
      last?.surface === surface &&
      last.packet?.type === packet.type &&
      (packet.type === 'move' || packet.type === 'mouseKeyTick' ||
        (packet.type === 'touchMove' &&
          last.packet?.type === 'touchMove' &&
          last.packet.id === packet.id))
    ) {
      last.settled?.(false)
      this.queue[this.queue.length - 1] = entry
    } else if (this.queue.length >= 256) {
      this.discardQueued(() => true)
      settled?.(false)
      this.queue = [...this.surfaces.values()].map((surface) => ({
        surface,
        packet: { type: 'cancel', windowId: surface.id },
      }))
      this.error(new Error('Input queue budget exceeded'))
      if (!this.sending) void this.flush()
      return false
    } else this.queue.push(entry)
    if (!this.sending) void this.flush()
    return true
  }

  private async flush(): Promise<void> {
    this.sending = true
    try {
      while (!this.closed && !this.suspended && this.queue.length) {
        const entry = this.queue.shift()!
        if (!this.current(entry.surface) || entry.surface.blocked) {
          entry.drop?.abort.abort(); entry.settled?.(false); continue
        }
        this.sendingEntry = entry
        const generation = this.generation,
          revision = entry.surface.revision
        try {
          if (entry.drop) {
            const tree = await this.acquireDrop(entry)
            if (entry.drop.abort.signal.aborted || !this.canDropFiles(entry.surface.id, entry.surface.epoch) ||
                generation !== this.generation || revision !== entry.surface.revision) {
              entry.settled?.(false); continue
            }
            const accepted = await this.options.dropFiles!({ windowId: entry.surface.id,
              surfaceEpoch: entry.surface.epoch, sequence: entry.drop.sequence }, tree, entry.drop.abort.signal)
            entry.settled?.(accepted)
          } else {
            await this.send(entry.packet)
            entry.settled?.(true)
          }
        } catch (error) {
          entry.settled?.(false)
          if (
            this.current(entry.surface) &&
            generation === this.generation &&
            revision === entry.surface.revision && !entry.drop?.abort.signal.aborted
          ) {
            if (!entry.drop) this.discardQueued((pending) => pending.surface === entry.surface)
            this.error(error)
          }
        } finally { if (this.sendingEntry === entry) this.sendingEntry = undefined }
      }
    } finally {
      this.sending = false
      if (!this.closed && !this.suspended && this.queue.length) void this.flush()
    }
  }

  close(): void {
    if (this.closed) return
    this.setSuspended(true)
    this.closed = true
    this.gamepad.close()
    this.mouseKeyTicker.close()
    this.abort.abort()
    for (const surface of [...this.surfaces.values()]) this.remove(surface)
    this.views.clear()
    this.inputs.clear()
    this.cursorStates.clear()
    this.mouseKeyObservations.clear()
  }
}
