import type { InputPacket, InputView, MouseKeyObservation, PhysicalPointerScreen, TouchPacket } from '../../engine/ports/input.ts'
import type { WindowView } from '../../engine/scene/window.ts'
import { mousePointAtOrigin, paintBoxOrigin, paintBoxPoint } from '../../engine/scene/draw-device.ts'
import { BrowserCursorPresenter, type BrowserCursorOptions, type CursorPosition } from './cursor.ts'
import { VerticalWheel } from './wheel.ts'
import { supersedeMotion } from './pending-motion.ts'
import { composingEditors, isCompositionKey } from './composition.ts'
import { hasModifierSide, keyboardState, physicalKey } from './modifier-keys.ts'
const cursors: Record<number, string> = {
  0: 'default',
  [-1]: 'none',
  [-2]: 'default',
  [-3]: 'crosshair',
  [-4]: 'text',
  [-5]: 'move',
  [-6]: 'nesw-resize',
  [-7]: 'ns-resize',
  [-8]: 'nwse-resize',
  [-9]: 'ew-resize',
  [-10]: 'n-resize',
  [-11]: 'wait',
  [-12]: 'grab',
  [-14]: 'col-resize',
  [-15]: 'row-resize',
  [-17]: 'progress',
  [-18]: 'not-allowed',
  [-19]: 'progress',
  [-20]: 'help',
  [-21]: 'pointer',
  [-22]: 'move',
  1: 'vertical-text',
}
function editingKey(inputType: string): number | undefined {
  if (inputType === 'deleteContentBackward') return 8
  if (inputType === 'deleteContentForward') return 46
  if (inputType === 'insertLineBreak' || inputType === 'insertParagraph') return 13
}
export function virtualKey(event: Pick<KeyboardEvent, 'key' | 'code' | 'keyCode'>): number {
  if (event.key === 'Shift') return 16
  if (event.key === 'Control') return 17
  if (event.key === 'Alt' || event.key === 'AltGraph') return 18
  // Gecko can report historical DOM character codes for these keys. Game
  // Window events, GetKeyState and MenuItem shortcuts all use Win32 VKs.
  // Check the actual character too: 173 is also a valid volume-mute VK.
  if (!event.code?.startsWith('Numpad')) {
    if (event.keyCode === 59 && (event.key === ';' || event.key === ':')) return 0xba
    if (event.keyCode === 61 && (event.key === '=' || event.key === '+')) return 0xbb
    if (event.keyCode === 173 && (event.key === '-' || event.key === '_')) return 0xbd
  }
  if (event.keyCode && event.keyCode !== 229) return event.keyCode
  const special: Record<string, number> = {
    Backspace: 8,
    Tab: 9,
    Enter: 13,
    Pause: 19,
    CapsLock: 20,
    Escape: 27,
    ' ': 32,
    PageUp: 33,
    PageDown: 34,
    End: 35,
    Home: 36,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
    PrintScreen: 44,
    Insert: 45,
    Delete: 46,
    Meta: 91,
    ContextMenu: 93,
    NumLock: 144,
    ScrollLock: 145,
  }
  if (special[event.key] !== undefined) return special[event.key]!
  // During conversion the key can be "Process" while code still identifies
  // the control whose ordinary keyup will follow compositionend.
  if (event.keyCode === 229 || event.key === 'Process') {
    if (event.code === 'NumpadEnter') return 13
    if (event.code === 'Space') return 32
    if (/^(Key[A-Z]|Digit\d)$/.test(event.code)) return event.code.charCodeAt(event.code.length - 1)
    if (Object.hasOwn(special, event.code)) return special[event.code]!
  }
  if (/^F\d+$/.test(event.key)) return 111 + Number(event.key.slice(1))
  if (/^Numpad\d$/.test(event.code)) return 96 + Number(event.code.slice(-1))
  if (event.key.length === 1 && /^[a-z0-9]$/i.test(event.key))
    return event.key.toUpperCase().charCodeAt(0)
  return (
    {
      Semicolon: 186,
      Equal: 187,
      Comma: 188,
      Minus: 189,
      Period: 190,
      Slash: 191,
      Backquote: 192,
      BracketLeft: 219,
      Backslash: 220,
      BracketRight: 221,
      Quote: 222,
      NumpadAdd: 107,
      NumpadSubtract: 109,
      NumpadMultiply: 106,
      NumpadDivide: 111,
      NumpadDecimal: 110,
    }[event.code] ?? 0
  )
}
export function shiftState(
  event: Pick<MouseEvent, 'shiftKey' | 'altKey' | 'ctrlKey' | 'buttons'>,
  repeat = false,
): number {
  return (
    (event.shiftKey ? 1 : 0) |
    (event.altKey ? 2 : 0) |
    (event.ctrlKey ? 4 : 0) |
    (event.buttons & 1 ? 8 : 0) |
    (event.buttons & 2 ? 16 : 0) |
    (event.buttons & 4 ? 32 : 0) |
    (repeat ? 128 : 0) |
    (event.buttons & 8 ? 256 : 0) |
    (event.buttons & 16 ? 512 : 0)
  )
}
/** Shared page input is scheduled at DOM observation time, before any VM await. */
export interface BrowserInputHooks {
  enqueue(packet: InputPacket, pairedTouch?: number): void
  pointer(x: number, y: number, sequence: number, screen?: PhysicalPointerScreen): void
  screen?(event: MouseEvent): PhysicalPointerScreen | undefined
  modifiers(shift: number, pointer: boolean): void
  key(key: number, down: boolean): void
  activate(): boolean
  deactivate(pageBlur: boolean, nextTarget: EventTarget | null): void
  keyboard(event?: KeyboardEvent): boolean
  popupHidePosted?(event: KeyboardEvent): boolean
  /** Identify this Window's popup, including the relatedTarget just removed
   * when it uncovers the canvas. Touch transfer requires a live popup
   * which took the same contact from this Window's canvas. */
  menuCover?(target: EventTarget | null, touchId?: number): boolean
  mouse(type: 'down' | 'move' | 'up', buttons: number): boolean
  cancelTouchClick(modifiers: number): void
}
/** Retained by the coordinator across replacement surfaces of one Window. */
export interface BrowserCursorState {
  physicalSequence: number
  highestRevision: number
  retiredRevision: number
}

const cursorArtwork: Record<string, { path: string; x: number; y: number }> = {
  default: { path: 'M3 2 L3 19 L7 15 L11 22 L14 20 L10 13 L18 13 Z', x: 3, y: 2 },
  crosshair: { path: 'M12 2V22M2 12H22M8 8H16V16H8Z', x: 12, y: 12 },
  text: { path: 'M8 2H16M12 2V22M8 22H16', x: 12, y: 12 },
  'vertical-text': { path: 'M2 8V16M2 12H22M22 8V16', x: 12, y: 12 },
  move: { path: 'M12 2V22M2 12H22M8 6L12 2L16 6M8 18L12 22L16 18M6 8L2 12L6 16M18 8L22 12L18 16', x: 12, y: 12 },
  'ew-resize': { path: 'M2 12H22M7 7L2 12L7 17M17 7L22 12L17 17', x: 12, y: 12 },
  'ns-resize': { path: 'M12 2V22M7 7L12 2L17 7M7 17L12 22L17 17', x: 12, y: 12 },
  'nwse-resize': { path: 'M3 3L21 21M3 10V3H10M14 21H21V14', x: 12, y: 12 },
  'nesw-resize': { path: 'M21 3L3 21M14 3H21V10M3 14V21H10', x: 12, y: 12 },
  'n-resize': { path: 'M12 3V22M5 10L12 3L19 10', x: 12, y: 3 },
  'col-resize': { path: 'M9 2V22M15 2V22M1 12H7M4 9L1 12L4 15M17 12H23M20 9L23 12L20 15', x: 12, y: 12 },
  'row-resize': { path: 'M2 9H22M2 15H22M12 1V7M9 4L12 1L15 4M12 17V23M9 20L12 23L15 20', x: 12, y: 12 },
  wait: { path: 'M5 2H19M5 22H19M7 2V6L17 18V22M17 2V6L7 18V22M7 6H17M7 18H17', x: 12, y: 12 },
  progress: { path: 'M3 2V19L7 15L11 22L14 20L10 13H18ZM17 2A4 4 0 1 1 16 10', x: 3, y: 2 },
  'not-allowed': { path: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12ZM6 6L18 18', x: 12, y: 12 },
  pointer: { path: 'M9 22L4 13Q3 10 6 11L9 14V3Q9 0 12 3V10Q13 7 15 10Q17 8 18 11Q22 9 21 14L19 22Z', x: 10, y: 2 },
  grab: { path: 'M6 21L2 12Q2 9 5 11L7 14V6Q7 3 9 5L10 11V4Q11 1 13 4V11L15 5Q18 3 17 7L16 13L19 9Q22 8 21 12L18 21Z', x: 12, y: 12 },
  help: { path: 'M3 2V19L7 15L11 22L14 20L10 13H18ZM16 3Q16 0 20 1Q24 3 20 6L19 8M19 10V11', x: 3, y: 2 },
}
export class BrowserInput {
  private readonly abort = new AbortController()
  private readonly text: HTMLTextAreaElement
  private resizeObserver?: ResizeObserver
  private queue: { packet: InputPacket; pairedTouch?: number }[] = []
  private sending = false
  private disposed = false
  private suspended = false
  private hostMoving = false
  private menuActive = false
  private epoch = 0
  private captured = new Set<number>()
  private active = false
  private get composing(): boolean { return composingEditors.has(this.text) }
  private composed = ''
  private retiredComposition = ''
  private composeTimer?: ReturnType<typeof setTimeout>
  private pendingEdit?: number
  private editTimer?: ReturnType<typeof setTimeout>
  private mouseButtons = 0
  private mouseInside = false
  private pressed = new Set<number>()
  private touches = new Map<number, {
    sample: Pick<TouchPacket, 'id' | 'x' | 'y' | 'width' | 'height' | 'touchOrigin'>
    pressedInside: boolean
    menuDrag?: boolean
  }>()
  private mouseTouch: number | undefined
  private primaryClickCount = 0
  private readonly wheel = new VerticalWheel()
  private lastMouseDownPoint?: { x: number; y: number }
  private view?: WindowView
  private input?: InputView
  private sourceWindowId?: number
  private keyboardRoute = ''
  private virtualMarker?: HTMLSpanElement
  private markerShape = ''
  private customCursor?: BrowserCursorPresenter
  private physicalCursor?: { x: number; y: number }
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly sendPacket: (packet: InputPacket) => Promise<void>,
    private readonly sendKeys: (keys: number[]) => Promise<void>,
    private readonly sendPointer: (x: number, y: number, sequence?: number, screen?: PhysicalPointerScreen) => Promise<void>,
    private readonly error: (error: unknown) => void,
    private readonly shared?: BrowserInputHooks,
    private readonly cursorState: BrowserCursorState = {
      physicalSequence: 0,
      highestRevision: 0,
      retiredRevision: 0,
    },
    private readonly cursorOptions?: BrowserCursorOptions,
  ) {
    this.text = document.createElement('textarea')
    this.text.setAttribute('aria-label', '游戏文字输入')
    this.text.className = 'game-text-input'
    this.text.tabIndex = -1
    this.text.autocomplete = 'off'
    this.text.spellcheck = false
    Object.assign(this.text.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      opacity: '0',
      padding: '0',
      border: '0',
      fontSize: '16px',
      pointerEvents: 'none',
      resize: 'none',
    })
    canvas.parentElement?.append(this.text)
    canvas.style.touchAction = 'none'
    const options = { signal: this.abort.signal }
    canvas.addEventListener('focus', () => this.focus(), options)
    this.text.addEventListener('focus', () => this.activate(), options)
    this.text.addEventListener(
      'blur',
      (event) => this.deactivate(false, event.relatedTarget),
      options,
    )
    window.addEventListener('blur', () => this.deactivate(true), options)
    canvas.addEventListener('mousedown', (event) => this.mouse(event, 'down'), options)
    window.addEventListener(
      'mousemove',
      (event) => {
        if (event.target === canvas || this.mouseButtons) this.mouse(event, 'move')
      },
      options,
    )
    window.addEventListener(
      'mouseup',
      (event) => {
        if (this.mouseButtons) this.mouse(event, 'up')
      },
      options,
    )
    canvas.addEventListener('mouseenter', (event) => this.enter(event), options)
    canvas.addEventListener('mouseleave', (event) => this.leave(event), options)
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options)
    canvas.addEventListener(
      'click',
      (event) => {
        if (
          event.detail === 0 &&
          !(event instanceof PointerEvent && event.pointerType === 'touch')
        ) {
          if (this.shared && !this.shared.mouse('down', 1)) return
          this.focus()
          const p = this.point(event.clientX, event.clientY)
          this.push({ type: 'down', ...p, shift: 8, button: 0, clicks: 1 })
          this.shared?.mouse('up', 0)
          this.push({ type: 'up', ...p, shift: 0, button: 0, clicks: 1 })
        }
      },
      options,
    )
    canvas.addEventListener(
      'wheel',
      (event) => {
        if (this.suspended || this.disposed || this.hostMoving) { this.wheel.clear(); return }
        this.physicalCursor = { x: event.clientX, y: event.clientY }
        const p = this.point(event.clientX, event.clientY), screen = this.screenEvent(event),
          mode = this.input?.wheelMode
        // WindowForm polls DirectInput only for the focused Form outside
        // menu loops. Disabled/inactive wheels still move the physical
        // pointer, but the browser retains the entire scrolling gesture.
        if (mode === 'none' || (mode === 'dinput' && (!this.active || this.menuActive))) {
          this.wheel.clear()
          this.observePointer(p.x, p.y, screen.physicalScreen)
          return
        }
        const delta = this.wheel.sample(event.deltaY, event.deltaMode, this.canvas.clientHeight)
        // Horizontal scrolling has no stock onMouseWheel equivalent. Leave
        // it to the page/scrollbox, while still observing the physical cursor.
        // A fractional vertical gesture belongs to the game even before it
        // accumulates one integer unit, so it must not scroll the page too.
        if (event.deltaY) event.preventDefault()
        if (delta) this.push({ type: 'wheel', ...p, shift: shiftState(event), delta, ...screen })
        else this.observePointer(p.x, p.y, screen.physicalScreen)
      },
      { ...options, passive: false },
    )
    for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'] as const)
      canvas.addEventListener(type, (event) => this.touch(event), options)
    for (const target of [canvas, this.text]) {
      target.addEventListener('keydown', (event) => this.key(event as KeyboardEvent, true), options)
      target.addEventListener('keyup', (event) => this.key(event as KeyboardEvent, false), options)
    }
    this.text.addEventListener(
      'compositionstart',
      () => {
        if (!this.keyboard()) return
        clearTimeout(this.composeTimer)
        composingEditors.add(this.text)
        this.composed = ''
        this.retiredComposition = ''
      },
      options,
    )
    this.text.addEventListener(
      'compositionend',
      (event) => {
        const commit = this.keyboard() && this.composing
        composingEditors.delete(this.text)
        this.composed = event.data
        if (!commit) this.retiredComposition = event.data
        this.text.value = ''
        if (commit && event.data) this.push({ type: 'text', text: event.data }, { composition: true })
        clearTimeout(this.composeTimer)
        this.composeTimer = setTimeout(() => {
          this.composed = ''
        }, 0)
      },
      options,
    )
    this.text.addEventListener(
      'beforeinput',
      (event) => {
        const inputEvent = event as InputEvent, key = editingKey(inputEvent.inputType)
        this.pendingEdit = key
        clearTimeout(this.editTimer)
        if (key === undefined) return
        // Noncancelable edits may still produce input. Keep ownership of
        // this one edit even if the callback has moved focus in the game.
        this.editTimer = setTimeout(() => { this.pendingEdit = undefined }, 0)
        if (event.defaultPrevented || this.composing || inputEvent.isComposing || !this.keyboard()) return
        // The game owns the text and selection. Its textarea can already be
        // empty, in which case this editing intention produces no input event.
        if (event.cancelable) event.preventDefault()
        this.editKeyStroke(key)
      },
      options,
    )
    this.text.addEventListener(
      'input',
      (event) => {
        const pending = this.pendingEdit
        this.pendingEdit = undefined
        clearTimeout(this.editTimer)
        if (!this.keyboard()) {
          this.text.value = ''
          return
        }
        const inputEvent = event as InputEvent
        if (this.composing || inputEvent.isComposing) return
        const key = editingKey(inputEvent.inputType)
        const trailingLineBreak = pending === 13 && !inputEvent.inputType && this.text.value === '\n'
        if (key !== undefined || trailingLineBreak) {
          // Some soft keyboards only send input. A line break is VK_RETURN
          // and CR in a Window, including when the DOM stores a bare LF.
          this.text.value = ''
          if (key !== undefined && pending !== key && !event.defaultPrevented) this.editKeyStroke(key)
          return
        }
        const value = this.text.value,
          compositionInput =
            !inputEvent.inputType ||
            inputEvent.inputType === 'insertCompositionText' ||
            inputEvent.inputType === 'insertFromComposition'
        this.text.value = ''
        // A paste/drop or other new editing operation is not a late IME
        // duplicate merely because it contains the same characters. Retired
        // ownership only suppresses composition commits (and legacy events
        // without an inputType); the short live-commit dedupe is separate.
        if (!compositionInput) this.retiredComposition = ''
        if (inputEvent.inputType === 'insertFromPaste' || inputEvent.inputType === 'insertFromDrop')
          this.composed = ''
        if (value && value !== this.composed && value !== this.retiredComposition)
          this.push({ type: 'text', text: value }, { composition: compositionInput })
        this.composed = ''
        this.retiredComposition = ''
      },
      options,
    )
    window.addEventListener('resize', () => this.appearance(), options)
    window.addEventListener('scroll', () => this.appearance(), {
      ...options,
      capture: true,
      passive: true,
    })
    // Responsive layout and fullscreen fitting change CSS dimensions without
    // changing the game's logical Window or InputView.
    if (typeof ResizeObserver !== 'undefined') {
      try {
        this.resizeObserver = new ResizeObserver(() => this.appearance())
        this.resizeObserver.observe(canvas)
      } catch {
        try {
          this.resizeObserver?.disconnect()
        } catch {}
        this.resizeObserver = undefined
      }
    }
  }
  setWindow(view: WindowView): void {
    this.view = view
    this.appearance()
  }
  setInput(input: InputView, sourceWindowId?: number): void {
    const route = input.keyboardRoute,
      signature = [
        sourceWindowId ?? '',
        input.focused,
        route?.windowId ?? '',
        route?.revision ?? '',
        route?.focused ?? '',
      ].join(':')
    // A roster/input refresh may update presentation without changing logical
    // ownership. Only identity/focus/route changes retire an in-flight edit;
    // zoom, attention coordinates and CSS resize never restart composition.
    if ((this.input || this.composing) && this.keyboardRoute !== signature) this.cancelComposition()
    if (this.input?.wheelMode !== input.wheelMode) this.wheel.clear()
    this.keyboardRoute = signature
    this.input = input
    this.sourceWindowId = sourceWindowId
    const virtual = input.virtualCursor
    if (virtual && Number.isSafeInteger(virtual.revision) && virtual.revision > 0)
      this.cursorState.highestRevision = Math.max(this.cursorState.highestRevision, virtual.revision)
    this.appearance()
  }
  setSuspended(suspended: boolean): void {
    if (this.disposed || this.suspended === suspended) return
    this.suspended = suspended
    if (suspended) {
      this.mouseInside = false
      this.wheel.clear()
      this.epoch++
      this.physicalCursor = undefined
      this.retireVirtualCursor()
      this.queue = []
      this.active = false
      this.cancelComposition()
      this.mouseButtons = 0
      this.mouseTouch = undefined
      this.primaryClickCount = 0
      this.lastMouseDownPoint = undefined
      this.touches.clear()
      this.pressed.clear()
      this.releasePointerCaptures()
      this.keys()
    } else if (document.activeElement === this.text) this.activate()
    this.appearance()
  }
  /** OS-style movement owns pointer messages without generating a Layer
   * release/deactivate callback or changing real physical key observations. */
  setHostMoving(moving: boolean): void {
    if (this.disposed || this.hostMoving === moving) return
    this.hostMoving = moving
    if (moving) {
      this.mouseInside = false
      this.wheel.clear()
      this.mouseButtons = 0
      this.mouseTouch = undefined
      this.touches.clear()
      this.primaryClickCount = 0
      this.lastMouseDownPoint = undefined
      this.pressed.clear()
      this.cancelComposition()
      this.releasePointerCaptures()
    }
  }
  /** Native ForceMouseCursorVisible is a presentation override. Opening a
   * menu must not change logical hidden state or retire a script cursor. */
  setMenuActive(active: boolean): void {
    if (this.disposed || this.menuActive === active) return
    this.wheel.clear()
    this.menuActive = active
    // A non-focusable game surface may have no editor to blur.
    if (active) this.claimMenuTouch(document.activeElement)
    this.cursorAppearance()
  }
  private appearance(): void {
    if (this.disposed) return
    this.canvas.style.cursor = this.view?.mouseCursorState
      ? 'none'
      : (cursors[this.input?.cursor ?? 0] ?? 'default')
    this.canvas.title = this.input?.hint ?? ''
    this.cursorAppearance()
    const route = this.input?.keyboardRoute,
      crossWindow = !!route && route.windowId !== this.sourceWindowId,
      attention = crossWindow ? null : this.input?.attention,
      x = attention?.x ?? 0,
      y = attention?.y ?? 0,
      font = attention?.font,
      height = Math.abs(font?.height ?? 16)
    this.text.style.left = `${this.canvas.offsetLeft + (x * this.canvas.clientWidth) / Math.max(1, this.view?.geometry?.viewport.width ?? this.view?.width ?? 800)}px`
    this.text.style.top = `${this.canvas.offsetTop + (y * this.canvas.clientHeight) / Math.max(1, this.view?.geometry?.viewport.height ?? this.view?.height ?? 600)}px`
    // This is a CSS input hint using the focused Layer's sampled Font, not an
    // operating-system candidate-window font. Cross-Window routing retains the
    // real source textarea and its default placement instead of focusing the
    // receiver's (possibly nonfocusable) surface.
    this.text.style.fontFamily = font?.face ?? ''
    this.text.style.fontSize = `${Number.isFinite(height) && height >= 1 && height <= 256 ? height : 16}px`
    this.text.style.fontWeight = font ? (font.bold ? 'bold' : 'normal') : ''
    this.text.style.fontStyle = font ? (font.italic ? 'italic' : 'normal') : ''
    this.text.style.textDecorationLine = font
      ? [font.underline ? 'underline' : '', font.strikeout ? 'line-through' : '']
          .filter(Boolean)
          .join(' ') || 'none'
      : ''
    // AcquireImeControl still positions the caret when -controlime=no.
    // Leave the keyboard choice to the browser and preserve composition.
    const mode = this.input?.controlIme === false ? 3 : (route?.imeMode ?? this.input?.imeMode ?? 0)
    const inputMode = mode === 3 ? '' : (mode >= 1 && mode <= 11 ? 'text' : 'none')
    const language = mode >= 6 && mode <= 8 ? 'ja' : mode === 9 ? 'zh' : mode === 10 || mode === 11 ? 'ko' : ''
    // imDontCare leaves the choice to the player. Language is a hint only:
    // never transliterate or change the width of a committed character.
    if (this.text.inputMode !== inputMode) {
      if (inputMode) this.text.inputMode = inputMode
      else this.text.removeAttribute('inputmode')
    }
    if ((this.text.lang || '') !== language) {
      if (language) this.text.lang = language
      else this.text.removeAttribute('lang')
    }
  }
  refreshCursor(): void {
    // Asset-clear events also arrive while Stop has already suspended input.
    if (!this.cursorOptions?.resolve(this.input?.cursor ?? 0)) this.customCursor?.clear()
    this.cursorAppearance()
  }
  /** Map one real page pointer observation to this keyboard receiver. A
   * trap-key receiver need not be the canvas under the physical pointer. */
  mouseKeyObservation(windowId: number, point: { x: number; y: number } | undefined,
    newlyObserved: boolean, screen?: PhysicalPointerScreen): MouseKeyObservation | undefined {
    if (this.disposed || this.suspended || !this.view) return undefined
    const bounds = this.canvas.getBoundingClientRect()
    if (!(bounds.width > 0 && bounds.height > 0)) return undefined
    const position = point ? this.point(point.x, point.y) : { x: 0, y: 0 }
    if (point && newlyObserved) {
      if (!Number.isSafeInteger(this.cursorState.physicalSequence + 1))
        throw new Error('Physical pointer sequence exhausted')
      this.retireVirtualCursor()
      this.physicalCursor = { ...point }
      const sequence = ++this.cursorState.physicalSequence
      if (this.shared) this.shared.pointer(position.x, position.y, sequence, screen)
      else {
        const epoch = this.epoch
        void this.sendPointer(position.x, position.y, sequence, screen).catch((error) => {
          if (!this.disposed && epoch === this.epoch) this.error(error)
        })
      }
      this.cursorAppearance()
    }
    return { windowId, ...position, scaleX: (this.view.geometry?.viewport.width ?? this.view.width) / bounds.width,
      scaleY: (this.view.geometry?.viewport.height ?? this.view.height) / bounds.height,
      pointerSequence: point ? this.cursorState.physicalSequence : 0,
      ...(point && screen ? { physicalScreen: { ...screen } } : {}) }
  }
  private restoreCursor(): void {
    this.canvas.style.cursor = this.menuActive ? 'default' : this.view?.mouseCursorState || this.virtualMarker || this.customCursor?.visible
      ? 'none'
      : (cursors[this.input?.cursor ?? 0] ?? 'default')
  }
  private retireVirtualCursor(): void {
    this.cursorState.retiredRevision = Math.max(
      this.cursorState.retiredRevision,
      this.cursorState.highestRevision,
    )
    this.removeVirtualMarker()
    this.customCursor?.hide()
  }
  private removeVirtualMarker(): void {
    this.virtualMarker?.remove()
    this.virtualMarker = undefined
    this.markerShape = ''
    this.restoreCursor()
  }
  private cursorAppearance(): void {
    if (this.disposed) return
    if (this.suspended || this.view?.visible === false || this.view?.blocked) {
      this.physicalCursor = undefined
      this.retireVirtualCursor()
      return
    }
    if (this.menuActive) {
      this.removeVirtualMarker()
      this.customCursor?.hide()
      this.restoreCursor()
      return
    }
    const candidate = this.input?.virtualCursor,
      shape = cursors[this.input?.cursor ?? 0] ?? 'default',
      width = this.view?.geometry?.viewport.width ?? this.view?.width ?? 800,
      height = this.view?.geometry?.viewport.height ?? this.view?.height ?? 600
    const cursor = candidate &&
      Number.isFinite(candidate.x) && Number.isFinite(candidate.y) &&
      Number.isSafeInteger(candidate.revision) &&
      candidate.revision > this.cursorState.retiredRevision &&
      candidate.revision >= this.cursorState.highestRevision &&
      Number.isSafeInteger(candidate.basePhysicalSequence) &&
      candidate.basePhysicalSequence >= this.cursorState.physicalSequence &&
      candidate.x >= 0 && candidate.y >= 0 && candidate.x < width && candidate.y < height
      ? candidate : undefined
    const id = this.input?.cursor ?? 0
    if (id >= 2) {
      this.removeVirtualMarker()
      const asset = this.cursorOptions?.resolve(id)
      if (!asset) {
        this.customCursor?.clear()
        this.restoreCursor()
        return
      }
      if (this.view?.mouseCursorState || (!cursor && !this.physicalCursor)) {
        this.customCursor?.hide()
        this.restoreCursor()
        return
      }
      try {
        this.customCursor ??= new BrowserCursorPresenter(this.canvas, this.cursorOptions!.scene,
          () => this.restoreCursor(), this.error)
        this.customCursor.show(asset, (): CursorPosition | undefined => {
          if (this.disposed || this.suspended || this.view?.visible === false || this.view?.blocked ||
              this.menuActive || this.view?.mouseCursorState || this.input?.cursor !== id) return undefined
          const bounds = this.canvas.getBoundingClientRect(), point = cursor
            ? { x: bounds.left + cursor.x * bounds.width / (this.view?.geometry?.viewport.width ?? this.view?.width ?? 800),
                y: bounds.top + cursor.y * bounds.height / (this.view?.geometry?.viewport.height ?? this.view?.height ?? 600) }
            : this.physicalCursor
          return point && { ...point, windowId: this.sourceWindowId, cursorId: id, revision: cursor?.revision }
        })
      } catch (error) { this.error(error) }
      return
    }
    this.customCursor?.clear()
    if (
      !cursor ||
      this.view?.mouseCursorState || shape === 'none' ||
      !this.canvas.parentElement
    ) {
      this.removeVirtualMarker()
      return
    }
    const artwork = cursorArtwork[shape] ?? cursorArtwork.default!
    if (!this.virtualMarker) {
      const marker = document.createElement('span')
      marker.className = 'game-virtual-cursor'
      marker.setAttribute('aria-hidden', 'true')
      Object.assign(marker.style, {
        position: 'absolute',
        width: '24px',
        height: '24px',
        pointerEvents: 'none',
        userSelect: 'none',
        zIndex: '6',
        lineHeight: '0',
      })
      this.virtualMarker = marker
      this.canvas.parentElement.append(marker)
    }
    const marker = this.virtualMarker
    marker.dataset.windowId = String(this.sourceWindowId ?? '')
    marker.dataset.cursorRevision = String(cursor.revision)
    marker.dataset.cursorShape = shape
    if (this.markerShape !== shape) {
      // Fixed artwork only. No game string or storage name becomes SVG markup.
      const fill = shape === 'default' || shape === 'pointer' || shape === 'grab' || shape === 'help' || shape === 'progress'
        ? '#fff' : 'none'
      marker.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 24 24"><path d="${artwork.path}" fill="${fill}" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/><path d="${artwork.path}" fill="${fill}" stroke="#101620" stroke-width="1.5" stroke-linejoin="round"/></svg>`
      this.markerShape = shape
    }
    const bounds = this.canvas.getBoundingClientRect(),
      scaleX = this.canvas.clientWidth ? bounds.width / this.canvas.clientWidth : 1,
      scaleY = this.canvas.clientHeight ? bounds.height / this.canvas.clientHeight : 1
    marker.style.width = `${24 / (scaleX || 1)}px`
    marker.style.height = `${24 / (scaleY || 1)}px`
    marker.style.left = `${this.canvas.offsetLeft + cursor.x * this.canvas.clientWidth / width}px`
    marker.style.top = `${this.canvas.offsetTop + cursor.y * this.canvas.clientHeight / height}px`
    marker.style.transform = `translate(${-artwork.x / (scaleX || 1)}px, ${-artwork.y / (scaleY || 1)}px)`
    this.canvas.style.cursor = 'none'
  }
  private point(x: number, y: number, bounds = this.canvas.getBoundingClientRect()) {
    return {
      x: bounds.width ? ((x - bounds.left) * (this.view?.geometry?.viewport.width ?? this.view?.width ?? 800)) / bounds.width : 0,
      y: bounds.height ? ((y - bounds.top) * (this.view?.geometry?.viewport.height ?? this.view?.height ?? 600)) / bounds.height : 0,
    }
  }
  /** Capture still delivers MouseUp outside the PaintBox. Only a release
   * inside the control produces Click, which keeps the original down point.
   * Test the current, unrounded sample before the event waits on script. */
  private insidePaintBox(point: { x: number; y: number }, bounds: DOMRect): boolean {
    if (!(bounds.width > 0 && bounds.height > 0)) return false
    const geometry = this.view?.geometry
    if (geometry && geometry.paintBox.width > 0 && geometry.paintBox.height > 0) {
      // The host measures both rectangles in window coordinates. The
      // canvas reports viewport-local samples, including while captured.
      const { viewport, paintBox } = geometry
      const x = point.x - (paintBox.x - viewport.x), y = point.y - (paintBox.y - viewport.y)
      return x >= 0 && y >= 0 && x < paintBox.width && y < paintBox.height
    }
    // A window without a primary layer and a host without measured
    // geometry both use the canvas as the interactive client area.
    return point.x >= 0 && point.y >= 0 &&
      point.x < (geometry?.viewport.width ?? this.view?.width ?? 800) &&
      point.y < (geometry?.viewport.height ?? this.view?.height ?? 600)
  }
  focus(): boolean {
    if (
      this.view?.focusable === false ||
      this.view?.visible === false ||
      this.disposed ||
      this.suspended
    )
      return false
    // Focusing the canvas first would blur its already focused textarea, losing
    // capture and composition and queuing a false deactivate/activate pair.
    if (document.activeElement !== this.text) this.text.focus({ preventScroll: true })
    if (document.activeElement !== this.text) return false
    this.activate()
    return this.active
  }
  private releasePointerCaptures(): void {
    for (const id of this.captured) {
      try {
        if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
      } catch {}
    }
    this.captured.clear()
  }
  private keys(): void {
    if (this.shared) return
    void this.sendKeys([...keyboardState(this.pressed)]).catch((error) => {
      if (!this.disposed) this.error(error)
    })
  }
  private modifiers(shift: number, pointer = true): void {
    if (this.shared) {
      this.shared.modifiers(shift, pointer)
      return
    }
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
      if ((shift & mask) && !hasModifierSide(this.pressed, key)) this.pressed.add(key)
      else this.pressed.delete(key)
    }
    this.keys()
  }
  private screenEvent(event: MouseEvent): Pick<InputPacket, 'physicalScreen'> {
    const screen = this.shared?.screen?.(event)
    return screen ? { physicalScreen: screen } : {}
  }
  private mouse(event: MouseEvent, type: 'down' | 'move' | 'up'): void {
    if (this.suspended || this.disposed || this.hostMoving) return
    if (this.shared && !this.shared.mouse(type, event.buttons)) return
    this.physicalCursor = { x: event.clientX, y: event.clientY }
    const button = [0, 2, 1, 3, 4][event.button] ?? 0,
      bounds = this.canvas.getBoundingClientRect(),
      p = this.point(event.clientX, event.clientY, bounds),
      inside = type !== 'move' && event.button === 0 && this.insidePaintBox(p, bounds)
    if (type === 'down') {
      event.preventDefault()
      this.focus()
      this.mouseButtons = event.buttons || this.mouseButtons | (1 << event.button)
      // The stock PaintBox's VCL Click/DblClick notifications belong to the
      // primary (left) button. Other buttons still take the normal capture,
      // down and up path; they must not also activate a game choice.
      if (event.button === 0) this.primaryClickCount = inside ? (event.detail === 2 ? 2 : 1) : 0
    }
    const shift = shiftState(event), clicks = !inside ? 0
      : type === 'up' ? this.primaryClickCount
      : type === 'down' && this.primaryClickCount === 2 && this.lastMouseDownPoint && this.view ? 2 : 0
    this.modifiers(shift)
    this.push({
      type,
      ...p,
      button,
      // VCL includes ssDouble on the second primary MouseDown only.
      shift: shift | (type === 'down' && clicks === 2 ? 64 : 0),
      clicks,
      ...this.screenEvent(event),
    })
    if (type === 'up') {
      this.mouseButtons = event.buttons
      if (event.button === 0) this.primaryClickCount = 0
    }
  }
  private leave(event: MouseEvent): void {
    if (this.suspended || this.disposed || this.hostMoving) return
    // Inserting this Window's page-owned popup over a stationary pointer emits
    // mouseleave. Keep the latest script cursor through that presentation-only
    // change; actual pointer events over the popup are observed separately by
    // the coordinator, including while the original TJS callback is blocked.
    if (this.menuActive && this.shared?.menuCover?.(event.relatedTarget)) return
    this.mouseInside = false
    const point = this.point(event.clientX, event.clientY), screen = this.screenEvent(event)
    this.physicalCursor = undefined
    // Like movement, a real departure is observed before its callback waits on
    // an earlier input (for example a synchronous TJS popup). A later script
    // cursor write can then identify this queued leave as an older observation.
    const pointerSequence = this.observePointer(point.x, point.y, screen.physicalScreen)
    if (pointerSequence !== undefined) this.push({ type: 'leave', pointerSequence, ...screen })
  }
  private enter(event: MouseEvent): void {
    if (this.suspended || this.disposed || this.hostMoving) return
    // mouseenter does not bubble from child controls. A same-Window popup
    // temporarily covering the canvas did not leave this client area either.
    // Returning from somewhere else is a new entry: the pointer may have
    // left the popup while the covered canvas could not observe that leave.
    if (this.mouseInside && this.shared?.menuCover?.(event.relatedTarget)) return
    this.mouseInside = true
    this.push({ type: 'enter' })
  }
  private observePointer(x: number, y: number, screen?: PhysicalPointerScreen): number | undefined {
    this.retireVirtualCursor()
    if (!Number.isSafeInteger(this.cursorState.physicalSequence + 1)) {
      this.error(new Error('Physical pointer sequence exhausted'))
      return undefined
    }
    const sequence = ++this.cursorState.physicalSequence
    this.cursorAppearance()
    if (this.shared) this.shared.pointer(x, y, sequence, screen)
    else {
      const epoch = this.epoch
      // Physical observation must bypass a packet waiting on TJS/event delivery.
      void this.sendPointer(x, y, sequence, screen).catch((error) => {
        if (!this.disposed && epoch === this.epoch) this.error(error)
      })
    }
    return sequence
  }
  private touch(event: PointerEvent): void {
    if (this.suspended || this.disposed || this.hostMoving) return
    if (event.type === 'lostpointercapture') {
      // Normal up/cancel already retired this ID. A transfer to another
      // element can instead take the rest of a contact away from the canvas.
      // Mouse releases still arrive on window. End only this touch, at its
      // last canvas sample, without authorizing a click or clearing other IDs.
      if (this.canvas.hasPointerCapture(event.pointerId) || !this.captured.delete(event.pointerId)) return
      this.finishTouch(event.pointerId, shiftState(event) & 7, false)
      return
    }
    if (event.type === 'pointerdown') this.captured.add(event.pointerId)
    else if (event.type === 'pointerup' || event.type === 'pointercancel')
      this.captured.delete(event.pointerId)
    if (event.pointerType !== 'touch') {
      if (event.type === 'pointerdown') this.canvas.setPointerCapture(event.pointerId)
      if (event.type === 'pointercancel') {
        this.mouseButtons = 0
        this.primaryClickCount = 0
        this.lastMouseDownPoint = undefined
        this.shared?.mouse('up', 0)
        this.modifiers(shiftState(event))
        this.push({ type: 'cancel' })
      }
      return
    }
    const previous = this.touches.get(event.pointerId)
    if (event.type !== 'pointerdown' && !previous) return
    this.physicalCursor = undefined
    this.retireVirtualCursor()
    event.preventDefault()
    const bounds = this.canvas.getBoundingClientRect(),
      p = this.point(event.clientX, event.clientY, bounds), modifiers = shiftState(event) & 7,
      inside = event.type !== 'pointermove' && this.insidePaintBox(p, bounds)
    const packet = {
      ...p,
      width: bounds.width ? (event.width * (this.view?.geometry?.viewport.width ?? this.view?.width ?? 800)) / bounds.width : 0,
      height: bounds.height ? (event.height * (this.view?.geometry?.viewport.height ?? this.view?.height ?? 600)) / bounds.height : 0,
      id: event.pointerId,
      touchOrigin: this.view && paintBoxOrigin(this.view),
    }
    if (event.type === 'pointerdown') {
      if (event.isPrimary) this.focus()
      this.canvas.setPointerCapture(event.pointerId)
      this.touches.set(event.pointerId, { sample: packet, pressedInside: inside })
      this.push({ type: 'touchDown', ...packet })
      if (this.touches.size === 1 && event.isPrimary) {
        this.mouseTouch = event.pointerId
        // Physical observations can reach the Worker ahead of queued input.
        // Keep the contact's hover and press in one non-discardable operation;
        // the controller knows whether a real move already reached this point.
        this.push({ type: 'down', ...p, button: 0, shift: modifiers | 8, clicks: 0, touchPrimary: true },
          { origin: packet.touchOrigin })
      } else if (this.shared) this.shared.cancelTouchClick(modifiers)
      else this.cancelTouchClick(modifiers)
    } else if (previous) {
      previous.sample = packet
      if (event.type === 'pointermove') {
        // Menu traversal belongs to the popup. Preserve the actual finish
        // point without dragging the underlying game control as well.
        if (previous.menuDrag) return
        this.push({ type: 'touchMove', ...packet })
        if (this.mouseTouch === event.pointerId)
          this.push({ type: 'move', ...p, button: 0, shift: modifiers | 8, clicks: 0 },
            { pairedTouch: event.pointerId, origin: packet.touchOrigin })
      } else this.finishTouch(event.pointerId, modifiers, event.type === 'pointerup' && inside)
    }
  }
  private finishTouch(id: number, modifiers: number, releasedInside: boolean): void {
    const contact = this.touches.get(id)
    if (!contact) return
    this.touches.delete(id)
    const mouse = this.mouseTouch === id
    if (mouse) this.mouseTouch = undefined
    this.push({ type: 'touchUp', ...contact.sample })
    if (mouse) {
      const { x, y } = contact.sample
      this.push({ type: 'up', x, y, button: 0, shift: modifiers,
        clicks: releasedInside && contact.pressedInside && !contact.menuDrag ? 1 : 0 },
        { origin: contact.sample.touchOrigin })
    }
  }
  cancelTouchClick(modifiers: number): void {
    if (this.mouseTouch === undefined) return
    const first = this.touches.get(this.mouseTouch)!.sample
    this.mouseTouch = undefined
    this.push({ type: 'up', x: first.x, y: first.y, button: 0, shift: modifiers, clicks: 0 },
      { origin: first.touchOrigin })
  }
  private editKeyStroke(key: number): void {
    if (this.pressed.has(key)) return
    this.push({ type: 'keyDown', key, shift: 0 })
    if (key === 8 || key === 13) this.push({ type: 'text', text: key === 8 ? '\b' : '\r' })
    this.push({ type: 'keyUp', key, shift: 0 })
  }
  private key(event: KeyboardEvent, down: boolean): void {
    if (!this.keyboard(event)) return
    if (this.composing || isCompositionKey(event)) {
      // A physical edit key may have gone down before conversion started.
      // Release it locally even though this keyup belongs to the editor.
      if (!down) {
        const key = physicalKey(event, virtualKey(event))
        if (this.pressed.delete(key)) { this.shared?.key(key, false); this.keys() }
      }
      return
    }
    if (down) this.retiredComposition = ''
    const key = virtualKey(event),
      shift = shiftState(
        {
          ...event,
          shiftKey: event.shiftKey,
          ctrlKey: event.ctrlKey,
          altKey: event.altKey,
          buttons: this.mouseButtons,
        },
        event.repeat,
      )
    const physical = physicalKey(event, key)
    if (down) this.pressed.add(physical)
    else this.pressed.delete(physical)
    this.shared?.key(physical, down)
    this.modifiers(shift, false)
    if (event.defaultPrevented) return
    // DOM has no WM_SYSKEY message class. This explicit Web mapping only
    // covers Alt-modified keys, Alt itself and F10; it does not claim to
    // classify every native Windows system-key message.
    this.push({
      type: down ? 'keyDown' : 'keyUp',
      key,
      shift,
      metaKey: !!event.metaKey,
      ...(event.altKey || key === 18 || key === 121 ? { systemKey: true } : {}),
      ...(down && this.shared?.popupHidePosted?.(event) ? { popupHidePosted: true } : {}),
    })
    if (down && !event.metaKey && this.input?.systemShortcuts?.some((item) => item.key === key && item.shift === (shift & 7))) {
      // The Session handles the already queued physical key. Prevent its
      // browser action and any subsequent text, including Enter's synthetic
      // text packet. An explicit game menu already returned above.
      event.preventDefault()
      return
    }
    const controls: Record<string, string> = { Enter: '\r', Escape: '\u001b', Backspace: '\b' }
    // Stock WindowForm's Tab accelerator posts keydown followed by a tab
    // character. Shift+Tab moves focus backwards with just the key event.
    const character = event.key === 'Tab' && !(shift & 7) && !event.metaKey ? '\t' : controls[event.key]
    if (down && character !== undefined) {
      event.preventDefault()
      this.push({ type: 'text', text: character })
    } else if (
      [
        'Tab',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'PageUp',
        'PageDown',
        'Home',
        'End',
        'Delete',
      ].includes(event.key)
    )
      event.preventDefault()
  }
  private keyboard(event?: KeyboardEvent): boolean {
    return (
      !this.suspended &&
      !this.disposed &&
      !this.hostMoving &&
      this.ownsFocus(document.activeElement) &&
      (this.shared?.keyboard(event) ?? true)
    )
  }
  private activate(): void {
    if (this.suspended || this.disposed || this.active) return
    if (this.shared) {
      this.active = this.shared.activate()
      return
    }
    this.active = true
    this.push({ type: 'activate' })
  }
  ownsFocus(target: EventTarget | null): boolean {
    return target === this.canvas || target === this.text
  }
  /** Coordinator-driven Window focus can move between DOM controls without
   * focusing this textarea. Keep its private activation guard in agreement. */
  setWindowActive(active: boolean): void {
    if (this.disposed) return
    this.active = active
    if (!active) this.clearTransient()
  }
  private claimMenuTouch(target: EventTarget | null): boolean {
    const id = this.mouseTouch, contact = id === undefined ? undefined : this.touches.get(id)
    if (!contact || id === undefined || this.mouseButtons || this.captured.size !== 1 || this.touches.size !== 1 ||
        !this.captured.has(id) || !this.shared?.menuCover?.(target, id) || !this.canvas.hasPointerCapture(id)) return false
    contact.menuDrag = true
    return true
  }
  private clearTransient(keepMenuTouch = false): void {
    this.wheel.clear()
    this.mouseButtons = 0
    this.primaryClickCount = 0
    this.lastMouseDownPoint = undefined
    if (!keepMenuTouch) {
      this.touches.clear()
      this.releasePointerCaptures()
      this.mouseTouch = undefined
    }
    this.pressed.clear()
    this.cancelComposition()
    this.keys()
  }
  private cancelComposition(): void {
    // Keep one retired commit solely to reject its trailing input event if a
    // route/focus change occurs between compositionend and that duplicate.
    // A new composition or ordinary keydown starts a fresh editing sequence.
    this.retiredComposition = this.composed || this.retiredComposition
    composingEditors.delete(this.text)
    this.composed = ''
    this.text.value = ''
    clearTimeout(this.composeTimer)
  }
  private deactivate(pageBlur = false, nextTarget: EventTarget | null = null): void {
    if (pageBlur) {
      this.physicalCursor = undefined
      this.retireVirtualCursor()
    }
    const captured = !!(this.mouseButtons || this.touches.size || this.captured.size)
    if (this.shared) {
      // Focusing the popup blurs the canvas editor before setMenuActive.
      // Only the contact actually transferred to this live popup keeps
      // capture. Keyboard and composition cleanup still happens normally.
      const keepMenuTouch = !pageBlur && this.claimMenuTouch(nextTarget)
      this.clearTransient(keepMenuTouch)
      this.shared.deactivate(pageBlur, nextTarget)
      // Moving into this Window's menu can release pointer ownership without
      // falsely reporting that the native Window itself deactivated.
      if (captured && !keepMenuTouch && this.shared.keyboard()) this.push({ type: 'cancel' })
      return
    }
    if (!this.active && !captured) return
    this.active = false
    this.clearTransient()
    this.push({ type: 'deactivate' })
  }
  private push(packet: InputPacket, options?: {
    composition?: boolean; pairedTouch?: number; origin?: TouchPacket['touchOrigin']
  }): void {
    if (this.disposed || this.suspended) return
    if (
      this.input?.keyboardRoute &&
      (packet.type === 'keyDown' || packet.type === 'keyUp' || packet.type === 'text')
    )
      packet = {
        ...packet,
        keyboardRouteRevision: this.input.keyboardRoute.revision,
        ...(!options?.composition && this.input.keyboardRoute.inputRevision !== undefined
          ? { keyboardInputRevision: this.input.keyboardRoute.inputRevision }
          : {}),
      }
    if (
      packet.type === 'down' ||
      packet.type === 'move' ||
      packet.type === 'up' ||
      packet.type === 'wheel'
    ) {
      const capturedPoint = options?.origin
          ? mousePointAtOrigin(options.origin, packet.x, packet.y)
          : this.view && paintBoxPoint(this.view, packet.x, packet.y),
        sequence = this.observePointer(packet.x, packet.y, packet.physicalScreen)
      if (sequence === undefined) return
      // WindowForm's Click later uses exactly the point posted for MouseDown,
      // not another projection sampled around focus/hook callbacks.
      const clickPoint = packet.type === 'down' && packet.clicks === 2 && capturedPoint
        ? this.lastMouseDownPoint && { ...this.lastMouseDownPoint }
        : packet.type === 'up' && packet.clicks === 1 ? this.lastMouseDownPoint : undefined
      if (packet.type === 'down') {
        // The stock Form receives DblClick before the second MouseDown, so
        // its LastMouseDownX/Y still hold the previous press. The controlled
        // SDK input confirms this even when the second press moves one pixel.
        // Carry it on this down packet and consume the pending double, so
        // the matching up delivers only MouseUp, never another DoubleClick.
        if (packet.clicks === 2 && clickPoint) this.primaryClickCount = 0
        this.lastMouseDownPoint = capturedPoint && { ...capturedPoint }
      }
      // VCL captures PaintBox-relative integers before the Window callback.
      // Preserve this origin snapshot while the packet waits behind earlier
      // input; raw coordinates still feed physical observation and takeover.
      packet = {
        ...packet,
        pointerSequence: sequence,
        ...(capturedPoint ? { paintBoxPoint: capturedPoint } : {}),
        ...(clickPoint ? { clickPaintBoxPoint: { ...clickPoint } } : {}),
      }
    }
    if (packet.type === 'leave' || packet.type === 'cancel') {
      this.physicalCursor = undefined
      this.retireVirtualCursor()
    }
    if (this.shared) {
      this.shared.enqueue(packet, options?.pairedTouch)
      return
    }
    const entry = { packet, pairedTouch: options?.pairedTouch }
    supersedeMotion(this.queue, entry)
    if (this.queue.length >= 256) {
      this.queue = [{ packet: { type: 'cancel' } }]
      this.error(new Error('Input queue budget exceeded'))
      return
    }
    this.queue.push(entry)
    if (!this.sending) void this.flush()
  }
  private async flush(): Promise<void> {
    this.sending = true
    const epoch = this.epoch
    try {
      while (!this.disposed && this.queue.length) await this.sendPacket(this.queue.shift()!.packet)
    } catch (error) {
      if (epoch === this.epoch) {
        this.queue = []
        if (!this.disposed) this.error(error)
      }
    } finally {
      this.sending = false
      if (!this.disposed && !this.suspended && this.queue.length) void this.flush()
    }
  }
  close(): void {
    if (this.disposed) return
    this.setSuspended(true)
    this.disposed = true
    try {
      this.resizeObserver?.disconnect()
    } catch {}
    this.resizeObserver = undefined
    this.abort.abort()
    this.queue = []
    clearTimeout(this.composeTimer)
    clearTimeout(this.editTimer)
    this.pendingEdit = undefined
    this.text.remove()
    this.removeVirtualMarker()
    this.customCursor?.close()
    this.customCursor = undefined
    this.pressed.clear()
    this.touches.clear()
  }
}
