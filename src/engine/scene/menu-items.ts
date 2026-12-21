import {
  isScriptObject,
  scriptList,
  type ScriptList,
  type ScriptObject,
  type ScriptRuntime,
  type ScriptValue,
  type ScriptWeakObject,
} from '../script/runtime.ts'
import { TvpError } from '../system/tvp-error.ts'
import { MenuTree } from './menus.ts'
import type { WindowRecord, WindowService } from './windows.ts'

export interface MenuRecord {
  readonly id: number
  readonly view: number
  readonly owner: ScriptWeakObject
  readonly hasScriptOwner: boolean
  readonly window?: WindowRecord
  /** Wrappers of one window share the platform menu, but GetCaption
   * returns the string assigned to this particular script object. */
  windowCaption?: string
  parent?: MenuRecord
  parentSlot?: number
  /** Keys address private native references. Map iteration preserves registration
   * order even when a newly added item reuses an earlier child's slot. */
  readonly children: Map<number, MenuRecord>
  readonly freeSlots: number[]
  closing: boolean
  finished: boolean
}

/** The native MenuItem instance holds action and child references.
 * Host records keep only weak owners and display/registration metadata. */
export class MenuService {
  private records = new Map<number, MenuRecord>()
  private views = new Map<number, MenuRecord>()
  private next = 1
  constructor(
    private readonly objects: ScriptRuntime,
    private readonly tree: MenuTree,
    private readonly windows: WindowService,
    private readonly cancel: (source: MenuRecord) => void,
  ) {}
  get count(): number {
    return this.records.size
  }
  create(owner: ScriptObject, captionOrWindow: ScriptValue, hasScriptOwner: boolean): number {
    let window: WindowRecord | undefined
    if (typeof captionOrWindow === 'object') {
      if (!isScriptObject(captionOrWindow)) throw new TvpError('TVPSpecifyWindow')
      const id = this.objects.nativeLifetimeIdentifier(captionOrWindow, 'Window.invalidate')
      if (id === undefined) throw new TvpError('TVPSpecifyWindow')
      window = this.windows.get(id)
      if (window.finished || window.closing) throw new Error('Window has been invalidated')
    }
    if (this.records.size >= 4096) throw new Error('Menu item budget exceeded')
    const id = this.next++,
      createdView = !window?.menu,
      view = window?.menu || this.tree.create(window ? '' : String(captionOrWindow ?? ''))
    let observation: ScriptWeakObject | undefined
    try {
      observation = this.objects.observe(owner, () => this.finish(id))
      const item: MenuRecord = {
        id,
        view,
        owner: observation,
        hasScriptOwner,
        window,
        windowCaption: window ? '' : undefined,
        children: new Map(),
        freeSlots: [],
        closing: false,
        finished: false,
      }
      this.records.set(id, item)
      if (window) {
        this.tree.setRoot(view, window.id)
        window.menu = view
      } else this.views.set(view, item)
      return id
    } catch (error) {
      if (observation) this.objects.unobserve(observation)
      this.records.delete(id)
      if (createdView && this.tree.has(view)) this.tree.detach(view)
      throw error
    }
  }
  get(id: number): MenuRecord {
    const item = this.records.get(id)
    if (!item || item.finished) throw new Error('MenuItem has been invalidated')
    return item
  }
  byView(id: number): MenuRecord | undefined {
    return this.views.get(id)
  }
  windowByView(id: number): WindowRecord | undefined {
    const windowId = this.tree.windowId(id)
    if (windowId === undefined) return
    return this.windows.registered().find((window) => window.id === windowId)
  }
  private slots(item: MenuRecord) {
    // Snapshot only indices. A finalizer can remove a later child, so the
    // native instance reads each child only when it reaches that slot.
    return scriptList(Array.from(item.children.keys(), slot => BigInt(slot)))
  }
  order(id: number): ScriptList {
    return this.slots(this.get(id))
  }
  read(id: number, property: string): string | number | boolean {
    const item = this.get(id)
    switch (property) {
      case 'caption':
        return item.windowCaption ?? this.tree.get(item.view).caption
      case 'checked': case 'enabled': case 'group': case 'radio': case 'shortcut': case 'visible':
        return this.tree.get(item.view)[property]
      default:
        throw new Error('Unsupported menu property')
    }
  }
  set(id: number, property: string, next: string | number): void {
    const item = this.get(id)
    // Only a native root MenuItem forwards visibility to the Window menu bar.
    // Children and unattached menus retain their ordinary visibility setter.
    if (property === 'visible' && item.window) item.window.state.assertWindowed()
    this.tree.set(item.view, property, next)
    if (property === 'caption' && item.window) item.windowCaption = String(next)
  }
  relation(id: number, relation: string): ScriptValue {
    let item = this.get(id)
    if (relation === 'window')
      return item.window && !item.window.finished ? item.window.owner : null
    if (relation === 'parent')
      return item.parent?.hasScriptOwner && !item.parent.finished ? item.parent.owner : null
    if (relation !== 'root') throw new Error('Unknown menu relation')
    while (item.parent && !item.parent.finished) item = item.parent
    return item.hasScriptOwner ? item.owner : null
  }
  insert(parentId: number, childId: number, index?: number): ScriptValue {
    const parent = this.get(parentId),
      child = this.records.get(childId)
    if (!child || !this.tree.has(child.view) || !this.tree.has(parent.view)) return null
    if (parent.closing || child.closing) throw new Error('Cannot insert a menu during invalidation')
    if (child.window) throw new Error('Cannot reparent the window menu')
    const oldParent = child.parent, oldSlot = child.parentSlot
    if (oldParent !== parent && parent.children.size >= 65536)
      throw new Error('Menu registration budget exceeded')
    this.tree.insert(parent.view, child.view, index ?? this.tree.get(parent.view).children.length)
    // Moving the visual index does not change native registration order/cache.
    if (oldParent === parent) return null
    if (oldParent && oldSlot !== undefined) this.unregister(oldParent, oldSlot)
    const slot = parent.freeSlots.pop() ?? parent.children.size
    parent.children.set(slot, child)
    child.parent = parent
    child.parentSlot = slot
    return scriptList([BigInt(slot), oldParent?.owner ?? null, BigInt(oldSlot ?? -1)])
  }
  remove(parentId: number, childId: number): ScriptValue {
    const parent = this.get(parentId),
      child = this.records.get(childId)
    // Native Remove guards the platform pointer before consulting membership.
    if (!child || !this.tree.has(child.view) || !this.tree.has(parent.view)) return null
    this.tree.remove(parent.view, child.view)
    const slot = child.parentSlot
    if (child.parent !== parent || slot === undefined) return null
    this.unregister(parent, slot)
    return BigInt(slot)
  }
  index(id: number, index?: number): number {
    const item = this.get(id),
      node = this.tree.get(item.view)
    if (!node.parent) {
      if (index !== undefined) throw new Error('MenuItem has no parent')
      return -1
    }
    if (index !== undefined) this.tree.insert(node.parent, item.view, index)
    return this.tree.get(node.parent).children.indexOf(item.view)
  }
  invalidate(id: number): ScriptList {
    const item = this.records.get(id)
    if (!item || item.finished) return scriptList([])
    item.closing = true
    this.cancel(item)
    return this.slots(item)
  }
  abort(id: number): void {
    const item = this.records.get(id)
    if (item) item.closing = false
  }
  private unregister(parent: MenuRecord, slot: number): void {
    const child = parent.children.get(slot)
    if (!child) return
    if (child.parent === parent) {
      child.parent = undefined
      child.parentSlot = undefined
    }
    parent.children.delete(slot)
    if (parent.children.size) parent.freeSlots.push(slot)
    else parent.freeSlots.length = 0
  }
  releaseSlot(id: number, slot: number): void {
    const item = this.records.get(id)
    if (item?.closing) this.unregister(item, slot)
  }
  finish(id: number): ScriptList | undefined {
    const item = this.records.get(id)
    if (!item) return
    item.finished = true
    this.records.delete(id)
    this.cancel(item)
    // A registered script owner remains accessible through children
    // after explicit invalidation. An ownerless entry holds no such
    // reference, and must free its registration when the command dies.
    const parent = item.parent, slot = item.parentSlot
    let removed: ScriptList | undefined
    if (!item.hasScriptOwner && parent && slot !== undefined) {
      this.unregister(parent, slot)
      removed = scriptList([parent.owner, BigInt(slot)])
    }
    item.parent = undefined
    item.parentSlot = undefined
    for (const child of item.children.values()) if (child.parent === item) {
      child.parent = undefined
      child.parentSlot = undefined
    }
    item.children.clear()
    item.freeSlots.length = 0
    if (!item.window) {
      this.views.delete(item.view)
      if (this.tree.has(item.view)) this.tree.detach(item.view)
    }
    this.objects.unobserve(item.owner)
    return removed
  }
  disconnectWindow(window: WindowRecord): void {
    for (const item of this.records.values()) {
      if (item.window === window) this.cancel(item)
    }
    if (window.menu && this.tree.has(window.menu)) this.tree.detach(window.menu)
  }
  dispose(): void {
    for (const id of this.records.keys()) this.finish(id)
  }
}
