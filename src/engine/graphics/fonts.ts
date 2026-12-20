import type {
  FontSpec,
  GraphicsDecoder,
  RasterGlyph,
  TextOptions,
  TextPixels,
  LoadedFont,
} from '../ports/graphics.ts'
import type { Resource } from '../ports/storage.ts'
import { ExecutionCancelled, SerialQueue } from '../scheduler/control.ts'
import { readPrerenderedFont, type PrerenderedFont } from '../../formats/font/prerendered.ts'
import { colorGlyph, rasterGlyph, resampleGlyph, shadowGlyph, type GlyphMask } from './glyph.ts'
import { GlyphCache, type CharacterRaster } from './glyph-cache.ts'
import { fontGeometry } from './font.ts'
import { isVerticalFace } from './vertical.ts'
import { fontCandidates } from './font-candidates.ts'
import { fontFamilyNames } from './font-family.ts'
import { standaloneFontBytes } from '../../formats/font/collection.ts'

type Finish = <T>(work: Generator<void, T>) => Promise<T>
interface MappedFont {
  token: object
  font: PrerenderedFont
  refs: number
}
interface FileFont {
  token: object
  faceIndex: number
  loaded: LoadedFont
  bytes: number
}
interface SystemFace {
  key: string
  resolved: FontSpec
  vertical?: boolean
  generation?: number
  systemRevision?: number
}
export interface NamedFontFace {
  resource: Resource
  faceIndex?: number
  bold: boolean
  italic: boolean
}
export interface TextDraw {
  pixels: TextPixels
  x: number
  y: number
  native65?: boolean
}
export const fontKey = (font: FontSpec): string =>
  JSON.stringify([
    font.mappingHeight ?? font.height,
    font.angle,
    font.face,
    !!font.bold,
    !!font.italic,
    !!font.underline,
    !!font.strikeout,
    !!font.faceIsFileName,
  ])

const rasterKey = (mapping: string, prepared: FontSpec, ascent: number, options: TextOptions, scale: number) =>
  JSON.stringify([mapping, fontKey(prepared), prepared.height, isVerticalFace(prepared), ascent,
    options.antialiased, options.shadowLevel, options.shadowWidth, scale])

function checkShadow(options: TextOptions): void {
  // KAG uses 512 for outlined dialogue. Strength is not an alpha byte:
  // the stock 65-level blur saturates each accumulated coverage sample.
  // 32767 keeps even the zero-radius (level<<10)*64 signed product safe.
  if (!Number.isInteger(options.shadowLevel) || options.shadowLevel < 0 || options.shadowLevel > 32767 ||
      Math.abs(options.shadowWidth) > 64 || Math.abs(options.shadowX) > 4096 || Math.abs(options.shadowY) > 4096)
    throw new Error('Text shadow exceeds drawing budget')
}

// Only for a complete cache hit bounded to one block of colorGlyph work.
function colorCell(mask: GlyphMask, color: number): TextPixels {
  const run = colorGlyph(mask, color)
  let step = run.next()
  while (!step.done) step = run.next()
  return step.value
}

/** Session-wide font mappings; rasterizer faces remain behind GraphicsDecoder. */
export class FontService {
  private mappings = new Map<string, MappedFont>()
  private sources = new Map<object, MappedFont>()
  private readonly files = new Set<FileFont>()
  private readonly activeFiles = new Set<FileFont>()
  private readonly retiredFiles = new Set<FileFont>()
  private readonly compactRetiredFiles = new Set<FileFont>()
  private readonly characters = new GlyphCache()
  private layerScale?: 1 | 4 | 8
  private cacheEpoch = 0
  private measureRevision = 0
  private measuredGeneration?: number
  // Dialogue commonly alternates the body, ruby and speaker name. Cache
  // just the selected names and styles, never file handles or image data.
  private readonly systemFaces = new Map<string, SystemFace>()
  private faceLimit = 16
  private namedFiles = new Map<string, NamedFontFace[]>()
  private systemNames = new Set<string>()
  // A dialog preview may still be finishing when its suspended script resumes.
  // Keep raster operations together so another operation cannot evict its face.
  private readonly raster = new SerialQueue()
  private lookup?: 'catalog' | 'system' | 'file'
  executionProgress(): 'idle' | 'catalog' | 'system' | 'file' | 'raster' {
    return this.lookup ?? (this.raster.busy ? 'raster' : 'idle')
  }
  private disposed = false
  private waiters = new Set<() => void>()
  constructor(
    private readonly resolve: (name: string) => Resource | Promise<Resource>,
    private readonly graphics: GraphicsDecoder,
    private readonly finish: Finish,
    private readonly onCompactError?: (error: unknown) => void,
    private readonly prepareCatalog?: () => Promise<void>,
  ) {}
  private check(): void {
    if (this.disposed) throw new ExecutionCancelled()
  }
  private bindingsChanged(): void {
    this.systemFaces.clear()
    this.measureRevision++
    this.characters.clear()
  }
  registerNamed(fonts: Map<string, NamedFontFace[]>): void {
    this.check()
    if (fonts.size !== this.namedFiles.size || [...fonts].some(([name, faces]) => {
      const previous = this.namedFiles.get(name)
      return !previous || faces.length !== previous.length || faces.some((face, i) =>
        (face.resource.cacheToken ?? face.resource) !== (previous[i]!.resource.cacheToken ?? previous[i]!.resource) ||
        face.faceIndex !== previous[i]!.faceIndex || face.bold !== previous[i]!.bold || face.italic !== previous[i]!.italic)
    })) this.bindingsChanged()
    this.namedFiles = new Map(
      [...fonts]
        .filter(([, faces]) => faces.length)
        .map(([name, faces]) => [name, faces.map((face) => ({ ...face }))]),
    )
  }
  registerSystem(names: readonly string[]): void {
    this.check()
    const current = new Set(names.map((name) => name.toLowerCase()))
    if (current.size !== this.systemNames.size || [...current].some((name) => !this.systemNames.has(name))) this.bindingsChanged()
    this.systemNames = current
  }
  get metricsRevision(): number {
    // A bitmap can return the width of its previous string without even
    // asking the rasterizer. Retire that width when its physical face changes.
    const generation = this.graphics.systemFontRevision
    if (generation !== this.measuredGeneration) {
      this.measuredGeneration = generation
      this.measureRevision++
    }
    return this.measureRevision
  }
  useLowMemory(): void {
    this.systemFaces.clear()
    this.faceLimit = 4
    this.cacheEpoch++
    this.characters.useLowMemory()
  }
  private wait<T>(value: Promise<T>): Promise<T> {
    // A shared never-settling cancellation Promise would retain settled race
    // results, including evicted font faces, until the entire session stops.
    return new Promise<T>((resolve, reject) => {
      let pending = true
      const take = () => {
        if (!pending) return false
        pending = false
        this.waiters.delete(cancel)
        return true
      }
      const cancel = () => {
        if (take()) reject(new ExecutionCancelled())
      }
      this.waiters.add(cancel)
      void value.then(
        (result) => {
          if (take()) resolve(result)
        },
        (error) => {
          if (take()) reject(error)
        },
      )
      if (this.disposed) cancel()
    })
  }
  private mappedBytes(): number {
    return [...this.sources.values()].reduce((sum, item) => sum + item.font.bytes, 0)
  }
  private releaseRetired(): void {
    const errors: unknown[] = []
    for (const entry of this.retiredFiles) {
      if (this.activeFiles.has(entry)) continue
      this.retiredFiles.delete(entry)
      const deferredCompact = this.compactRetiredFiles.delete(entry)
      try { entry.loaded.dispose() } catch (error) {
        if (deferredCompact && !this.disposed && this.onCompactError && !(error instanceof ExecutionCancelled)) {
          try { this.onCompactError(error) } catch (reportError) { errors.push(reportError) }
        } else errors.push(error)
      }
    }
    if (errors.length === 1) throw errors[0]
    if (errors.length) throw new AggregateError(errors, 'Font cache release failed')
  }
  compact(): void {
    this.systemFaces.clear()
    this.cacheEpoch++
    this.characters.clear()
    for (const entry of this.files.values()) {
      this.retiredFiles.add(entry)
      if (this.activeFiles.has(entry)) this.compactRetiredFiles.add(entry)
    }
    this.files.clear()
    this.releaseRetired()
    // Mapped prerendered coverage and named-font catalog entries are explicit
    // bindings, not expendable raster cache entries.
  }
  private rasterOperation<T>(operation: () => Promise<T>): Promise<T> {
    return this.raster.enqueue(async () => {
      let result!: T
      const errors: unknown[] = []
      try { result = await operation() } catch (error) { errors.push(error) }
      this.lookup = undefined
      this.activeFiles.clear()
      try { this.releaseRetired() } catch (error) { errors.push(error) }
      if (errors.length === 1) throw errors[0]
      if (errors.length) throw new AggregateError(errors, 'Font operation and cache release failed')
      return result
    })
  }
  async map(spec: FontSpec, name: string): Promise<void> {
    this.check()
    const key = fontKey(spec),
      resource = await this.wait(Promise.resolve(this.resolve(name))),
      token = resource.cacheToken ?? resource,
      old = this.mappings.get(key)
    let source = this.sources.get(token)
    if (source === old && source) { this.bindingsChanged(); return }
    if (!source) {
      if (resource.size > 32 * 1024 * 1024) throw new Error('Pre-rendered font exceeds 32 MiB')
      const font = await this.finish(readPrerenderedFont(await this.wait(resource.read())))
      this.check()
      if (
        this.mappedBytes() + font.bytes - (old?.refs === 1 ? old.font.bytes : 0) >
        64 * 1024 * 1024
      )
        throw new Error('Mapped font coverage exceeds 64 MiB')
      source = { token, font, refs: 0 }
    }
    if (!old && this.mappings.size >= 4096) throw new Error('Font mapping limit exceeded')
    this.unmap(spec)
    source.refs++
    this.sources.set(token, source)
    this.mappings.set(key, source)
    this.bindingsChanged()
  }
  unmap(spec: FontSpec): void {
    this.check()
    const key = fontKey(spec),
      entry = this.mappings.get(key)
    if (!entry) return
    this.mappings.delete(key)
    this.bindingsChanged()
    if (--entry.refs === 0) this.sources.delete(entry.token)
  }
  private selectedFace(spec: FontSpec, generation?: number, systemRevision?: number): SystemFace | undefined {
    if (!this.systemFaces.size || spec.faceIsFileName || spec.face.length > 128) return
    const key = fontKey(spec), saved = this.systemFaces.get(key)
    if (!saved || saved.vertical !== spec.verticalFace || saved.resolved.height !== spec.height ||
        saved.resolved.rasterScale !== spec.rasterScale || this.mappings.has(key) ||
        saved.generation !== (generation ?? this.graphics.glyphCacheRevision) ||
        saved.systemRevision !== (systemRevision ?? this.graphics.systemFontRevision)) return
    this.systemFaces.delete(key)
    this.systemFaces.set(key, saved)
    return saved
  }
  private cachedFace(character: string, spec: FontSpec) {
    if (this.disposed || this.raster.busy || character.length !== 1 || !character.charCodeAt(0)) return
    return this.selectedFace(spec)
  }
  cachedAdvance(character: string, spec: FontSpec): number | undefined {
    const face = this.cachedFace(character, spec)
    if (face) return this.graphics.cachedAdvance?.(character, face.resolved)
  }
  /** A single system glyph with its already rendered outline. No font
   * discovery, rasterization or asynchronous work can occur in this call.
   * Colors, offsets and compositing still belong to this particular draw. */
  cachedCell(character: string, spec: FontSpec, color: number, options: TextOptions): TextDraw[] | undefined {
    const face = this.cachedFace(character, spec)
    if (!face || face.generation === undefined || !this.layerScale) return
    const ascent = this.graphics.cachedAscent?.(face.resolved)
    if (ascent === undefined || !Number.isFinite(ascent)) return
    checkShadow(options)
    const scale = options.antialiased ? this.layerScale : 1
    const key = rasterKey(face.key, face.resolved, Math.trunc(ascent), options, scale) + ':' + character.charCodeAt(0)
    const raster = this.characters.peek(key, face.generation)
    if (!raster || Math.abs(raster.dx) > 16777216 || Math.abs(raster.dy) > 16777216) return
    const { mask } = raster
    let shadow: GlyphMask | undefined, blurKey: string | undefined
    if (options.shadowLevel && mask.width && mask.height) {
      if (options.shadowLevel === 255 && options.shadowWidth === 0) shadow = mask
      else {
        blurKey = key + ':blur'
        shadow = this.characters.peek(blurKey, face.generation)?.mask
        if (!shadow) return
      }
    }
    if (mask.coverage.length + (shadow?.coverage.length ?? 0) > 4096) return
    const draws: TextDraw[] = []
    if (mask.width && mask.height) {
      if (shadow) draws.push({ pixels: colorCell(shadow, options.shadowColor),
        x: options.shadowX, y: options.shadowY, native65: mask.native65 })
      draws.push({ pixels: colorCell(mask, color), x: 0, y: 0, native65: mask.native65 })
    }
    this.characters.get(key)
    if (blurKey) this.characters.get(blurKey)
    return draws
  }
  private async prepare(spec: FontSpec): Promise<FontSpec> {
    this.check()
    const epoch = this.cacheEpoch, revision = this.measureRevision, requested = spec
    // Direct file and mapped PRF paths keep their existing preparation. The
    // unqualified CSS generics need no game-family discovery. A real family
    // list can discover packaged faces without a script-side getList call.
    if (this.prepareCatalog && !spec.faceIsFileName && !this.mappings.has(fontKey(spec)) &&
      !/^(?:sans-serif|serif|monospace)$/i.test(spec.face)) {
      this.lookup = 'catalog'
      await this.wait(this.prepareCatalog())
      this.lookup = undefined
      this.check()
    }
    // Dynamic embedders can omit either revision. They still participate
    // in single-cell lookups, but must reselect a face on full preparation.
    const generation = this.graphics.glyphCacheRevision, systemRevision = this.graphics.systemFontRevision
    if (generation !== undefined && systemRevision !== undefined) {
      const selected = this.selectedFace(spec, generation, systemRevision)
      if (selected) return { ...selected.resolved }
    }
    let variants: NamedFontFace[] | undefined
    const search = {}
    if (!spec.faceIsFileName) for (const candidate of fontCandidates(spec.face)) {
      const families = fontFamilyNames(candidate.name).map((name) => name.toLowerCase())
      variants = undefined
      for (const family of families) {
        variants = this.namedFiles.get(family) ??
          (family.startsWith('@') ? this.namedFiles.get(family.slice(1)) : undefined)
        if (variants) break
      }
      if (!variants && !candidate.forced && !families.some((family) => this.systemNames.has(family))) {
        // An older embedding cannot distinguish a missing system name from
        // an available one. Preserve its original list instead of silently
        // promoting a later game font over a real system face.
        if (!this.graphics.hasFont) break
        this.lookup = 'system'
        const present = await this.wait(Promise.resolve(this.graphics.hasFont(candidate.name, search)))
        this.lookup = undefined
        this.check()
        if (!present) continue
      }
      spec = { ...spec,
        face: candidate.vertical && !candidate.name.startsWith('@') ? '@' + candidate.name : candidate.name,
        verticalFace: spec.verticalFace ?? (candidate.vertical || candidate.name.startsWith('@')),
      }
      break
    }
    const cost = (face: NamedFontFace) =>
        Number(face.italic !== spec.italic) * 2 + Number(face.bold !== spec.bold),
      named = !spec.faceIsFileName
        ? variants?.reduce((best, face) => (cost(face) < cost(best) ? face : best))
        : undefined
    if (spec.faceIsFileName || named) this.lookup = 'file'
    const resource = spec.faceIsFileName ? await this.wait(Promise.resolve(this.resolve(spec.face))) : named?.resource
    if (!resource) {
      // A browser width is keyed by the selected face, which can be a later
      // family in a game's fallback list. File-backed faces still resolve on
      // every call. Never publish a selection retired during discovery.
      if ((this.graphics.cachedAdvance || this.graphics.cachedAscent) && requested.face.length <= 128 && spec.face.length <= 128 &&
          epoch === this.cacheEpoch && revision === this.measureRevision &&
          generation === this.graphics.glyphCacheRevision && systemRevision === this.graphics.systemFontRevision) {
        const key = fontKey(requested)
        // Without both generations retain only the latest immediate lookup.
        if (generation === undefined || systemRevision === undefined) this.systemFaces.clear()
        this.systemFaces.delete(key)
        this.systemFaces.set(key, { key, resolved: { ...spec }, vertical: requested.verticalFace, generation, systemRevision })
        if (this.systemFaces.size > this.faceLimit) this.systemFaces.delete(this.systemFaces.keys().next().value!)
      }
      return spec
    }
    if (!this.graphics.loadFont) throw new Error('Font file loading requires a font backend')
    const token = resource.cacheToken ?? resource, faceIndex = named?.faceIndex ?? 0
    let entry = [...this.files].find((file) => file.token === token && file.faceIndex === faceIndex)
    if (!entry) {
      if (resource.size > 16 * 1024 * 1024) throw new Error('Font file exceeds 16 MiB')
      const bytes = await this.wait(resource.read())
      this.check()
      if (bytes.length > 16 * 1024 * 1024) throw new Error('Font file exceeds 16 MiB')
      let owned: LoadedFont | undefined,
        released = false
      const release = () => {
        if (owned && !released) {
          released = true
          owned.dispose()
        }
      }
      let loading: Promise<LoadedFont>
      if (!faceIndex) loading = this.graphics.loadFont(bytes)
      else if (this.graphics.loadFontFace) loading = this.graphics.loadFontFace(bytes, faceIndex)
      else loading = this.graphics.loadFont(new Uint8Array(standaloneFontBytes(bytes, faceIndex)))
      const pending = loading.then((loaded) => {
        owned = loaded
        if (this.disposed) release()
        return { face: loaded.face, dispose: release }
      })
      let loaded: LoadedFont
      try {
        loaded = await this.wait(pending)
      } catch (error) {
        release()
        throw error
      }
      if (this.disposed) loaded.dispose()
      this.check()
      let total = [...this.files.values()].reduce((sum, item) => sum + item.bytes, 0)
      while (this.files.size >= 32 || total + bytes.length > 32 * 1024 * 1024) {
        const oldest = this.files.values().next().value!
        total -= oldest.bytes
        this.files.delete(oldest)
        try {
          oldest.loaded.dispose()
        } catch (error) {
          loaded.dispose()
          throw error
        }
      }
      entry = { token, faceIndex, loaded, bytes: bytes.length }
    }
    this.lookup = undefined
    this.activeFiles.add(entry)
    if (epoch === this.cacheEpoch) {
      this.files.delete(entry)
      this.files.add(entry)
    } else {
      this.retiredFiles.add(entry)
      this.compactRetiredFiles.add(entry)
    }
    return {
      ...spec,
      face: entry.loaded.face,
      faceIsFileName: false,
      verticalFace: isVerticalFace(spec),
      bold: spec.bold && !named?.bold,
      italic: spec.italic && !named?.italic,
    }
  }
  measure(text: string, spec: FontSpec): Promise<{ width: number; height: number }> {
    const font = { ...spec }
    return this.rasterOperation(() => this.measureText(text, font))
  }
  private async measureText(
    text: string,
    spec: FontSpec,
  ): Promise<{ width: number; height: number }> {
    if (text.length > 8192) throw new Error('Text exceeds measurement budget')
    const prepared = await this.prepare(spec),
      mapped = this.mappings.get(fontKey(spec))?.font
    const work = function* (
      graphics: GraphicsDecoder,
    ): Generator<void, { width: number; height: number }> {
      let width = 0
      const advances = new Map<number, number>()
      for (let i = 0; i < text.length && text.charCodeAt(i) !== 0; i++) {
        const code = text.charCodeAt(i),
          glyph = mapped?.find(code)
        if (glyph) width += glyph.advance
        else {
          if (!graphics.measure) throw new Error('Font metrics require a graphics backend')
          let advance = advances.get(code)
          if (advance === undefined) {
            advance = Math.round(graphics.measure(text[i]!, prepared).width)
            advances.set(code, advance)
          }
          width += advance
        }
        if ((i & 63) === 0) yield
      }
      return { width, height: Math.abs(spec.height) }
    }
    return this.finish(work(this.graphics))
  }
  draw(text: string, spec: FontSpec, color: number, options: TextOptions, layerMethod?: string): Promise<TextDraw[]> {
    const font = { ...spec },
      settings = { ...options }
    return this.rasterOperation(() => this.drawText(text, font, color, settings, layerMethod))
  }
  private async drawText(
    text: string,
    spec: FontSpec,
    color: number,
    options: TextOptions,
    layerMethod?: string,
  ): Promise<TextDraw[]> {
    if (text.length > 8192) throw new Error('Text exceeds drawing budget')
    checkShadow(options)
    const epoch = this.cacheEpoch,
      prepared = await this.prepare(spec),
      mapping = fontKey(spec),
      mapped = this.mappings.get(mapping)?.font,
      graphics = this.graphics,
      ascent = Math.trunc(graphics.measure?.('', prepared).ascent ?? Math.abs(spec.height) * 0.8),
      geometry = fontGeometry(spec.angle, ascent),
      revision = graphics.glyphCacheRevision, bindings = this.measureRevision,
      characters = this.characters
    // TVPGetCharacter freezes the method before looking for a mapped glyph
    // or checking the AA flag. Browser dialog previews never enter that path.
    const layer = layerMethod !== undefined && !!text.charCodeAt(0)
    if (layer) this.layerScale ??= layerMethod === 'res4' ? 4 : layerMethod === 'res8' ? 8 : 1
    const scale = layer && options.antialiased ? this.layerScale! : 1,
      rasterFont: FontSpec = scale === 1 ? prepared :
        { ...prepared, height: prepared.height * scale, rasterScale: scale }
    let rasterSamples = 0
    // Resolve the actual physical face even on hits. Compaction, a mapping
    // change or a replaced font during a cooperative yield retires this draw's
    // cache access while its private images remain usable until return.
    const reusable = () => epoch === this.cacheEpoch && bindings === this.measureRevision &&
      revision !== undefined && revision === graphics.glyphCacheRevision
    let prefix: string | undefined
    if (revision !== undefined && reusable() && spec.face.length <= 1024 && prepared.face.length <= 1024) {
      characters.useRevision(revision)
      prefix = rasterKey(mapping, prepared, ascent, options, scale)
    }
    const nominalAdvance = (character: string) => {
      const metrics = graphics.measure?.(character, prepared)
      if (metrics) return Math.round(metrics.drawAdvance ?? metrics.width)
      const cell = graphics.glyph?.(character, prepared, true)
      if (!cell) throw new Error('Font metrics require a graphics backend')
      return cell.advance
    }
    const rasterize = function* (code: number, character: string): Generator<void, CharacterRaster> {
      const glyph = mapped?.find(code)
      let mask: GlyphMask, dx: number, dy: number
      if (glyph) {
        mask = {
          width: glyph.width,
          height: glyph.height,
          left: glyph.originX + geometry.ascentX,
          top: -glyph.originY + geometry.ascentY,
          coverage: glyph.coverage,
          native65: true,
        }
        dx = glyph.incX
        dy = spec.angle < 1800 ? -Math.abs(glyph.incY) : Math.abs(glyph.incY)
      } else {
        // Keep pen metrics at the original size, including with hinted faces
        // whose large advances would not divide back to the same width.
        const aa = scale === 1 && options.antialiased,
          originalAdvance = scale === 1 ? undefined : nominalAdvance(character),
          native = graphics.glyph?.(character, rasterFont, aa)
        let advance: number, raster: TextPixels | RasterGlyph
        if (native) {
          if (
            !Number.isInteger(native.width) ||
            !Number.isInteger(native.height) ||
            native.width < 0 ||
            native.height < 0 ||
            native.width > 4096 ||
            native.height > 4096 ||
            [native.left, native.top, native.advance, native.nominalAdvance ?? 0].some(
              (value) => !Number.isSafeInteger(value) || Math.abs(value) > 16777216,
            ) ||
            !(native.coverage instanceof Uint8Array) ||
            native.coverage.length !== native.width * native.height
          )
            throw new Error('Invalid font glyph')
          raster = native
          advance = originalAdvance === undefined ? native.advance : native.nominalAdvance ?? originalAdvance
        } else {
          advance = originalAdvance ?? nominalAdvance(character)
          raster = graphics.text(character, Math.abs(rasterFont.height), 0xffffff, rasterFont, {
            ...options, antialiased: aa, shadowLevel: 0, shadowWidth: 0, shadowX: 0, shadowY: 0,
          })
        }
        if (scale !== 1) {
          rasterSamples += raster.width * raster.height
          if (!Number.isSafeInteger(rasterSamples) || rasterSamples > 64 * 1024 * 1024)
            throw new Error('Glyph resampling exceeds 64 million samples')
        }
        mask = yield* rasterGlyph(raster)
        if (scale !== 1) mask = yield* resampleGlyph(mask, scale)
        const pen = geometry.advance(advance)
        dx = pen.x
        dy = pen.y
      }
      return { mask, dx, dy }
    }
    const work = function* (): Generator<void, TextDraw[]> {
      const fronts: TextDraw[] = [],
        shadows: TextDraw[] = [],
        cache = new Map<
          number,
          { front: TextPixels; shadow?: TextPixels; dx: number; dy: number; native65?: boolean }
        >()
      let x = 0,
        y = 0,
        bytes = 0,
        samples = 0
      for (let i = 0; i < text.length && text.charCodeAt(i) !== 0; i++) {
        const code = text.charCodeAt(i)
        let cached = cache.get(code)
        if (!cached) {
          const key = prefix === undefined ? undefined : prefix + ':' + code
          let raster = key && reusable() ? characters.get(key) : undefined
          if (!raster) {
            raster = yield* rasterize(code, text[i]!)
            if (key && reusable()) characters.put(key, raster)
          }
          const { mask, dx, dy } = raster, front = yield* colorGlyph(mask, color)
          let shadow: TextPixels | undefined
          if (options.shadowLevel && mask.width && mask.height) {
            let blur = mask
            if (options.shadowLevel !== 255 || options.shadowWidth !== 0) {
              const shadowKey = key && key + ':blur'
              let blurred = shadowKey && reusable() ? characters.get(shadowKey) : undefined
              if (!blurred) {
                blurred = { mask: yield* shadowGlyph(mask, options.shadowLevel, options.shadowWidth), dx, dy }
                if (shadowKey && reusable()) characters.put(shadowKey, blurred)
              }
              blur = blurred.mask
            }
            shadow = yield* colorGlyph(blur, options.shadowColor)
          }
          bytes += front.data.length + (shadow?.data.length ?? 0)
          if (bytes > 64 * 1024 * 1024) throw new Error('Text raster exceeds 64 MiB')
          cached = { front, shadow, dx, dy, native65: mask.native65 }
          cache.set(code, cached)
        }
        if (cached.front.width && cached.front.height) {
          samples += cached.front.data.length / 4 + (cached.shadow?.data.length ?? 0) / 4
          if (samples > 64 * 1024 * 1024)
            throw new Error('Text composition exceeds 64 million samples')
          fronts.push({ pixels: cached.front, x, y, native65: cached.native65 })
          if (cached.shadow)
            shadows.push({ pixels: cached.shadow, x: x + options.shadowX, y: y + options.shadowY, native65: cached.native65 })
        }
        x += cached.dx
        y += cached.dy
        if (Math.abs(x) > 16777216 || Math.abs(y) > 16777216)
          throw new Error('Text advance exceeds coordinate budget')
        yield
      }
      return [...shadows, ...fronts]
    }
    return this.finish(work())
  }
  bounds(text: string, spec: FontSpec) {
    const font = { ...spec }
    return this.rasterOperation(() => this.glyphBounds(text, font))
  }
  private async glyphBounds(text: string, spec: FontSpec) {
    if (text.length > 8192) throw new Error('Text exceeds glyph bounds budget')
    const prepared = await this.prepare(spec),
      graphics = this.graphics
    if (!graphics.measureGlyph) throw new Error('Glyph bounds require a font backend')
    // The reference query asks the rasterizer directly, independently of the
    // pre-rendered mapping. Its horizontal advance is not the drawing vector.
    const font = { ...prepared, angle: 0 }
    return this.finish(
      (function* () {
        let left = 0,
          top = 0,
          right = 0,
          bottom = 0,
          offset = 0,
          samples = 0
        const cache = new Map<string, ReturnType<NonNullable<typeof graphics.measureGlyph>>>()
        for (let i = 0; i < text.length; i++) {
          const character = text[i]!
          let glyph = cache.get(character)
          if (!glyph) {
            glyph = graphics.measureGlyph!(character, font)
            if (
              [glyph.left, glyph.top, glyph.right, glyph.bottom, glyph.advance].some(
                (value) => !Number.isSafeInteger(value) || Math.abs(value) > 16777216,
              ) ||
              (glyph.rasterSamples !== undefined &&
                (!Number.isSafeInteger(glyph.rasterSamples) || glyph.rasterSamples < 0))
            )
              throw new Error('Invalid glyph metrics')
            cache.set(character, glyph)
            samples += glyph.rasterSamples ?? 0
            if (samples < 0 || samples > 64 * 1024 * 1024)
              throw new Error('Glyph bounds exceed raster budget')
          }
          const l = glyph.left + offset,
            r = glyph.right + offset
          if (i === 0) {
            left = l
            top = glyph.top
            right = r
            bottom = glyph.bottom
          } else if (l < r && glyph.top < glyph.bottom) {
            left = Math.min(left, l)
            top = Math.min(top, glyph.top)
            right = Math.max(right, r)
            bottom = Math.max(bottom, glyph.bottom)
          }
          offset += glyph.advance
          if (Math.abs(offset) > 16777216 || Math.abs(l) > 16777216 || Math.abs(r) > 16777216)
            throw new Error('Glyph bounds exceed coordinate budget')
          yield
        }
        return { left, top, right, bottom }
      })(),
    )
  }
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.systemFaces.clear()
    for (const cancel of this.waiters) cancel()
    this.waiters.clear()
    this.mappings.clear()
    this.sources.clear()
    this.namedFiles.clear()
    this.systemNames.clear()
    this.compact()
  }
}
