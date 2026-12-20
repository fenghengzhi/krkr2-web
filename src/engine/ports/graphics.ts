import type { ImageDecodeSelection } from '../../formats/image/selection.ts'

export interface Pixels {
  width: number
  height: number
  data: Uint8Array
}
export interface DecodedImage extends Pixels {
  metadata?: Map<string, string>
  /** Original palette indices, independent of palette colors/transparency. */
  indices?: Uint8Array
  /** An unpaletted grayscale source that can serve as an 8-bit province map. */
  grayscale?: boolean
}
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}
/** Finish the layer tree in primary pixels, then sample the complete image
 * into this destination in Window pixels. Clipping happens after scaling. */
export interface FrameProjection extends Rect {
  sourceWidth: number
  sourceHeight: number
  smooth: boolean
}
export interface FrameLayer extends Rect {
  id: number
  pixels: Pixels
  revision: number
  /** Only valid on top of the indicated full image. Offsets are in the
   * bitmap's pixel coordinates, before layer clipping, scrolling or zoom. */
  update?: { from: number; area: Rect }
  opacity: number
  clip: Rect
  source: Rect
  type: number
}
export interface RendererReadiness {
  promise: Promise<void>
  /** Withdraw this waiter. Pending waits reject; settled waits are unchanged. */
  cancel(): void
}
export interface Renderer {
  /** Registers a Window surface before its first frame, when surfaces are dynamic. */
  openWindow?(windowId: number): void
  /** Retires a Window surface and its resources. */
  closeWindow?(windowId: number): void
  /** Recreate only this Window's output resources, preserving other surfaces. */
  recreateWindow?(windowId: number): void
  /** Wait only for this Window's surface. Recoverable faults remain retryable. */
  waitWindowReady?(windowId: number): RendererReadiness
  /** The current browser surface identity, absent after retirement. Renderers
   * without host surface identities use the explicit headless epoch zero. */
  windowSurfaceEpoch?(windowId: number): number | undefined
  /** false means the frame was not presented and must remain dirty. */
  present(layers: FrameLayer[], width: number, height: number, windowId?: number, projection?: FrameProjection): void | boolean
  /** Delivers the current status immediately, then any changes. */
  subscribe?(listener: (status: RendererStatus) => void): () => void
  retry?(): void
  dispose(): void
}
export interface RendererStatus {
  state: 'ready' | 'lost' | 'restoring' | 'failed'
  generation: number
  message?: string
  /**
   * Initial surface attachment, before its first successful presentation and
   * without a graphics failure. Only meaningful with state='restoring'. This
   * keeps the Window dirty without setting the session pause state or pausing
   * shared media. A constructor may still await its own surface readiness.
   * Recovery after a loss/failure must never use this exemption.
   */
  pending?: boolean
}
/** Shared by the optional OS lookups for one ordered fallback list. */
export interface SystemFontSearch {
  deadline?: number
}
export interface GraphicsDecoder {
  /** A selected script handler must never fall through to another image format. */
  decode(bytes: Uint8Array, selection?: ImageDecodeSelection): Promise<DecodedImage>
  text(
    text: string,
    size: number,
    color: number,
    font?: FontSpec,
    options?: TextOptions,
  ): TextPixels
  /** Some system-font backends use a different advance for the drawn glyph
   * than the width reported to the script, particularly for synthetic bold. */
  measure?(text: string, font: FontSpec): { width: number; height: number; ascent?: number; drawAdvance?: number }
  /** Read only an existing single-unit width for the resolved system face.
   * No font loading, rasterization, VM entry or state change on this path. */
  cachedAdvance?(character: string, font: FontSpec): number | undefined
  /** Ascent of a previously measured empty run in this system face. */
  cachedAscent?(font: FontSpec): number | undefined
  loadFont?(bytes: Uint8Array): Promise<LoadedFont>
  /** Backends with indexed collection support can use the original bytes. */
  loadFontFace?(bytes: Uint8Array, faceIndex: number): Promise<LoadedFont>
  /** Confirm an actual system family, not a fallback used to render a missing
   * name. Omitted by embeddings that cannot determine system availability. */
  hasFont?(face: string, search?: SystemFontSearch): boolean | Promise<boolean>
  measureGlyph?(character: string, font: FontSpec): GlyphMetrics
  glyph?(character: string, font: FontSpec, antialiased: boolean): RasterGlyph | undefined
  /** Stable per-character rasterization. Change this value when font handles
   * or fallback bindings change. Dynamic providers can omit it to opt out. */
  readonly glyphCacheRevision?: number
  /** Changes to the externally supplied font set can also invalidate a
   * bitmap's previous text measurement. Scratch-buffer eviction cannot. */
  readonly systemFontRevision?: number
  /** Release reusable raster scratch buffers, never loaded/live font handles. */
  compact?(): void
  dispose?(): void
}
export interface RasterGlyph {
  width: number
  height: number
  left: number
  top: number
  coverage: Uint8Array
  advance: number
  /** Pen advance at the original height when a supersampled glyph came
   * from a substitute whose metrics differ from the requested face. */
  nominalAdvance?: number
  /** Includes host raster padding outside the actual glyph box. */
  padded?: boolean
}
export interface GlyphMetrics {
  left: number
  top: number
  right: number
  bottom: number
  advance: number
  rasterSamples?: number
}
export interface LoadedFont {
  face: string
  dispose(): void
}
export interface FontSpec {
  height: number
  /** Original signed Font.height for pre-rendered mapping identity; raster height stays positive. */
  mappingHeight?: number
  face: string
  bold: boolean
  italic: boolean
  underline: boolean
  strikeout: boolean
  angle: number
  faceIsFileName?: boolean
  /** Internal logical-face orientation, retained when a family becomes a backend handle. */
  verticalFace?: boolean
  /** Internal supersampling of a single monochrome glyph. */
  rasterScale?: 4 | 8
}
export interface TextOptions {
  antialiased: boolean
  shadowLevel: number
  shadowColor: number
  shadowWidth: number
  shadowX: number
  shadowY: number
}
export interface TextPixels extends Pixels {
  left?: number
  top?: number
  /** Includes host raster padding outside the actual glyph box. */
  padded?: boolean
}
