import type {
  GraphicsDecoder,
  SystemFontSearch,
  Pixels,
  FontSpec,
  TextOptions,
  TextPixels,
} from '../../../engine/ports/graphics.ts'
import { decodeBmp } from '../../../formats/image/bmp.ts'
import { standaloneFontBytes } from '../../../formats/font/collection.ts'
import type { ImageDecodeSelection } from '../../../formats/image/selection.ts'
import type { FontKernel, NativeFileFont } from '../freetype/face.ts'
import { fontGeometry, rasterHeightLimit } from '../../../engine/graphics/font.ts'
import { cssFontStack, isGenericFontFamily } from './families.ts'
import { fontFamilyNames } from '../../../engine/graphics/font-family.ts'
import { browserVerticalGlyph, isVerticalFace } from '../../../engine/graphics/vertical.ts'

// Canvas rotates in the opposite direction to Font.angle.
const quarterTurns = [[1, 0], [0, -1], [-1, 0], [0, 1]] as const
type CanvasMetrics = { width: number; height: number; ascent: number; drawAdvance: number }
type CanvasCell = { upright: boolean; advance: number; ruleBaseline: number; writingAngle: number }
const descriptors = ['status', 'family', 'weight', 'style', 'stretch', 'unicodeRange', 'featureSettings',
  'variationSettings', 'ascentOverride', 'descentOverride', 'lineGapOverride', 'sizeAdjust'] as const
type CanvasFace = FontFace & Partial<Record<typeof descriptors[number], string>>
type FaceSnapshot = { face: WeakRef<CanvasFace>; values: (string | undefined)[] }
const browserFonts = () => (globalThis as unknown as { fonts?: FontFaceSet }).fonts
// The font set and Canvas font selection caches belong to the Worker. A
// second renderer, including one created after disposal, shares that scope.
let fileSequence = 0, setSequence = 0

interface CanvasFonts {
  faces: FaceSnapshot[]
  loaded: Set<string>
  retired: Set<string>
  suffix: string
}
const fontSets = new WeakMap<FontFaceSet, CanvasFonts>()

/** Worker Canvas can still resolve a removed FontFace by name in a fresh
 * context. Keep the observation shared across renderers, without holding a
 * removed font or its bytes alive. A live same-name face always wins. */
function observeFonts(fonts: FontFaceSet): CanvasFonts | undefined {
  const previous = fontSets.get(fonts)
  if (!fonts.size && !previous?.faces.length) return previous
  let changed = fonts.size !== previous?.faces.length, index = 0
  if (!changed) fonts.forEach((face: CanvasFace) => {
    const saved = previous!.faces[index++]
    if (saved?.face.deref() !== face || descriptors.some((key, i) => saved.values[i] !== face[key])) changed = true
  })
  if (!changed) return previous
  const faces: FaceSnapshot[] = [], loaded = new Set<string>(), retired = new Set(previous?.retired)
  fonts.forEach((face: CanvasFace) => {
    faces.push({ face: new WeakRef(face), values: descriptors.map(key => face[key]) })
    if (face.status === 'loaded') {
      const family = face.family.replace(/^(['"])(.*)\1$/, '$2').toLowerCase()
      loaded.add(family)
      retired.delete(family)
    }
  })
  for (const family of previous?.loaded ?? []) {
    if (loaded.has(family) || family.length > 512) continue
    retired.add(family)
    if (retired.size > 256) retired.delete(retired.values().next().value!)
  }
  let name: string
  do { name = 'krkr-canvas-set-' + ++setSequence } while (loaded.has(name) || retired.has(name))
  const current = { faces, loaded, retired, suffix: ',' + JSON.stringify(name) }
  fontSets.set(fonts, current)
  return current
}

interface LocalQuery {
  result: Promise<boolean>
  expired: boolean
}

// Keep a stalled platform promise independent of the session and its
// caches. local() checks an actual family without installing it in fonts.
function localFamily(plain: string): Promise<string | undefined> {
  const aliases = fontFamilyNames(plain)
  return new Promise(resolve => {
    let remaining = aliases.length
    const missing = () => { if (!--remaining) resolve(undefined) }
    for (const family of aliases) {
      try {
        const face = new FontFace('krkr-system-presence', `local(${JSON.stringify(family)})`)
        void face.load().then(() => resolve(family), missing)
      } catch { missing() }
    }
  })
}

export class BrowserGraphics implements GraphicsDecoder {
  private rasterRevision = 0
  private faceRevision = 0
  get systemFontRevision(): number {
    this.syncCanvasFonts()
    return this.faceRevision
  }
  get glyphCacheRevision(): number {
    this.syncCanvasFonts()
    return this.rasterRevision
  }
  private canvasFonts?: CanvasFonts
  private readonly confirmedLocals = new Set<string>()
  private staleContexts = false
  private measurement = new OffscreenCanvas(1, 1).getContext('2d')!
  private readonly cellMetrics = new Map<string, CanvasMetrics>()
  private raster = new OffscreenCanvas(1, 1)
  private readonly nativeFaces = new Map<string, NativeFileFont>()
  private readonly browserFaces = new Map<FontFace, () => void>()
  private hasExternalFaces = false
  private readonly systemFaces = new Map<string, LocalQuery>()
  private readonly systemLookups = new Set<() => void>()
  private retrySystem = false
  private nativePromise?: Promise<FontKernel>
  private disposed = false
  constructor(private readonly nativeLoader?: () => Promise<FontKernel>,
    private readonly onSystemFontTimeout?: () => void) {}
  private invalidateRaster(): void {
    this.rasterRevision++
    this.cellMetrics.clear()
  }
  private syncCanvasFonts(fonts = browserFonts()): void {
    if (!fonts || this.disposed) return
    const current = observeFonts(fonts)
    if (current === this.canvasFonts) return
    this.canvasFonts = current
    this.hasExternalFaces = current?.faces.some(({ face }) => {
      const live = face.deref()
      return live && !this.browserFaces.has(live)
    }) ?? false
    this.faceRevision++
    this.invalidateRaster()
    this.staleContexts = true
  }
  private refreshContexts(): void {
    if (!this.staleContexts) return
    this.staleContexts = false
    this.measurement = new OffscreenCanvas(1, 1).getContext('2d')!
    this.raster.width = this.raster.height = 1
    this.raster = new OffscreenCanvas(1, 1)
  }
  hasFont(name: string, search: SystemFontSearch = {}): Promise<boolean> {
    if (this.disposed) return Promise.reject(new Error('Font backend is disposed'))
    const plain = name.replace(/^@/, '')
    if (isGenericFontFamily(plain) || this.nativeFaces.has(name)) return Promise.resolve(true)
    this.syncCanvasFonts()
    if (fontFamilyNames(plain).some(family => this.canvasFonts?.loaded.has(family.toLowerCase()))) return Promise.resolve(true)
    const known = this.systemFaces.get(plain)
    if (known) {
      this.systemFaces.delete(plain)
      this.systemFaces.set(plain, known)
      if (known.expired) search.deadline = 0
      return known.result
    }
    if (typeof FontFace === 'undefined') return Promise.resolve(false)
    // Share one second across aliases and candidates. Known faces, generic
    // fallbacks and packaged fonts remain available past this deadline.
    const now = performance.now(), remaining = (search.deadline ??= now + 1000) - now
    if (remaining <= 0) {
      this.retrySystem = true
      return Promise.resolve(false)
    }
    const query = this.probeSystemFamily(plain, remaining, search)
    this.systemFaces.set(plain, query)
    if (this.systemFaces.size > 128) this.systemFaces.delete(this.systemFaces.keys().next().value!)
    return query.result
  }
  private probeSystemFamily(plain: string, remaining: number, search: SystemFontSearch): LocalQuery {
    let timer: ReturnType<typeof setTimeout>, cancel: () => void
    const result = new Promise<string | undefined>((resolve, reject) => {
      cancel = () => reject(new Error('Font backend is disposed'))
      this.systemLookups.add(cancel)
      timer = setTimeout(() => {
        search.deadline = 0
        query.expired = true
        this.retrySystem = true
        resolve(undefined)
        this.onSystemFontTimeout?.()
      }, remaining)
      void localFamily(plain).then(resolve, reject)
    }).then(family => {
      if (family === undefined || this.disposed) return false
      const key = family.toLowerCase()
      if (!this.confirmedLocals.has(key) && key.length <= 512) {
        this.confirmedLocals.add(key)
        const evicted = this.confirmedLocals.size > 256 ? this.confirmedLocals.values().next().value : undefined
        if (evicted !== undefined) this.confirmedLocals.delete(evicted)
        const retired = this.canvasFonts?.retired
        if (retired && (retired.has(key) || (evicted !== undefined && retired.has(evicted)))) {
          this.faceRevision++
          this.invalidateRaster()
          this.staleContexts = true
        }
      }
      return true
    }).finally(() => {
      clearTimeout(timer)
      this.systemLookups.delete(cancel)
    })
    const query: LocalQuery = { result, expired: false }
    return query
  }
  compact(): void {
    if (this.disposed) return
    // An explicit compact can retry a timed-out OS query and must also
    // retire widths acquired using the temporary fallback.
    if (this.retrySystem) {
      for (const [name, query] of this.systemFaces) if (query.expired) this.systemFaces.delete(name)
      this.retrySystem = false
      this.faceRevision++
    }
    this.invalidateRaster()
    // Glyph results own their bytes. The reusable canvas can shrink while an
    // asynchronous text operation retains a completed glyph image.
    this.raster.width = this.raster.height = 1
  }
  loadFont(bytes: Uint8Array) {
    return this.loadFontFace(bytes, 0)
  }
  async loadFontFace(bytes: Uint8Array, faceIndex: number) {
    if (this.disposed) throw new Error('Font backend is disposed')
    this.systemFaces.clear()
    if (this.nativeLoader) {
      const pending = (this.nativePromise ??= this.nativeLoader())
      let kernel: FontKernel
      try {
        kernel = await pending
      } catch (error) {
        if (this.nativePromise === pending) this.nativePromise = undefined
        throw error
      }
      if (this.disposed) throw new Error('Font backend is disposed')
      const face = kernel.open(bytes, faceIndex),
        family = `krkr-file-font-${++fileSequence}`
      this.nativeFaces.set(family, face)
      this.invalidateRaster()
      return {
        face: family,
        dispose: () => {
          face.dispose()
          if (this.nativeFaces.delete(family)) this.invalidateRaster()
        },
      }
    }
    const fonts = browserFonts()
    if (!fonts || typeof FontFace === 'undefined')
      throw new Error('This browser cannot load fonts in the game Worker')
    const family = `krkr-file-font-${++fileSequence}`,
      face = new FontFace(family, standaloneFontBytes(bytes, faceIndex))
    await face.load()
    if (this.disposed) throw new Error('Font backend is disposed')
    fonts.add(face)
    const dispose = () => {
      if (this.browserFaces.delete(face)) {
        fonts.delete(face)
        this.syncCanvasFonts(fonts)
      }
    }
    this.browserFaces.set(face, dispose)
    this.syncCanvasFonts(fonts)
    return {
      face: family,
      dispose,
    }
  }
  async decode(bytes: Uint8Array, selection?: ImageDecodeSelection): Promise<Pixels> {
    // createImageBitmap sniffs bytes even when a Blob has a MIME type. Keep the
    // selected handler boundary explicit before invoking that host decoder.
    if (selection && !(
      (selection.format === 'bmp' && bytes[0] === 0x42 && bytes[1] === 0x4d) ||
      (selection.format === 'jpeg' && bytes[0] === 0xff && bytes[1] === 0xd8) ||
      (selection.format === 'png' && [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value))
    )) throw new Error('Selected graphics backend format does not match image bytes')
    // A selected BMP already passed the portable decoder. Its host fallback
    // may be OS/2 or another valid BMP variant that that decoder cannot read.
    const bmp = !selection ? decodeBmp(bytes) : undefined
    if (bmp) return bmp
    const type = selection ? { bmp: 'image/bmp', jpeg: 'image/jpeg', png: 'image/png', tlg: '', eri: '' }[selection.format] : ''
    const image = await createImageBitmap(new Blob([Uint8Array.from(bytes).buffer], { type }))
    try {
      if (image.width > 4096 || image.height > 4096)
        throw new Error('Image exceeds 4096px dimension limit')
      const canvas = new OffscreenCanvas(image.width, image.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image, 0, 0)
      return {
        width: image.width,
        height: image.height,
        data: new Uint8Array(ctx.getImageData(0, 0, image.width, image.height).data.buffer),
      }
    } finally {
      image.close()
    }
  }
  private font(spec: FontSpec): string {
    const fonts = this.canvasFonts
    let registered = false
    const stack = cssFontStack(spec.face, fonts && (family => {
      const key = family.toLowerCase()
      if (fonts.loaded.has(key)) registered = true
      if (fonts.retired.has(key)) {
        // A FontFace can temporarily shadow an installed platform family.
        // Only an independent local() match can restore that spelling.
        if (!this.confirmedLocals.has(key)) return false
        registered = true
      }
      return true
    }))
    const suffix = registered ? fonts!.suffix : ''
    return `${spec.italic ? 'italic ' : ''}${spec.bold ? 'bold ' : ''}${Math.abs(spec.height)}px ${stack}${suffix}`
  }
  private cellKey(text: string, font: FontSpec): string | undefined {
    const height = Math.abs(font.height), fonts = browserFonts()
    this.syncCanvasFonts(fonts)
    // Do not populate the synchronous width cache for externally managed faces.
    if (!this.disposed && text.length <= 1 && font.face.length <= 128 &&
        height >= 1 && height <= 2048 && !this.hasExternalFaces)
      return JSON.stringify([font.face, height, font.italic, font.bold, isVerticalFace(font), text])
  }
  private cachedMetrics(character: string, font: FontSpec): CanvasMetrics | undefined {
    if (this.nativeFaces.has(font.face)) return
    const key = this.cellKey(character, font)
    if (key !== undefined) return this.cellMetrics.get(key)
  }
  cachedAdvance(character: string, font: FontSpec): number | undefined {
    return this.cachedMetrics(character, font)?.width
  }
  cachedAscent(font: FontSpec): number | undefined {
    return this.cachedMetrics('', font)?.ascent
  }
  private ruleBaseline(font: FontSpec): number {
    // Use one face metric for the line. In particular a fallback glyph
    // with a taller ink box must not move a rule halfway through the line.
    return this.measure('', font).ascent || this.measure('A', font).ascent || Math.abs(font.height) * .8
  }
  private cellAdvance(character: string, font: FontSpec): number {
    // Layer draws use an integral pen measured at the requested size.
    // A supersampled rule must still end at the next nominal cell. Hinting
    // and the extra bold pixel both change if measured at raster size.
    const scale = font.rasterScale
    if (!scale) return this.measure(character, font).drawAdvance
    return scale * this.measure(character, { ...font, height: font.height / scale, rasterScale: undefined }).drawAdvance
  }
  measure(text: string, font: FontSpec): CanvasMetrics {
    if (text.length > 8192) throw new Error('Text exceeds measurement budget')
    const height = Math.abs(font.height), native = this.nativeFaces.get(font.face)
    if (native) {
      let width = 0
      for (let i = 0; i < text.length && text.charCodeAt(i); i++)
        width += native.advance(text[i]!, font)
      return { width, height, ascent: native.ascent(height), drawAdvance: width }
    }
    // KAG queries one cell at a time, and each draw requests the empty
    // string's ascent.
    const vertical = isVerticalFace(font), key = this.cellKey(text, font)
    if (key !== undefined) {
      const hit = this.cellMetrics.get(key)
      if (hit) return { ...hit }
    }
    this.refreshContexts()
    const context = this.measurement
    context.font = this.font(font)
    const first = context.measureText(text[0] ?? '')
    const ascent = first.fontBoundingBoxAscent ?? height * 0.8
    if (font.bold) context.font = this.font({ ...font, bold: false })
    let width = 0, drawAdvance = 0
    for (let i = 0; i < text.length && text.charCodeAt(i); i++) {
      const character = text[i]!, metrics = i === 0 && !font.bold ? first : context.measureText(character)
      const regularWidth = vertical && browserVerticalGlyph(character).upright ? height : Math.round(metrics.width)
      const box = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent
      const cellHeight = Number.isFinite(box) && box > 0 ? Math.round(box) : height
      // GDI measures one UTF-16 unit in the regular-weight face. GetTextWidth
      // adds an overhang based on cell height; the raster pen uses cell width.
      width += regularWidth + (font.bold ? Math.floor(cellHeight / 50) + 1 : 0)
      drawAdvance += regularWidth + (font.bold ? Math.floor(regularWidth / 50) + 1 : 0)
    }
    const result = { width, height, ascent, drawAdvance }
    if (key !== undefined) {
      if (this.cellMetrics.size >= 512) this.cellMetrics.delete(this.cellMetrics.keys().next().value!)
      this.cellMetrics.set(key, { ...result })
    }
    return result
  }
  measureGlyph(character: string, font: FontSpec) {
    const native = this.nativeFaces.get(font.face)
    if (native) return native.metrics(character, font)
    this.syncCanvasFonts()
    this.refreshContexts()
    const context = this.measurement
    context.font = this.font(font)
    const m = context.measureText(character),
      size = Math.abs(font.height),
      baseline = m.fontBoundingBoxAscent ?? size * 0.8
    // TextMetrics ink bounds differ between browsers even for the same loaded
    // font. Scan the unrotated glyph that this backend actually rasterizes.
    const raster = this.text(
      character,
      size,
      0xffffff,
      {
        ...font,
        angle: 0,
        underline: false,
        strikeout: false,
      },
      { antialiased: true, shadowLevel: 0, shadowWidth: 0, shadowX: 0, shadowY: 0, shadowColor: 0 },
    )
    let x0 = raster.width,
      y0 = raster.height,
      x1 = 0,
      y1 = 0
    for (let y = 0; y < raster.height; y++)
      for (let x = 0; x < raster.width; x++)
        if (raster.data[(y * raster.width + x) * 4 + 3]) {
          x0 = Math.min(x0, x)
          y0 = Math.min(y0, y)
          x1 = Math.max(x1, x + 1)
          y1 = Math.max(y1, y + 1)
        }
    // The separate glyph-bounds query offsets the styled ink using the
    // regular face's advance, without either bold overhang.
    const advance = this.measure(character, font.bold ? { ...font, bold: false } : font).width
    const empty = x0 === raster.width
    let left = empty ? 0 : x0 + (raster.left ?? 0),
      top = empty ? Math.trunc(baseline) : y0 + (raster.top ?? 0),
      right = empty ? 0 : x1 + (raster.left ?? 0),
      bottom = empty ? Math.trunc(baseline) : y1 + (raster.top ?? 0)
    const decorated = font.underline || font.strikeout,
      ruleBaseline = decorated ? this.ruleBaseline(font) : baseline,
      ruleWidth = decorated ? this.cellAdvance(character, font) : 0
    const line = (y: number) => {
      if (!ruleWidth) return
      left = Math.min(left, 0)
      right = Math.max(right, ruleWidth)
      top = Math.min(top, Math.floor(y))
      bottom = Math.max(bottom, Math.ceil(y + Math.max(1, size / 16)))
    }
    if (font.underline) line(ruleBaseline + Math.max(1, size / 16))
    if (font.strikeout) line(ruleBaseline - size * 0.3)
    return {
      left,
      top,
      right,
      bottom,
      advance,
      rasterSamples: raster.width * raster.height,
    }
  }
  glyph(character: string, font: FontSpec, antialiased: boolean) {
    const native = this.nativeFaces.get(font.face)
    if (!native) return undefined
    if (native.has(character, font)) return native.glyph(character, font, antialiased)
    // A missing file glyph measures as one em. For res4/res8 the pen
    // must still follow the actual substitute at the original size.
    const nominal = font.rasterScale ? { height: font.height / font.rasterScale, rasterScale: undefined } : undefined
    const code = character.charCodeAt(0),
      space =
        (code >= 9 && code <= 13) ||
        [32, 0x85, 0xa0, 0x1680, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000].includes(code) ||
        (code >= 0x2000 && code <= 0x200a)
    if (
      !space &&
      !(code >= 0xd800 && code <= 0xdfff) &&
      !(code >= 0xfdd0 && code <= 0xfdef) &&
      code < 0xfffe
    ) {
      const vertical = isVerticalFace(font),
        fallback = { ...font, face: 'sans-serif', faceIsFileName: false,
          verticalFace: vertical, angle: vertical ? font.angle : 0 },
        raster = this.text(character, Math.abs(font.height), 0xffffff, fallback, {
          antialiased,
          shadowLevel: 0,
          shadowWidth: 0,
          shadowX: 0,
          shadowY: 0,
          shadowColor: 0,
        }),
        coverage = new Uint8Array(raster.width * raster.height)
      for (let i = 0; i < coverage.length; i++) coverage[i] = raster.data[i * 4 + 3]!
      return {
        width: raster.width,
        height: raster.height,
        left: (raster.left ?? 0) +
          (vertical ? 0 : fontGeometry(font.angle, native.ascent(Math.abs(font.height))).ascentX),
        top: raster.top ?? 0,
        coverage,
        padded: raster.padded,
        advance: this.measure(character, fallback).drawAdvance,
        nominalAdvance: nominal ? this.measure(character, { ...fallback, ...nominal }).drawAdvance : undefined,
      }
    }
    // Whitespace, surrogate units and noncharacters stay on the file
    // font's own default glyph. Its advance can also be smaller than an em.
    const glyph = native.glyph(character, font, antialiased)
    if (nominal) glyph.nominalAdvance = native.metrics(character, { ...font, ...nominal }).advance
    return glyph
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.invalidateRaster()
    this.canvasFonts = undefined
    this.confirmedLocals.clear()
    for (const cancel of this.systemLookups) cancel()
    this.systemFaces.clear()
    for (const face of this.nativeFaces.values()) face.dispose()
    this.nativeFaces.clear()
    for (const dispose of this.browserFaces.values()) dispose()
    void this.nativePromise?.then((kernel) => kernel.dispose()).catch(() => {})
  }
  text(
    text: string,
    size: number,
    color: number,
    spec?: FontSpec,
    options?: TextOptions,
  ): TextPixels {
    this.syncCanvasFonts()
    this.refreshContexts()
    if (!spec || !text.length)
      return this.canvasText(text, size, color, spec, options)
    if (text.length > 8192 || !Number.isFinite(size) || size < 1 || size > rasterHeightLimit(text, spec, options?.antialiased))
      throw new Error('Text exceeds drawing budget')
    const decorated = spec.underline || spec.strikeout
    if (!isVerticalFace(spec)) {
      // FontService requests one UTF-16 cell at a time. A direct multi-unit
      // Canvas run still uses the browser's shaped width and baseline.
      const cell = decorated && text.length === 1
        ? { upright: false, advance: this.cellAdvance(text, spec), ruleBaseline: this.ruleBaseline(spec), writingAngle: spec.angle }
        : undefined
      return this.canvasText(text, size, color, spec, options, cell)
    }
    const pieces: { image: TextPixels; x: number; y: number }[] = [],
      geometry = fontGeometry(spec.angle, 0),
      horizontal = { ...spec, face: spec.face.replace(/^@/, ''), verticalFace: false },
      ruleBaseline = decorated ? this.ruleBaseline(spec) : 0
    let x = 0,
      y = 0,
      left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity,
      bytes = 0
    for (let i = 0; i < text.length && text.charCodeAt(i); i++) {
      const shape = browserVerticalGlyph(text[i]!),
        advance = this.cellAdvance(text[i]!, spec),
        image = this.canvasText(
          shape.character,
          size,
          color,
          { ...horizontal, angle: shape.upright ? (spec.angle + 900) % 3600 : spec.angle },
          options,
          { upright: shape.upright, advance, ruleBaseline, writingAngle: spec.angle },
        ),
        px = x + (image.left ?? 0),
        py = y + (image.top ?? 0)
      pieces.push({ image, x: px, y: py })
      left = Math.min(left, px)
      top = Math.min(top, py)
      right = Math.max(right, px + image.width)
      bottom = Math.max(bottom, py + image.height)
      bytes += image.data.length
      if (right - left > 4096 || bottom - top > 4096 || bytes > 64 * 1024 * 1024)
        throw new Error('Vertical text exceeds raster budget')
      const pen = geometry.advance(advance)
      x += pen.x
      y += pen.y
    }
    if (!pieces.length) return { width: 1, height: 1, data: new Uint8Array(4), left: 0, top: 0, padded: true }
    if (pieces.length === 1) return pieces[0]!.image
    const canvas = this.raster,
      stamp = new OffscreenCanvas(1, 1),
      context = canvas.getContext('2d')!,
      source = stamp.getContext('2d')!
    canvas.width = right - left
    canvas.height = bottom - top
    for (const piece of pieces) {
      stamp.width = piece.image.width
      stamp.height = piece.image.height
      source.putImageData(
        new ImageData(new Uint8ClampedArray(piece.image.data), stamp.width, stamp.height),
        0,
        0,
      )
      context.drawImage(stamp, piece.x - left, piece.y - top)
    }
    return {
      width: canvas.width,
      height: canvas.height,
      left,
      top,
      padded: true,
      data: new Uint8Array(context.getImageData(0, 0, canvas.width, canvas.height).data.buffer),
    }
  }
  private canvasText(
    text: string,
    size: number,
    color: number,
    spec?: FontSpec,
    options?: TextOptions,
    cell?: CanvasCell,
  ): TextPixels {
    if (text.length > 8192 || !Number.isFinite(size) || size < 1 || size > rasterHeightLimit(text, spec, options?.antialiased))
      throw new Error('Text exceeds drawing budget')
    const fontSpec = spec ?? {
      height: size,
      face: 'sans-serif',
      bold: false,
      italic: false,
      underline: false,
      strikeout: false,
      angle: 0,
    }
    const canvas = this.raster
    const ctx = canvas.getContext('2d')!
    const font = this.font(fontSpec)
    ctx.font = font
    const metrics = ctx.measureText(text),
      baseline = metrics.fontBoundingBoxAscent ?? size * 0.8
    const angle = (-fontSpec.angle * Math.PI) / 1800,
      turns = fontSpec.angle / 900,
      axes = Number.isInteger(turns) ? quarterTurns[((turns % 4) + 4) % 4] : undefined,
      c = axes?.[0] ?? Math.cos(angle),
      s = axes?.[1] ?? Math.sin(angle)
    const originX = cell?.upright ? -size : 0
    let minX = originX + Math.min(0, -metrics.actualBoundingBoxLeft),
      maxX = originX + Math.max(metrics.width, metrics.actualBoundingBoxRight),
      minY = Math.min(0, baseline - metrics.actualBoundingBoxAscent),
      maxY = Math.max(size, baseline + metrics.actualBoundingBoxDescent)
    // Rules follow the pen, including across rotated Latin cells, upright
    // ideographs and vertical punctuation. Express them in glyph coordinates
    // before sizing the canvas, undoing the upright glyph's extra quarter turn.
    const lineLength = cell?.advance ?? metrics.width,
      lineThickness = Math.max(1, size / 16),
      ruleBaseline = cell?.ruleBaseline ?? baseline
    const rule = (offset: number) => {
      const [x, y, w, h] = cell?.upright
        ? [-offset - lineThickness, 0, lineThickness, lineLength]
        : [0, offset, lineLength, lineThickness]
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x + w)
      maxY = Math.max(maxY, y + h)
      return { x, y, w, h }
    }
    const underline = lineLength > 0 && fontSpec.underline ? rule(ruleBaseline + lineThickness) : undefined,
      strikeout = lineLength > 0 && fontSpec.strikeout ? rule(ruleBaseline - size * 0.3) : undefined
    const blur = options?.shadowWidth ?? 0,
      shadowX = options?.shadowX ?? 0,
      shadowY = options?.shadowY ?? 0
    if (blur < 0 || blur > 64 || Math.abs(shadowX) > 4096 || Math.abs(shadowY) > 4096)
      throw new Error('Text shadow exceeds drawing budget')
    const padding = options?.shadowLevel ? Math.ceil(blur * 3 + 2) : 1
    const bounds = () => {
      // Project the two intervals of the glyph rectangle onto each axis.
      const left = Math.floor(Math.min(minX * c, maxX * c) - Math.max(minY * s, maxY * s) + Math.min(0, shadowX) - padding)
      const top = Math.floor(Math.min(minX * s, maxX * s) + Math.min(minY * c, maxY * c) + Math.min(0, shadowY) - padding)
      const right = Math.max(minX * c, maxX * c) - Math.min(minY * s, maxY * s) + Math.max(0, shadowX) + padding
      const bottom = Math.max(minX * s, maxX * s) + Math.max(minY * c, maxY * c) + Math.max(0, shadowY) + padding
      return { left, top, width: Math.max(1, Math.ceil(right - left)), height: Math.max(1, Math.ceil(bottom - top)) }
    }
    const output = bounds(), { left, top, width, height } = output
    if (width > 4096 || height > 4096) throw new Error('Text raster exceeds dimension budget')
    let surface = output
    if (!axes && (underline || strikeout) && !(underline && strikeout)) {
      // On WebKit even the canvas dimensions can affect the antialiased
      // overlap of a diagonal rule and a glyph. Toggling a second rule
      // should not move the first one within the backing store. Draw into
      // the union, then return just the requested style's original bounds.
      if (!underline) rule(ruleBaseline + lineThickness)
      if (!strikeout) rule(ruleBaseline - size * 0.3)
      const both = bounds()
      if (both.width <= 4096 && both.height <= 4096) surface = both
    }
    canvas.width = surface.width
    canvas.height = surface.height
    ctx.font = font
    ctx.translate(-surface.left, -surface.top)
    ctx.textBaseline = 'alphabetic'
    if (options?.shadowLevel) {
      ctx.shadowColor = `rgba(${(options.shadowColor >>> 16) & 255},${(options.shadowColor >>> 8) & 255},${options.shadowColor & 255},${Math.min(255, options.shadowLevel) / 255})`
      ctx.shadowBlur = blur
      ctx.shadowOffsetX = shadowX
      ctx.shadowOffsetY = shadowY
    }
    // Let the browser rotate the glyph with its normal text rasterizer.
    // Only the bounds and orthogonal decoration edges need the exact axes.
    // Forcing a snapped matrix on text can change its monochrome coverage.
    if (angle) ctx.rotate(angle)
    ctx.fillStyle = `#${(color & 0xffffff).toString(16).padStart(6, '0')}`
    ctx.fillText(text, originX, baseline)
    if (underline || strikeout) {
      // Give orthogonal decorations and their Canvas shadows axis-aligned
      // device rectangles, even when the text runs up or down the page.
      if (axes) ctx.setTransform(1, 0, 0, 1, -left, -top)
      else if (cell) {
        // Align each rule's far edge with the next integral pen position.
        // The normal (offset and thickness) keeps the original rotation.
        // Truncating each step component toward zero only shortens that
        // axis of the projected interval, so the original bounds still fit.
        const scale = fontSpec.rasterScale ?? 1, width = cell.advance / scale
        const pen = fontGeometry(cell.writingAngle, 0).advance(width)
        const x = pen.x / width, y = pen.y / width
        if (cell.upright) ctx.setTransform(c, s, x, y, -surface.left, -surface.top)
        else ctx.setTransform(x, y, -s, c, -surface.left, -surface.top)
      }
      const line = ({ x, y, w, h }: ReturnType<typeof rule>) => {
        if (!axes) return ctx.fillRect(x, y, w, h)
        const x0 = x * c - y * s, y0 = x * s + y * c,
          dx = w * c - h * s, dy = w * s + h * c
        ctx.fillRect(x0 + Math.min(dx, 0), y0 + Math.min(dy, 0), Math.abs(dx), Math.abs(dy))
      }
      if (underline) line(underline)
      if (strikeout) line(strikeout)
    }
    const data = new Uint8Array(ctx.getImageData(left - surface.left, top - surface.top, width, height).data.buffer)
    if (options && !options.antialiased)
      for (let i = 3; i < data.length; i += 4) data[i] = data[i]! >= 128 ? 255 : 0
    return {
      width,
      height,
      data,
      left,
      top,
      padded: true,
    }
  }
}
