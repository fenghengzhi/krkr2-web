import type { Pixels, Rect } from '../ports/graphics.ts'
import type { InputAttentionFont } from '../ports/input.ts'
import type { CheckImageShare } from '../graphics/image-plane.ts'
import { Bitmap, dimension, intersect, textOpacity } from '../graphics/bitmap.ts'
import { ProvincePlane } from '../graphics/province.ts'
import { imageTypes, autoFace, blendOpacity, neutralColor } from '../graphics/blend.ts'
import { SystemColors } from '../graphics/system-colors.ts'
import type { DrawingThreads } from '../graphics/drawing-threads.ts'
import { TvpError } from '../system/tvp-error.ts'
import { DEFAULT_LAYER_FONT_FACE, DEFAULT_LAYER_FONT_HEIGHT } from '../graphics/font.ts'

// Only these integer settings can be committed without scheduling work,
// reading another Layer, invalidating a surface or entering the input pump.
export const localLayerSettings: ReadonlySet<string> = new Set([
  'hitType', 'hitThreshold', 'joinFocusChain', 'showParentHint', 'face', 'holdAlpha', 'imageModified',
])

export interface LayerState {
  windowId: number
  managerId: number
  managerDetached: boolean
  childrenRevision: number
  id: number
  parent: number
  primary: boolean
  children: number[]
  left: number
  top: number
  width: number
  height: number
  visible: boolean
  /** The native property is a signed int. A fade can step past either endpoint. */
  opacity: number
  readonly renderOpacity: number
  imageLeft: number
  imageTop: number
  bitmap?: Bitmap
  province?: ProvincePlane
  /** Invalidates a suspended province load when its destination is replaced. */
  provinceGeneration: number
  /** Native ClipRect survives deletion of MainImage, without retaining pixels. */
  clipBeforeRelease: Rect
  revision: number
  type: number
  neutralColor: number
  face: number
  holdAlpha: boolean
  imageModified: boolean
  absoluteOrderMode: boolean
  absolute: number
  enabled: boolean
  focusable: boolean
  joinFocusChain: boolean
  hitType: number
  hitThreshold: number
  cursor: number
  /** cursorX writes only this native-style work value; cursorY submits it. */
  cursorXWork: number
  name: string
  hint: string
  showParentHint: boolean
  cached: boolean
  callOnPaint: boolean
  attentionLeft: number
  attentionTop: number
  useAttention: boolean
  /** Latest public Font properties; the manager samples a copy on attention refresh. */
  attentionFont: InputAttentionFont
  imeMode: number
}
export interface ProvinceImageLoad {
  readonly layer: LayerState
  readonly bitmap: Bitmap
  readonly generation: number
  readonly pointRevision: number
  readonly width: number
  readonly height: number
}
export interface LayerImageLoad {
  readonly layer: LayerState
  bitmap: Bitmap
  generation: number
  pointRevision: number
  width: number
  height: number
  bitmapRevision: number
}
export const layerLimit = 1024
const MAX_BYTES = 64 * 1024 * 1024
const noImageTypes = new Set([0, 6, 7])
export class LayerTree {
  private initialImage?: Bitmap
  defaultHoldAlpha = false
  constructor(private readonly systemColors = new SystemColors()) {}
  has(id: number): boolean {
    return this.layers.has(id)
  }
  private layers = new Map<number, LayerState>()
  // Native SafeLock is shared by nested traversals of this parent, even
  // when a paint or enabled callback asks for the layer under the mouse.
  private readonly childVisits = new Map<number, { slots: number[]; depth: number }>()
  // Insertion order is the draw device's manager registration order.
  // Exchanging the primary Layer replaces the value without moving its key.
  private readonly primaries = new Map<number, LayerState>()
  private managerVersion = 0
  get managerRevision(): number { return this.managerVersion }
  managerRoot(managerId: number): number { return this.primaries.get(managerId)?.id ?? 0 }
  firstPrimary(windowId?: number): number {
    for (const layer of this.primaries.values())
      if (windowId === undefined || layer.windowId === windowId) return layer.id
    return 0
  }
  private nextId = 1
  ids(): number[] {
    return [...this.layers.keys()]
  }
  contains(root: number, id: number): boolean {
    for (let item = this.layers.get(id); item; item = this.layers.get(item.parent))
      if (item.id === root) return true
    return false
  }
  validateExchange(first: number, second: number, withChildren: boolean): void {
    if (first === second) return
    const a = this.get(first),
      b = this.get(second)
    // Native Join retains each Layer's manager and rejects crossing a primary
    // tree. Two primary roots can exchange complete subtrees without a Join.
    // Reject the other cross-manager cases before mutating either hierarchy.
    if (
      a.managerId !== b.managerId &&
      (!a.primary ||
        !b.primary ||
        a.parent !== 0 ||
        b.parent !== 0 ||
        (!withChildren && (a.children.length !== 0 || b.children.length !== 0)))
    )
      throw new Error('Cannot exchange Layers across primary managers')
  }
  exchange(first: number, second: number, withChildren: boolean): void {
    if (first === second) return
    this.validateExchange(first, second, withChildren)
    const a = this.get(first), b = this.get(second)
    const mode = (parent: number) => !parent || this.get(parent).absoluteOrderMode,
      original = (layer: LayerState) => ({ parent: layer.parent, primary: layer.primary,
        absoluteMode: mode(layer.parent), index: Number(this.property(layer.id, 'absolute')) }),
      beforeA = original(a), beforeB = original(b)
    let ancestor = 0, descendant = 0, branch = 0
    if (this.contains(first, second)) { ancestor = first; descendant = second }
    else if (this.contains(second, first)) { ancestor = second; descendant = first }
    if (ancestor) {
      branch = descendant
      while (this.get(branch).parent !== ancestor) branch = this.get(branch).parent
    }
    // Follow native Part/Join order. Absolute insertion assigns last+1, and
    // Exchange restores a saved index only when the destination parent's
    // ordering mode agrees with the layer's original parent. A simple vertex
    // permutation loses these depths (and changes the topmost clickable layer).
    const revisions = new Map<number, number>(), remember = (parent: number) => {
      if (parent && !revisions.has(parent)) revisions.set(parent, this.get(parent).childrenRevision)
    }
    const part = (id: number) => {
      const layer = this.get(id)
      remember(layer.parent)
      this.detachFromParent(layer)
    }
    const join = (id: number, parent: number) => {
      const layer = this.get(id)
      layer.parent = parent
      remember(parent)
      if (parent) this.addChild(this.get(parent), layer)
    }
    const restore = (id: number, index: number, absolute = false) => {
      remember(this.get(id).parent)
      this.order(id, index, absolute)
    }
    part(first); part(second)
    if (branch && branch !== descendant) part(branch)
    const children = (layer: LayerState) => layer.children.map(id =>
      ({ id, index: Number(this.property(id, 'absolute')) }))
    const childrenA = withChildren ? [] : children(a), childrenB = withChildren ? [] : children(b)
    for (const child of childrenA) part(child.id)
    for (const child of childrenB) part(child.id)
    join(first, beforeB.parent === first ? second : beforeB.parent)
    join(second, beforeA.parent === second ? first : beforeA.parent)
    for (const child of childrenA) join(child.id, second)
    for (const child of childrenB) join(child.id, first)
    if (!withChildren && a.absoluteOrderMode && b.absoluteOrderMode) {
      for (const child of childrenA) restore(child.id, child.index, true)
      for (const child of childrenB) restore(child.id, child.index, true)
    }
    if (branch && branch !== descendant) join(branch, descendant)
    a.primary = beforeB.primary
    b.primary = beforeA.primary
    if (a.primary) this.primaries.set(a.managerId, a)
    if (b.primary) this.primaries.set(b.managerId, b)
    if (a.parent === b.parent && a.parent && !mode(a.parent) &&
        !beforeA.absoluteMode && !beforeB.absoluteMode) {
      // Same relative parent: exchange the two original positions.
      if (beforeA.index < beforeB.index) {
        restore(second, beforeA.index); restore(first, beforeB.index)
      } else {
        restore(first, beforeB.index); restore(second, beforeA.index)
      }
    } else {
      // Other cases retain each object's own index, target first. If the
      // parent mode changed, keep the value assigned by the ordinary Join.
      if (b.parent && mode(b.parent) === beforeB.absoluteMode)
        restore(second, beforeB.index, beforeB.absoluteMode)
      if (a.parent && mode(a.parent) === beforeA.absoluteMode)
        restore(first, beforeA.index, beforeA.absoluteMode)
    }
    ;[a.left, b.left] = [b.left, a.left]
    ;[a.top, b.top] = [b.top, a.top]
    ;[a.visible, b.visible] = [b.visible, a.visible]
    // No script runs inside this tree edit. Publish one cache invalidation
    // for each touched child list, preserving the ordinary exchange revision.
    for (const [id, revision] of revisions) {
      const layer = this.get(id)
      layer.childrenRevision = revision + Number(layer.childrenRevision !== revision)
    }
  }
  create(parent: number, windowId = 0): number {
    if (parent) this.get(parent)
    if (this.layers.size >= layerLimit) throw new Error('Layer limit exceeded')
    const initial = this.initialImage ??= new Bitmap(32, 32)
    if (!this.owners(initial.readPixels.data)) this.budget(initial.bytes)
    const id = this.nextId++,
      layer: LayerState = {
        windowId: parent ? this.get(parent).windowId : windowId,
        managerId: parent ? this.get(parent).managerId : id,
        managerDetached: false,
        childrenRevision: 0,
        id,
        parent,
        primary: !parent,
        children: [],
        left: 0,
        top: 0,
        width: 32,
        height: 32,
        visible: !parent,
        opacity: 255,
        get renderOpacity() {
          // Binders forward their children unchanged whenever IsSeen is true.
          if (this.opacity !== 0 && noImageTypes.has(this.type)) return 255
          return blendOpacity(this.opacity)
        },
        imageLeft: 0,
        imageTop: 0,
        bitmap: initial.share(this.beforeCopy),
        provinceGeneration: 0,
        clipBeforeRelease: { x: 0, y: 0, width: 32, height: 32 },
        revision: 0,
        type: parent ? 2 : 1,
        // Construct promotes a primary's neutral color after allocating the
        // shared transparent-white default image. It does not refill it.
        neutralColor: parent ? neutralColor(2) : 0xffffffff,
        face: 128,
        holdAlpha: this.defaultHoldAlpha,
        imageModified: true,
        absoluteOrderMode: false,
        absolute: 0,
        enabled: true,
        focusable: false,
        joinFocusChain: true,
        hitType: 0,
        hitThreshold: parent ? 16 : 0,
        cursor: 0,
        cursorXWork: 0,
        name: '',
        hint: '',
        showParentHint: true,
        cached: false,
        callOnPaint: false,
        attentionLeft: 0,
        attentionTop: 0,
        useAttention: false,
        attentionFont: {
          face: DEFAULT_LAYER_FONT_FACE,
          height: DEFAULT_LAYER_FONT_HEIGHT,
          bold: false,
          italic: false,
          underline: false,
          strikeout: false,
        },
        imeMode: 0,
      }
    this.layers.set(id, layer)
    if (parent) this.addChild(this.get(parent), layer)
    else {
      this.primaries.set(id, layer)
      this.managerVersion++
    }
    return id
  }
  private addChild(parent: LayerState, layer: LayerState): void {
    const last = parent.children.at(-1)
    if (parent.absoluteOrderMode && last !== undefined)
      layer.absolute = (this.get(last).absolute + 1) | 0
    parent.children.push(layer.id)
    parent.childrenRevision++
  }
  /** Traverse the registrations present at the outermost entry. Changes to
   * order and new registrations are visible in Layer.children immediately.
   * A removed registration, even one reattached with the same id, stays
   * absent from every active traversal until the outermost visit ends. */
  *visitChildren(id: number, frontFirst = false): Generator<number> {
    const parent = this.get(id)
    if (!parent.children.length) return
    let visit = this.childVisits.get(id)
    if (!visit) {
      visit = { slots: parent.children.slice(), depth: 0 }
      this.childVisits.set(id, visit)
    }
    visit.depth++
    try {
      const { slots } = visit
      for (let i = 0; i < slots.length; i++) {
        const child = slots[frontFirst ? slots.length - 1 - i : i]!
        if (child && this.layers.get(child)?.parent === id) yield child
      }
    } finally {
      if (--visit.depth === 0) this.childVisits.delete(id)
    }
  }
  /** Synchronous composition cannot call script, but a script can request it
   * from inside a hit or enabled callback that is already visiting children. */
  drawOrder(parent: LayerState): readonly number[] {
    return this.childVisits.get(parent.id)?.slots.filter(child => child !== 0) ?? parent.children
  }
  private detachFromParent(layer: LayerState): void {
    if (layer.parent) {
      const parent = this.get(layer.parent)
      const visit = this.childVisits.get(layer.parent)
      if (visit) {
        const slot = visit.slots.indexOf(layer.id)
        if (slot !== -1) visit.slots[slot] = 0
      }
      parent.children.splice(parent.children.indexOf(layer.id), 1)
      parent.childrenRevision++
    }
    layer.parent = 0
  }
  get(id: number): LayerState {
    const layer = this.layers.get(id)
    if (!layer) throw new Error(`Layer does not exist: ${id}`)
    return layer
  }
  localPoint(id: number, x: number, y: number): { x: number; y: number } {
    let layer = this.get(id)
    while (true) {
      x -= layer.left
      y -= layer.top
      if (!layer.parent) break
      layer = this.get(layer.parent)
    }
    return { x, y }
  }
  setAttentionPos(id: number, left: number, top: number): void {
    const layer = this.get(id)
    layer.attentionLeft = left
    layer.attentionTop = top
  }
  bitmap(id: number): Bitmap {
    const bitmap = this.get(id).bitmap
    if (!bitmap) throw new TvpError('TVPNotDrawableLayerType', [], 'This layer has no drawable image')
    return bitmap
  }
  sourceBitmap(id: number): Bitmap {
    const bitmap = this.get(id).bitmap
    if (!bitmap) throw new TvpError('TVPSourceLayerHasNoImage', [], 'This layer has no drawable image')
    return bitmap
  }
  private budget(extra: number): void {
    if (this.inspect().bitmapBytes + extra > MAX_BYTES)
      throw new Error('Layer bitmaps exceed 64 MiB budget')
  }
  private neutral(layer: LayerState): number {
    return layer.neutralColor
  }
  private clip(layer: LayerState): Rect {
    return layer.bitmap?.clip ?? layer.clipBeforeRelease
  }
  private owners(data: Uint8Array): number {
    let count = 0
    for (const layer of this.layers.values()) {
      if (layer.bitmap?.readPixels.data !== data && layer.province?.readData !== data) continue
      if (++count === 2) break
    }
    return count
  }
  private readonly beforeCopy: CheckImageShare = (data, writer) => {
    let live = false, other = false
    for (const layer of this.layers.values()) {
      if (layer.bitmap === writer || layer.province === writer) live = true
      else if (layer.bitmap?.readPixels.data === data || layer.province?.readData === data) other = true
      if (live && other) { this.budget(data.length); return true }
    }
    // A retained writer may have been replaced since it obtained its view.
    // The initial transparent-white template also has an engine-owned reader.
    return other || data === this.initialImage?.readPixels.data
  }
  private readonly beforeProvincePoint = (writer: ProvincePlane): boolean => {
    for (const { province } of this.layers.values()) {
      if (province?.readData === writer.readData && !writer.sharesPointsWith(province)) {
        this.budget(writer.bytes)
        return true
      }
    }
    return false
  }
  /** Undefined keeps a plane. Replacing its last owner releases its charge. */
  private budgetReplacement(layer: LayerState, main?: number, province?: number): void {
    const delta = (size: number | undefined, data?: Uint8Array) =>
      size === undefined ? 0 : size - (data && this.owners(data) < 2 ? data.length : 0)
    this.budget(delta(main, layer.bitmap?.readPixels.data) + delta(province, layer.province?.readData))
  }
  private provinceResizeBytes(layer: LayerState, width: number, height: number): number | undefined {
    const plane = layer.province
    if (plane && (plane.width !== width || plane.height !== height)) return width * height
  }
  private resizedProvince(
    layer: LayerState,
    width: number,
    height: number,
  ): ProvincePlane | undefined {
    const current = layer.province
    if (!current || (current.width === width && current.height === height)) return current
    return current.clone(width, height)
  }
  private allocateImage(layer: LayerState, color = this.neutral(layer)): void {
    const width = layer.bitmap?.width ?? layer.width,
      height = layer.bitmap?.height ?? layer.height
    this.budgetReplacement(layer, layer.bitmap ? undefined : width * height * 4, this.provinceResizeBytes(layer, width, height))
    // Prepare both planes before publishing either replacement. The existing
    // MainImage object keeps its identity for active compositor operations.
    const province = this.resizedProvince(layer, width, height)
    const bitmap = layer.bitmap ?? new Bitmap(width, height, color)
    if (!layer.bitmap) layer.imageLeft = layer.imageTop = 0
    layer.bitmap = bitmap
    layer.province = province
    bitmap.resetClip()
    layer.provinceGeneration++
    layer.revision++
    layer.imageModified = true
  }
  releaseImages(id: number): void {
    const layer = this.get(id)
    if (layer.bitmap) layer.clipBeforeRelease = { ...layer.bitmap.clip }
    layer.bitmap = undefined
    layer.province = undefined
    layer.provinceGeneration++
    layer.revision++
    layer.imageModified = true
  }
  private allocateProvince(layer: LayerState): ProvincePlane {
    if (layer.province) return layer.province
    const width = layer.bitmap?.width ?? layer.width,
      height = layer.bitmap?.height ?? layer.height
    this.budget(width * height)
    layer.province = new ProvincePlane(width, height)
    layer.provinceGeneration++
    layer.imageModified = true
    return layer.province
  }
  independImage(id: number, plane: 'main' | 'province', copy = true): void {
    const layer = this.get(id)
    if (plane === 'main') {
      if (layer.bitmap?.independ(copy) && !copy) layer.bitmap.touch()
    } else if (layer.province?.independ(copy) && !copy) layer.provinceGeneration++
  }
  /** Script updates mark onPaint even if their display region is empty. The
   * region requests presentation; it does not replace the bitmap drawing clip. */
  update(id: number, region?: Rect): boolean {
    let layer = this.get(id)
    layer.callOnPaint = true
    let left = region?.x ?? 0,
      top = region?.y ?? 0,
      // UpdateByScript receives a tTVPRect with signed 32-bit endpoints.
      right = region ? (left + region.width) | 0 : layer.width,
      bottom = region ? (top + region.height) | 0 : layer.height
    while (true) {
      left = Math.max(0, left)
      top = Math.max(0, top)
      right = Math.min(layer.width, right)
      bottom = Math.min(layer.height, bottom)
      if (left >= right || top >= bottom || !layer.visible) return false
      if (!layer.parent) return layer.primary
      left += layer.left
      top += layer.top
      right += layer.left
      bottom += layer.top
      layer = this.get(layer.parent)
    }
  }
  // ImageLayerSizeChanged grows width before height. After a failed mask
  // load the province can be larger than the main bitmap. Only points
  // inside the first intermediate size survive all subsequent resizes.
  private fitDisplay(bitmap: Bitmap, width: number, height: number) {
    const first = width > bitmap.width ? { width, height: bitmap.height }
      : height > bitmap.height ? { width: bitmap.width, height } : undefined
    return { width: Math.max(width, bitmap.width), height: Math.max(height, bitmap.height), first }
  }
  private resizeBitmap(layer: LayerState, width: number, height: number, first?: Pick<Rect, 'width' | 'height'>): void {
    const bitmap = layer.bitmap!
    dimension(width)
    dimension(height)
    if (bitmap.width === width && bitmap.height === height) return
    const plane = layer.province
    const intermediate = plane && first && (plane.width !== first.width || plane.height !== first.height)
      ? plane : undefined
    this.budgetReplacement(layer, width * height * 4,
      intermediate ? width * height : this.provinceResizeBytes(layer, width, height))
    const province = intermediate ? intermediate.clone(width, height, first) : this.resizedProvince(layer, width, height)
    bitmap.resize(width, height, this.neutral(layer))
    layer.province = province
    layer.provinceGeneration++
    layer.imageModified = true
    layer.revision++
  }
  resize(id: number, width: number, height: number): void {
    dimension(width)
    dimension(height)
    const layer = this.get(id),
      bitmap = layer.bitmap
    // InternalSetSize only calls ImageLayerSizeChanged when the display
    // rectangle changes. After a failed mask load the bitmap may be smaller.
    if (layer.width === width && layer.height === height) return
    if (bitmap) {
      const fit = this.fitDisplay(bitmap, width, height)
      this.resizeBitmap(layer, fit.width, fit.height, fit.first)
      layer.imageLeft = Math.max(layer.imageLeft, width - bitmap.width)
      layer.imageTop = Math.max(layer.imageTop, height - bitmap.height)
    }
    layer.width = width
    layer.height = height
  }
  position(id: number, left: number, top: number): boolean {
    const layer = this.get(id)
    if (layer.primary && (left !== 0 || top !== 0)) throw new TvpError('TVPCannotMovePrimary', [], 'The primary layer cannot move')
    if (layer.left === left && layer.top === top) return false
    layer.left = left
    layer.top = top
    return true
  }
  bounds(id: number, left: number, top: number, width: number, height: number): boolean {
    // Native InternalSetBounds rejects negative extents and primary movement
    // before changing either coordinate. Keep the Web dimension budget at
    // that same boundary; never dispatch the public property setters here.
    if (width < 0 || height < 0)
      throw new TvpError('TVPInvalidParam', [], 'Layer bounds must have nonnegative dimensions')
    dimension(width)
    dimension(height)
    const layer = this.get(id)
    if (layer.primary && (left !== 0 || top !== 0)) throw new TvpError('TVPCannotMovePrimary', [], 'The primary layer cannot move')
    if (layer.left === left && layer.top === top && layer.width === width && layer.height === height)
      return false
    // There are no script callbacks between the native rectangle writes.
    // Prepare the owned Web image growth first so allocation/budget failure
    // cannot leave a partly published rectangle.
    this.resize(id, width, height)
    layer.left = left
    layer.top = top
    return true
  }
  /** A property write supplies only the axis to adjust.
   * SetImageWidth/Height and InternalSetImageSize can shrink the display,
   * which runs ImageLayerSizeChanged before the final ChangeImageSize. */
  resizeImage(id: number, width: number | undefined, height: number | undefined): void {
    const layer = this.get(id), bitmap = this.bitmap(id)
    if (width !== undefined) dimension(width)
    if (height !== undefined) dimension(height)
    if ((width ?? bitmap.width) === bitmap.width && (height ?? bitmap.height) === bitmap.height) return
    const displayWidth = Math.min(width ?? layer.width, layer.width),
      displayHeight = Math.min(height ?? layer.height, layer.height)
    let left = layer.imageLeft, top = layer.imageTop
    if (width !== undefined) left = Math.max(left, displayWidth - width)
    // SetWidth runs while the old display height is still in force.
    // A subsequent SetHeight can only shrink it.
    const firstHeight = displayWidth < layer.width ? layer.height : displayHeight
    const fit = displayWidth < layer.width || displayHeight < layer.height
      ? this.fitDisplay(bitmap, displayWidth, firstHeight) : undefined
    if (fit) {
      left = Math.max(left, displayWidth - fit.width)
      top = Math.max(top, firstHeight - fit.height)
    }
    if (height !== undefined) top = Math.max(top, displayHeight - height)
    // Budget and allocate just the final planes before publishing geometry.
    // An empty request retains only the effects of the display change.
    const empty = width === 0 || height === 0
    const w = fit?.width ?? bitmap.width, h = fit?.height ?? bitmap.height
    this.resizeBitmap(layer, empty ? w : width ?? w, empty ? h : height ?? h, fit?.first)
    layer.width = displayWidth
    layer.height = displayHeight
    layer.imageLeft = left
    layer.imageTop = top
    if (empty) throw new TvpError('TVPCannotCreateEmptyLayerImage', [], 'A layer image cannot be empty')
  }
  imagePosition(id: number, left: number | undefined, top: number | undefined): boolean {
    const layer = this.get(id),
      bitmap = this.bitmap(id)
    // A decoder may have replaced the allocation before reporting an
    // error. Each native property can repair its own axis while the other
    // still refers to the old image. SetImagePosition validates both.
    if ((left === undefined || left === layer.imageLeft) && (top === undefined || top === layer.imageTop)) return false
    if ((left !== undefined && (!Number.isInteger(left) || left > 0 || left + bitmap.width < layer.width)) ||
        (top !== undefined && (!Number.isInteger(top) || top > 0 || top + bitmap.height < layer.height)))
      throw new TvpError('TVPInvalidImagePosition', [], 'Image offset must keep the display rectangle inside the image')
    if (left !== undefined) layer.imageLeft = left
    if (top !== undefined) layer.imageTop = top
    return true
  }
  property(id: number, name: string): string | number | boolean {
    const layer = this.get(id)
    // GetPitchBytes reports the step between scan lines in the Windows
    // bottom-up DIB. The Web planes stay packed, with no exposed pointers.
    if (name === 'mainImageBufferPitch') return layer.bitmap?.width ? -Math.ceil(layer.bitmap.width / 4) * 16 : 0
    if (name === 'provinceImageBufferPitch') return layer.province?.width ? -Math.ceil(layer.province.width / 16) * 16 : 0
    if (name === 'imageLeft' || name === 'imageTop') {
      this.bitmap(id)
      return layer[name]
    }
    if (name === 'imageWidth') return this.bitmap(id).width
    if (name === 'imageHeight') return this.bitmap(id).height
    if (name === 'hasImage') return !!layer.bitmap
    if (name === 'isPrimary') return layer.primary
    if (name === 'order') return layer.parent ? this.get(layer.parent).children.indexOf(id) : 0
    if (name === 'absolute')
      return layer.parent && this.get(layer.parent).absoluteOrderMode
        ? layer.absolute
        : this.property(id, 'order')
    if (name === 'nodeVisible' || name === 'nodeEnabled') {
      let item = layer
      while (true) {
        if (name === 'nodeVisible' ? !item.visible : !item.enabled) return false
        if (!item.parent) return true
        item = this.get(item.parent)
      }
    }
    if (name === 'neutralColor') return this.neutral(layer)
    if (name.startsWith('clip')) {
      const clip = this.clip(layer)
      const key = { clipLeft: 'x', clipTop: 'y', clipWidth: 'width', clipHeight: 'height' }[
        name
      ] as keyof Rect | undefined
      if (key) return clip[key]
    }
    const value = layer[name as keyof LayerState]
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
      return value
    throw new Error(`Unsupported Layer property: ${name}`)
  }
  set(id: number, name: string, value: number | string): void {
    const layer = this.get(id)
    if (['name', 'hint'].includes(name)) {
      layer[name as 'name'] = String(value)
      if (name === 'hint') layer.showParentHint = false
      return
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value))
      throw new Error(`Invalid Layer.${name}`)
    if (name === 'neutralColor') layer.neutralColor = value >>> 0
    else if (name === 'width' || name === 'height')
      this.resize(
        id,
        name === 'width' ? value : layer.width,
        name === 'height' ? value : layer.height,
      )
    else if (name === 'imageWidth' || name === 'imageHeight')
      this.resizeImage(id, name === 'imageWidth' ? value : undefined, name === 'imageHeight' ? value : undefined)
    else if (name === 'imageLeft') this.imagePosition(id, value, undefined)
    else if (name === 'imageTop') this.imagePosition(id, undefined, value)
    else if (name === 'left' || name === 'top') {
      if (layer.primary && value !== 0) throw new TvpError('TVPCannotMovePrimary', [], 'The primary layer cannot move')
      layer[name] = value
    } else if (name === 'visible') {
      if (layer.primary && !value) throw new TvpError('TVPCannotSetPrimaryInvisible', [], 'The primary layer must remain visible')
      layer.visible = !!value
    } else if (name === 'opacity') {
      const opacity = value | 0
      if (layer.primary && opacity !== 255) throw new TvpError('TVPCannotSetPrimaryInvisible', [], 'The primary layer must remain opaque')
      layer.opacity = opacity
    } else if (name === 'type') {
      if (layer.type === value) return
      if (!imageTypes.has(value) && !noImageTypes.has(value))
        throw new Error(`Layer blend type ${value} is not implemented`)
      const color = neutralColor(value)
      if (imageTypes.has(value)) this.allocateImage(layer, color)
      else this.releaseImages(id)
      layer.type = value
      layer.neutralColor = color
    } else if (name === 'hasImage') {
      if (value && !imageTypes.has(layer.type))
        throw new TvpError('TVPLayerCannotHaveImage', [], 'This layer type cannot own an image')
      if (value) this.allocateImage(layer)
      else this.releaseImages(id)
    } else if (name === 'order' || name === 'absolute') this.order(id, value, name === 'absolute')
    else if (name === 'absoluteOrderMode') {
      if (value && !layer.absoluteOrderMode)
        layer.children.forEach((id, index) => {
          this.get(id).absolute = index
        })
      layer.absoluteOrderMode = !!value
    } else if (name.startsWith('clip')) {
      const clip = { ...this.bitmap(id).clip },
        key = { clipLeft: 'x', clipTop: 'y', clipWidth: 'width', clipHeight: 'height' }[name] as
          keyof Rect | undefined
      if (!key) throw new Error(`Invalid Layer.${name}`)
      clip[key] = value
      this.bitmap(id).setClip(clip)
    } else if (
      [
        'enabled',
        'focusable',
        'joinFocusChain',
        'holdAlpha',
        'cached',
        'callOnPaint',
        'showParentHint',
        'useAttention',
        'imageModified',
      ].includes(name)
    )
      layer[name as 'enabled'] = !!value
    else if (
      [
        'face',
        'hitType',
        'hitThreshold',
        'cursor',
        'attentionLeft',
        'attentionTop',
        'imeMode',
      ].includes(name)
    ) {
      if (name === 'face' && ![0, 1, 2, 3, 4, 128].includes(value))
        throw new Error('Invalid drawing face')
      layer[name as 'face'] = value
    } else throw new Error(`Unsupported Layer property: ${name}`)
  }
  validateParent(id: number, parent: number): void {
    const layer = this.get(id)
    if (parent === id) throw new TvpError('TVPCannotSetParentSelf', [], 'A Layer cannot be its own parent')
    if (layer.primary) throw new Error('The primary layer cannot be reparented')
    if (parent && this.get(parent).managerId !== layer.managerId)
      throw new TvpError('TVPCannotMoveToUnderOtherPrimaryLayer', [], 'Cannot move a Layer under another primary layer')
    for (
      let item = parent ? this.get(parent) : undefined, depth = 0;
      item;
      item = item.parent ? this.get(item.parent) : undefined
    ) {
      if (item.id === id) throw new Error('Cyclic layer hierarchy')
      if (++depth > 64) throw new Error('Layer depth limit exceeded')
    }
  }
  reparent(id: number, parent: number): void {
    this.validateParent(id, parent)
    const layer = this.get(id)
    this.detachFromParent(layer)
    layer.parent = parent
    if (parent) this.addChild(this.get(parent), layer)
  }
  order(id: number, index: number, absolute = false): void {
    const layer = this.get(id)
    if (!layer.parent) throw new TvpError('TVPCannotMovePrimaryOrSiblingless', [], 'This layer has no siblings')
    const parent = this.get(layer.parent)
    this.set(parent.id, 'absoluteOrderMode', Number(absolute))
    const children = parent.children, from = children.indexOf(id)
    let to = Math.max(0, Math.min(children.length - 1, index))
    if (absolute) {
      const first = children.findIndex((child) => this.get(child).absolute >= index)
      to = first < 0 ? children.length : first
      if (from < to) to--
      layer.absolute = index
    }
    if (from === to) return
    children.splice(from, 1)
    children.splice(to, 0, id)
    parent.childrenRevision++
  }
  move(id: number, other: number, before: boolean): void {
    const layer = this.get(id),
      sibling = this.get(other)
    if (layer.parent) this.set(layer.parent, 'absoluteOrderMode', 0)
    if (!layer.parent || this.get(layer.parent).children.length <= 1)
      throw new TvpError('TVPCannotMovePrimaryOrSiblingless', [], 'This layer has no siblings')
    if (id === other || layer.parent !== sibling.parent)
      throw new TvpError('TVPCannotMoveNextToSelfOrNotSiblings', [], 'Layer ordering requires distinct siblings')
    const children = this.get(layer.parent).children,
      from = children.indexOf(id),
      target = children.indexOf(other)
    this.order(id, target + (before ? (from > target ? 1 : 0) : from < target ? -1 : 0))
  }
  image(id: number, pixels: Pixels, province?: Uint8Array): void {
    const layer = this.get(id)
    this.bitmap(id)
    dimension(pixels.width)
    dimension(pixels.height)
    if (pixels.data.length !== pixels.width * pixels.height * 4)
      throw new Error('Invalid RGBA image')
    if (province && province.length !== pixels.width * pixels.height)
      throw new Error('Invalid province plane')
    this.budgetReplacement(layer, pixels.data.length, province?.length ?? 0)
    const bitmap = new Bitmap(pixels.width, pixels.height)
    bitmap.writeBytes(pixels.data)
    const plane = province ? new ProvincePlane(pixels.width, pixels.height, province) : undefined
    layer.bitmap = bitmap
    layer.province = plane
    layer.provinceGeneration++
    // LoadImages calls InternalSetImageSize even though its new MainImage
    // already has these dimensions. SetImageSize's same-size early return
    // would leave the old display rectangle and offsets outside that image.
    layer.width = Math.min(layer.width, pixels.width)
    layer.height = Math.min(layer.height, pixels.height)
    layer.imageLeft = Math.max(layer.imageLeft, layer.width - pixels.width)
    layer.imageTop = Math.max(layer.imageTop, layer.height - pixels.height)
    layer.imageModified = true
    layer.revision++
  }
  /** VideoOvlImpl sizes each bound Layer, then assigns only MainImage.
   * Same-size frames keep the game's province hotspots and drawing clip;
   * a real size change uses the ordinary paired-plane resize semantics. */
  videoFrame(id: number, pixels: Pixels): void {
    const layer = this.get(id)
    this.bitmap(id)
    dimension(pixels.width); dimension(pixels.height)
    if (!pixels.width || !pixels.height || pixels.data.length !== pixels.width * pixels.height * 4)
      throw new Error('Invalid video RGBA image')
    this.resizeImage(id, pixels.width, pixels.height)
    this.resize(id, pixels.width, pixels.height)
    this.bitmap(id).writeBytes(pixels.data)
    layer.imageModified = true
    layer.revision++
  }
  provinceImage(id: number, province: Uint8Array): void {
    const layer = this.get(id),
      bitmap = this.bitmap(id)
    if (province.length !== bitmap.width * bitmap.height) throw new Error('Invalid province plane')
    this.budgetReplacement(layer, undefined, province.length)
    layer.province = new ProvincePlane(bitmap.width, bitmap.height, province)
    layer.provinceGeneration++
    layer.imageModified = true
  }
  beginImageLoad(id: number): LayerImageLoad {
    const layer = this.get(id),
      bitmap = this.bitmap(id)
    layer.provinceGeneration++
    return {
      layer,
      bitmap,
      generation: layer.provinceGeneration,
      pointRevision: layer.province?.pointRevision ?? 0,
      width: bitmap.width,
      height: bitmap.height,
      bitmapRevision: bitmap.revision,
    }
  }
  private imageLoadMatches(load: LayerImageLoad): boolean {
    return this.provinceLoadMatches(load) && load.bitmap.revision === load.bitmapRevision
  }
  private advanceImageLoad(load: LayerImageLoad): void {
    const bitmap = load.layer.bitmap!
    load.bitmap = bitmap
    load.width = bitmap.width
    load.height = bitmap.height
    load.bitmapRevision = bitmap.revision
    load.generation = load.layer.provinceGeneration
    load.pointRevision = load.layer.province?.pointRevision ?? 0
  }
  sizeImageLoad(load: LayerImageLoad, width: number, height: number): boolean {
    if (!this.imageLoadMatches(load)) return false
    dimension(width); dimension(height)
    if (!width || !height) throw new Error('Invalid image load dimensions')
    const layer = load.layer
    this.budgetReplacement(layer, width * height * 4)
    const bitmap = new Bitmap(width, height, 0)
    // Native Recreate changes the pixel allocation only. Layer clip, display
    // rectangle, province, offsets and ImageModified survive a decoder error.
    bitmap.clip = { ...load.bitmap.clip }
    layer.bitmap = bitmap
    layer.revision++
    this.advanceImageLoad(load)
    return true
  }
  rowImageLoad(load: LayerImageLoad, y: number, rgba: Uint8Array): boolean {
    if (!this.imageLoadMatches(load)) return false
    if (!Number.isInteger(y) || y < 0 || y >= load.height || rgba.length !== load.width * 4)
      throw new Error('Invalid image load row')
    load.bitmap.writeBytes(rgba, y * load.width * 4)
    this.advanceImageLoad(load)
    return true
  }
  mainImageLoad(load: LayerImageLoad, pixels: Pixels): boolean {
    if (!this.imageLoadMatches(load)) return false
    const layer = load.layer
    dimension(pixels.width); dimension(pixels.height)
    if (!pixels.width || !pixels.height || pixels.data.length !== pixels.width * pixels.height * 4)
      throw new Error('Invalid RGBA image')
    this.budgetReplacement(layer, pixels.data.length, this.provinceResizeBytes(layer, pixels.width, pixels.height))
    const province = this.resizedProvince(layer, pixels.width, pixels.height)
    const bitmap = new Bitmap(pixels.width, pixels.height, 0)
    bitmap.writeBytes(pixels.data)
    layer.bitmap = bitmap
    layer.province = province
    layer.provinceGeneration++
    // InternalSetImageSize/ChangeImageSize runs after normal processing and
    // before the province attempt, including its clip reset and modified flag.
    layer.width = Math.min(layer.width, pixels.width)
    layer.height = Math.min(layer.height, pixels.height)
    layer.imageLeft = Math.max(layer.imageLeft, layer.width - pixels.width)
    layer.imageTop = Math.max(layer.imageTop, layer.height - pixels.height)
    layer.imageModified = true
    layer.revision++
    this.advanceImageLoad(load)
    return true
  }
  failImageLoadProvince(load: LayerImageLoad): boolean {
    if (!this.imageLoadMatches(load)) return false
    load.layer.province = undefined
    load.layer.provinceGeneration++
    load.layer.imageModified = true
    this.advanceImageLoad(load)
    return true
  }
  finishImageLoad(load: LayerImageLoad, pixels: Pixels, province?: Uint8Array): boolean {
    if (!this.imageLoadMatches(load)) return false
    this.image(load.layer.id, pixels, province)
    return true
  }
  beginProvinceImage(id: number): ProvinceImageLoad {
    const layer = this.get(id),
      bitmap = this.bitmap(id)
    this.budgetReplacement(layer, undefined, layer.province ? this.provinceResizeBytes(layer, bitmap.width, bitmap.height) : bitmap.width * bitmap.height)
    const province = layer.province
      ? this.resizedProvince(layer, bitmap.width, bitmap.height)!
      : new ProvincePlane(bitmap.width, bitmap.height)
    layer.province = province
    layer.provinceGeneration++
    layer.imageModified = true
    return {
      layer,
      bitmap,
      generation: layer.provinceGeneration,
      pointRevision: province.pointRevision,
      width: bitmap.width,
      height: bitmap.height,
    }
  }
  private provinceLoadMatches(load: ProvinceImageLoad): boolean {
    return (
      this.layers.get(load.layer.id) === load.layer &&
      load.layer.provinceGeneration === load.generation &&
      // Only the receiver sets imageModified, but a point written by any
      // sharing peer also invalidates older in-flight loads.
      (load.layer.province?.pointRevision ?? 0) === load.pointRevision &&
      load.layer.bitmap === load.bitmap &&
      load.bitmap.width === load.width &&
      load.bitmap.height === load.height
    )
  }
  finishProvinceImage(load: ProvinceImageLoad, province: Uint8Array): boolean {
    if (!this.provinceLoadMatches(load)) return false
    this.provinceImage(load.layer.id, province)
    return true
  }
  failProvinceImage(load: ProvinceImageLoad): boolean {
    if (!this.provinceLoadMatches(load)) return false
    load.layer.province = undefined
    load.layer.provinceGeneration++
    load.layer.imageModified = true
    return true
  }
  assignImages(id: number, source: number): boolean {
    const layer = this.get(id),
      sourceLayer = this.get(source),
      bitmap = sourceLayer.bitmap
    if (!bitmap) {
      const province = id === source ? undefined : sourceLayer.province
      if (province?.hasMutableView) this.budgetReplacement(layer, 0, province.bytes)
      const replacement = province?.share(this.beforeCopy)
      this.releaseImages(id)
      layer.province = replacement
      return true
    }
    const changed = layer.bitmap?.readPixels !== bitmap.readPixels
    const sourceProvince = sourceLayer.province
    // InternalSetImageSize sets width before height. Shrinking both makes
    // ImageLayerSizeChanged expand the assigned image to the old height,
    // then shrink it again. The retained rectangle is an independent copy.
    const snapshot = changed && layer.width > bitmap.width && layer.height > bitmap.height
    const provinceChanged = sourceProvince
      ? snapshot || !sourceProvince.sharesPointsWith(layer.province)
      : !!layer.province
    if ((changed && bitmap.hasMutableView) || (provinceChanged && sourceProvince?.hasMutableView)) {
      const mainBytes = changed ? (bitmap.hasMutableView ? bitmap.bytes : 0) : undefined
      const provinceBytes = provinceChanged ? (sourceProvince?.hasMutableView ? sourceProvince.bytes : 0) : undefined
      this.budgetReplacement(layer, mainBytes, provinceBytes)
    }
    const dest = changed ? bitmap.share(this.beforeCopy) : layer.bitmap!
    const province = provinceChanged ? sourceProvince?.share(this.beforeCopy, snapshot) : layer.province
    layer.bitmap = dest
    layer.province = province
    dest.resetClip()
    if (changed || provinceChanged) layer.provinceGeneration++
    layer.imageModified = true
    if (!changed) return false
    // InternalSetImageSize keeps the destination geometry when it still fits,
    // otherwise shrinking the display and moving its viewport inside the image.
    layer.width = Math.min(layer.width, dest.width)
    layer.height = Math.min(layer.height, dest.height)
    layer.imageLeft = Math.max(layer.imageLeft, layer.width - dest.width)
    layer.imageTop = Math.max(layer.imageTop, layer.height - dest.height)
    layer.revision++
    return true
  }
  face(id: number): number {
    const layer = this.get(id)
    return layer.face === 128 ? autoFace(layer.type) : layer.face
  }
  fill(id: number, rect: Rect, color: number): boolean {
    const layer = this.get(id),
      target = intersect(this.clip(layer), rect)
    // Native FillRect clips before looking for the plane it would write.
    if (!target.width || !target.height) return false
    const face = this.face(id)
    if (face === 3) {
      this.fillProvince(layer, target, color)
      return true
    }
    const bitmap = this.bitmap(id)
    // Other main-image fill faces treat the complete value as raw ARGB.
    if (face === 1 && layer.holdAlpha) color = this.systemColors.toActualColor(color)
    if (bitmap.fill(rect, color, face, layer.holdAlpha)) layer.imageModified = true
    return true
  }
  private fillProvince(layer: LayerState, rect: Rect, color: number): void {
    const value = color & 255
    const plane = value ? this.allocateProvince(layer) : layer.province
    if (!plane) return
    if (
      !value &&
      rect.x === 0 &&
      rect.y === 0 &&
      rect.width === plane.width &&
      rect.height === plane.height
    ) {
      layer.province = undefined
      layer.provinceGeneration++
      layer.imageModified = true
    } else if (plane.fill(rect, value)) {
      layer.provinceGeneration++
      layer.imageModified = true
    }
  }
  textOpacity(id: number, opacity: number): number {
    // Check before FontService can resolve a file or ask the glyph backend.
    this.bitmap(id)
    return textOpacity(this.face(id), opacity)
  }
  composite(id: number, image: Pixels, left: number, top: number, opacity = 255, native65 = false): boolean {
    const layer = this.get(id),
      bitmap = this.bitmap(id),
      face = this.face(id)
    const drawn = bitmap.composite(
      image,
      Math.trunc(left),
      Math.trunc(top),
      face,
      opacity,
      layer.holdAlpha,
      native65,
    )
    if (drawn) layer.imageModified = true
    return drawn
  }
  color(id: number, rect: Rect, color: number, opacity: number): boolean
  color(id: number, rect: Rect, color: number, opacity: number, threads: DrawingThreads): boolean | Promise<boolean>
  color(id: number, rect: Rect, color: number, opacity: number, threads?: DrawingThreads): boolean | Promise<boolean> {
    const layer = this.get(id),
      face = this.face(id),
      target = intersect(this.clip(layer), rect)
    if (!target.width || !target.height) return false
    if (face === 3) {
      this.fillProvince(layer, target, color)
      return true
    }
    const bitmap = this.bitmap(id)
    if (face === 2) {
      // Stock Layer::ColorRect passes (color & 0xff) || ImageModified to
      // FillMask. The Boolean result is the new mask byte, including at opa=0.
      const mask = (color & 0xff) !== 0 || layer.imageModified ? 1 : 0
      layer.imageModified = bitmap.color(target, mask, opacity, face)
      return true
    }
    if (face === 1 || (face === 0 && opacity > 0) || (face === 4 && opacity >= 0))
      color = this.systemColors.toActualColor(color)
    const pending = threads?.color(bitmap, target, color, opacity, face)
    if (pending) return pending.then(written => {
      if (layer.bitmap !== bitmap || this.layers.get(id) !== layer) throw new Error('Color layer changed during drawing')
      if (written) layer.imageModified = true
      return true
    })
    if (bitmap.color(target, color, opacity, face)) layer.imageModified = true
    return true
  }
  copy(id: number, left: number, top: number, source: number, rect: Rect,
    kind: 'normal' | 'piled' = 'normal'): boolean {
    const layer = this.get(id)
    // The source must still be a live Layer even when no pixels are requested.
    const sourceLayer = this.get(source)
    const target = intersect(this.clip(layer), {
      x: left,
      y: top,
      width: rect.width,
      height: rect.height,
    })
    if (!target.width || !target.height) return false
    // Only the destination clip participates in this preflight. Missing main
    // images still throw before the bitmap clips against source dimensions.
    // A leaf PiledCopy always transfers RGB and mask, regardless of either
    // Layer's face, holdAlpha, visibility or opacity.
    const face = kind === 'piled' ? 0 : this.face(id)
    const clippedSource = {
      x: rect.x + target.x - left,
      y: rect.y + target.y - top,
      width: target.width,
      height: target.height,
    }
    // Layer clips the destination before BaseBitmap tests for AssignBitmap.
    // A source extending beyond its own bounds must still take the copy path.
    const atOrigin = !target.x && !target.y && !clippedSource.x && !clippedSource.y
    if (face === 3) {
      if (!sourceLayer.province) {
        // This uses the adjusted source rectangle in the original engine,
        // rather than the destination point. A missing plane is not allocated.
        if (layer.province?.fill(clippedSource, 0)) layer.provinceGeneration++
        layer.imageModified = true
      } else {
        const sourcePlane = sourceLayer.province, dest = layer.province
        if (atOrigin && target.width === sourcePlane.width && target.height === sourcePlane.height &&
            target.width === (dest?.width ?? layer.bitmap?.width ?? layer.width) &&
            target.height === (dest?.height ?? layer.bitmap?.height ?? layer.height) &&
            !sourcePlane.hasMutableView && !dest?.hasMutableView) {
          // Stock 8-bit SetPoint writes through this assignment until a bulk
          // edit or an explicit independProvinceImage severs it.
          if (!sourcePlane.sharesPointsWith(dest)) layer.province = sourcePlane.share(this.beforeCopy)
          layer.provinceGeneration++
          layer.imageModified = true
        } else if (this.allocateProvince(layer).copy(sourcePlane, target.x, target.y, clippedSource)) {
          layer.provinceGeneration++
          layer.imageModified = true
        }
      }
      return true
    }
    const dest = this.bitmap(id), input = this.sourceBitmap(source)
    const full = atOrigin && target.width === input.width && target.height === input.height &&
      face !== 2 && !(face === 1 && layer.holdAlpha)
    if ((full && dest.assignBitmap(input, this.beforeCopy)) ||
        dest.copy(input, left, top, rect, face, layer.holdAlpha))
      layer.imageModified = true
    // Native requests an update for this destination even when the source
    // bitmap clips the actual transfer to empty. This is not imageModified.
    return true
  }
  setPixel(
    id: number,
    x: number,
    y: number,
    value: number,
    plane: 'main' | 'mask' | 'province',
  ): boolean {
    const layer = this.get(id)
    if (plane === 'province') {
      // Allocate even for zero and before the saved Layer clip is inspected.
      const province = this.allocateProvince(layer),
        clip = this.clip(layer)
      if (x < clip.x || y < clip.y || x >= clip.x + clip.width || y >= clip.y + clip.height)
        return false
      province.setPixel(x, y, value, this.beforeProvincePoint)
      layer.provinceGeneration++
      layer.imageModified = true
      return true
    }
    const bitmap = this.bitmap(id)
    if (plane === 'main') {
      const clip = bitmap.clip
      if (!(x >= clip.x && y >= clip.y && x < clip.x + clip.width && y < clip.y + clip.height))
        return false
      value = this.systemColors.toActualColor(value)
    }
    const written = bitmap.setPixel(x, y, value, plane)
    if (written) layer.imageModified = true
    return written
  }
  getPixel(id: number, x: number, y: number, plane: 'main' | 'mask' | 'province'): number {
    const layer = this.get(id)
    return plane === 'province'
      ? (layer.province?.getPixel(x, y) ?? 0)
      : this.bitmap(id).getPixel(x, y, plane)
  }
  flip(id: number, horizontal: boolean): void {
    const layer = this.get(id), bitmap = this.bitmap(id), province = layer.province
    // Reserve for both writes only when both planes can accept the rectangle.
    // A smaller Province fails after MainImage flipped, before ImageModified
    // and Update. It does not need an independent pixel allocation.
    if (province && bitmap.width <= province.width && bitmap.height <= province.height)
      this.budget((this.owners(bitmap.readPixels.data) > 1 ? bitmap.bytes : 0) +
        (this.owners(province.readData) > 1 ? province.bytes : 0))
    bitmap.flip(horizontal)
    province?.flip(horizontal, bitmap.width, bitmap.height)
    layer.provinceGeneration++
    layer.imageModified = true
  }
  *hitCandidates(
    x: number,
    y: number,
    origin?: number,
    excludeSelf = false,
  ): Generator<{ id: number; x: number; y: number }> {
    const tree = this
    function* visit(
      id: number,
      x: number,
      y: number,
    ): Generator<{ id: number; x: number; y: number }> {
      if (!tree.has(id)) return
      const layer = tree.get(id)
      if (!layer.visible || x < 0 || y < 0 || x >= layer.width || y >= layer.height) return
      for (const child of tree.visitChildren(id, true)) {
        const item = tree.get(child)
        yield* visit(child, x - item.left, y - item.top)
      }
      if (!tree.has(id)) return
      if (excludeSelf && id === origin) return
      const ix = Math.floor(x - layer.imageLeft),
        iy = Math.floor(y - layer.imageTop),
        bitmap = layer.bitmap
      const inImage = bitmap && ix >= 0 && iy >= 0 && ix < bitmap.width && iy < bitmap.height
      // _HitTestNoVisibleCheck filters only htProvince and htMask. Other
      // stored values reach the same rectangular onHitTest callback.
      if (layer.hitType === 1 && !(layer.province?.getPixel(ix, iy) ?? 0)) return
      if (layer.hitType === 0 && (bitmap
        ? !inImage || bitmap.getPixel(ix, iy, 'mask') < layer.hitThreshold
        : layer.hitThreshold > 0)) return
      yield { id, x, y }
    }
    if (origin !== undefined) {
      let layer = this.get(origin)
      while (layer.parent) {
        x = (x + layer.left) | 0
        y = (y + layer.top) | 0
        layer = this.get(layer.parent)
      }
      // A detached layer retains its manager. As in GetMostFrontChildAt,
      // its local coordinates still address that manager's current primary.
      const primary = this.primaries.get(layer.managerId)
      if (primary) yield* visit(primary.id, x, y)
      return
    }
    for (const layer of [...this.layers.values()].reverse())
      if (layer.primary) yield* visit(layer.id, x, y)
  }
  hitTest(
    x: number,
    y: number,
    root?: number,
    excludeSelf = false,
    getDisabled = false,
  ): { id: number; x: number; y: number } | undefined {
    for (const hit of this.hitCandidates(x, y, root, excludeSelf))
      return getDisabled || this.property(hit.id, 'nodeEnabled') ? hit : undefined
  }
  destroy(id: number): void {
    this.detach(id)
    this.layers.delete(id)
  }
  /** Detach raw tree edges while keeping image/font data available to the
   * remaining native invalidation callbacks. Children remain valid. */
  detach(id: number): void {
    const layer = this.get(id)
    layer.managerDetached = true
    this.detachFromParent(layer)
    this.childVisits.get(id)?.slots.fill(0)
    for (const child of layer.children) this.get(child).parent = 0
    if (layer.primary) {
      this.primaries.delete(layer.managerId)
      this.managerVersion++
    }
    layer.primary = false
    layer.children = []
    layer.childrenRevision++
  }
  invalidateChildren(id: number): void {
    this.get(id).childrenRevision++
  }
  inspect(): { layers: number; bitmapBytes: number } {
    const seen = new Set<Uint8Array>()
    for (const layer of this.layers.values()) {
      if (layer.bitmap) seen.add(layer.bitmap.readPixels.data)
      if (layer.province) seen.add(layer.province.readData)
    }
    let bitmapBytes = 0
    for (const data of seen) bitmapBytes += data.length
    return { layers: this.layers.size, bitmapBytes }
  }
  clear(): void {
    this.layers.clear()
    this.childVisits.clear()
    this.primaries.clear()
    this.managerVersion++
    this.initialImage = undefined
  }
}
