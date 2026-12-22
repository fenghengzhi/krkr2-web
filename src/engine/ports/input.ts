/** One DOM MouseEvent's screen position, independent of any Window projection.
 * Sequence is page/session-wide and shared by its observation RPC and packet. */
export interface PhysicalPointerScreen {
  x: number
  y: number
  sequence: number
  /** Only a mousemove delivered to this Window's client/capture can restore
   * temp-hidden state. Buttons, wheels and page-only observations omit it. */
  restoreWindowId?: number
}
export interface MouseKeyObservation {
  /** Keyboard receiver, which can differ from the focused source Window. */
  windowId: number
  x: number
  y: number
  /** Window client pixels per CSS pixel at observation time. */
  scaleX: number
  scaleY: number
  /** Zero means that the page has not observed a real pointer yet. */
  pointerSequence: number
  physicalScreen?: PhysicalPointerScreen
}
export type InputPacket = {
  windowId?: number
  /** Exact editing ownership, including the focused Layer; used by IME commits. */
  keyboardRouteRevision?: number
  /** Ordinary input follows Layer focus within the same live Window route. */
  keyboardInputRevision?: number
  /** One physical mouse observation, shared with pointerState. Positive and
   * increasing within a Window across surface replacement; absent for legacy
   * embedding input and script-posted events. */
  pointerSequence?: number
  physicalScreen?: PhysicalPointerScreen
  /** Legacy callback coordinates captured relative to the PaintBox, except
   * message-mode wheel callbacks which use the message's screen point.
   * Raw x/y remain Window client observation values.
   * Window callbacks must not reinterpret this point after a queued zoom or
   * layer-origin change. Touch events never use this field. */
  paintBoxPoint?: { x: number; y: number }
  /** The stock Form reads the prior MouseDown point for DoubleClick, before
   * the second MouseDown updates it. A primary down/clicks=2 carries this
   * snapshot and dispatches DoubleClick first; its subsequent up has clicks=0.
   * Up/clicks=1 or 2 remains supported for Click and legacy embedding packets,
   * with MouseUp retaining the actual release coordinates. */
  clickPaintBoxPoint?: { x: number; y: number }
  /** The first primary touch synthesizes a left mouse-down. Its approach
   * belongs to that same operation, so newer physical observations cannot
   * discard hover before the press. Absent on ordinary mouse/legacy input. */
  touchPrimary?: true
  /** Browser geometry/physical sampling only. Conversion happens after native
   * keyboard routing and trap-key admission in the engine. */
  mouseKeyObservation?: MouseKeyObservation
  /** TickBeat observes held keys before polling the next Gamepad sample.
   * This snapshot only drives emulation; it never replaces physical state. */
  mouseKeyKeys?: number[]
} & (
  | {
      type: 'move' | 'down' | 'up' | 'click'
      x: number
      y: number
      shift: number
      button: number
      clicks: number
    }
  | { type: 'enter' | 'leave' | 'cancel' | 'activate' | 'deactivate' | 'mouseKeyTick' | 'popupHide' }
  | { type: 'wheel'; x: number; y: number; shift: number; delta: number }
  | { type: 'keyDown' | 'keyUp'; key: number; shift: number; systemKey?: boolean;
      /** DOM Meta is not a TShiftState bit. Preserve it solely for host
       * accelerator/default handling; script key arguments stay unchanged. */
      metaKey?: boolean;
      /** The DOM coordinator already queued this system message's popup prelude. */
      popupHidePosted?: boolean }
  | { type: 'text'; text: string }
  | {
      type: 'touchDown' | 'touchMove' | 'touchUp'
      x: number
      y: number
      width: number
      height: number
      id: number
      /** Origin when this contact was sampled, including scroll and crop.
       * Window touch callbacks still receive real client coordinates. */
      touchOrigin?: { x: number; y: number }
    }
)
export type TouchPacket = Extract<InputPacket, { type: 'touchDown' | 'touchMove' | 'touchUp' }>
/** A copied CSS font description, never a Layer/Font script ownership edge. */
export interface InputAttentionFont {
  face: string
  height: number
  bold: boolean
  italic: boolean
  underline: boolean
  strikeout: boolean
}
export interface InputAttention {
  /** Window client coordinates after its drawing transform, before CSS scaling. */
  x: number
  y: number
  focusLayerId: number
  pointLayerId: number
  font: InputAttentionFont | null
}
export interface VirtualCursor {
  /** Window client coordinates after the drawing transform, before CSS scaling. */
  x: number
  y: number
  /** Session-monotonic write identity; never reused after retirement. */
  revision: number
  /** Latest physical sample observed by this Window when the script moved it. */
  basePhysicalSequence: number
}
export interface InputView {
  /** WindowForm samples both when the first Window is created. */
  wheelMode?: 'dinput' | 'message' | 'none'
  controlIme?: boolean
  /** Frozen WindowForm shortcuts. Optional for older embeddings; only these
   * keys suppress browser defaults/text while their keyDown reaches the host. */
  systemShortcuts?: readonly { key: number; shift: number }[]
  /** Session settings interpreted by TJS; joypad enablement is fixed at the
   * first Window, while repeat timing follows later argument changes. */
  gamepad?: { enabled: boolean; delay: number; interval: number }
  cursor: number
  hint: string
  focused: number
  attention: InputAttention | null
  attentionX: number
  attentionY: number
  imeMode: number
  /** A Web cursor overlay, never an assertion that the OS pointer moved. */
  virtualCursor?: VirtualCursor | null
  keyboardRoute?: {
    windowId: number
    revision: number
    inputRevision?: number
    focused: number
    imeMode: number
  }
}
export const shiftButtons = 8 | 16 | 32 | 256 | 512
