import test from 'node:test'
import assert from 'node:assert/strict'
import { BrowserInput } from '../../src/backends/input/browser.ts'
import { BrowserInputCoordinator, type BrowserInputCoordinatorOptions } from '../../src/backends/input/coordinator.ts'
import type { BrowserDropTree } from '../../src/protocol/storage-drop.ts'
import type { InputPacket, InputView, PhysicalPointerScreen } from '../../src/engine/ports/input.ts'
import { WindowState } from '../../src/engine/scene/window.ts'
import { initialWindowGeometry } from '../../src/engine/scene/window-geometry.ts'
import { releaseEdges } from '../helpers/mouse-release-edges.ts'
import type { BrowserGamepadSource } from '../../src/backends/input/gamepad-browser.ts'
import { gamepadSource } from '../helpers/gamepad-source.ts'
import type { MouseKeyClock } from '../../src/engine/input/mouse-key.ts'

// This fixture exercises event observation and asynchronous scheduling, not browser
// layout or trusted pointer capture. Those remain covered by browser acceptance.
function dom() {
  const previous = ['window', 'document'].map((name) =>
    Object.getOwnPropertyDescriptor(globalThis, name),
  )
  const page = new EventTarget(),
    textareas: Element[] = [],
    document = Object.assign(new EventTarget(), {
      activeElement: undefined as Element | undefined,
      createElement: () => {
        const element = new Element()
        textareas.push(element)
        return element
      },
    })
  class Element extends EventTarget {
    style: Record<string, string> = {}
    dataset: Record<string, string> = {}
    className = ''
    innerHTML = ''
    value = ''
    inputMode = ''
    lang = ''
    offsetLeft = 0
    offsetTop = 0
    clientWidth = 800
    clientHeight = 600
    removed = false
    captures = new Set<number>()
    children: Element[] = []
    parentElement?: Element
    append(...elements: Element[]): void {
      for (const element of elements) {
        this.children.push(element)
        element.parentElement = this
      }
    }
    contains(target: unknown): boolean {
      return this === target || this.children.some((child) => child.contains(target))
    }
    setAttribute(_name: string, _value: string): void {}
    removeAttribute(name: string): void {
      if (name === 'inputmode') this.inputMode = ''
      if (name === 'lang') this.lang = ''
    }
    focus(): void {
      if (document.activeElement === this) return
      const previous = document.activeElement
      document.activeElement = this
      const blur = new Event('blur')
      Object.assign(blur, { relatedTarget: this })
      previous?.dispatchEvent(blur)
      this.dispatchEvent(new Event('focus'))
      if (document.activeElement === this) {
        const focus = new Event('focusin')
        Object.defineProperty(focus, 'target', { value: this })
        document.dispatchEvent(focus)
      }
    }
    remove(): void {
      this.removed = true
      if (document.activeElement === this) document.activeElement = undefined
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }
    }
    hasPointerCapture(id: number): boolean {
      return this.captures.has(id)
    }
    setPointerCapture(id: number): void {
      this.captures.add(id)
    }
    releasePointerCapture(id: number): void {
      this.captures.delete(id)
    }
  }
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: page },
    document: { configurable: true, value: document },
  })
  const dispatch = (
    target: EventTarget,
    type: string,
    properties: Record<string, unknown> = {},
  ) => {
    const event = new Event(type, { cancelable: true })
    Object.assign(event, properties)
    target.dispatchEvent(event)
    return event
  }
  return {
    canvas: () => new Element(),
    textareas,
    page,
    document,
    dispatch,
    key: (target: EventTarget, key: string, down = true) =>
      dispatch(target, down ? 'keydown' : 'keyup', {
        key,
        code: `Key${key.toUpperCase()}`,
        keyCode: key.toUpperCase().charCodeAt(0),
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        repeat: false,
        isComposing: false,
      }),
    mouse: (target: Element, type: string, buttons: number, x: number) => {
      const event = new Event(type, { cancelable: true })
      Object.assign(event, {
        buttons,
        button: 0,
        clientX: x,
        clientY: 10,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        detail: 1,
      })
      Object.defineProperty(event, 'target', { value: target })
      target.dispatchEvent(event)
      page.dispatchEvent(event)
    },
    restore: () => {
      for (const [index, name] of ['window', 'document'].entries()) {
        if (previous[index]) Object.defineProperty(globalThis, name, previous[index]!)
        else Reflect.deleteProperty(globalThis, name)
      }
    },
  }
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

test('only the primary mouse button synthesizes VCL Click and DblClick while all buttons retain down/up', async () => {
  const env = dom(), canvas = env.canvas(), packets: InputPacket[] = [], errors: unknown[] = [],
    coordinator = new BrowserInputCoordinator(async (packet) => { packets.push(packet) }, async () => {},
      () => {}, (error) => errors.push(error), { gamepad: false })
  const mouse = (type: 'mousedown' | 'mouseup', button: number, buttons: number, detail: number, x = 80) => {
    const event = new Event(type, { cancelable: true })
    Object.assign(event, { button, buttons, detail, clientX: x, clientY: 40,
      shiftKey: false, ctrlKey: false, altKey: false })
    Object.defineProperty(event, 'target', { value: canvas })
    env.page.dispatchEvent(event)
    canvas.dispatchEvent(event)
  }
  try {
    coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    coordinator.setInput(101, inputView()); canvas.focus(); await settle()
    for (const [domButton, mask, tvpButton, shift] of [[0, 1, 0, 8], [1, 4, 2, 32],
      [2, 2, 1, 16], [3, 8, 3, 256], [4, 16, 4, 512], [5, 32, 0, 0]] as const) {
      for (const detail of [0, 1, 2]) {
        packets.length = 0
        mouse('mousedown', domButton, mask, detail)
        mouse('mouseup', domButton, 0, detail)
        await settle()
        const observed = packets.flatMap((packet) => packet.type === 'down' || packet.type === 'up'
          ? [[packet.type, packet.button, packet.shift, packet.clicks, packet.clickPaintBoxPoint]] : [])
        const double = domButton === 0 && detail === 2,
          clicks = domButton === 0 && !double ? detail || 1 : 0
        assert.deepEqual(observed, [
          ['down', tvpButton, shift | (double ? 64 : 0), double ? 2 : 0, double ? { x: 80, y: 40 } : undefined],
          ['up', tvpButton, 0, clicks, clicks ? { x: 80, y: 40 } : undefined],
        ])
        assert(packets.every((packet) => packet.touchPrimary === undefined))
      }
    }
    // An extended DOM button may use the existing numeric fallback, but it
    // cannot consume a real primary press's pending Click.
    packets.length = 0
    mouse('mousedown', 0, 1, 1)
    mouse('mousedown', 5, 33, 2)
    mouse('mouseup', 5, 1, 2)
    mouse('mouseup', 0, 0, 1)
    await settle()
    assert.deepEqual(packets.flatMap((packet) => packet.type === 'up' ? [packet.clicks] : []), [0, 1])
    // The SDK observes DblClick before the second MouseDown, retaining the
    // first press even when the second sample moves one pixel.
    for (const x of [80, 81]) {
      mouse('mousedown', 0, 1, 1, 80); mouse('mouseup', 0, 0, 1, 80)
      await settle(); packets.length = 0
      mouse('mousedown', 0, 1, 2, x); mouse('mouseup', 0, 0, 2, 240)
      await settle()
      const up = packets.find(packet => packet.type === 'up')
      const down = packets.find(packet => packet.type === 'down')
      assert(up?.type === 'up')
      assert(down?.type === 'down')
      assert.equal(down.clicks, 2); assert.equal(down.x, x); assert.equal(down.shift, 72)
      assert.deepEqual(down.clickPaintBoxPoint, { x: 80, y: 40 })
      assert.equal(up.clicks, 0); assert.equal(up.x, 240); assert.equal(up.shift, 0)
      assert.equal(up.clickPaintBoxPoint, undefined)
    }
    // A host pause retires the previous gesture. A second-count event without
    // an admitted first press must not revive coordinates from that gesture.
    coordinator.setSuspended(true); coordinator.setSuspended(false)
    canvas.focus(); await settle(); packets.length = 0
    mouse('mousedown', 0, 1, 2, 81); mouse('mouseup', 0, 0, 2, 240)
    await settle()
    const resumedUp = packets.find(packet => packet.type === 'up')
    assert(resumedUp?.type === 'up')
    assert.equal(resumedUp.clicks, 2); assert.equal(resumedUp.x, 240)
    assert.equal(resumedUp.clickPaintBoxPoint, undefined)
    assert.deepEqual(errors, [])
  } finally { coordinator.close(); env.restore() }
})

for (const device of ['mouse', 'touch'] as const) test(`a ${device} release carries the original PaintBox click point across a view change`, async () => {
  const env = dom(), canvas = env.canvas(), packets: InputPacket[] = [],
    pointers: { x: number; y: number }[] = [], errors: unknown[] = [],
    coordinator = new BrowserInputCoordinator(async (packet) => { packets.push(packet) }, async () => {},
      (x, y) => { pointers.push({ x, y }) }, (error) => errors.push(error), { gamepad: false })
  try {
    canvas.clientWidth = 200; canvas.clientHeight = 100
    const view = { ...new WindowState().view(), width: 200, height: 100, visible: true,
      zoomNumer: 1, zoomDenom: 2, layerLeft: 3, layerTop: -3 }
    coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
    coordinator.setWindow(101, view); coordinator.setInput(101, inputView())
    canvas.focus(); await settle(); packets.length = 0; pointers.length = 0
    const contact = (phase: 'down' | 'move' | 'up', x: number) => {
      if (device === 'mouse') env.mouse(canvas, 'mouse' + phase, phase === 'up' ? 0 : 1, x)
      else env.dispatch(canvas, 'pointer' + phase, { pointerType: 'touch', pointerId: 4, isPrimary: true,
        clientX: x, clientY: 10, width: 2, height: 2 })
    }
    contact('down', 20); await settle()
    coordinator.setWindow(101, { ...view, zoomNumer: 2, zoomDenom: 3, layerLeft: -3, layerTop: 5 })
    contact('move', 150); contact('up', 150)
    await settle()
    const mouse = packets.filter((packet) => ['down', 'move', 'up'].includes(packet.type)), up = mouse.at(-1)!
    assert.deepEqual(mouse.map((packet) => packet.type), ['down', 'move', 'up'])
    assert.equal(mouse.find((packet) => packet.type === 'down')!.touchPrimary, device === 'touch' ? true : undefined)
    assert.deepEqual(mouse.find((packet) => packet.type === 'down')!.paintBoxPoint, { x: 18, y: 12 })
    assert.deepEqual(up.paintBoxPoint, { x: 152, y: 7 })
    assert.deepEqual(up.clickPaintBoxPoint, { x: 18, y: 12 })
    assert.deepEqual(pointers, [20, 150, 150].map(x => ({ x, y: 10 })))
    if (device === 'touch') assert.deepEqual(packets.flatMap((p) => 'id' in p ? [[p.type, p.x, p.y]] : []), [
      ['touchDown', 20, 10], ['touchMove', 150, 10], ['touchUp', 150, 10],
    ])
    assert.equal(packets.some((packet) => packet.type === 'click'), false)
    assert.equal(new Set(mouse.map((packet) => packet.pointerSequence)).size, mouse.length)
    assert.deepEqual(errors, [])
  } finally { coordinator.close(); env.restore() }
})

for (const device of ['mouse', 'touch'] as const)
  test(`${device} releases keep capture but only clicks inside the measured PaintBox survive`, async () => {
    const env = dom(), canvas = env.canvas(), packets: InputPacket[] = [], errors: unknown[] = [],
      coordinator = new BrowserInputCoordinator(async packet => { packets.push(packet) }, async () => {},
        () => {}, error => { errors.push(error) }, { gamepad: false })
    // Twice the client size on the page, with a caption and a left inset in
    // the outer window. Input measurements must remain viewport-local.
    canvas.clientWidth = 704; canvas.clientHeight = 424
    const view = (left = 16, width = 320) => ({
      ...new WindowState().view(), visible: true, layerLeft: left, layerTop: 16,
      geometry: { ...initialWindowGeometry(362, 240),
        viewport: { x: 5, y: 21, width: 352, height: 212 },
        paintBox: { x: 5 + left, y: 37, width, height: 180 } },
    })
    const point = (phase: 'down' | 'move' | 'up', x: number, y: number, detail = 1) => {
      const coords = { clientX: (x + 16) * 2, clientY: (y + 16) * 2 }
      if (device === 'touch') {
        env.dispatch(canvas, 'pointer' + phase, { ...coords, pointerType: 'touch', pointerId: 8,
          width: 4, height: 2, isPrimary: true })
      } else {
        const event = Object.assign(new Event('mouse' + phase, { cancelable: true }),
          { ...coords, detail, button: 0, buttons: phase === 'up' ? 0 : 1 })
        Object.defineProperty(event, 'target', { value: canvas })
        canvas.dispatchEvent(event)
        env.page.dispatchEvent(event)
      }
    }
    try {
      coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
      coordinator.setWindow(101, view()); coordinator.setInput(101, inputView())
      canvas.focus(); await settle()
      for (const { from, x, y, click } of releaseEdges) {
        packets.length = 0
        point('down', from, 30); point('move', x, y); point('up', x, y)
        await settle()
        const ups = packets.filter(p => p.type === 'up')
        assert.equal(ups.length, 1)
        const up = ups[0]!
        assert(up.type === 'up')
        assert.deepEqual(up.paintBoxPoint, { x, y })
        assert.equal(up.clicks, Number(click))
        assert.deepEqual(up.clickPaintBoxPoint, click ? { x: from, y: 30 } : undefined)
        assert.equal(packets.filter(p => p.type === 'touchUp').length, device === 'touch' ? 1 : 0)
      }
      // Returning inside is valid. Releasing after the picture has moved
      // uses its new bounds, even if another change follows immediately.
      packets.length = 0
      point('down', 40, 30, 3); point('move', 325, 8); point('up', 100, 60, 3)
      point('down', 150, 30); coordinator.setWindow(101, view(170, 130))
      point('up', 150, 30); coordinator.setWindow(101, view())
      point('down', -1, 10); point('up', 20, 30)
      point('down', 40, 30); point('up', -0.25, 50)
      point('down', 40, 30); point('up', 319.75, 40)
      await settle()
      assert.deepEqual(packets.flatMap(p => p.type === 'up' ? [[p.clicks, p.clickPaintBoxPoint]] : []),
        [[1, { x: 40, y: 30 }], [0, undefined], [0, undefined], [0, undefined], [1, { x: 40, y: 30 }]])
      // A zoomed, horizontally scrolled control starts 120 pixels to
      // the left of the viewport. Its last eight pixels are still beyond
      // the visible canvas. Capture is tested against the full control.
      const scrolled = view()
      scrolled.geometry.actualZoom = { numer: 3, denom: 2 }
      scrolled.geometry.paintBox = { x: 5 - 120, y: 21 + 24, width: 480, height: 180 }
      scrolled.geometry.scroll = { x: 144, y: 0, maxX: 152, maxY: 0 }
      coordinator.setWindow(101, scrolled)
      packets.length = 0
      point('down', 24, 30); point('up', 343, 30)
      point('down', 24, 30); point('up', 344, 30)
      point('down', 24, 30); point('up', 50, 7)
      await settle()
      assert.deepEqual(packets.flatMap(p => p.type === 'up' ? [[p.clicks, p.paintBoxPoint, p.clickPaintBoxPoint]] : []), [
        [1, { x: 479, y: 22 }, { x: 160, y: 22 }],
        [0, { x: 480, y: 22 }, undefined],
        [0, { x: 186, y: -1 }, undefined],
      ])
      assert.deepEqual(errors, [])
    } finally { coordinator.close(); env.restore() }
  })

test('one captured screen fact is copied to global observation, pointer RPC and packet with a move-only restore target', { timeout: 30000 }, async () => {
  const env = dom(), canvas = env.canvas(), packets: InputPacket[] = [],
    screens: PhysicalPointerScreen[] = [], pointers: { sequence?: number; screen?: PhysicalPointerScreen }[] = [], errors: unknown[] = [],
    coordinator = new BrowserInputCoordinator(async (packet) => { packets.push(packet) }, async () => {},
      (_x, _y, _id, sequence, screen) => { pointers.push({ sequence, screen: screen && { ...screen } }) },
      (error) => errors.push(error), { gamepad: false, screenPointer(screen) {
        screens.push({ ...screen })
        screen.x = 999 // A receiver must not mutate the event's later packet copy.
      } })
  const mouse = (type: 'mousemove' | 'mousedown' | 'mouseup' | 'wheel', buttons: number) => {
    const event = new Event(type, { cancelable: true })
    Object.assign(event, { clientX: 40, clientY: 20, screenX: -300, screenY: 200, buttons, button: 0,
      detail: 1, shiftKey: false, ctrlKey: false, altKey: false, deltaY: 1, deltaMode: 0 })
    Object.defineProperty(event, 'target', { value: canvas })
    // Mirror browser capture-before-target order; this harness does not claim
    // trusted OS input. The browser suite separately records real MouseEvents.
    env.page.dispatchEvent(event)
    canvas.dispatchEvent(event)
  }
  try {
    coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    coordinator.setInput(101, inputView())
    canvas.focus(); await settle()
    for (const [type, buttons] of [['mousemove',0],['mousedown',1],['mouseup',0],['wheel',0]] as const) mouse(type, buttons)
    await settle()
    assert.deepEqual(screens, [
      { x: -300, y: 200, sequence: 1, restoreWindowId: 101 },
      { x: -300, y: 200, sequence: 2 }, { x: -300, y: 200, sequence: 3 }, { x: -300, y: 200, sequence: 4 },
    ])
    const mousePackets = packets.filter((packet) => ['move','down','up','wheel'].includes(packet.type))
    assert.deepEqual(mousePackets.map((packet) => packet.physicalScreen), screens)
    assert.deepEqual(pointers.map((pointer) => pointer.screen), screens)
    assert.deepEqual(mousePackets.map((packet) => packet.pointerSequence), pointers.map((pointer) => pointer.sequence))
    coordinator.detach(101, 1)
    mouse('mousemove', 0); await settle()
    assert.deepEqual(screens.at(-1), { x: -300, y: 200, sequence: 5 })
    assert.equal(pointers.length, 4)
    assert.deepEqual(errors, [])
  } finally { coordinator.close(); env.restore() }
})

function deferred() {
  let resolve!: () => void, reject!: (error: unknown) => void
  const promise = new Promise<void>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function inputView(overrides: Partial<InputView> = {}): InputView {
  return {
    cursor: 0,
    hint: '',
    focused: 11,
    attentionX: 0,
    attentionY: 0,
    attention: null,
    imeMode: 1,
    keyboardRoute: { windowId: 101, revision: 10, focused: 11, imeMode: 1 },
    ...overrides,
  }
}

function fixture(
  send?: (packet: InputPacket) => Promise<void>,
  scope = false,
  transient?: (target: EventTarget | null) => boolean,
  gamepad: BrowserGamepadSource | false = false,
  mouseKeyClock?: MouseKeyClock,
  dropFiles?: BrowserInputCoordinatorOptions['dropFiles'],
  popupWindow?: BrowserInputCoordinatorOptions['popupWindow'],
) {
  const env = dom(),
    packets: InputPacket[] = [],
    keys: number[][] = [],
    pointers: [number, number, number][] = [],
    errors: unknown[] = [],
    coordinator = new BrowserInputCoordinator(
      async (packet) => {
        packets.push(packet)
        await send?.(packet)
      },
      async (state) => {
        keys.push(state)
      },
      (x, y, id) => {
        pointers.push([x, y, id])
      },
      (error) => errors.push(error),
      { isTransientFocus: transient, gamepad, mouseKeyClock, dropFiles, popupWindow },
    ),
    a = env.canvas(),
    b = env.canvas(),
    rootA = env.canvas(),
    rootB = env.canvas()
  rootA.append(a)
  rootB.append(b)
  coordinator.attach(
    101,
    1,
    a as unknown as HTMLCanvasElement,
    scope ? (rootA as unknown as HTMLElement) : undefined,
  )
  coordinator.attach(
    202,
    1,
    b as unknown as HTMLCanvasElement,
    scope ? (rootB as unknown as HTMLElement) : undefined,
  )
  return {
    ...env,
    coordinator,
    packets,
    keys,
    pointers,
    errors,
    a,
    b,
    rootA,
    rootB,
    close: () => {
      coordinator.close()
      env.restore()
    },
  }
}

test('Window wheel options retain page scrolling and discard residuals at focus, menu and mode changes', async () => {
  const f = fixture(),
    wheel = (deltaY: number) => f.dispatch(f.a, 'wheel', {
      clientX: 20, clientY: 10, deltaX: 0, deltaY, deltaMode: 0,
      buttons: 0, shiftKey: false, ctrlKey: false, altKey: false,
    }).defaultPrevented,
    configure = (wheelMode: InputView['wheelMode']) => f.coordinator.setInput(101, inputView({ wheelMode }))
  try {
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    configure('dinput')
    f.a.focus()
    assert.equal(wheel(-.75), true)
    f.coordinator.focus(202)
    assert.equal(wheel(-120), false)
    f.coordinator.focus(101)
    assert.equal(wheel(-.5), true)
    f.coordinator.setMenuActive(101, 1, true)
    assert.equal(wheel(-120), false)
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(wheel(-.75), true)
    configure('none')
    const previous = f.pointers.length
    assert.equal(wheel(-120), false)
    assert.equal(wheel(120), false)
    assert.equal(f.pointers.length, previous + 2)
    configure('message')
    assert.equal(wheel(-.25), true)
    assert.equal(wheel(120), true)
    configure('dinput')
    assert.equal(wheel(-120), true)
    await settle()
    assert.deepEqual(f.packets.flatMap(packet => packet.type === 'wheel' ? [packet.delta] : []), [-120, 120])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('without IME control the browser owns keyboard hints and a routed composition still commits once', async () => {
  const f = fixture(), editor = f.textareas[0]!
  try {
    const route = { windowId: 202, revision: 22, focused: 33, imeMode: 0 }
    f.coordinator.setInput(101, inputView({ keyboardRoute: route }))
    assert.equal(editor.inputMode, 'none')
    f.coordinator.setInput(101, inputView({ keyboardRoute: route, controlIme: false }))
    f.coordinator.focus(101)
    assert.equal(editor.inputMode, '')
    f.dispatch(editor, 'compositionstart')
    f.coordinator.setInput(101, inputView({ keyboardRoute: { ...route, imeMode: 2 }, controlIme: false }))
    assert.equal(editor.inputMode, '')
    f.dispatch(editor, 'compositionend', { data: '雪' })
    editor.value = '雪'
    f.dispatch(editor, 'input', { inputType: 'insertFromComposition' })
    await settle()
    assert.deepEqual(f.packets.flatMap(packet => packet.type === 'text'
      ? [[packet.windowId, packet.keyboardRouteRevision, packet.text]] : []), [[101, 22, '雪']])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('horizontal wheel remains native page scrolling and fractional vertical input never becomes a zero game event', async () => {
  const f = fixture(),
    wheel = (canvas: typeof f.a, x: number, y: number, mode = 0) => f.dispatch(canvas, 'wheel', {
      clientX: 20, clientY: 10, deltaX: x, deltaY: y, deltaMode: mode,
      buttons: 0, shiftKey: false, ctrlKey: false, altKey: false,
    }),
    deltas = () => f.packets.flatMap((packet) => packet.type === 'wheel' ? [[packet.windowId, packet.delta]] : [])
  try {
    for (const id of [101, 202]) {
      f.coordinator.setWindow(id, { ...new WindowState().view(), visible: true })
      f.coordinator.setInput(id, inputView({ keyboardRoute: { windowId: id, revision: 1, focused: 11, imeMode: 1 } }))
    }
    f.a.focus(); await settle(); f.packets.length = 0; f.pointers.length = 0
    assert.equal(wheel(f.a, 120, 0).defaultPrevented, false)
    assert.equal(wheel(f.a, -120, 0).defaultPrevented, false)
    for (let i = 0; i < 3; i++) assert.equal(wheel(f.a, 0, -.25).defaultPrevented, true)
    await settle(); assert.deepEqual(deltas(), [])
    assert.equal(f.pointers.length, 5, 'physical pointer observation survives non-game wheel samples')
    wheel(f.a, 0, -.25); await settle(); assert.deepEqual(deltas(), [[101, 1]])
    wheel(f.a, 0, 120); wheel(f.a, 0, -3, 1); await settle()
    assert.deepEqual(deltas(), [[101, 1], [101, -120], [101, 120]])
    f.packets.length = 0
    wheel(f.a, 0, -.75)
    f.coordinator.setSuspended(true)
    assert.equal(wheel(f.a, 0, -120).defaultPrevented, false)
    f.coordinator.setSuspended(false)
    wheel(f.a, 0, -.25); await settle(); assert.deepEqual(deltas(), [])
    wheel(f.a, 0, -.5)
    f.coordinator.focus(202); f.coordinator.focus(101)
    wheel(f.a, 0, -.25); await settle(); assert.deepEqual(deltas(), [])
    wheel(f.b, 0, -.75); await settle(); assert.deepEqual(deltas(), [], 'a second Window has no borrowed residual')
    wheel(f.a, 0, -.5)
    f.coordinator.setMenuActive(101, 1, true); f.coordinator.setMenuActive(101, 1, false)
    wheel(f.a, 0, -.25); await settle(); assert.deepEqual(deltas(), [])
    wheel(f.a, 0, -.75); await settle(); assert.deepEqual(deltas(), [[101, 1]])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('touch compatibility binds hover to the primary press and cancels the click on a second finger', async () => {
  const f = fixture()
  const touch = (type: string, id: number, x: number, isPrimary: boolean, canvas = f.a) =>
    f.dispatch(canvas, type, { pointerType: 'touch', pointerId: id, isPrimary,
      clientX: x, clientY: 10, width: 2, height: 2, ctrlKey: true })
  try {
    f.coordinator.focus(101)
    touch('pointerdown', 1, 20, true)
    touch('pointerup', 1, 20, true)
    f.mouse(f.a, 'mousemove', 0, 30) // Browser has already supplied this approach.
    touch('pointerdown', 2, 30, true)
    touch('pointerdown', 3, 60, false)
    touch('pointerup', 2, 30, true)
    touch('pointerup', 3, 60, false)
    // A second game Window takes its raw contact without stealing keyboard focus.
    touch('pointerdown', 4, 50, true)
    touch('pointerdown', 5, 70, false, f.b)
    touch('pointerup', 4, 50, true)
    touch('pointerup', 5, 70, false, f.b)
    await settle()
    assert.equal(f.coordinator.isActive(101), true)
    assert.deepEqual(f.packets.flatMap((packet) => 'clicks' in packet
      ? [[packet.type, packet.x, packet.y, packet.shift, packet.clicks]] : []), [
      ['down', 20, 10, 12, 0], ['up', 20, 10, 4, 1],
      ['move', 30, 10, 0, 0], ['down', 30, 10, 12, 0], ['up', 30, 10, 4, 0],
      ['down', 50, 10, 12, 0], ['up', 50, 10, 4, 0],
    ])
    assert.deepEqual(f.packets.filter((packet) => packet.touchPrimary).map((packet) => packet.type), ['down', 'down', 'down'])
    assert.deepEqual(f.packets.flatMap((packet) => 'id' in packet ? [[packet.type, packet.id, packet.windowId]] : []), [
      ['touchDown', 1, 101], ['touchUp', 1, 101], ['touchDown', 2, 101], ['touchDown', 3, 101],
      ['touchUp', 2, 101], ['touchUp', 3, 101], ['touchDown', 4, 101], ['touchDown', 5, 202],
      ['touchUp', 4, 101], ['touchUp', 5, 202],
    ])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('a popup consumes the initiating touch click, keeping both releases and the next tap independent', async () => {
  const owners = new Map<EventTarget, number>()
  const f = fixture(undefined, false, target => !!target && owners.has(target), false, undefined, undefined,
    (target, removed, id) => target && owners.has(target) && (id === undefined || !removed && owners.get(target) === id)
      ? 101 : undefined)
  const popup = f.canvas()
  const touch = (type: string, id: number, x: number) => f.dispatch(f.a, type, {
    pointerType: 'touch', pointerId: id, isPrimary: true, clientX: x, clientY: 10, width: 2, height: 2,
  })
  try {
    f.coordinator.focus(101)
    for (const id of [1, 2, 3, 4, 5]) {
      touch('pointerdown', id, 20)
      if (id === 1 || id === 2) {
        owners.set(popup, id)
        popup.focus()
        f.coordinator.setMenuActive(101, 1, true)
      }
      if (id === 3) f.coordinator.setMenuActive(202, 1, true)
      if (id === 4) f.coordinator.setMenuActive(101, 999, true)
      if (id === 2) f.coordinator.setMenuActive(101, 1, false)
      assert.equal(f.a.hasPointerCapture(id), true)
      touch('pointermove', id, 30)
      touch('pointerup', id, 30)
      f.coordinator.setMenuActive(101, 1, false)
      f.coordinator.setMenuActive(202, 1, false)
      await settle()
    }
    assert.deepEqual(f.packets.flatMap(p => p.type === 'touchUp' ? [[p.id, p.x]] : []),
      [[1, 30], [2, 30], [3, 30], [4, 30], [5, 30]])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'up' ? [[p.x, p.clicks]] : []),
      [[30, 0], [30, 0], [30, 1], [30, 1], [30, 1]])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'touchMove' ? [p.id] : []), [3, 4, 5])
    assert.equal(f.packets.some(p => p.type === 'cancel'), false)
    // The same popup no longer owns a newly pressed contact.
    touch('pointerdown', 6, 20)
    popup.focus()
    assert.equal(f.a.hasPointerCapture(6), false)
    touch('pointerup', 6, 30)
    await settle()
    assert.equal(f.packets.filter(p => p.type === 'cancel').length, 1)
    assert.equal(f.packets.filter(p => p.type === 'touchUp').length, 5)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('standalone canvas keeps the last drag pair and cancellation while script input waits', async () => {
  const env = dom(), canvas = env.canvas(), gate = deferred()
  const packets: InputPacket[] = [], errors: unknown[] = []
  const input = new BrowserInput(canvas as unknown as HTMLCanvasElement, async packet => {
    packets.push(packet)
    if (packet.type === 'touchDown') await gate.promise
  }, async () => {}, async () => {}, error => errors.push(error))
  const touch = (type: string, x: number) => env.dispatch(canvas, type, {
    pointerType: 'touch', pointerId: 0, isPrimary: true, clientX: x, clientY: 30, width: 2, height: 3,
  })
  try {
    input.setWindow({ ...new WindowState().view(), visible: true, layerLeft: 10 })
    input.focus()
    await settle()
    packets.length = 0
    touch('pointerdown', 22)
    for (let x = 23; x <= 422; x++) touch('pointermove', x)
    touch('pointercancel', 423)
    gate.resolve()
    await settle()
    assert.deepEqual(packets.map(p => [p.type, 'x' in p ? p.x : undefined]), [
      ['touchDown', 22], ['down', 22], ['touchMove', 422], ['move', 422], ['touchUp', 423], ['up', 423],
    ])
    assert.deepEqual(packets.flatMap(p => p.type === 'up' ? [[p.clicks, p.paintBoxPoint]] : []),
      [[0, { x: 413, y: 30 }]])
    assert.deepEqual(errors, [])
  } finally { gate.resolve(); input.close(); env.restore() }
})

test('continuous touch motion behind a pending press preserves the latest pair on each side of a key', async () => {
  const gate = deferred(), f = fixture(async packet => {
    if (packet.type === 'down') await gate.promise
  })
  const touch = (type: string, x: number) => f.dispatch(f.a, type, {
    pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: x, clientY: 10, width: 3, height: 4,
  })
  try {
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    f.coordinator.focus(101)
    await settle()
    f.packets.length = f.pointers.length = 0
    touch('pointerdown', 5)
    await settle()
    for (let x = 6; x <= 405; x++) touch('pointermove', x)
    f.key(f.textareas[0]!, 'q')
    f.key(f.textareas[0]!, 'q', false)
    for (let x = 406; x <= 705; x++) touch('pointermove', x)
    touch('pointerup', 706)
    assert.deepEqual(f.packets.map(p => p.type), ['touchDown', 'down'])
    assert.equal(f.pointers.length, 702, 'physical observations still bypass pending delivery')
    assert.deepEqual(f.pointers.at(-1), [706, 10, 101])
    gate.resolve()
    await settle()
    assert.deepEqual(f.packets.map(p => [p.type, 'x' in p ? p.x : p.type === 'keyDown' || p.type === 'keyUp' ? p.key : 0]), [
      ['touchDown', 5], ['down', 5], ['touchMove', 405], ['move', 405],
      ['keyDown', 81], ['keyUp', 81], ['touchMove', 705], ['move', 705], ['touchUp', 706], ['up', 706],
    ])
    const up = f.packets.at(-1)
    assert(up?.type === 'up')
    assert.equal(up.clicks, 1)
    assert.deepEqual(up.clickPaintBoxPoint, { x: 5, y: 10 })
    assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('a delivered touch move keeps its matching mouse move when later samples accumulate', async () => {
  const gate = deferred(), f = fixture(async packet => {
    if (packet.type === 'touchMove' && packet.x === 20) await gate.promise
  })
  const contact = (type: string, id: number, x: number, canvas = f.a) => f.dispatch(canvas, type, {
    pointerType: 'touch', pointerId: id, isPrimary: id === 1, clientX: x, clientY: 30, width: 1, height: 2,
  })
  try {
    f.coordinator.focus(101)
    contact('pointerdown', 1, 10)
    await settle()
    f.packets.length = 0
    contact('pointermove', 1, 20)
    await settle()
    for (let x = 21; x <= 200; x++) contact('pointermove', 1, x)
    contact('pointerdown', 2, 80)
    contact('pointerdown', 3, 100, f.b)
    for (let i = 0; i < 300; i++) {
      contact('pointermove', 1, 201 + i)
      contact('pointermove', 2, 81 + i)
    }
    contact('pointermove', 3, 110, f.b)
    contact('pointermove', 2, 381)
    contact('pointermove', 1, 501)
    contact('pointerup', 1, 502)
    contact('pointerup', 2, 382)
    contact('pointerup', 3, 111, f.b)
    gate.resolve()
    await settle()
    assert.deepEqual(f.packets.flatMap(p => p.type === 'move' || p.type === 'touchMove'
      ? [[p.type, p.windowId, p.x]] : []), [
      ['touchMove', 101, 20], ['move', 101, 20], ['touchMove', 101, 200], ['move', 101, 200],
      ['touchMove', 101, 500], ['touchMove', 101, 380], ['touchMove', 202, 110],
      ['touchMove', 101, 381], ['touchMove', 101, 501],
    ])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'touchUp' ? [p.id] : []), [1, 2, 3])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'up' ? [[p.x, p.clicks]] : []), [[200, 0]])
    assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('transferring a finger after a Window moves uses the original sample for both releases', async () => {
  const f = fixture(), view = { ...new WindowState().view(), visible: true, width: 800, height: 600,
    layerLeft: 13, layerTop: -7, zoomNumer: 1, zoomDenom: 2 }
  const contact = (type: string, x: number) => f.dispatch(f.a, type, {
    pointerType: 'touch', pointerId: 8, isPrimary: true, clientX: x, clientY: 26.5, width: 2.75, height: 3.5,
  })
  try {
    f.coordinator.setWindow(101, view)
    f.coordinator.focus(101)
    contact('pointerdown', 15)
    contact('pointermove', 45.75)
    f.coordinator.setWindow(101, { ...view, layerLeft: 99, layerTop: 80 })
    f.a.releasePointerCapture(8)
    contact('lostpointercapture', 0)
    await settle()
    const release = f.packets.find(p => p.type === 'touchUp'), up = f.packets.at(-1)
    assert(release?.type === 'touchUp' && up?.type === 'up')
    assert.deepEqual([release.x, release.y, release.width, release.height], [45.75, 26.5, 2.75, 3.5])
    assert.deepEqual(release.touchOrigin, { x: 7, y: -4 })
    assert.deepEqual(up.paintBoxPoint, { x: 38, y: 30 })
    assert.equal(up.clicks, 0)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('lost touch capture ends just the transferred contact at its last sample without a click', async () => {
  const f = fixture()
  const touch = (type: string, id: number, x = 0, canvas = f.a) =>
    f.dispatch(canvas, type, { pointerType: 'touch', pointerId: id, isPrimary: id === 8,
      clientX: x, clientY: x + 1, width: x / 10, height: x / 5, shiftKey: true })
  try {
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    await settle()
    f.packets.length = 0
    touch('pointerdown', 8, 10)
    touch('pointermove', 8, 30)
    touch('lostpointercapture', 8, 0, f.b)
    f.a.releasePointerCapture(8)
    touch('lostpointercapture', 8)
    touch('lostpointercapture', 8)
    touch('pointermove', 8, 80)
    touch('pointerup', 8, 80)
    await settle()
    assert.deepEqual(f.packets.map(p => p.type), ['touchDown', 'down', 'touchMove', 'move', 'touchUp', 'up'])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'touchUp'
      ? [[p.windowId, p.id, p.x, p.y, p.width, p.height]] : []), [[101, 8, 30, 31, 3, 6]])
    assert.deepEqual(f.packets.flatMap(p => p.type === 'up'
      ? [[p.x, p.y, p.shift, p.clicks]] : []), [[30, 31, 1, 0]])
    assert.deepEqual(f.keys.at(-1), [65])
    assert.equal(f.coordinator.isActive(101), true)

    f.packets.length = 0
    touch('pointerdown', 8, 20)
    touch('lostpointercapture', 8) // Same ID has already been recaptured.
    touch('pointerup', 8, 20)
    f.a.releasePointerCapture(8)
    touch('lostpointercapture', 8) // Normal implicit release.
    touch('pointerdown', 8, 40)
    touch('pointerdown', 9, 50)
    f.a.releasePointerCapture(8)
    touch('lostpointercapture', 8)
    touch('pointermove', 9, 60)
    touch('pointerup', 9, 70)
    await settle()
    assert.deepEqual(f.packets.flatMap(p => 'clicks' in p ? [[p.type, p.clicks]] : []),
      [['down', 0], ['up', 1], ['down', 0], ['up', 0]])
    assert.deepEqual(f.packets.flatMap(p => 'id' in p ? [[p.type, p.id, p.x]] : []), [
      ['touchDown', 8, 20], ['touchUp', 8, 20], ['touchDown', 8, 40], ['touchDown', 9, 50],
      ['touchUp', 8, 40], ['touchMove', 9, 60], ['touchUp', 9, 70],
    ])
    touch('pointerdown', 8, 10)
    await settle()
    f.coordinator.setSuspended(true)
    f.coordinator.setSuspended(false)
    await settle()
    f.packets.length = 0
    touch('lostpointercapture', 8)
    touch('pointercancel', 8)
    await settle()
    assert.deepEqual(f.packets, [])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('menu cursor override preserves logical changes and is scoped to a visible current Window surface', { timeout: 30000 }, async () => {
  const f = fixture(), view = { ...new WindowState().view(), visible: true, mouseCursorState: 2 }
  try {
    f.coordinator.setWindow(101, view); f.coordinator.setWindow(202, view)
    f.coordinator.setInput(101, inputView({ cursor: -3 })); f.coordinator.setInput(202, inputView({ cursor: -4 }))
    f.coordinator.setMenuActive(101, 1, true)
    assert.equal(f.a.style.cursor, 'default'); assert.equal(f.b.style.cursor, 'none')
    f.coordinator.setInput(101, inputView({ cursor: -4 }))
    f.coordinator.setWindow(101, { ...view, mouseCursorState: 0 })
    assert.equal(f.a.style.cursor, 'default')
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(f.a.style.cursor, 'text')
    assert.equal(view.mouseCursorState, 2, 'The supplied logical snapshot was not mutated')
    f.coordinator.setMenuActive(101, 1, true)
    f.coordinator.setWindow(101, { ...view, visible: false })
    f.coordinator.setMenuActive(101, 1, true)
    f.coordinator.setWindow(101, view)
    assert.equal(f.a.style.cursor, 'none', 'Hidden Window ownership does not survive re-show')
    const replacement = f.canvas()
    f.coordinator.attach(101, 2, replacement as unknown as HTMLCanvasElement)
    f.coordinator.setMenuActive(101, 2, true)
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(replacement.style.cursor, 'default', 'An old component cannot release its successor')
    f.coordinator.setMenuActive(101, 2, false)
    assert.equal(replacement.style.cursor, 'none')
    f.coordinator.setMenuActive(202, 1, true)
    f.coordinator.setSuspended(true); f.coordinator.setSuspended(false)
    assert.equal(f.b.style.cursor, 'none')
    f.coordinator.setSuspended(true)
    f.coordinator.setMenuActive(202, 1, true) // App renders the resume snapshot before syncInput.
    assert.equal(f.b.style.cursor, 'none')
    f.coordinator.setSuspended(false)
    assert.equal(f.b.style.cursor, 'default')
    f.coordinator.setMenuActive(202, 1, false)
    assert.equal(f.b.style.cursor, 'none')
    f.coordinator.close(); f.coordinator.setMenuActive(202, 1, true)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

const dropTree = (): BrowserDropTree => ({ roots: [{ name: 'one.txt', kind: 'file' }],
  entries: [{ root: 0, path: '', kind: 'file', source: new Blob(['one']) }] })

test('directory acquisition, inactive Window drop and later physical input share one non-coalescing FIFO', { timeout: 30000 }, async () => {
  const order: string[] = [], gate = deferred(), tree = dropTree(),
    f = fixture(async (packet) => { if (packet.type === 'down') order.push(`down:${packet.windowId}`) },
      false, undefined, false, undefined, async (identity, payload) => {
        assert.equal(payload, tree); order.push(`drop:${identity.windowId}:${identity.sequence}`); return true
      })
  try {
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true, focusable: false })
    f.coordinator.setWindow(202, { ...new WindowState().view(), visible: true })
    f.b.focus(); await settle()
    assert.equal(f.coordinator.queueFileDrop(101, 1, async () => { order.push('acquire'); await gate.promise; return tree }), true)
    f.mouse(f.b, 'mousedown', 1, 10)
    assert.equal(f.coordinator.queueFileDrop(101, 1, async () => tree), true)
    await settle(); assert.deepEqual(order, ['acquire'])
    gate.resolve(); await settle(); await settle()
    assert.deepEqual(order, ['acquire', 'drop:101:1', 'down:202', 'drop:101:2'])
    assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('retiring a drop surface cancels directory acquisition and lets another Window input continue', { timeout: 30000 }, async () => {
  const gate = deferred(), tree = dropTree(), received: number[] = [],
    f = fixture(undefined, false, undefined, false, undefined, async (identity) => { received.push(identity.sequence); return true })
  let signal: AbortSignal | undefined
  try {
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    f.coordinator.setWindow(202, { ...new WindowState().view(), visible: true })
    f.coordinator.queueFileDrop(101, 1, async (current) => { signal = current; await gate.promise; return tree })
    await settle()
    f.coordinator.detach(101, 1)
    f.mouse(f.b, 'mousedown', 1, 10)
    await settle()
    assert.equal(signal?.aborted, true)
    assert.equal(f.packets.some((packet) => packet.type === 'down' && packet.windowId === 202), true)
    assert.equal(f.coordinator.queueFileDrop(101, 1, async () => tree), false)
    gate.reject(new Error('Late provider failure')); await settle()
    assert.deepEqual(received, []); assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('an in-flight drop RPC receives cancellation when its visible Window becomes blocked', { timeout: 30000 }, async () => {
  let signal: AbortSignal | undefined
  const f = fixture(undefined, false, undefined, false, undefined, async (_identity, _tree, current) => {
    signal = current
    return new Promise<boolean>((resolve) => current.addEventListener('abort', () => resolve(false), { once: true }))
  })
  try {
    const view = { ...new WindowState().view(), visible: true }
    f.coordinator.setWindow(101, view)
    f.coordinator.queueFileDrop(101, 1, async () => dropTree())
    await settle(); assert.equal(signal?.aborted, false)
    f.coordinator.setWindow(101, { ...view, blocked: true })
    await settle(); assert.equal(signal?.aborted, true)
    assert.equal(f.coordinator.canDropFiles(101, 1), false)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('opening a menu hides the virtual cursor without retiring its identity; real input still takes over', { timeout: 30000 }, async () => {
  const popupTargets = new Map<EventTarget, number>(),
    f = fixture(undefined, false, undefined, false, undefined, undefined,
      (target) => target ? popupTargets.get(target) : undefined),
    overlay = f.canvas(), foreignOverlay = f.canvas(), view = { ...new WindowState().view(), visible: true },
    input = inputView({ cursor: -3, virtualCursor: { x: 40, y: 30, revision: 1, basePhysicalSequence: 0 } }),
    markers = () => f.rootA.children.filter((node) => node.className === 'game-virtual-cursor' && !node.removed)
  try {
    popupTargets.set(overlay, 101); popupTargets.set(foreignOverlay, 202)
    f.coordinator.setWindow(101, view); f.coordinator.setInput(101, input)
    assert.equal(markers().length, 1)
    f.coordinator.setMenuActive(101, 1, true)
    assert.equal(markers().length, 0); assert.equal(f.a.style.cursor, 'default')
    f.coordinator.setInput(101, inputView({ ...input, cursor: -4 }))
    f.dispatch(f.a, 'mouseleave', { clientX: 40, clientY: 30, relatedTarget: overlay })
    await settle()
    assert.equal(f.pointers.length, 0, 'Popup coverage alone is not a new physical observation')
    assert(!f.packets.some((packet) => packet.type === 'leave'))
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(markers().length, 1)
    assert.equal(markers()[0]!.dataset.cursorRevision, '1')
    assert.equal(markers()[0]!.dataset.cursorShape, 'text')
    f.coordinator.setMenuActive(101, 1, true)
    f.mouse(overlay, 'mousemove', 0, 45)
    assert.equal(f.a.style.cursor, 'default')
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(markers().length, 0)
    assert.equal(f.a.style.cursor, 'text')
    assert.deepEqual(f.pointers.at(-1), [45, 10, 101])
    assert(!f.packets.some((packet) => packet.type === 'move'), 'Popup motion updates physical state without a game callback')
    f.coordinator.setInput(101, inputView({ ...input, virtualCursor: { x: 40, y: 30, revision: 2, basePhysicalSequence: 1 } }))
    assert.equal(markers().length, 1)
    f.coordinator.setMenuActive(101, 1, true)
    f.mouse(f.a, 'mousemove', 0, 50)
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(markers().length, 0, 'Normal canvas movement still takes over')
    f.coordinator.setInput(101, inputView({ ...input, virtualCursor: { x: 40, y: 30, revision: 3, basePhysicalSequence: 2 } }))
    f.coordinator.setMenuActive(101, 1, true)
    f.dispatch(f.a, 'mouseleave', { clientX: 60, clientY: 30, relatedTarget: foreignOverlay })
    f.coordinator.setMenuActive(101, 1, false)
    assert.equal(markers().length, 0, 'Another Window popup cannot suppress this Window departure')
    await settle(); assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('an open menu suspends Pad sampling even with canvas focus and requires neutral readmission', { timeout: 30000 }, async () => {
  const clock = gamepadSource(), f = fixture(undefined, false, undefined, clock.source)
  try {
    clock.pad(); f.a.focus(); await settle()
    clock.pad([0]); clock.tick(50); await settle()
    assert.deepEqual(f.keys.at(-1), [0x1c0])
    f.coordinator.setMenuActive(101, 1, true); await settle()
    assert.deepEqual(f.keys.at(-1), [])
    assert.equal(f.coordinator.isActive(101), true)
    const reads = clock.reads
    f.coordinator.focus(101); clock.tick(100); clock.tick(200)
    assert.equal(clock.reads, reads)
    f.coordinator.setMenuActive(101, 1, false); clock.tick(250); await settle()
    assert.equal(f.packets.filter((p) => p.type === 'keyDown').length, 1)
    clock.pad(); clock.tick(300); clock.pad([0]); clock.tick(350); await settle()
    assert.equal(f.packets.filter((p) => p.type === 'keyDown').length, 2)
    assert(!f.packets.some((p) => p.type === 'deactivate'))
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('menu ownership gates the mouse-key ticker independently of focus and does not suspend another Window', { timeout: 30000 }, async () => {
  const clock = gamepadSource(), f = fixture(undefined, false, undefined, false, clock.source),
    view = { ...new WindowState().view(), visible: true, useMouseKey: true }
  try {
    f.coordinator.setWindow(101, view); f.coordinator.setWindow(202, view)
    f.a.focus(); clock.tick(50); await settle()
    const ticks = () => f.packets.filter((p) => p.type === 'mouseKeyTick'), count = ticks().length,
      late = clock.captured()
    assert(count > 0)
    f.coordinator.setMenuActive(101, 1, true)
    f.coordinator.focus(101); clock.tick(100); late.forEach((callback) => callback()); await settle()
    assert.equal(ticks().length, count)
    f.b.focus(); clock.tick(150); await settle()
    assert.equal(ticks().at(-1)!.windowId, 202)
    f.a.focus(); clock.tick(200); await settle()
    assert.equal(ticks().at(-1)!.windowId, 202)
    f.coordinator.setMenuActive(101, 1, false); clock.tick(250); await settle()
    assert.equal(ticks().at(-1)!.windowId, 101)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('system-key popup preludes keep the original admission order even when a menu consumes the key', async () => {
  const gate = deferred(), f = fixture(async (packet) => {
    if (packet.type === 'keyDown' && packet.key === 65) await gate.promise
  })
  const key = (name: string, code: number, menu = false) => {
    const target = f.textareas[0]!, event = new Event('keydown', { cancelable: true })
    Object.assign(event, { key: name, code: name, keyCode: code, shiftKey: false, ctrlKey: false,
      altKey: name === 'Alt', repeat: false, isComposing: false })
    Object.defineProperty(event, 'target', { value: target })
    f.page.dispatchEvent(event)
    if (menu) event.preventDefault()
    target.dispatchEvent(event)
    return event as unknown as KeyboardEvent
  }
  try {
    f.a.focus()
    await settle()
    key('A', 65)
    const menuEvent = key('F10', 121, true), admission = f.coordinator.popupHideAdmission(menuEvent)
    assert(admission)
    let admitted = false
    void admission.then((value) => { admitted = value })
    await settle()
    assert.equal(admitted, false)
    assert.equal(f.packets.filter((packet) => packet.type === 'popupHide').length, 0)
    gate.resolve()
    assert.equal(await admission, true)
    await settle()
    assert.equal(f.packets.at(-1)!.type, 'popupHide')
    assert.equal(f.packets.at(-1)!.windowId, 101)
    assert.equal(f.packets.some((packet) => packet.type === 'keyDown' && packet.key === 121), false)
    key('Alt', 18)
    await settle()
    assert.deepEqual(f.packets.slice(-2).map((packet) => packet.type), ['popupHide', 'keyDown'])
    assert.equal((f.packets.at(-1) as { popupHidePosted?: boolean }).popupHidePosted, true)
    assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('a consumed shortcut cannot repeat into a modal Window or a replacement input surface', async () => {
  const f = fixture(), showing = { ...new WindowState().view(), visible: true }
  const key = (index: number, phase: 'shortcut' | 'repeat' | 'release' | 'fresh', code = 27) => {
    const target = f.textareas[index]!, event = new Event(phase === 'release' ? 'keyup' : 'keydown', { cancelable: true })
    Object.assign(event, { key: code === 27 ? 'Escape' : 'F10', code: code === 27 ? 'Escape' : 'F10',
      keyCode: code, shiftKey: phase === 'shortcut', ctrlKey: false, altKey: false,
      repeat: phase === 'repeat', isComposing: false })
    Object.defineProperty(event, 'target', { value: target })
    f.page.dispatchEvent(event)
    if (phase === 'shortcut') {
      event.preventDefault()
      f.coordinator.consumeMenuShortcut(event as KeyboardEvent)
    }
    target.dispatchEvent(event)
    return event.defaultPrevented
  }
  try {
    f.coordinator.setWindow(101, showing)
    f.coordinator.setWindow(202, showing)
    f.a.focus()
    key(0, 'shortcut')
    f.coordinator.setWindow(101, { ...showing, blocked: true })
    f.b.focus()
    await settle()
    f.packets.length = 0
    assert.equal(key(1, 'repeat'), true)
    key(1, 'release')
    await settle()
    assert.equal(f.packets.length, 0)
    assert.deepEqual(f.keys.at(-1), [])
    key(1, 'fresh')
    key(1, 'release')
    await settle()
    assert.deepEqual(f.packets.map(packet => [packet.windowId, packet.type]),
      [[202, 'keyDown'], [202, 'text'], [202, 'keyUp']])

    key(1, 'shortcut', 121)
    f.coordinator.detach(202, 1)
    const replacement = f.canvas()
    f.rootB.append(replacement)
    f.coordinator.attach(202, 2, replacement as unknown as HTMLCanvasElement)
    f.coordinator.setWindow(202, showing)
    replacement.focus()
    await settle()
    f.packets.length = 0
    assert.equal(key(2, 'repeat', 121), true)
    key(2, 'release', 121)
    await settle()
    assert.equal(f.packets.length, 0)
    key(2, 'fresh', 121)
    key(2, 'release', 121)
    await settle()
    assert.deepEqual(f.packets.map(packet => packet.type), ['popupHide', 'keyDown', 'keyUp'])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('declared system shortcuts send one physical key without text; explicit menus and unbound game keys keep priority', async () => {
  const f = fixture()
  const enter = (consumed = false) => {
    const event = new Event('keydown', { cancelable: true })
    Object.assign(event, { key: 'Enter', code: 'Enter', keyCode: 13, shiftKey: false, ctrlKey: false,
      altKey: false, repeat: false, isComposing: false })
    if (consumed) event.preventDefault()
    f.textareas[0]!.dispatchEvent(event)
    return event
  }
  try {
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    f.coordinator.setInput(101, inputView({ systemShortcuts: [{ key: 13, shift: 0 }] }))
    f.a.focus(); await settle(); f.packets.length = 0
    assert.equal(enter().defaultPrevented, true)
    await settle()
    assert.deepEqual(f.packets.map((packet) => packet.type), ['keyDown'])
    assert.equal(f.key(f.textareas[0]!, 'a').defaultPrevented, false)
    await settle()
    assert.deepEqual(f.packets.flatMap((packet) => packet.type === 'keyDown' ? [packet.key] : []), [13, 65])
    enter(true); await settle()
    assert.equal(f.packets.length, 2, 'An earlier explicit menu consumer owns the key')
    f.coordinator.setInput(101, inputView({ systemShortcuts: [{ key: 65, shift: 0 }] }))
    const meta = f.dispatch(f.textareas[0]!, 'keydown', { key: 'a', code: 'KeyA', keyCode: 65,
      metaKey: true, shiftKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false })
    assert.equal(meta.defaultPrevented, false)
    await settle()
    const metaPacket = f.packets.at(-1)
    assert.equal(metaPacket?.type, 'keyDown')
    assert.equal(metaPacket?.type === 'keyDown' && metaPacket.metaKey, true)
    f.coordinator.setInput(101, inputView())
    enter(); await settle()
    assert.deepEqual(f.packets.slice(-2).map((packet) => packet.type), ['keyDown', 'text'], 'Older views without the optional list preserve ordinary Enter')
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('retiring a surface settles its queued popup admission without waiting for an old transport ACK', async () => {
  const gate = deferred(), f = fixture(async (packet) => {
    if (packet.type === 'down') await gate.promise
  })
  try {
    f.a.focus()
    await settle()
    f.mouse(f.a, 'mousedown', 1, 10)
    const event = new Event('keydown', { cancelable: true })
    Object.assign(event, { key: 'F10', code: 'F10', keyCode: 121, altKey: false, isComposing: false })
    Object.defineProperty(event, 'target', { value: f.textareas[0] })
    f.page.dispatchEvent(event)
    const admission = f.coordinator.popupHideAdmission(event as unknown as KeyboardEvent)
    assert(admission)
    f.coordinator.detach(101, 1)
    assert.equal(await admission, false)
    gate.resolve()
    await settle()
    assert.equal(f.packets.some((packet) => packet.type === 'popupHide'), false)
    assert.deepEqual(f.errors, [])
  } finally { gate.resolve(); f.close() }
})

test('host movement keeps physical state current while suppressing game pointer/key packets and its ending keyup', async () => {
  const f = fixture()
  const key = (name: string, code: number, down: boolean) => {
    const target = f.textareas[0]!, event = new Event(down ? 'keydown' : 'keyup', { cancelable: true })
    Object.assign(event, { key: name, code: name, keyCode: code, shiftKey: false, ctrlKey: false,
      altKey: false, repeat: false, isComposing: false })
    Object.defineProperty(event, 'target', { value: target })
    // Match browser capture order: the global observer sees this same event
    // before the textarea's game listener. No actual browser dispatch claim.
    f.page.dispatchEvent(event)
    target.dispatchEvent(event)
  }
  try {
    f.a.focus()
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.mouse(f.a, 'mousedown', 1, 10)
    await settle()
    assert.equal(f.a.hasPointerCapture(7), true)
    const count = f.packets.length
    f.coordinator.setHostMoving(true)
    assert.equal(f.a.hasPointerCapture(7), false)
    assert.deepEqual(f.keys.at(-1), [1], 'Starting a host move does not erase the held physical button')
    f.mouse(f.a, 'mousemove', 1, 40)
    key('Escape', 27, true)
    assert.deepEqual(f.keys.at(-1), [1, 27])
    f.mouse(f.a, 'mouseup', 0, 45)
    assert.deepEqual(f.keys.at(-1), [27])
    await settle()
    assert.equal(f.packets.length, count, 'No cancel/deactivate or invented game move is sent')
    f.coordinator.setHostMoving(false)
    key('Escape', 27, false)
    await settle()
    assert.equal(f.keys.at(-1)!.length, 0)
    assert.equal(f.packets.length, count, 'Ending Escape belongs to the host even after input resumes')
    key('A', 65, true)
    await settle()
    assert.equal(f.packets.at(-1)!.type, 'keyDown')
    assert.equal((f.packets.at(-1) as { key: number }).key, 65)
    f.mouse(f.a, 'mousedown', 1, 60)
    f.mouse(f.a, 'mouseup', 0, 60)
    await settle()
    assert.deepEqual(f.packets.slice(-2).map((packet) => packet.type), ['down', 'up'])
    assert.deepEqual([...f.errors], [])
  } finally { f.close() }
})

test('physical mouse buttons follow pointer-only releases during beginMove without forwarding game input', async () => {
  const f = fixture()
  try {
    f.a.focus()
    f.key(f.textareas[0]!, 'a')
    f.mouse(f.a, 'mousedown', 1, 10)
    await settle()
    const count = f.packets.length
    f.coordinator.setHostMoving(true)
    const pointer = (type: string, buttons: number, pointerType = 'mouse', isPrimary = true) =>
      f.dispatch(f.page, type, { buttons, pointerType, isPrimary })
    assert.deepEqual(f.keys.at(-1), [1, 65])
    pointer('pointermove', 5)
    assert.deepEqual(f.keys.at(-1), [1, 4, 65])
    pointer('pointercancel', 0, 'touch')
    pointer('pointerup', 0, 'pen')
    pointer('pointerup', 0, 'mouse', false)
    assert.deepEqual(f.keys.at(-1), [1, 4, 65])
    pointer('pointermove', 4)
    assert.deepEqual(f.keys.at(-1), [4, 65])
    f.coordinator.setHostMoving(false)
    pointer('pointermove', 5)
    assert.deepEqual(f.keys.at(-1), [4, 65], 'Only the held middle button belongs to the old movement')
    pointer('pointerup', 0)
    assert.deepEqual(f.keys.at(-1), [65])
    f.coordinator.setHostMoving(true)
    pointer('pointermove', 27)
    assert.deepEqual(f.keys.at(-1), [1, 2, 5, 6, 65])
    pointer('pointercancel', 27)
    assert.deepEqual(f.keys.at(-1), [65])
    f.coordinator.setHostMoving(false)
    pointer('pointermove', 1)
    assert.deepEqual(f.keys.at(-1), [65])
    await settle()
    assert.equal(f.packets.length, count)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('host movement drops only unadmitted DOM work and leaves an already admitted operation alive', async () => {
  const gate = deferred(), clock = gamepadSource(), f = fixture(async (packet) => {
    if (packet.type === 'keyDown' && packet.key === 65) await gate.promise
  }, false, undefined, false, clock.source)
  try {
    const view = new WindowState()
    view.visible = true; view.useMouseKey = true
    f.coordinator.setWindow(101, view.view())
    f.coordinator.setInput(101, inputView())
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    await settle()
    f.key(f.textareas[0]!, 'b')
    const stale = clock.captured()
    f.coordinator.setHostMoving(true)
    clock.tick(50)
    for (const callback of stale) callback()
    gate.resolve()
    await settle()
    assert.deepEqual(f.packets.flatMap((packet) => packet.type === 'keyDown' ? [packet.key] : []), [65])
    assert.equal(f.packets.some((packet) => packet.type === 'cancel' || packet.type === 'deactivate'), false)
    assert.equal(f.packets.some((packet) => packet.type === 'mouseKeyTick'), false)
    assert.deepEqual(f.keys.at(-1), [65, 66], 'Dropping queued callbacks does not invent physical key releases')
    f.coordinator.setHostMoving(false)
    f.key(f.textareas[0]!, 'c')
    await settle()
    assert.deepEqual(f.packets.flatMap((packet) => packet.type === 'keyDown' ? [packet.key] : []), [65, 67])
    assert.deepEqual([...f.errors], [])
  } finally { gate.resolve(); f.close() }
})

test('mouse-key observations follow the actual trap-key receiver while real key packets retain their original route', async () => {
  const f = fixture()
  try {
    const a = new WindowState(), b = new WindowState()
    a.visible = b.visible = true
    b.useMouseKey = true
    b.width = 400
    b.height = 300
    f.coordinator.setWindow(101, a.view())
    f.coordinator.setWindow(202, b.view())
    f.coordinator.setInput(101, inputView({ keyboardRoute: {
      windowId: 202, revision: 10, inputRevision: 20, focused: 11, imeMode: 1,
    } }))
    f.a.focus()
    f.mouse(f.a, 'mousedown', 1, 80)
    await settle()
    f.key(f.textareas[0]!, 'a')
    await settle()
    const packet = f.packets.at(-1)!
    assert.equal(packet.type, 'keyDown')
    assert.equal(packet.windowId, 101)
    assert.equal(packet.keyboardInputRevision, 20)
    assert(packet.mouseKeyObservation)
    assert.deepEqual({ ...packet.mouseKeyObservation, pointerSequence: 0 }, {
      windowId: 202, x: 40, y: 5, scaleX: 0.5, scaleY: 0.5, pointerSequence: 0,
    })
    assert(packet.mouseKeyObservation.pointerSequence > 0)
    assert(f.keys.at(-1)!.includes(65), 'The browser observes the real key; only engine admission may consume it')
    assert(f.pointers.some(([x, y, id]) => id === 202 && x === 40 && y === 5))
  } finally { f.close() }
})

test('mouse-key ticks stop for menus, hidden windows, replacement and late suspended RAF callbacks', async () => {
  let transient: EventTarget | null = null
  const clock = gamepadSource(), f = fixture(undefined, false, (target) => target === transient, false, clock.source),
    menu = f.canvas(), view = new WindowState()
  transient = menu
  try {
    view.visible = true
    view.useMouseKey = true
    f.coordinator.setWindow(101, view.view())
    f.coordinator.setInput(101, inputView())
    f.a.focus()
    await settle()
    clock.tick(50)
    await settle()
    assert.equal(f.packets.at(-1)!.type, 'mouseKeyTick')
    const stale = clock.captured(), count = f.packets.length
    menu.focus()
    assert.equal(clock.pending, 0)
    for (const callback of stale) callback()
    await settle()
    assert.equal(f.packets.length, count)
    f.a.focus()
    clock.tick(100)
    await settle()
    assert.equal(f.packets.at(-1)!.type, 'mouseKeyTick')
    f.coordinator.setSuspended(true)
    assert.equal(clock.pending, 0)
    for (const callback of stale) callback()
    assert.equal(clock.pending, 0)
    f.coordinator.setSuspended(false)
    f.a.focus()
    view.visible = false
    f.coordinator.setWindow(101, view.view())
    assert.equal(clock.pending, 0)
    view.visible = true
    f.coordinator.setWindow(101, view.view())
    f.a.focus()
    f.coordinator.detach(101, 1)
    assert.equal(clock.pending, 0)
    for (const callback of stale) callback()
    assert.equal(clock.pending, 0)
    assert.deepEqual([...f.errors], [])
  } finally { f.close() }
})

test('mouse-key ticks freeze the previous Pad state before polling even behind an in-flight admission ACK', async () => {
  const clock = gamepadSource(), gate = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'keyDown' && packet.key === 65) await gate.promise
    }, false, undefined, clock.source)
  try {
    const view = new WindowState()
    view.visible = true
    view.useMouseKey = true
    clock.pad()
    f.coordinator.setWindow(101, view.view())
    f.coordinator.setInput(101, inputView())
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    await settle()
    clock.pad([15])
    clock.tick(50)
    clock.pad()
    clock.tick(100)
    assert.deepEqual(f.keys.at(-1), [65], 'The independent physical state has already observed Pad release')
    gate.resolve()
    await settle()
    const ordered = f.packets.filter((packet) => packet.type === 'mouseKeyTick' ||
      ((packet.type === 'keyDown' || packet.type === 'keyUp') && packet.key === 0x1b7))
    assert.deepEqual(ordered.slice(-4).map((packet) => packet.type), ['mouseKeyTick', 'keyDown', 'mouseKeyTick', 'keyUp'])
    assert.deepEqual(ordered.at(-4)!.mouseKeyKeys, [65])
    assert.deepEqual(ordered.at(-2)!.mouseKeyKeys, [65, 0x1b7],
      'The queued mouse tick retains the pre-poll held Pad, without rewriting physical key state')
    assert.deepEqual([...f.errors], [])
  } finally { gate.resolve(); f.close() }
})

test('gamepad shares the ordered Window queue while released physical keys bypass a blocked callback', async () => {
  const clock = gamepadSource(), waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'keyDown' && packet.key === 0x1c0) await waiting.promise
    }, false, undefined, clock.source)
  try {
    clock.pad()
    f.coordinator.setInput(101, inputView({ keyboardRoute: { windowId: 101, revision: 10, inputRevision: 20, focused: 11, imeMode: 1 } }))
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    await settle()
    clock.pad([0])
    clock.tick(50)
    assert.deepEqual(f.keys.at(-1), [65, 0x1c0])
    assert.deepEqual(f.packets.at(-1), { type: 'keyDown', key: 0x1c0, shift: 0,
      windowId: 101, keyboardRouteRevision: 10, keyboardInputRevision: 20 })
    clock.pad()
    clock.tick(100)
    assert.deepEqual(f.keys.at(-1), [65])
    assert.equal(f.packets.filter((packet) => packet.type === 'keyUp' && packet.key === 0x1c0).length, 0)
    waiting.resolve()
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'keyUp' && packet.key === 0x1c0).length, 1)
    assert(!f.packets.some((packet) => (packet.type === 'keyDown' || packet.type === 'keyUp') && packet.key === 0x1df))
    assert.deepEqual(f.errors, [])
  } finally { waiting.resolve(); await settle(); f.close() }
})

test('gamepad focus handoff releases the old Window and requires a fresh press on the new Window', async () => {
  const clock = gamepadSource(), f = fixture(undefined, false, undefined, clock.source)
  try {
    clock.pad()
    f.a.focus()
    await settle()
    clock.pad([1])
    clock.tick(50)
    await settle()
    f.b.focus()
    await settle()
    clock.tick(100)
    await settle()
    const events = () => f.packets.flatMap((packet) => packet.type === 'keyDown' || packet.type === 'keyUp'
      ? [[packet.type, packet.windowId, packet.key]] : [])
    assert.deepEqual(events(), [['keyDown', 101, 0x1c1], ['keyUp', 101, 0x1c1]])
    assert.deepEqual(f.keys.at(-1), [])
    clock.pad()
    clock.tick(150)
    clock.pad([1])
    clock.tick(200)
    await settle()
    assert.deepEqual(events().at(-1), ['keyDown', 202, 0x1c1])
    clock.disconnect()
    clock.tick(250)
    await settle()
    assert.deepEqual(events().at(-1), ['keyUp', 202, 0x1c1])
    assert.deepEqual(f.keys.at(-1), [])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('transient menu focus suspends gamepad admission without deactivating the game Window', async () => {
  const clock = gamepadSource()
  let menu: EventTarget | undefined
  const f = fixture(undefined, true, (target) => target === menu, clock.source)
  try {
    clock.pad()
    f.a.focus()
    await settle()
    clock.pad([0])
    clock.tick(50)
    await settle()
    const control = f.canvas()
    menu = control
    control.focus()
    await settle()
    assert.equal(f.coordinator.isActive(101), true)
    assert.deepEqual(f.keys.at(-1), [])
    assert(!f.packets.some((packet) => packet.type === 'deactivate'))
    f.a.focus()
    clock.tick(100)
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'keyDown').length, 1)
    clock.pad()
    clock.tick(150)
    clock.pad([0])
    clock.tick(200)
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'keyDown').length, 2)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('gamepad settings, modal exclusion and close clear physical state without reviving a retired surface', async () => {
  const clock = gamepadSource(), f = fixture(undefined, false, undefined, clock.source)
  try {
    clock.pad()
    f.coordinator.setInput(101, inputView({ gamepad: { enabled: true, delay: 0, interval: 50 } }))
    f.a.focus()
    await settle()
    clock.pad([0])
    clock.tick(50)
    clock.tick(100)
    await settle()
    assert(f.packets.some((packet) => packet.type === 'keyDown' && packet.key === 0x1c0 && (packet.shift & 128)))
    f.coordinator.setInput(101, inputView({ gamepad: { enabled: false, delay: 0, interval: 50 } }))
    await settle()
    assert.deepEqual(f.keys.at(-1), [])
    const count = f.packets.length
    clock.tick(150)
    await settle()
    assert.equal(f.packets.length, count)
    f.coordinator.setInput(101, inputView({ gamepad: { enabled: true, delay: 0, interval: 50 } }))
    clock.pad()
    clock.tick(200)
    clock.pad([0])
    clock.tick(250)
    await settle()
    f.coordinator.setWindow(101, { ...new WindowState(), visible: true, blocked: true })
    assert.deepEqual(f.keys.at(-1), [])
    assert.equal(f.coordinator.focus(101), false)
    const stale = clock.captured()
    f.coordinator.close()
    const afterClose = f.packets.length
    for (const callback of stale) callback()
    clock.tick(300)
    await settle()
    assert.equal(f.packets.length, afterClose)
    assert.equal(clock.pending, 0)
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('all surfaces enqueue in DOM order while physical observations bypass a waiting callback', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'keyDown' && packet.windowId === 101) await waiting.promise
    })
  try {
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    f.b.focus()
    f.key(f.textareas[1]!, 'b')
    f.mouse(f.b, 'mousemove', 0, 11)
    f.mouse(f.b, 'mousemove', 0, 19)
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'activate'],
        [101, 'keyDown'],
      ],
    )
    assert.deepEqual(f.keys.at(-1), [65, 66])
    assert.deepEqual(f.pointers, [
      [11, 10, 202],
      [19, 10, 202],
    ])
    waiting.resolve()
    await settle()
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'activate'],
        [101, 'keyDown'],
        [101, 'deactivate'],
        [202, 'activate'],
        [202, 'keyDown'],
        [202, 'move'],
      ],
    )
    assert.equal((f.packets.at(-1) as { x: number }).x, 19)
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('detaching A preserves B physical keys and ignores A late failure and stale detach', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'keyDown' && packet.windowId === 101) await waiting.promise
    })
  try {
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    f.b.focus()
    f.key(f.textareas[1]!, 'b')
    const before = f.keys.length
    f.coordinator.detach(101, 1)
    assert.equal(f.textareas[0]!.removed, true)
    assert.equal(f.keys.length, before)
    assert.deepEqual(f.keys.at(-1), [65, 66])
    const replacement = f.canvas()
    f.coordinator.attach(101, 2, replacement as unknown as HTMLCanvasElement)
    f.coordinator.detach(101, 1)
    assert.equal(f.textareas[2]!.removed, false)
    waiting.reject(new Error('Old surface failed after removal'))
    await settle()
    assert.deepEqual(f.errors, [])
    assert.deepEqual(
      f.packets.slice(-2).map((packet) => [packet.windowId, packet.type]),
      [
        [202, 'activate'],
        [202, 'keyDown'],
      ],
    )
    f.key(f.page, 'a', false)
    assert.deepEqual(f.keys.at(-1), [66])
    f.key(f.page, 'b', false)
    assert.deepEqual(f.keys.at(-1), [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('mouse capture crosses another canvas without duplicate routing and IME follows active window', async () => {
  const f = fixture()
  try {
    f.mouse(f.a, 'mousedown', 1, 5)
    f.mouse(f.b, 'mousemove', 1, 15)
    f.mouse(f.b, 'mouseup', 0, 25)
    await settle()
    assert.deepEqual(
      f.packets
        .filter((packet) => ['down', 'move', 'up'].includes(packet.type))
        .map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'down'],
        [101, 'move'],
        [101, 'up'],
      ],
    )
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.b.focus()
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'old' })
    f.dispatch(f.textareas[1]!, 'compositionstart')
    f.dispatch(f.textareas[1]!, 'compositionend', { data: 'new' })
    f.key(f.textareas[0]!, 'x')
    f.key(f.textareas[1]!, 'y')
    await settle()
    assert.deepEqual(
      f.packets
        .filter((packet) => packet.type === 'text')
        .map((packet) => [packet.windowId, packet.text]),
      [[202, 'new']],
    )
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'keyDown' ? [[packet.windowId, packet.key]] : [],
      ),
      [[202, 89]],
    )
  } finally {
    f.close()
  }
})

test('pause discards old queued input without losing resumed surface activation', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'keyDown' && packet.windowId === 101) await waiting.promise
    })
  try {
    f.a.focus()
    await settle()
    f.key(f.textareas[0]!, 'a')
    f.b.focus()
    f.key(f.textareas[1]!, 'b')
    f.coordinator.setSuspended(true)
    assert.deepEqual(f.keys.at(-1), [])
    f.key(f.textareas[1]!, 'c')
    f.coordinator.setSuspended(false)
    f.key(f.textareas[1]!, 'd')
    waiting.reject(new Error('Paused operation failed'))
    await settle()
    assert.deepEqual(f.errors, [])
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type, 'key' in packet ? packet.key : 0]),
      [
        [101, 'activate', 0],
        [101, 'keyDown', 65],
        [202, 'activate', 0],
        [202, 'keyDown', 68],
      ],
    )
    assert.deepEqual(f.keys.at(-1), [68])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('hidden surfaces stop input and use the latest per-window layout on reattachment', async () => {
  const f = fixture()
  try {
    const a = new WindowState(),
      b = new WindowState()
    a.resize(400, 300)
    b.resize(1600, 1200)
    a.visible = b.visible = true
    f.coordinator.setWindow(101, a.view())
    f.coordinator.setWindow(202, b.view())
    f.mouse(f.a, 'mousemove', 0, 100)
    f.mouse(f.b, 'mousemove', 0, 100)
    assert.deepEqual(f.pointers, [
      [50, 5, 101],
      [200, 20, 202],
    ])
    a.visible = false
    f.coordinator.setWindow(101, a.view())
    f.mouse(f.a, 'mousedown', 1, 100)
    f.mouse(f.a, 'mousemove', 1, 100)
    assert.equal(f.pointers.length, 2)
    const replacement = f.canvas()
    f.coordinator.attach(202, 2, replacement as unknown as HTMLCanvasElement)
    f.coordinator.attach(202, 1, f.b as unknown as HTMLCanvasElement)
    f.mouse(replacement, 'mousemove', 0, 100)
    assert.deepEqual(f.pointers.at(-1), [200, 20, 202])
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('physical releases outside surviving canvases still clear keys after their owner closes', async () => {
  const f = fixture()
  try {
    f.mouse(f.a, 'mousedown', 1, 10)
    f.key(f.textareas[0]!, 'a')
    assert.deepEqual(f.keys.at(-1), [1, 65])
    f.coordinator.detach(101, 1)
    f.dispatch(f.page, 'mouseup', { buttons: 0 })
    assert.deepEqual(f.keys.at(-1), [65])
    f.key(f.page, 'a', false)
    assert.deepEqual(f.keys.at(-1), [])
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('host focus is idempotent during capture and composition and switches windows exactly once', async () => {
  const f = fixture()
  try {
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.mouse(f.a, 'mousedown', 1, 10)
    f.key(f.textareas[0]!, 'a')
    f.dispatch(f.textareas[0]!, 'compositionstart')
    assert.equal(f.coordinator.focus(101, 1), true)
    assert.equal(f.coordinator.focus(101), true)
    assert.equal(f.a.captures.has(7), true)
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'same-window' })
    f.mouse(f.b, 'mousemove', 1, 20)
    assert.equal(f.coordinator.focus(202, 1), true)
    assert.equal(f.coordinator.focus(202), true)
    assert.equal(f.a.captures.has(7), false)
    assert.deepEqual(f.keys.at(-1), [1, 65])
    await settle()
    assert.deepEqual(
      f.packets
        .filter((packet) => packet.type === 'activate' || packet.type === 'deactivate')
        .map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'activate'],
        [101, 'deactivate'],
        [202, 'activate'],
      ],
    )
    assert.deepEqual(
      f.packets.filter((packet) => packet.type === 'text').map((packet) => packet.text),
      ['same-window'],
    )
    assert.equal(f.packets.find((packet) => packet.type === 'move')?.windowId, 101)
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('changing focusable retains existing keys but prevents reacquisition after a real handoff', async () => {
  const f = fixture()
  try {
    assert.equal(f.coordinator.focus(101, 1), true)
    await settle()
    f.packets.length = 0
    const first = new WindowState()
    first.visible = true; first.focusable = false
    f.coordinator.setWindow(101, first.view())
    assert.equal(f.coordinator.isActive(101, 1), true)
    assert.equal(f.coordinator.ownsInputFocus(101, 1), true)
    assert.equal(f.coordinator.ownsInputFocus(101, 2), false)
    const text = f.textareas[0]!
    f.key(text, 'a'); f.key(text, 'a', false)
    await settle()
    assert.deepEqual(f.packets.filter(packet => packet.type === 'deactivate'), [])
    assert.deepEqual(f.packets.filter(packet => packet.type === 'keyDown' || packet.type === 'keyUp')
      .map(packet => [packet.windowId, packet.type]), [[101, 'keyDown'], [101, 'keyUp']])
    assert.equal(f.coordinator.focus(202, 1), true)
    assert.equal(f.coordinator.focus(101, 1), false)
    assert.equal(f.coordinator.ownsInputFocus(101, 1), false)
    first.focusable = true
    f.coordinator.setWindow(101, first.view())
    assert.equal(f.coordinator.isActive(202, 1), true)
    assert.equal(f.coordinator.focus(101, 1), true)
    await settle()
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('host focus rejects hidden, nonfocusable, paused, stale and removed surfaces', async () => {
  const f = fixture()
  try {
    assert.equal(f.coordinator.focus(101, 1), true)
    const b = new WindowState()
    f.coordinator.setWindow(202, b.view())
    assert.equal(f.coordinator.focus(202, 1), false)
    b.visible = true
    b.focusable = false
    f.coordinator.setWindow(202, b.view())
    assert.equal(f.coordinator.focus(202), false)
    b.focusable = true
    f.coordinator.setWindow(202, b.view())
    assert.equal(f.coordinator.focus(202, 2), false)
    assert.equal(document.activeElement, f.textareas[0])
    f.coordinator.setSuspended(true)
    assert.equal(f.coordinator.focus(202, 1), false)
    f.coordinator.setSuspended(false)
    assert.equal(f.coordinator.focus(202, 1), true)
    f.coordinator.detach(202, 1)
    assert.equal(f.coordinator.focus(202, 1), false)
    assert.equal(f.coordinator.focus(999), false)
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('shortcut activity follows DOM focus immediately while the first Worker activation is pending', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.type === 'activate' && packet.windowId === 101) await waiting.promise
    })
  try {
    assert.equal(f.coordinator.isActive(101), false)
    f.coordinator.focus(101, 1)
    assert.equal(f.coordinator.isActive(101, 1), true)
    assert.equal(f.coordinator.isActive(101, 2), false)
    f.coordinator.focus(202, 1)
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.isActive(202, 1), true)
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type]),
      [[101, 'activate']],
    )
    f.coordinator.setSuspended(true)
    assert.equal(f.coordinator.isActive(202), false)
    f.coordinator.setSuspended(false)
    assert.equal(f.coordinator.isActive(202), true)
    const b = new WindowState()
    f.coordinator.setWindow(202, b.view())
    assert.equal(f.coordinator.isActive(202), false)
    b.visible = true
    f.coordinator.setWindow(202, b.view())
    assert.equal(f.coordinator.isActive(202), true)
    f.coordinator.detach(202, 1)
    assert.equal(f.coordinator.isActive(202), false)
    waiting.resolve()
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('page focus restores the retained game textarea after an ordered release without replaying held input', async () => {
  const release = deferred(), f = fixture(async packet => {
    if (packet.type === 'deactivate') await release.promise
  })
  try {
    f.coordinator.focus(101); await settle()
    const textarea = f.textareas[0]!
    f.key(textarea, 'a'); await settle()
    f.packets.length = 0
    f.dispatch(f.page, 'blur'); await settle()
    assert.equal(f.document.activeElement, textarea, 'A top-level blur can retain the focused DOM element')
    assert.equal(f.coordinator.isActive(101), false)
    assert.deepEqual(f.keys.at(-1), [])
    f.dispatch(f.page, 'focus')
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.document.activeElement, textarea)
    // Browsers can additionally report element focus/focusin; these and a
    // repeated top-level focus must not generate another script activation.
    f.dispatch(textarea, 'focus')
    const focusin = new Event('focusin'); Object.defineProperty(focusin, 'target', { value: textarea })
    f.document.dispatchEvent(focusin); f.dispatch(f.page, 'focus')
    f.key(textarea, 'b'); f.key(textarea, 'b', false)
    assert.deepEqual(f.packets.map(packet => packet.type), ['deactivate'])
    release.resolve(); await settle()
    assert.deepEqual(f.packets.map(packet => [packet.windowId, packet.type,
      packet.type === 'keyDown' || packet.type === 'keyUp' ? packet.key : undefined]), [
      [101, 'deactivate', undefined], [101, 'activate', undefined], [101, 'keyDown', 66], [101, 'keyUp', 66],
    ])
    assert.deepEqual(f.keys.at(-1), []); assert.deepEqual(f.errors, [])
  } finally { release.resolve(); f.close() }
})

test('page focus uses the current DOM owner and respects host, hidden, paused and modal controls', async () => {
  const transient = new Set<EventTarget>(), f = fixture(undefined, true, target => !!target && transient.has(target)),
    host = f.canvas(), menu = f.canvas(), popup = f.canvas(), view = { ...new WindowState().view(), visible: true }
  f.rootB.append(menu); transient.add(popup)
  const returnToPage = () => { f.dispatch(f.page, 'blur'); f.dispatch(f.page, 'focus') }
  try {
    f.coordinator.focus(101); await settle()
    host.focus(); returnToPage()
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.document.activeElement, host)
    // The current element, including a second Window's own menu, determines
    // the owner; no cached pre-blur Window is resurrected.
    menu.focus(); returnToPage(); await settle()
    assert.equal(f.coordinator.isActive(202), true)
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.document.activeElement, menu)
    f.coordinator.setWindow(202, { ...view, blocked: true }); returnToPage()
    assert.equal(f.coordinator.isActive(202), false)
    f.coordinator.setWindow(202, { ...view, visible: false }); returnToPage()
    assert.equal(f.coordinator.isActive(202), false)
    f.coordinator.setWindow(202, { ...view, focusable: false }); returnToPage()
    assert.equal(f.coordinator.isActive(202), false)
    f.coordinator.setWindow(202, view); f.coordinator.setSuspended(true); returnToPage()
    assert.equal(f.coordinator.isActive(202), false)
    host.focus(); f.coordinator.setSuspended(false); returnToPage()
    assert.equal(f.coordinator.isActive(202), false)
    popup.focus(); returnToPage()
    assert.equal(f.coordinator.isActive(101), false); assert.equal(f.coordinator.isActive(202), false)
    f.coordinator.focus(101); f.coordinator.detach(101, 1); returnToPage()
    assert.equal(f.coordinator.isActive(101), false)
    await settle(); assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('menus share their Window focus while transient popup focus preserves the prior Window', async () => {
  const transient = new Set<EventTarget>(),
    f = fixture(undefined, true, (target) => !!target && transient.has(target)),
    menuA = f.canvas(),
    menuB = f.canvas(),
    popup = f.canvas(),
    consoleInput = f.canvas()
  f.rootA.append(menuA)
  f.rootB.append(menuB)
  transient.add(popup)
  try {
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    menuA.focus()
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.coordinator.focus(101), true)
    assert.equal(f.document.activeElement, menuA, 'host activation must not steal menu focus')
    menuB.focus()
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.isActive(202), true)
    assert.equal(f.coordinator.focus(202), true)
    assert.equal(f.document.activeElement, menuB)
    popup.focus()
    assert.equal(
      f.coordinator.isActive(202),
      true,
      'popup ownership does not activate another Window',
    )
    assert.equal(f.coordinator.isActive(101), false)
    consoleInput.focus()
    assert.equal(f.coordinator.isActive(202), false)
    popup.focus()
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.isActive(202), false, 'a popup cannot invent previous Window focus')
    // A's textarea lost focus before B activated through its menu. Returning to
    // A must not be swallowed by BrowserInput's private active guard.
    assert.equal(f.coordinator.focus(101), true)
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.deepEqual(f.keys.at(-1), [65])
    await settle()
    assert.deepEqual(
      f.packets
        .filter((packet) => packet.type === 'activate' || packet.type === 'deactivate')
        .map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'activate'],
        [101, 'deactivate'],
        [202, 'activate'],
        [202, 'deactivate'],
        [101, 'activate'],
      ],
    )
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('same-window menu focus releases pointer capture without Window deactivation', async () => {
  const f = fixture(undefined, true),
    menu = f.canvas()
  f.rootA.append(menu)
  try {
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.mouse(f.a, 'mousedown', 1, 10)
    menu.focus()
    assert.equal(f.a.captures.has(7), false)
    assert.equal(f.coordinator.isActive(101), true)
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'deactivate').length, 0)
    assert.equal(
      f.packets.filter((packet) => packet.type === 'cancel' && packet.windowId === 101).length,
      1,
    )
    assert.deepEqual(f.keys.at(-1), [1])
    f.dispatch(f.page, 'mouseup', { buttons: 0 })
    assert.deepEqual(f.keys.at(-1), [])
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('focus revision observes external controls during pending input and suspension', async () => {
  const waiting = deferred(),
    f = fixture(async () => waiting.promise),
    consoleInput = f.canvas()
  try {
    const initial = f.coordinator.focusRevision
    f.coordinator.focus(101)
    const game = f.coordinator.focusRevision
    assert.ok(game > initial)
    f.coordinator.focus(101)
    assert.equal(f.coordinator.focusRevision, game)
    consoleInput.focus()
    const external = f.coordinator.focusRevision
    assert.ok(external > game)
    assert.equal(f.coordinator.isActive(101), false)
    f.coordinator.setSuspended(true)
    f.a.focus()
    assert.ok(f.coordinator.focusRevision > external)
    const suspended = f.coordinator.focusRevision
    f.dispatch(f.page, 'blur')
    assert.ok(f.coordinator.focusRevision > suspended)
    f.coordinator.close()
    const closed = f.coordinator.focusRevision
    consoleInput.focus()
    assert.equal(f.coordinator.focusRevision, closed)
    waiting.resolve()
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('modal blocking is host presentation state and does not become a script Window property', () => {
  const state = new WindowState(),
    view = { ...state.view(), blocked: true }
  assert.equal(view.blocked, true)
  assert.equal(state.view().visible, false)
  assert.equal(state.view().focusable, true)
  assert.equal('blocked' in state.view(), false)
  assert.throws(() => state.set('blocked', 1), /Unsupported Window property: blocked/)
})

test('blocked surfaces reject focus, pointer, touch, keyboard and text while retaining script visibility', async () => {
  const f = fixture(),
    view = { ...new WindowState().view(), visible: true, blocked: true }
  try {
    f.coordinator.setWindow(101, view)
    assert.equal(view.visible, true)
    assert.equal(view.focusable, true)
    assert.equal(f.coordinator.focus(101), false)
    f.a.focus()
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.dispatch(f.a, 'pointerdown', {
      pointerType: 'touch',
      pointerId: 8,
      clientX: 10,
      clientY: 10,
      width: 1,
      height: 1,
    })
    f.mouse(f.a, 'mousedown', 1, 10)
    f.mouse(f.a, 'mousemove', 1, 20)
    f.key(f.a, 'a')
    f.textareas[0]!.value = 'blocked text'
    f.dispatch(f.textareas[0]!, 'input')
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.a.captures.size, 0)
    assert.equal(f.textareas[0]!.value, '')
    assert.deepEqual(f.keys, [])
    assert.deepEqual(f.pointers, [])
    await settle()
    assert.equal(f.packets.length, 0)
    assert.equal(f.coordinator.focus(202), true)
    await settle()
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type]),
      [[202, 'activate']],
    )
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('blocking cancels captured input and composition and removes queued packets behind an admitted callback', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.windowId === 101 && packet.type === 'activate') await waiting.promise
    }),
    view = { ...new WindowState().view(), visible: true, blocked: true }
  try {
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.mouse(f.a, 'mousedown', 1, 10)
    f.key(f.textareas[0]!, 'a')
    f.dispatch(f.textareas[0]!, 'compositionstart')
    assert.equal(f.a.captures.has(7), true)
    assert.deepEqual(f.keys.at(-1), [1, 65])
    f.coordinator.setWindow(101, view)
    assert.equal(f.a.captures.size, 0)
    assert.equal(f.coordinator.isActive(101), false)
    assert.deepEqual(f.keys.at(-1), [])
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'discarded' })
    f.coordinator.focus(202)
    waiting.resolve()
    await settle()
    assert.deepEqual(
      f.packets.map((packet) => [packet.windowId, packet.type]),
      [
        [101, 'activate'],
        [202, 'activate'],
      ],
    )
    f.coordinator.setWindow(101, { ...view, blocked: false })
    f.coordinator.focus(101)
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'stale composition' })
    await settle()
    assert.equal(
      f.packets.some((packet) => packet.type === 'text'),
      false,
    )
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('blocking releases physical keys after DOM blur without clearing another Window keys', async () => {
  const f = fixture()
  try {
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    f.coordinator.focus(202)
    f.key(f.textareas[1]!, 'b')
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.isActive(202), true)
    assert.deepEqual(f.keys.at(-1), [65, 66])
    f.coordinator.setWindow(101, {
      ...new WindowState().view(),
      visible: true,
      blocked: true,
    })
    assert.deepEqual(f.keys.at(-1), [66])
    assert.equal(f.coordinator.isActive(202), true)
    f.key(f.page, 'b', false)
    assert.deepEqual(f.keys.at(-1), [])
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('modal transitions invalidate pending focus even before canvas attachment and after view reuse', async () => {
  const f = fixture(),
    view = { ...new WindowState().view(), visible: true, blocked: true },
    canvas = f.canvas()
  try {
    const before = f.coordinator.focusRevision
    f.coordinator.setWindow(303, view)
    assert.ok(f.coordinator.focusRevision > before)
    const blocked = f.coordinator.focusRevision
    f.coordinator.setWindow(303, view)
    assert.equal(f.coordinator.focusRevision, blocked)
    f.coordinator.attach(303, 1, canvas as unknown as HTMLCanvasElement)
    assert.equal(f.coordinator.focus(303), false)
    view.blocked = false
    f.coordinator.setWindow(303, view)
    assert.ok(f.coordinator.focusRevision > blocked)
    assert.equal(f.coordinator.isActive(303), false)
    assert.equal(f.coordinator.focus(303), true)
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('unblocking does not reactivate a stale focused textarea or an older activation completion', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.windowId === 101 && packet.type === 'activate') await waiting.promise
    }),
    view = { ...new WindowState().view(), visible: true, blocked: true }
  try {
    f.coordinator.focus(101)
    const requestedRevision = f.coordinator.focusRevision
    f.coordinator.setWindow(101, view)
    f.coordinator.setWindow(101, { ...view, blocked: false })
    assert.ok(f.coordinator.focusRevision > requestedRevision)
    // This event-only fixture deliberately retains activeElement through inert;
    // the coordinator must not rely on the browser delivering an extra blur.
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.equal(f.coordinator.isActive(101), false)
    waiting.resolve()
    await settle()
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.packets.filter((packet) => packet.type === 'activate').length, 1)
    assert.equal(f.coordinator.focus(101), true)
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'activate').length, 2)
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('a rejected input from before blocking cannot discard input queued after unblocking', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.windowId === 101 && packet.type === 'keyDown' && packet.key === 65)
        await waiting.promise
    }),
    view = { ...new WindowState().view(), visible: true, blocked: true }
  try {
    f.coordinator.focus(101)
    await settle()
    f.key(f.textareas[0]!, 'a')
    f.coordinator.setWindow(101, view)
    f.coordinator.setWindow(101, { ...view, blocked: false })
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'b')
    waiting.reject(new Error('stale admitted input failure'))
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) => (packet.type === 'keyDown' ? [packet.key] : [])),
      [65, 66],
    )
    assert.equal(f.packets.filter((packet) => packet.type === 'activate').length, 2)
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('page resume leaves blocked canvases suspended until an explicit unblocked focus', async () => {
  const f = fixture(),
    view = { ...new WindowState().view(), visible: true, blocked: true }
  try {
    f.coordinator.focus(101)
    f.coordinator.setWindow(101, view)
    f.coordinator.setSuspended(true)
    f.coordinator.setSuspended(false)
    assert.equal(f.coordinator.focus(101), false)
    f.mouse(f.a, 'mousedown', 1, 10)
    assert.equal(f.coordinator.isActive(101), false)
    assert.deepEqual(f.pointers, [])
    f.coordinator.setWindow(101, { ...view, blocked: false })
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.focus(101), true)
    await settle()
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('queued game keyboard packets retain the route revision observed before a waiting callback', async () => {
  const waiting = deferred(),
    f = fixture(async (packet) => {
      if (packet.windowId === 101 && packet.type === 'activate') await waiting.promise
    }),
    view = inputView()
  try {
    f.coordinator.setInput(101, view)
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    f.textareas[0]!.value = 'observed before route change'
    f.dispatch(f.textareas[0]!, 'input')
    f.coordinator.setInput(
      101,
      inputView({ keyboardRoute: { windowId: 202, revision: 11, focused: 22, imeMode: 1 } }),
    )
    f.key(f.textareas[0]!, 'a', false)
    f.textareas[0]!.value = 'observed after route change'
    f.dispatch(f.textareas[0]!, 'input')
    f.mouse(f.a, 'mousemove', 0, 20)
    assert.deepEqual(
      f.packets.map((packet) => packet.type),
      ['activate'],
    )
    assert.deepEqual(f.keys.at(-1), [])
    waiting.resolve()
    await settle()
    assert.deepEqual(
      f.packets.map((packet) => [
        packet.windowId,
        packet.type,
        packet.keyboardRouteRevision,
        packet.type === 'text' ? packet.text : undefined,
      ]),
      [
        [101, 'activate', undefined, undefined],
        [101, 'keyDown', 10, undefined],
        [101, 'text', 10, 'observed before route change'],
        [101, 'keyUp', 11, undefined],
        [101, 'text', 11, 'observed after route change'],
        [101, 'move', undefined, undefined],
      ],
    )
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.equal(f.coordinator.isActive(202), false)
    assert.deepEqual(f.errors, [])
  } finally {
    waiting.resolve()
    f.close()
  }
})

test('keyboard receiver changes preserve source focus, capture and physical key ownership', async () => {
  const f = fixture()
  try {
    f.coordinator.setInput(101, inputView())
    f.dispatch(f.a, 'pointerdown', { pointerType: 'mouse', pointerId: 7 })
    f.mouse(f.a, 'mousedown', 1, 10)
    f.key(f.textareas[0]!, 'a')
    const focusRevision = f.coordinator.focusRevision,
      keyPublications = f.keys.length
    f.coordinator.setInput(
      101,
      inputView({ keyboardRoute: { windowId: 202, revision: 11, focused: 22, imeMode: 0 } }),
    )
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.coordinator.isActive(202), false)
    assert.equal(f.coordinator.focusRevision, focusRevision)
    assert.equal(f.a.captures.has(7), true)
    assert.equal(f.keys.length, keyPublications)
    assert.deepEqual(f.keys.at(-1), [1, 65])

    // Blocking the logical receiver must not clear keys physically held on A.
    // Blocking the actual source must clear them even though its route points to B.
    const blocked = { ...new WindowState().view(), visible: true, blocked: true }
    f.coordinator.setWindow(202, blocked)
    assert.deepEqual(f.keys.at(-1), [1, 65])
    assert.equal(f.keys.length, keyPublications)
    f.coordinator.setWindow(101, blocked)
    assert.deepEqual(f.keys.at(-1), [])
    assert.equal(f.a.captures.size, 0)
    await settle()
    assert.deepEqual(
      f.packets.filter((packet) => packet.type === 'activate').map((packet) => packet.windowId),
      [101],
    )
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('ordinary input uses the Window route while composition retains exact Layer ownership', async () => {
  const f = fixture(),
    route = (revision: number, focused: number) =>
      inputView({
        keyboardRoute: { windowId: 101, revision, inputRevision: 50, focused, imeMode: 1 },
      })
  try {
    f.coordinator.setInput(101, route(10, 11))
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    f.textareas[0]!.value = 'Hi'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertText' })
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'committed before Tab' })
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.coordinator.setInput(101, route(11, 12))
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'retired composition' })
    f.textareas[0]!.value = 'retired composition'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
    f.key(f.textareas[0]!, 'b')
    f.textareas[0]!.value = 'after Tab'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertText' })
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'new composition' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'keyDown' || packet.type === 'text'
          ? [
              [
                packet.type,
                packet.type === 'text' ? packet.text : packet.key,
                packet.keyboardRouteRevision,
                packet.keyboardInputRevision,
              ],
            ]
          : [],
      ),
      [
        ['keyDown', 65, 10, 50],
        ['text', 'Hi', 10, 50],
        ['text', 'committed before Tab', 10, undefined],
        ['keyDown', 66, 11, 50],
        ['text', 'after Tab', 11, 50],
        ['text', 'new composition', 11, undefined],
      ],
    )
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('editing intentions deliver one deletion through the focused window outside composition', async () => {
  const f = fixture(), editor = f.textareas[0]!
  try {
    f.coordinator.setInput(101, inputView({ keyboardRoute: {
      windowId: 101, revision: 12, inputRevision: 50, focused: 11, imeMode: 1,
    } }))
    f.coordinator.focus(101)
    assert.equal(f.dispatch(f.textareas[1]!, 'beforeinput', { inputType: 'deleteContentBackward' }).defaultPrevented, false)
    f.dispatch(editor, 'compositionstart')
    assert.equal(f.dispatch(editor, 'beforeinput', { inputType: 'deleteContentBackward' }).defaultPrevented, false)
    f.dispatch(editor, 'compositionend', { data: '' })
    assert.equal(f.dispatch(editor, 'beforeinput', { inputType: 'deleteWordBackward' }).defaultPrevented, false)

    assert(f.dispatch(editor, 'beforeinput', { inputType: 'deleteContentBackward' }).defaultPrevented)
    const key = { key: 'Delete', code: 'Delete', keyCode: 46 }
    f.dispatch(editor, 'keydown', key)
    assert(f.dispatch(editor, 'beforeinput', { inputType: 'deleteContentForward' }).defaultPrevented)
    f.dispatch(editor, 'keyup', key)

    editor.dispatchEvent(Object.assign(new Event('beforeinput'), { inputType: 'deleteContentForward' }))
    editor.value = 'remaining DOM text'
    f.dispatch(editor, 'input', { inputType: 'deleteContentForward' })
    await settle()
    assert.equal(editor.value, '')
    assert.deepEqual(f.packets.flatMap(packet => {
      if (packet.type !== 'text' && packet.type !== 'keyDown' && packet.type !== 'keyUp') return []
      assert.equal(packet.windowId, 101)
      assert.equal(packet.keyboardInputRevision, 50)
      return [[packet.type, packet.type === 'text' ? packet.text : packet.key]]
    }), [
      ['keyDown', 8], ['text', '\b'], ['keyUp', 8],
      ['keyDown', 46], ['keyUp', 46], ['keyDown', 46], ['keyUp', 46],
    ])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('host action keyup tails cannot enter a restored game but isolated keyups still can', async () => {
  const f = fixture(),
    editor = f.canvas(),
    capturedKey = (
      target: EventTarget,
      key: string,
      keyCode: number,
      down: boolean,
      repeat = false,
    ) => {
      const event = new Event(down ? 'keydown' : 'keyup', { cancelable: true })
      Object.assign(event, {
        key,
        keyCode,
        code: key,
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        repeat,
        isComposing: false,
      })
      Object.defineProperty(event, 'target', { value: target })
      // This minimal DOM fixture has no propagation tree. Deliver the actual
      // capture-before-target order with the same event identity.
      f.page.dispatchEvent(event)
      target.dispatchEvent(event)
      return event
    }
  try {
    f.coordinator.focus(101)
    editor.focus()
    assert.equal(capturedKey(editor, 'Enter', 13, true).defaultPrevented, false)
    f.coordinator.focus(101)
    assert.equal(capturedKey(f.textareas[0]!, 'Enter', 13, true, true).defaultPrevented, true)
    assert.equal(capturedKey(f.textareas[0]!, 'Enter', 13, false).defaultPrevented, false)
    // The observed host pair suppresses exactly one tail, not all unpaired ups.
    capturedKey(f.textareas[0]!, 'Enter', 13, false)
    capturedKey(f.textareas[0]!, 'Enter', 13, true)
    capturedKey(f.textareas[0]!, 'Enter', 13, false)
    editor.focus()
    capturedKey(editor, 'Escape', 27, true)
    f.coordinator.focus(101)
    capturedKey(f.textareas[0]!, 'Escape', 27, true)
    capturedKey(f.textareas[0]!, 'Escape', 27, false)
    await settle()
    // Font selection suspends game input while its controls own the keydown.
    f.coordinator.setSuspended(true)
    editor.focus()
    capturedKey(editor, 'Enter', 13, true)
    f.coordinator.setSuspended(false)
    f.coordinator.focus(101)
    capturedKey(f.textareas[0]!, 'Enter', 13, false)
    editor.focus()
    capturedKey(editor, ' ', 32, true)
    f.dispatch(f.page, 'blur')
    f.coordinator.focus(101)
    capturedKey(f.textareas[0]!, ' ', 32, false)
    capturedKey(f.textareas[0]!, 'a', 65, false)
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'keyDown' || packet.type === 'keyUp' ? [[packet.type, packet.key]] : [],
      ),
      [
        ['keyUp', 13],
        ['keyDown', 13],
        ['keyUp', 13],
        ['keyDown', 27],
        ['keyUp', 27],
        ['keyUp', 32],
        ['keyUp', 65],
      ],
    )
    assert.deepEqual(f.keys.at(-1), [])
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

for (const [changed, route] of [
  ['revision', { windowId: 202, revision: 11, focused: 22, imeMode: 1 }],
  ['receiver', { windowId: 303, revision: 10, focused: 22, imeMode: 1 }],
  ['focused Layer', { windowId: 202, revision: 10, focused: 23, imeMode: 1 }],
] as const)
  test(`a changed keyboard ${changed} rejects late composition and its duplicate input without losing the next composition`, async () => {
    const f = fixture()
    try {
      f.coordinator.setInput(
        101,
        inputView({ keyboardRoute: { windowId: 202, revision: 10, focused: 22, imeMode: 1 } }),
      )
      f.coordinator.focus(101)
      f.dispatch(f.textareas[0]!, 'compositionstart')
      f.textareas[0]!.value = 'unfinished old text'
      f.coordinator.setInput(101, inputView({ keyboardRoute: route }))
      assert.equal(f.textareas[0]!.value, '')
      f.dispatch(f.textareas[0]!, 'compositionend', { data: 'late old text' })
      f.textareas[0]!.value = 'late old text'
      f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
      f.dispatch(f.textareas[0]!, 'compositionstart')
      f.dispatch(f.textareas[0]!, 'compositionend', { data: 'new receiver text' })
      f.textareas[0]!.value = 'new receiver text'
      f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
      await settle()
      assert.deepEqual(
        f.packets.flatMap((packet) =>
          packet.type === 'text'
            ? [[packet.windowId, packet.keyboardRouteRevision, packet.text]]
            : [],
        ),
        [[101, route.revision, 'new receiver text']],
      )
      assert.equal(f.textareas[0]!.value, '')
      assert.equal(f.document.activeElement, f.textareas[0])
      assert.deepEqual(f.errors, [])
    } finally {
      f.close()
    }
  })

test('equal route snapshots and appearance updates preserve an in-progress composition', async () => {
  const f = fixture(),
    view = inputView({
      attentionX: 40,
      attentionY: 60,
      attention: { x: 40, y: 60, focusLayerId: 11, pointLayerId: 12, font: null },
    })
  try {
    f.coordinator.setInput(101, view)
    f.coordinator.focus(101)
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.textareas[0]!.value = 'still composing'
    f.coordinator.setInput(
      101,
      inputView({
        ...view,
        keyboardRoute: { ...view.keyboardRoute! },
        attention: { ...view.attention! },
      }),
    )
    f.coordinator.setInput(
      101,
      inputView({
        ...view,
        cursor: -4,
        hint: 'updated presentation',
        attentionX: 90,
        attentionY: 110,
        attention: { ...view.attention!, x: 90, y: 110 },
      }),
    )
    f.a.clientWidth = 400
    f.a.clientHeight = 300
    f.coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    f.dispatch(f.page, 'resize')
    f.dispatch(f.page, 'scroll')
    assert.equal(f.textareas[0]!.value, 'still composing')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'composition survives layout' })
    f.textareas[0]!.value = 'composition survives layout'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text' ? [[packet.text, packet.keyboardRouteRevision]] : [],
      ),
      [['composition survives layout', 10]],
    )
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.equal(f.packets.filter((packet) => packet.type === 'activate').length, 1)
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('a game keyboard route cannot intercept external or transient host editing', async () => {
  const transient = new Set<EventTarget>(),
    f = fixture(undefined, false, (target) => !!target && transient.has(target)),
    editor = f.canvas(),
    popup = f.canvas()
  transient.add(popup)
  try {
    f.coordinator.setInput(101, inputView())
    f.coordinator.focus(101)
    f.key(f.textareas[0]!, 'a')
    f.dispatch(f.textareas[0]!, 'compositionstart')
    editor.focus()
    f.coordinator.setInput(
      101,
      inputView({ keyboardRoute: { windowId: 202, revision: 11, focused: 22, imeMode: 1 } }),
    )
    const hostKey = f.key(editor, 'b')
    editor.value = 'host editor text'
    f.dispatch(editor, 'input')
    f.dispatch(editor, 'compositionstart')
    f.dispatch(editor, 'compositionend', { data: 'host composition' })
    f.key(f.textareas[0]!, 'c')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'old game composition' })
    f.textareas[0]!.value = 'old game composition'
    f.dispatch(f.textareas[0]!, 'input')
    f.key(f.page, 'a', false)
    await settle()
    assert.equal(hostKey.defaultPrevented, false)
    assert.equal(editor.value, 'host editor text')
    assert.equal(f.document.activeElement, editor)
    assert.equal(f.coordinator.isActive(101), false)
    assert.equal(f.coordinator.isActive(202), false)
    assert.deepEqual(f.keys.at(-1), [])
    assert.deepEqual(
      f.packets.flatMap((packet) => (packet.type === 'keyDown' ? [packet.key] : [])),
      [65],
    )
    assert.equal(
      f.packets.some((packet) => packet.type === 'text'),
      false,
    )
    assert.equal(f.coordinator.focus(101), true)
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'new game composition' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text' ? [[packet.text, packet.keyboardRouteRevision]] : [],
      ),
      [['new game composition', 11]],
    )

    // A transient popup preserves Window ownership, but its DOM editing still
    // belongs to the host. A late event on the old textarea is not game input.
    popup.focus()
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.document.activeElement, popup)
    f.coordinator.setInput(
      101,
      inputView({ keyboardRoute: { windowId: 202, revision: 12, focused: 23, imeMode: 1 } }),
    )
    const popupKey = f.key(popup, 'd'),
      before = f.packets.length
    f.key(f.textareas[0]!, 'e')
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'late transient game text' })
    f.textareas[0]!.value = 'late transient game text'
    f.dispatch(f.textareas[0]!, 'input')
    await settle()
    assert.equal(popupKey.defaultPrevented, false)
    assert.equal(f.packets.length, before)
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.coordinator.isActive(202), false)
    assert.equal(f.document.activeElement, popup)
    assert.deepEqual(f.keys.at(-1), [])
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('a completed composition keeps duplicate suppression when its route changes before the input event', async () => {
  const f = fixture()
  try {
    f.coordinator.setInput(101, inputView())
    f.coordinator.focus(101)
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'repeated text' })
    f.coordinator.setInput(
      101,
      inputView({ keyboardRoute: { windowId: 202, revision: 11, focused: 22, imeMode: 1 } }),
    )
    f.textareas[0]!.value = 'repeated text'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text' ? [[packet.text, packet.keyboardRouteRevision]] : [],
      ),
      [['repeated text', 10]],
    )
    f.key(f.textareas[0]!, 'b')
    f.textareas[0]!.value = 'repeated text'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertText' })
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.dispatch(f.textareas[0]!, 'compositionend', { data: 'repeated text' })
    f.textareas[0]!.value = 'repeated text'
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertFromComposition' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text' ? [[packet.text, packet.keyboardRouteRevision]] : [],
      ),
      [
        ['repeated text', 10],
        ['repeated text', 11],
        ['repeated text', 11],
      ],
    )
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('retired composition text does not swallow later ordinary insertion, paste or drop without a keydown', async () => {
  const f = fixture(),
    text = 'same text in a new edit',
    route = (revision: number) =>
      inputView({ keyboardRoute: { windowId: 202, revision, focused: 22, imeMode: 1 } })
  try {
    f.coordinator.setInput(101, inputView())
    f.coordinator.focus(101)
    f.dispatch(f.textareas[0]!, 'compositionstart')
    f.coordinator.setInput(101, route(11))
    f.dispatch(f.textareas[0]!, 'compositionend', { data: text })
    // No duplicate input follows this retired composition. Register after its
    // cleanup timer so the next edit runs after that event-loop task.
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
    assert.equal(
      f.packets.some((packet) => packet.type === 'text'),
      false,
    )
    f.textareas[0]!.value = text
    f.dispatch(f.textareas[0]!, 'input', { inputType: 'insertText' })
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text' ? [[packet.text, packet.keyboardRouteRevision]] : [],
      ),
      [[text, 11]],
    )

    for (const [inputType, revision] of [
      ['insertFromPaste', 12],
      ['insertFromDrop', 13],
    ] as const) {
      f.dispatch(f.textareas[0]!, 'compositionstart')
      f.dispatch(f.textareas[0]!, 'compositionend', { data: text })
      f.coordinator.setInput(101, route(revision))
      // These explicitly new edits must be accepted even before the old
      // compositionend cleanup task, with exactly the same string payload.
      f.textareas[0]!.value = text
      f.dispatch(f.textareas[0]!, 'input', { inputType })
      await settle()
    }
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'text'
          ? [[packet.windowId, packet.text, packet.keyboardRouteRevision]]
          : [],
      ),
      [
        [101, text, 11],
        [101, text, 11],
        [101, text, 12],
        [101, text, 12],
        [101, text, 13],
      ],
    )
    assert.deepEqual(f.keys, [])
    assert.equal(f.document.activeElement, f.textareas[0])
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('attention uses source canvas coordinates and resets its font and anchor for null or cross-window routing', async () => {
  const f = fixture(),
    view = inputView({
      attentionX: 800,
      attentionY: 600,
      attention: {
        x: 80,
        y: 120,
        focusLayerId: 11,
        pointLayerId: 12,
        font: {
          face: 'serif',
          height: -30,
          bold: true,
          italic: true,
          underline: true,
          strikeout: true,
        },
      },
    })
  try {
    f.a.offsetLeft = 13
    f.a.offsetTop = 17
    f.a.clientWidth = 400
    f.a.clientHeight = 300
    f.coordinator.setInput(101, view)
    f.coordinator.focus(101)
    const text = f.textareas[0]!,
      appearance = () => [
        text.style.left,
        text.style.top,
        text.style.fontFamily,
        text.style.fontSize,
        text.style.fontWeight,
        text.style.fontStyle,
        text.style.textDecorationLine,
        text.inputMode,
      ]
    assert.deepEqual(appearance(), [
      '53px',
      '77px',
      'serif',
      '30px',
      'bold',
      'italic',
      'underline line-through',
      'text',
    ])
    f.coordinator.setInput(101, { ...view, attention: { ...view.attention!, font: null } })
    assert.deepEqual(appearance(), ['53px', '77px', '', '16px', '', '', '', 'text'])
    f.coordinator.setInput(101, view)
    f.coordinator.setInput(101, { ...view, attention: null })
    assert.deepEqual(appearance(), ['13px', '17px', '', '16px', '', '', '', 'text'])
    f.coordinator.setInput(101, view)
    f.coordinator.setInput(101, {
      ...view,
      keyboardRoute: { windowId: 202, revision: 11, focused: 22, imeMode: 0 },
    })
    assert.deepEqual(appearance(), ['13px', '17px', '', '16px', '', '', '', 'none'])
    assert.equal(f.document.activeElement, text)
    assert.equal(f.coordinator.isActive(101), true)
    assert.equal(f.coordinator.isActive(202), false)
    f.a.offsetLeft = 29
    f.a.offsetTop = 31
    f.a.clientWidth = 1600
    f.a.clientHeight = 1200
    f.dispatch(f.page, 'resize')
    assert.deepEqual(appearance(), ['29px', '31px', '', '16px', '', '', '', 'none'])
    f.coordinator.setInput(101, view)
    assert.deepEqual(appearance(), [
      '189px',
      '271px',
      'serif',
      '30px',
      'bold',
      'italic',
      'underline line-through',
      'text',
    ])
    for (const height of [0, Infinity, 257]) {
      f.coordinator.setInput(101, {
        ...view,
        attention: {
          ...view.attention!,
          font: { ...view.attention!.font!, height },
        },
      })
      assert.equal(text.style.fontSize, '16px', `unsupported font height ${height}`)
    }
    await settle()
    assert.equal(f.packets.filter((packet) => packet.type === 'activate').length, 1)
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('input cached before attachment preserves source identity across replacement canvases', async () => {
  const f = fixture(),
    original = f.canvas(),
    replacement = f.canvas(),
    view = inputView({
      focused: 33,
      attentionX: 80,
      attentionY: 120,
      attention: { x: 80, y: 120, focusLayerId: 33, pointLayerId: 34, font: null },
      keyboardRoute: { windowId: 303, revision: 12, focused: 33, imeMode: 0 },
    })
  try {
    original.offsetLeft = 5
    original.offsetTop = 7
    f.coordinator.setInput(303, view)
    f.coordinator.attach(303, 1, original as unknown as HTMLCanvasElement)
    assert.equal(f.textareas[2]!.style.left, '85px')
    assert.equal(f.textareas[2]!.style.top, '127px')
    assert.equal(f.textareas[2]!.inputMode, 'none')
    assert.equal(f.coordinator.focus(303), true)
    f.dispatch(f.textareas[2]!, 'compositionstart')
    f.coordinator.setInput(303, {
      ...view,
      keyboardRoute: { windowId: 202, revision: 13, focused: 22, imeMode: 1 },
    })
    replacement.offsetLeft = 19
    replacement.offsetTop = 23
    f.coordinator.attach(303, 2, replacement as unknown as HTMLCanvasElement)
    assert.equal(f.textareas[2]!.removed, true)
    assert.equal(f.textareas[3]!.style.left, '19px')
    assert.equal(f.textareas[3]!.style.top, '23px')
    assert.equal(f.textareas[3]!.inputMode, 'text')
    f.dispatch(f.textareas[2]!, 'compositionend', { data: 'old canvas text' })
    assert.equal(f.coordinator.focus(303, 2), true)
    f.key(f.textareas[3]!, 'a')
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'keyDown' ? [[packet.windowId, packet.keyboardRouteRevision]] : [],
      ),
      [[303, 13]],
    )
    assert.equal(
      f.packets.some((packet) => packet.type === 'text'),
      false,
    )
    assert.equal(f.document.activeElement, f.textareas[3])
    assert.equal(f.coordinator.isActive(202), false)
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('each modifier side is observable while game callbacks keep the generic key code', async () => {
  const f = fixture()
  try {
    f.coordinator.setInput(101, inputView())
    f.coordinator.focus(101)
    for (const [key, keyCode, left, flag] of [
      ['Shift', 16, 160, 'shiftKey'], ['Control', 17, 162, 'ctrlKey'], ['Alt', 18, 164, 'altKey'],
    ] as const) {
      const emit = (target: EventTarget, type: string, code: string, location: number, held: boolean, repeat = false) =>
        f.dispatch(target, type, { key, keyCode, code, location, [flag]: held, repeat })
      const target = f.textareas[0]!
      f.keys.length = 0
      emit(target, 'keydown', key + 'Left', 1, true)
      emit(target, 'keydown', key + 'Left', 1, true, true)
      emit(target, 'keydown', key + 'Right', 0, true) // code also identifies the key when location is unavailable
      emit(f.page, 'keyup', key + 'Left', 1, true) // released over a page control
      emit(target, 'keyup', key + 'Right', 2, false)
      assert.deepEqual(f.keys, [[keyCode, left], [keyCode, left, left + 1], [keyCode, left + 1], []])
      await settle()
      assert.deepEqual(f.packets.flatMap(p => p.type === 'keyDown' || p.type === 'keyUp' ? [[p.type, p.key]] : []), [
        ['keyDown', keyCode], ['keyDown', keyCode], ['keyDown', keyCode], ['keyUp', keyCode],
      ])
      f.packets.length = 0
      f.keys.length = 0
      emit(target, 'keydown', key, 0, true)
      emit(target, 'keyup', key, 0, false)
      assert.deepEqual(f.keys, [[keyCode], []])
      await settle()
      f.packets.length = 0
    }
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('blocking the Window that owns left Control preserves another Window’s right Control', async () => {
  const f = fixture(), view = { ...new WindowState().view(), visible: true }
  try {
    f.coordinator.setWindow(101, view)
    f.coordinator.setWindow(202, view)
    f.coordinator.focus(101)
    f.dispatch(f.textareas[0]!, 'keydown', { key: 'Control', keyCode: 17, code: 'ControlLeft', location: 1, ctrlKey: true })
    f.coordinator.focus(202)
    f.dispatch(f.textareas[1]!, 'keydown', { key: 'Control', keyCode: 17, code: 'ControlRight', location: 2, ctrlKey: true })
    assert.deepEqual(f.keys.at(-1), [17, 162, 163])
    f.coordinator.setWindow(101, { ...view, blocked: true })
    assert.deepEqual(f.keys.at(-1), [17, 163])
    f.dispatch(f.page, 'keyup', { key: 'Control', keyCode: 17, code: 'ControlRight', location: 2, ctrlKey: false })
    assert.deepEqual(f.keys.at(-1), [])
    await settle()
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('Alt combinations and F10 carry system-key intent without changing physical observation', async () => {
  const f = fixture(),
    emit = (type: 'keydown' | 'keyup', key: string, keyCode: number, altKey: boolean) =>
      f.dispatch(f.textareas[0]!, type, {
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        keyCode,
        altKey,
        shiftKey: false,
        ctrlKey: false,
        repeat: false,
        isComposing: false,
      })
  try {
    f.coordinator.setInput(101, inputView())
    f.coordinator.focus(101)
    emit('keydown', 'Alt', 18, true)
    emit('keydown', 'a', 65, true)
    emit('keyup', 'a', 65, true)
    emit('keyup', 'Alt', 18, false)
    emit('keydown', 'F10', 121, false)
    emit('keyup', 'F10', 121, false)
    emit('keydown', 'b', 66, false)
    emit('keyup', 'b', 66, false)
    assert.deepEqual(f.keys, [[18], [18, 65], [18], [], [121], [], [66], []])
    await settle()
    assert.deepEqual(
      f.packets.flatMap((packet) =>
        packet.type === 'keyDown' || packet.type === 'keyUp'
          ? [[packet.type, packet.key, packet.systemKey, packet.keyboardRouteRevision]]
          : [],
      ),
      [
        ['keyDown', 18, true, 10],
        ['keyDown', 65, true, 10],
        ['keyUp', 65, true, 10],
        ['keyUp', 18, true, 10],
        ['keyDown', 121, true, 10],
        ['keyUp', 121, true, 10],
        ['keyDown', 66, undefined, 10],
        ['keyUp', 66, undefined, 10],
      ],
    )
    for (const packet of f.packets)
      if ((packet.type === 'keyDown' || packet.type === 'keyUp') && packet.key === 66)
        assert.equal(Object.hasOwn(packet, 'systemKey'), false)
    assert.deepEqual(f.errors, [])
  } finally {
    f.close()
  }
})

test('measured viewport coordinates drive physical input and IME independently of outer chrome', async () => {
  const f = fixture(), state = new WindowState()
  try {
    state.visible = true
    state.width = 240; state.height = 160
    state.layerLeft = 8; state.layerTop = 12
    state.geometry = {
      revision: 1, surfaceEpoch: 1, platform: 'dom',
      outer: { x: 0, y: 0, width: 240, height: 160 },
      client: { x: 1, y: 31, width: 238, height: 128 },
      inner: { x: 3, y: 33, width: 234, height: 124 },
      viewport: { x: 3, y: 33, width: 219, height: 109 },
      paintBox: { x: 11, y: 45, width: 400, height: 300 },
      actualZoom: { numer: 1, denom: 1 }, scrollbars: { horizontal: 15, vertical: 15 },
      scroll: { x: 0, y: 0, maxX: 189, maxY: 203 },
    }
    f.a.clientWidth = 438; f.a.clientHeight = 218
    f.a.offsetLeft = 7; f.a.offsetTop = 9
    f.coordinator.setWindow(101, state.view())
    f.coordinator.setInput(101, inputView({ attention: {
      x: 60, y: 5, focusLayerId: 11, pointLayerId: 11,
      font: { face: 'serif', height: 16, bold: false, italic: false, underline: false, strikeout: false },
    } }))
    f.coordinator.focus(101)
    f.mouse(f.a, 'mousemove', 0, 120)
    await settle()
    const move = [...f.packets].reverse().find((packet) => packet.type === 'move')
    assert.ok(move)
    if (move.type !== 'move') assert.fail('Expected a physical move packet')
    assert.equal(move.x, 60)
    assert.equal(move.y, 5)
    assert.deepEqual(move.paintBoxPoint, { x: 52, y: -7 })
    assert.equal(f.textareas[0]!.style.left, '127px')
    assert.equal(f.textareas[0]!.style.top, '19px')
    state.geometry.viewport.width = 0; state.geometry.viewport.height = 0
    f.a.clientWidth = 0; f.a.clientHeight = 0
    f.coordinator.setWindow(101, state.view())
    assert.equal(f.textareas[0]!.style.left, '7px')
    assert.equal(f.textareas[0]!.style.top, '9px')
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

test('Window entry is distinct from movement and survives a real leave, hiding and same-window popup cover', async () => {
  const env = dom(), canvas = env.canvas(), child = env.canvas(), popup = env.canvas(),
    packets: InputPacket[] = [], errors: unknown[] = [],
    coordinator = new BrowserInputCoordinator(async packet => { packets.push(packet) }, async () => {},
      () => {}, error => errors.push(error), { gamepad: false, popupWindow: target => target === popup ? 101 : undefined })
  canvas.append(child)
  const boundaries = () => packets.filter(packet => packet.type === 'enter' || packet.type === 'leave').map(packet => packet.type)
  try {
    coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    coordinator.setInput(101, inputView())
    env.dispatch(canvas, 'mouseenter')
    env.dispatch(child, 'mouseenter')
    await settle()
    assert.deepEqual(boundaries(), ['enter'])
    assert.equal(packets.some(packet => packet.type === 'move' || packet.type === 'activate'), false)
    coordinator.setMenuActive(101, 1, true)
    env.dispatch(canvas, 'mouseleave', { relatedTarget: popup, clientX: 40, clientY: 10 })
    coordinator.setMenuActive(101, 1, false)
    env.dispatch(canvas, 'mouseenter', { relatedTarget: popup })
    await settle()
    assert.deepEqual(boundaries(), ['enter'], 'Uncovering the same Window does not enter it a second time')
    env.mouse(canvas, 'mouseleave', 0, 810)
    env.dispatch(canvas, 'mouseenter')
    await settle()
    assert.deepEqual(boundaries(), ['enter', 'leave', 'enter'])
    coordinator.setMenuActive(101, 1, true)
    env.dispatch(canvas, 'mouseleave', { relatedTarget: popup, clientX: 40, clientY: 10 })
    coordinator.setMenuActive(101, 1, false)
    env.dispatch(canvas, 'mouseenter', { relatedTarget: env.page })
    await settle()
    assert.deepEqual(boundaries(), ['enter', 'leave', 'enter', 'enter'],
      'A real return from outside the popup is not mistaken for uncovering the canvas')
    coordinator.setWindow(101, { ...new WindowState().view(), visible: false })
    env.dispatch(canvas, 'mouseenter')
    await settle()
    assert.deepEqual(boundaries(), ['enter', 'leave', 'enter', 'enter'])
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    await settle()
    assert.deepEqual(boundaries(), ['enter', 'leave', 'enter', 'enter'], 'Showing a Window does not fabricate pointer input')
    env.dispatch(canvas, 'mouseenter')
    await settle()
    assert.deepEqual(boundaries(), ['enter', 'leave', 'enter', 'enter', 'enter'])
    assert.deepEqual(errors, [])
  } finally { coordinator.close(); env.restore() }
})

test('a real leave observes position before a blocked popup input completes and carries its original sequence', { timeout: 30000 }, async () => {
  const env = dom(), canvas = env.canvas(), root = env.canvas(), gate = deferred(),
    packets: InputPacket[] = [], observations: { x: number; y: number; sequence?: number }[] = [],
    errors: unknown[] = [], coordinator = new BrowserInputCoordinator(async (packet) => {
      packets.push(packet)
      if (packet.type === 'keyDown' && packet.key === 120) await gate.promise
    }, async () => {}, (x, y, _id, sequence) => { observations.push({ x, y, sequence }) },
    (error) => errors.push(error), { gamepad: false }),
    markers = () => root.children.filter((node) => node.className === 'game-virtual-cursor' && !node.removed)
  root.append(canvas)
  try {
    coordinator.attach(101, 1, canvas as unknown as HTMLCanvasElement)
    coordinator.setWindow(101, { ...new WindowState().view(), visible: true })
    coordinator.setInput(101, inputView({ cursor: -3,
      virtualCursor: { x: 40, y: 30, revision: 1, basePhysicalSequence: 0 } }))
    canvas.focus(); await settle()
    env.dispatch(env.textareas[0]!, 'keydown', { key: 'F9', code: 'F9', keyCode: 120,
      shiftKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false })
    await settle()
    assert.equal(packets.at(-1)?.type, 'keyDown')
    coordinator.setMenuActive(101, 1, true)
    env.mouse(canvas, 'mouseleave', 0, 810)
    assert.deepEqual(observations, [{ x: 810, y: 10, sequence: 1 }])
    assert.equal(packets.some((packet) => packet.type === 'leave'), false,
      'The popup input still owns the transport; physical observation does not wait for it')
    coordinator.setInput(101, inputView({ cursor: -4,
      virtualCursor: { x: 50, y: 35, revision: 2, basePhysicalSequence: 1 } }))
    gate.resolve(); await settle()
    const leave = packets.find((packet) => packet.type === 'leave')
    assert.ok(leave)
    assert.equal(leave.pointerSequence, 1, 'Queued leave retains the pre-script-write observation')
    coordinator.setMenuActive(101, 1, false)
    assert.equal(markers().length, 1)
    assert.equal(markers()[0]!.dataset.cursorRevision, '2')
    assert.equal(markers()[0]!.dataset.cursorShape, 'text')
    env.mouse(canvas, 'mouseleave', 0, 820)
    assert.deepEqual(observations.at(-1), { x: 820, y: 10, sequence: 2 })
    assert.equal(markers().length, 0, 'A later real departure retires the new virtual revision')
    await settle()
    assert.equal(packets.at(-1)?.type, 'leave')
    assert.equal(packets.at(-1)?.pointerSequence, 2)
    assert.deepEqual(errors, [])
  } finally { gate.resolve(); coordinator.close(); env.restore() }
})

test('the key trapping Layer owns language hints without rewriting composed or pasted text', async () => {
  const f = fixture(), editor = f.textareas[0]!
  try {
    f.coordinator.focus(101)
    const update = (imeMode: number, revision: number, controlIme = true) =>
      f.coordinator.setInput(101, inputView({ controlIme, imeMode: 0, keyboardRoute: {
        windowId: 202, revision, inputRevision: 90, focused: 22, imeMode,
      } }))
    for (const [mode, input, language] of [
      [6, 'text', 'ja'], [7, 'text', 'ja'], [8, 'text', 'ja'], [9, 'text', 'zh'],
      [10, 'text', 'ko'], [11, 'text', 'ko'], [4, 'text', ''], [5, 'text', ''],
      [3, '', ''], [2, 'text', ''], [1, 'text', ''], [0, 'none', ''], [12, 'none', ''],
    ] as const) {
      update(mode, 10 + mode)
      assert.deepEqual([editor.inputMode, editor.lang], [input, language])
      assert.equal(f.document.activeElement, editor)
    }
    update(6, 50)
    f.dispatch(editor, 'compositionstart')
    update(6, 50)
    f.dispatch(editor, 'compositionend', { data: 'はナＡ' })
    editor.value = 'はナＡ'
    f.dispatch(editor, 'input', { inputType: 'insertFromComposition' })
    update(9, 51, false)
    f.dispatch(editor, 'compositionstart')
    update(10, 51, false)
    assert.deepEqual([editor.inputMode, editor.lang], ['', ''])
    f.dispatch(editor, 'compositionend', { data: '한字' })
    editor.value = '한字'
    f.dispatch(editor, 'input', { inputType: 'insertFromPaste' })
    await settle()
    assert.deepEqual(f.packets.flatMap(packet => packet.type === 'text' ?
      [[packet.text, packet.keyboardRouteRevision, packet.keyboardInputRevision]] : []),
    [['はナＡ', 50, undefined], ['한字', 51, undefined], ['한字', 51, 90]])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})

for (const inputType of ['insertLineBreak', 'insertParagraph'])
  test(`soft keyboard ${inputType} reaches the game as one Return, including a noncancelable edit`, async () => {
    const f = fixture(), editor = f.textareas[0]!
    const enter = { key: 'Enter', code: 'Enter', keyCode: 13, isComposing: false }
    try {
      f.coordinator.setInput(101, inputView({ keyboardRoute: {
        windowId: 202, focused: 22, imeMode: 6, revision: 12, inputRevision: 50,
      } }))
      f.coordinator.focus(101)
      assert(!f.dispatch(f.textareas[1]!, 'beforeinput', { inputType }).defaultPrevented)
      f.dispatch(editor, 'compositionstart')
      assert(!f.dispatch(editor, 'beforeinput', { inputType }).defaultPrevented)
      f.dispatch(editor, 'compositionend', { data: '' })
      assert(f.dispatch(editor, 'beforeinput', { inputType }).defaultPrevented)
      editor.dispatchEvent(Object.assign(new Event('beforeinput'), { inputType }))
      editor.value = '\n'
      f.dispatch(editor, 'input', { inputType })
      assert.equal(editor.value, '')
      editor.value = '\n'
      f.dispatch(editor, 'input', { inputType }) // no preceding beforeinput
      assert(f.dispatch(editor, 'keydown', enter).defaultPrevented)
      assert(f.dispatch(editor, 'beforeinput', { inputType }).defaultPrevented)
      f.dispatch(editor, 'input', { inputType })
      f.dispatch(editor, 'keyup', enter)
      editor.value = '雪\n花'
      f.dispatch(editor, 'input', { inputType: 'insertFromPaste' })
      assert(f.dispatch(editor, 'beforeinput', { inputType }).defaultPrevented)
      editor.value = '月'
      f.dispatch(editor, 'input') // an unrelated legacy insertion in the same task
      editor.dispatchEvent(Object.assign(new Event('beforeinput'), { inputType }))
      editor.value = '\n'
      f.dispatch(editor, 'input')
      await settle()
      const one = [['keyDown', 13], ['text', '\r'], ['keyUp', 13]]
      assert.deepEqual(f.packets.flatMap(packet => {
        if (packet.type !== 'text' && packet.type !== 'keyDown' && packet.type !== 'keyUp') return []
        assert.equal(packet.windowId, 101)
        assert.equal(packet.keyboardInputRevision, 50)
        return [[packet.type, packet.type === 'text' ? packet.text : packet.key]]
      }), [...one, ...one, ...one, ...one, ['text', '雪\n花'], ...one, ['text', '月'], ...one])
      assert.deepEqual(f.errors, [])
    } finally { f.close() }
  })

test('composition confirmation cannot deliver its keyup to a new window or eat an unrelated release', async () => {
  const f = fixture(), a = f.textareas[0]!, b = f.textareas[1]!
  const key = (target: EventTarget, down: boolean, code: string, processing?: number) => {
    const event = new Event(down ? 'keydown' : 'keyup', { cancelable: true })
    const plain = code === 'KeyA' ? 'a' : code === 'Space' ? ' ' : 'Enter'
    Object.assign(event, { key: processing !== undefined ? 'Process' : plain, keyCode: processing ?? 0,
      code, isComposing: processing === 229, shiftKey: false, ctrlKey: false, altKey: false })
    Object.defineProperty(event, 'target', { value: target })
    f.page.dispatchEvent(event)
    target.dispatchEvent(event)
    return event
  }
  try {
    f.coordinator.focus(101)
    f.dispatch(a, 'compositionstart')
    assert(!key(a, true, 'Enter').defaultPrevented)
    f.dispatch(a, 'compositionend', { data: '花' })
    await settle()
    f.coordinator.focus(202)
    key(b, false, 'Enter')
    for (const code of ['NumpadEnter', 'Enter', 'Space', 'KeyA']) {
      key(b, true, code, code === 'Enter' ? 0 : 229)
      key(b, false, code)
    }
    key(b, false, 'Enter') // no matching keydown: keep native isolated keyup
    key(b, true, 'Enter')
    key(b, false, 'Enter')
    await settle()
    assert.deepEqual(f.packets.flatMap(p => p.type === 'keyUp' || p.type === 'keyDown' || p.type === 'text' ?
      [[p.windowId, p.type, p.type === 'text' ? p.text : p.key]] : []), [
      [101, 'text', '花'], [202, 'keyUp', 13],
      [202, 'keyDown', 13], [202, 'text', '\r'], [202, 'keyUp', 13],
    ])
    assert.deepEqual(f.errors, [])
  } finally { f.close() }
})
