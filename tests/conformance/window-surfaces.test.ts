import test from 'node:test'
import assert from 'node:assert/strict'
import { SoftwareWindowPool } from '../../src/backends/render/software-window-pool.ts'
import { BrowserWindowSurfaces } from '../../src/player/window-surfaces.ts'
import { WorkerWindowSurfaces } from '../../src/workers/window-surfaces.ts'
import { afterCanvasUpdate } from '../../src/workers/canvas-update.ts'
import { ExecutionControl } from '../../src/engine/scheduler/control.ts'
import type { FrameLayer, FrameProjection, Renderer, RendererStatus } from '../../src/engine/ports/graphics.ts'
import type {
  WindowSurfaceIdentity,
  WindowSurfaceReply,
  WindowSurfaceRequest,
} from '../../src/protocol/surfaces.ts'

type SurfaceMessage = WindowSurfaceRequest | WindowSurfaceReply

test('a stationary video picture yields beyond the Worker animation callback', async () => {
  const control = new ExecutionControl(), cancelled: number[] = []
  let fire!: () => void, resumed = false
  const work = afterCanvasUpdate(control, {
    requestAnimationFrame(callback) { fire = callback; return 12 },
    cancelAnimationFrame(id) { cancelled.push(id) },
  }).then(() => { resumed = true })
  fire()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(resumed, false, 'the script must not resume inside the same rendering opportunity')
  await work
  assert(resumed)
  control.cancel()
  assert.deepEqual(cancelled, [])
})

test('cancellation and a missing or stalled Worker refresh release all picture waiters', async () => {
  for (const mode of ['cancel', 'stalled', 'unsupported', 'absent']) {
    const control = new ExecutionControl(), cancelled: number[] = []
    let fire: (() => void) | undefined
    const work = afterCanvasUpdate(control, mode === 'absent' ? {} : {
      requestAnimationFrame(callback) {
        if (mode === 'unsupported') throw new Error('No window owner')
        fire = callback
        return 0
      },
      cancelAnimationFrame(id) { cancelled.push(id) },
    })
    if (mode === 'cancel') {
      control.cancel()
      assert.deepEqual(cancelled, [0], 'cancel must synchronously withdraw a pending refresh')
    }
    await work
    fire?.()
    control.cancel()
    assert.deepEqual(cancelled, mode === 'stalled' || mode === 'cancel' ? [0] : [])
    assert.throws(() => afterCanvasUpdate(control, {}), /Execution cancelled/)
  }
})

class FakePort {
  readonly listeners = new Set<(event: MessageEvent<unknown>) => void>()
  readonly posted: { message: SurfaceMessage; transfer?: Transferable[] }[] = []
  started = 0
  closed = 0
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void {
    assert.equal(type, 'message')
    this.listeners.add(listener)
  }
  removeEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void {
    assert.equal(type, 'message')
    this.listeners.delete(listener)
  }
  start(): void {
    this.started++
  }
  close(): void {
    this.closed++
  }
  postMessage(message: SurfaceMessage, transfer?: Transferable[]): void {
    this.posted.push({ message, transfer })
  }
  receive(data: unknown): void {
    for (const listener of [...this.listeners]) listener({ data } as MessageEvent<unknown>)
  }
  get port(): MessagePort {
    return this as unknown as MessagePort
  }
}

function canvas() {
  const offscreen = {} as OffscreenCanvas
  const state = { transfers: 0, error: undefined as Error | undefined }
  return {
    offscreen,
    state,
    element: {
      transferControlToOffscreen() {
        state.transfers++
        if (state.error) throw state.error
        return offscreen
      },
    } as HTMLCanvasElement,
  }
}

const identity = (windowId = 1, surfaceEpoch = 1, generation = 7): WindowSurfaceIdentity => ({
  generation,
  windowId,
  surfaceEpoch,
})
const request = (windowId = 1, surfaceEpoch = 1, generation = 7): WindowSurfaceRequest => ({
  type: 'request',
  ...identity(windowId, surfaceEpoch, generation),
})
const attach = (windowId = 1, surfaceEpoch = 1, generation = 7): WindowSurfaceReply => ({
  type: 'attach',
  ...identity(windowId, surfaceEpoch, generation),
  canvas: {} as OffscreenCanvas,
})

class FakeRenderer implements Renderer {
  readonly frames: { layers: FrameLayer[]; width: number; height: number; windowId?: number; projection?: FrameProjection }[] = []
  readonly listeners = new Set<(status: RendererStatus) => void>()
  status: RendererStatus = { state: 'restoring', generation: 0 }
  disposals = 0
  retries = 0
  autoReady = true
  present(layers: FrameLayer[], width: number, height: number, windowId?: number, projection?: FrameProjection): boolean {
    this.frames.push({ layers, width, height, windowId, ...(projection && { projection }) })
    if (this.autoReady && this.status.state === 'restoring') this.publish('ready')
    return this.status.state === 'ready'
  }
  subscribe(listener: (status: RendererStatus) => void): () => void {
    this.listeners.add(listener)
    listener(this.status)
    return () => {
      this.listeners.delete(listener)
    }
  }
  publish(state: RendererStatus['state'], message?: string): void {
    this.status = { state, generation: this.status.generation + 1, ...(message ? { message } : {}) }
    for (const listener of [...this.listeners]) listener(this.status)
  }
  retry(): void {
    this.retries++
    this.publish('restoring')
  }
  dispose(): void {
    this.disposals++
    this.listeners.clear()
  }
}

test('draw-device recreation replays only its retained Window frame on the same canvas and epoch', () => {
  const port = new FakePort(), made: { renderer: FakeRenderer; canvas: OffscreenCanvas; id: number }[] = []
  const surfaces = new WorkerWindowSurfaces(port.port, 7, { createRenderer(canvas, identity) {
    const renderer = new FakeRenderer(); made.push({ renderer, canvas, id: identity.windowId }); return renderer
  } })
  try {
    surfaces.openWindow(1); surfaces.openWindow(2)
    surfaces.recreateWindow(1) // Pending DOM acquisition remains the original request.
    assert.equal(port.posted.length, 2)
    port.receive(attach(1)); port.receive(attach(2))
    const layers: FrameLayer[] = [{ id: 9, x: 0, y: 0, width: 2, height: 1, opacity: 1, revision: 1,
      pixels: { width: 2, height: 1, data: new Uint8Array([255, 0, 0, 255, 0, 0, 255, 255]) },
      clip: { x: 0, y: 0, width: 2, height: 1 }, source: { x: 0, y: 0, width: 2, height: 1 }, type: 12 }]
    surfaces.present(layers, 2, 1, 1); surfaces.present([], 3, 2, 2)
    const otherFrames = made[1]!.renderer.frames.length
    surfaces.recreateWindow(1)
    assert.equal(made.length, 3)
    assert.equal(made[2]!.canvas, made[0]!.canvas)
    assert.equal(made[2]!.id, 1)
    assert.equal(surfaces.windowSurfaceEpoch(1), 1)
    assert.equal(port.posted.length, 2, 'No DOM transfer or surface epoch replacement')
    assert.equal(made[0]!.renderer.disposals, 1)
    assert.equal(made[1]!.renderer.disposals, 0)
    assert.equal(made[1]!.renderer.frames.length, otherFrames)
    assert.deepEqual(made[2]!.renderer.frames.at(-1), { layers, width: 2, height: 1, windowId: 1 })
  } finally { surfaces.dispose() }
  assert.deepEqual(made.map(({ renderer }) => renderer.disposals), [1, 1, 1])
})

test('pending and recreated surfaces retain the captured projection until a direct frame replaces it', () => {
  const port = new FakePort(), made: FakeRenderer[] = []
  const surfaces = new WorkerWindowSurfaces(port.port, 7, { createRenderer() {
    const renderer = new FakeRenderer(); made.push(renderer); return renderer
  } })
  try {
    surfaces.openWindow(1)
    const projection = { x: -4, y: 2, width: 36, height: 20, sourceWidth: 18, sourceHeight: 10, smooth: true },
      original = { ...projection }
    assert.equal(surfaces.present([], 32, 20, 1, projection), false)
    projection.x = 100
    projection.smooth = false
    port.receive(attach(1))
    assert.deepEqual(made[0]!.frames.at(-1)?.projection, original)
    surfaces.recreateWindow(1)
    assert.deepEqual(made[1]!.frames.at(-1)?.projection, original)
    assert.equal(surfaces.present([], 18, 10, 1), true)
    surfaces.recreateWindow(1)
    assert.deepEqual(made[2]!.frames.at(-1), { layers: [], width: 18, height: 10, windowId: 1 })
  } finally { surfaces.dispose() }
})

test('output recreation tolerates synchronous reentry and retirement without a second renderer or late resurrection', () => {
  const port = new FakePort(), made: FakeRenderer[] = []
  let retire = false
  const surfaces = new WorkerWindowSurfaces(port.port, 7, { createRenderer(_canvas, identity) {
    const renderer = new FakeRenderer(), dispose = renderer.dispose.bind(renderer)
    renderer.dispose = () => {
      dispose()
      surfaces.recreateWindow(identity.windowId)
      if (retire) surfaces.closeWindow(identity.windowId)
    }
    made.push(renderer); return renderer
  } })
  try {
    surfaces.openWindow(1); port.receive(attach(1))
    surfaces.recreateWindow(1)
    assert.equal(made.length, 2)
    assert.equal(made[0]!.disposals, 1)
    retire = true
    surfaces.recreateWindow(1)
    assert.equal(made.length, 2)
    assert.equal(made[1]!.disposals, 1)
    assert.equal(surfaces.windowSurfaceEpoch(1), undefined)
    surfaces.recreateWindow(1)
    port.receive(attach(1))
    assert.equal(made.length, 2)
  } finally { surfaces.dispose() }
  assert.deepEqual(made.map((renderer) => renderer.disposals), [1, 1])
})

test('surface host transfers once and ignores old generations, duplicate requests and retired epochs', () => {
  const port = new FakePort(),
    first = canvas(),
    second = canvas(),
    attached: number[][] = [],
    cleanup: string[] = []
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    {
      attach(id, epoch) {
        attached.push([id, epoch])
        return epoch === 1 ? first.element : second.element
      },
      detach(id, epoch) {
        cleanup.push(`dom:${id}:${epoch}`)
      },
    },
    { onDetach: (_canvas, id) => cleanup.push(`input:${id.windowId}:${id.surfaceEpoch}`) },
  )
  try {
    port.receive(request(1, 1, 6))
    port.receive({ ...request(), windowId: NaN })
    assert.equal(port.posted.length, 0)
    port.receive(request())
    port.receive(request())
    assert.equal(first.state.transfers, 1)
    assert.deepEqual(port.posted, [
      {
        message: { type: 'attach', ...identity(), canvas: first.offscreen },
        transfer: [first.offscreen],
      },
    ])
    assert.deepEqual(surfaces.get(1), { canvas: first.element, identity: identity() })
    port.receive({ type: 'detach', ...identity(1, 2) })
    port.receive(request(1, 1))
    port.receive(request(1, 2))
    assert.deepEqual(cleanup, ['input:1:1', 'dom:1:1'])
    assert.equal(surfaces.get(1), undefined)
    port.receive(request(1, 3))
    port.receive({ type: 'detach', ...identity(1, 1) })
    assert.deepEqual(attached, [
      [1, 1],
      [1, 3],
    ])
    assert.deepEqual(surfaces.get(1)?.identity, identity(1, 3))
  } finally {
    surfaces.dispose()
  }
  assert.equal(port.started, 1)
  assert.equal(port.closed, 1)
  assert.equal(port.listeners.size, 0)
  assert.deepEqual(cleanup, ['input:1:1', 'dom:1:1', 'input:1:3', 'dom:1:3'])
})

test('surface host reports setup failures and refuses a reused canvas on a fresh epoch', () => {
  const port = new FakePort(),
    surface = canvas(),
    cleanup: number[] = []
  const surfaces = new BrowserWindowSurfaces(port.port, 7, {
    attach: () => surface.element,
    detach: (_id, epoch) => cleanup.push(epoch),
  })
  try {
    port.receive(request())
    port.receive(request(1, 2))
    assert.equal(surface.state.transfers, 1)
    assert.equal(port.posted[1]!.message.type, 'failed')
    assert.match(
      (port.posted[1]!.message as Extract<WindowSurfaceReply, { type: 'failed' }>).message,
      /more than once/,
    )
    assert.deepEqual(cleanup, [1, 2])
    assert.equal(surfaces.get(1), undefined)
  } finally {
    surfaces.dispose()
  }
})

for (const failure of ['missing', 'transfer', 'input'] as const)
  test(`surface ${failure} setup failure cleans the DOM and reports its exact identity`, () => {
    const port = new FakePort(),
      surface = canvas(),
      cleanup: string[] = []
    if (failure === 'transfer') surface.state.error = new Error('No offscreen support')
    const surfaces = new BrowserWindowSurfaces(
      port.port,
      7,
      {
        attach: () => (failure === 'missing' ? undefined : surface.element),
        detach: () => cleanup.push('dom'),
      },
      {
        onAttach() {
          if (failure === 'input') throw new Error('Input setup failed')
        },
        onDetach: () => cleanup.push('input'),
      },
    )
    try {
      port.receive(request())
      assert.equal(surfaces.get(1), undefined)
      assert.deepEqual(cleanup, failure === 'missing' ? ['dom'] : ['input', 'dom'])
      const reply = port.posted[0]!.message
      assert.equal(reply.type, 'failed')
      assert.deepEqual([reply.generation, reply.windowId, reply.surfaceEpoch], [7, 1, 1])
    } finally {
      surfaces.dispose()
    }
  })

test('surface disposal releases other windows and closes its port after an input cleanup error', () => {
  const port = new FakePort(),
    removed: number[] = []
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    { attach: () => canvas().element, detach: (id) => removed.push(id) },
    {
      onDetach: (_canvas, id) => {
        if (id.windowId === 1) throw new Error('cleanup failed')
      },
    },
  )
  port.receive(request())
  port.receive(request(2))
  assert.throws(() => surfaces.dispose(), /cleanup failed/)
  assert.deepEqual(removed, [1, 2])
  assert.equal(port.closed, 1)
  assert.equal(port.listeners.size, 0)
  port.receive(request(3))
  assert.equal(port.posted.length, 2)
  surfaces.dispose()
  assert.equal(port.closed, 1)
})

test('disposal from the page attachment callback removes the DOM before any canvas transfer', () => {
  const port = new FakePort(),
    surface = canvas(),
    cleanup: string[] = []
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    { attach: () => surface.element, detach: () => cleanup.push('dom') },
    {
      onAttach: () => surfaces.dispose(),
      onDetach: () => cleanup.push('input'),
    },
  )
  port.receive(request())
  assert.deepEqual(cleanup, ['input', 'dom'])
  assert.equal(surface.state.transfers, 0)
  assert.equal(port.posted.length, 0)
  assert.equal(surfaces.get(1), undefined)
})

test('native Window retirement before its first surface request prevents all later attachment epochs', () => {
  const port = new FakePort(),
    attached: number[] = [],
    detached: number[] = []
  const surfaces = new BrowserWindowSurfaces(port.port, 7, {
    attach(id) {
      attached.push(id)
      return canvas().element
    },
    detach: (id) => detached.push(id),
  })
  try {
    surfaces.retireWindow(1)
    surfaces.retireWindow(1)
    port.receive(request())
    port.receive({ type: 'detach', ...identity() })
    port.receive(request(1, 2))
    port.receive(request(1, Number.MAX_SAFE_INTEGER))
    assert.deepEqual(attached, [])
    assert.deepEqual(detached, [])
    assert.equal(port.posted.length, 0)
    assert.equal(surfaces.get(1), undefined)
    port.receive(request(2))
    assert.deepEqual(attached, [2])
    assert.equal(surfaces.get(2)?.identity.windowId, 2)
  } finally {
    surfaces.dispose()
  }
})

test('native retirement releases an attached Window immediately with input cleanup before DOM removal', () => {
  const port = new FakePort(),
    cleanup: string[] = []
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    {
      attach: () => canvas().element,
      detach: (id) => cleanup.push(`dom:${id}`),
    },
    { onDetach: (_canvas, id) => cleanup.push(`input:${id.windowId}`) },
  )
  try {
    port.receive(request())
    port.receive(request(2))
    surfaces.retireWindow(1)
    assert.deepEqual(cleanup, ['input:1', 'dom:1'])
    assert.equal(surfaces.get(1), undefined)
    assert.equal(surfaces.get(2)?.identity.windowId, 2)
    surfaces.retireWindow(1)
    port.receive({ type: 'detach', ...identity() })
    port.receive(request(1, 2))
    assert.deepEqual(cleanup, ['input:1', 'dom:1'])
    assert.equal(port.posted.length, 2)
  } finally {
    surfaces.dispose()
  }
  assert.deepEqual(cleanup, ['input:1', 'dom:1', 'input:2', 'dom:2'])
})

test('native retirement from onAttach cancels transfer and permanently rejects retry requests', () => {
  const port = new FakePort(),
    surface = canvas(),
    cleanup: string[] = []
  let attachments = 0
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    {
      attach() {
        attachments++
        return surface.element
      },
      detach: () => cleanup.push('dom'),
    },
    {
      onAttach: (_canvas, id) => surfaces.retireWindow(id.windowId),
      onDetach: () => cleanup.push('input'),
    },
  )
  try {
    port.receive(request())
    assert.deepEqual(cleanup, ['input', 'dom'])
    assert.equal(surface.state.transfers, 0)
    assert.equal(surfaces.get(1), undefined)
    port.receive({ type: 'detach', ...identity() })
    port.receive(request(1, 2))
    assert.equal(attachments, 1)
    assert.equal(port.posted.length, 0)
  } finally {
    surfaces.dispose()
  }
})

test('a failed surface cannot retry into a natively retired Window', () => {
  const port = new FakePort()
  let attachments = 0,
    removals = 0
  const surfaces = new BrowserWindowSurfaces(port.port, 7, {
    attach() {
      attachments++
      if (attachments === 1) throw new Error('Temporary DOM failure')
      return canvas().element
    },
    detach: () => {
      removals++
    },
  })
  try {
    port.receive(request())
    assert.equal(port.posted[0]?.message.type, 'failed')
    surfaces.retireWindow(1)
    port.receive({ type: 'detach', ...identity() })
    port.receive(request(1, 2))
    assert.equal(attachments, 1)
    assert.equal(removals, 1)
    assert.equal(port.posted.length, 1)
    assert.equal(surfaces.get(1), undefined)
  } finally {
    surfaces.dispose()
  }
})

test('native retirement during old-surface cleanup cancels the already-started replacement request', () => {
  const port = new FakePort(),
    attached: number[] = []
  const surfaces = new BrowserWindowSurfaces(
    port.port,
    7,
    {
      attach(_id, epoch) {
        attached.push(epoch)
        return canvas().element
      },
      detach() {},
    },
    { onDetach: (_canvas, id) => surfaces.retireWindow(id.windowId) },
  )
  try {
    port.receive(request())
    port.receive(request(1, 2))
    assert.deepEqual(attached, [1])
    assert.equal(surfaces.get(1), undefined)
    port.receive(request(1, 3))
    assert.deepEqual(attached, [1])
  } finally {
    surfaces.dispose()
  }
})

for (const failure of ['input', 'dom'] as const)
  test(`native retirement stays final after ${failure} cleanup throws`, () => {
    const port = new FakePort(),
      attached: number[] = [],
      cleanup: string[] = []
    const surfaces = new BrowserWindowSurfaces(
      port.port,
      7,
      {
        attach(id) {
          attached.push(id)
          return canvas().element
        },
        detach(id) {
          cleanup.push(`dom:${id}`)
          if (failure === 'dom' && id === 1) throw new Error('cleanup failed')
        },
      },
      {
        onDetach(_canvas, id) {
          cleanup.push(`input:${id.windowId}`)
          if (failure === 'input' && id.windowId === 1) throw new Error('cleanup failed')
        },
      },
    )
    try {
      port.receive(request())
      assert.throws(() => surfaces.retireWindow(1), /cleanup failed/)
      surfaces.retireWindow(1)
      port.receive(request(1, 2))
      port.receive({ type: 'detach', ...identity(1, 2) })
      assert.deepEqual(cleanup, ['input:1', 'dom:1'])
      assert.deepEqual(attached, [1])
      assert.equal(surfaces.get(1), undefined)
      port.receive(request(2))
      assert.deepEqual(attached, [1, 2])
      assert.equal(surfaces.get(2)?.identity.windowId, 2)
    } finally {
      surfaces.dispose()
    }
  })

for (const nested of ['request', 'same-epoch-detach', 'newer-detach'] as const)
  test(`a nested ${nested} during page cleanup supersedes the outer attachment operation`, () => {
    const port = new FakePort(),
      attached: number[] = [],
      detached: number[] = []
    const surfaces = new BrowserWindowSurfaces(
      port.port,
      7,
      {
        attach(_id, epoch) {
          attached.push(epoch)
          return canvas().element
        },
        detach: (_id, epoch) => detached.push(epoch),
      },
      {
        onDetach(_canvas, id) {
          if (id.surfaceEpoch !== 1) return
          port.receive(
            nested === 'request'
              ? request(1, 3)
              : {
                  type: 'detach',
                  ...identity(1, nested === 'same-epoch-detach' ? 2 : 3),
                },
          )
        },
      },
    )
    try {
      port.receive(request())
      port.receive(request(1, 2))
      assert.deepEqual(attached, nested === 'request' ? [1, 3] : [1])
      assert.deepEqual(detached, [1])
      assert.equal(surfaces.get(1)?.identity.surfaceEpoch, nested === 'request' ? 3 : undefined)
      assert.deepEqual(
        port.posted.map(({ message }) => message.surfaceEpoch),
        nested === 'request' ? [1, 3] : [1],
      )
    } finally {
      surfaces.dispose()
    }
  })

test('worker surfaces buffer the latest frame and reject stale, duplicate and closed attachments', () => {
  const port = new FakePort(),
    backends: FakeRenderer[] = [],
    worker = new WorkerWindowSurfaces(port.port, 7, {
      createRenderer() {
        const backend = new FakeRenderer()
        backends.push(backend)
        return backend
      },
    })
  try {
    worker.openWindow(1)
    assert.equal(worker.getStatus(1)?.state, 'restoring')
    assert.equal(worker.present([], 20, 30, 1), false)
    assert.equal(worker.present([], 40, 50, 1), false)
    port.receive(attach(1, 1, 6))
    port.receive(attach(1, 2))
    port.receive(attach(2))
    assert.equal(backends.length, 0)
    port.receive(attach())
    assert.equal(worker.getStatus(1)?.state, 'ready')
    assert.ok(backends[0]!.frames.length > 0)
    assert.ok(
      backends[0]!.frames.every(
        (frame) => frame.width === 40 && frame.height === 50 && frame.windowId === 1,
      ),
    )
    port.receive(attach())
    assert.equal(backends.length, 1)
    worker.closeWindow(1)
    port.receive(attach())
    assert.equal(backends[0]!.disposals, 1)
    assert.equal(worker.present([], 1, 1, 1), false)
    assert.throws(() => worker.openWindow(1), /retired/)
    worker.openWindow(2)
    worker.closeWindow(2)
    port.receive(attach(2))
    assert.equal(backends.length, 1)
    assert.deepEqual(
      port.posted.map(({ message }) => [message.type, message.windowId, message.surfaceEpoch]),
      [
        ['request', 1, 1],
        ['detach', 1, 1],
        ['request', 2, 1],
        ['detach', 2, 1],
      ],
    )
  } finally {
    worker.dispose()
  }
  assert.equal(port.closed, 1)
  assert.equal(port.listeners.size, 0)
})

test('surface attachment bootstraps an awaiting VM without requiring a frame from its serial queue', async () => {
  const port = new FakePort(),
    backend = new FakeRenderer(),
    statuses: string[] = [],
    worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: () => backend })
  worker.subscribe((status) => statuses.push(status.state))
  try {
    worker.openWindow(1)
    const waiting = worker.waitWindowReady(1)
    port.receive(attach())
    await waiting.promise
    waiting.cancel()
    assert.equal(statuses.at(-1), 'ready')
    assert.deepEqual(backend.frames[0], { layers: [], width: 1, height: 1, windowId: 1 })
    assert.ok(statuses.includes('restoring'))
  } finally {
    worker.dispose()
  }
})

test('opening another pending surface never reports a blocking graphics state before its first frame', () => {
  const port = new FakePort(),
    backends = new Map<number, FakeRenderer>(),
    statuses: RendererStatus[] = []
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer(_canvas, id) {
      const renderer = new FakeRenderer()
      backends.set(id.windowId, renderer)
      return renderer
    },
  })
  worker.subscribe((status) => statuses.push(status))
  try {
    worker.openWindow(1)
    port.receive(attach())
    const before = statuses.length
    worker.openWindow(2)
    assert.equal(worker.getStatus(2)?.state, 'restoring')
    assert.equal(worker.getStatus(2)?.pending, true)
    assert.equal(worker.present([], 20, 30, 2), false)
    port.receive(attach(2))
    assert.equal(worker.getStatus(2)?.state, 'ready')
    assert.equal(worker.getStatus(2)?.pending, undefined)
    assert.ok(statuses.slice(before).some((status) => status.pending))
    assert.ok(
      statuses
        .slice(before)
        .every(
          (status) =>
            status.state === 'ready' || (status.state === 'restoring' && status.pending === true),
        ),
    )
    backends.get(2)!.publish('lost')
    assert.equal(statuses.at(-1)?.state, 'lost')
    assert.equal(statuses.at(-1)?.pending, undefined)
    const recovery = statuses.length
    backends.get(2)!.publish('restoring')
    assert.equal(statuses.at(-1)?.state, 'ready')
    assert.ok(
      statuses
        .slice(recovery)
        .some((status) => status.state === 'restoring' && status.pending !== true),
    )
  } finally {
    worker.dispose()
  }
})

test('an initial GPU loss revokes the pending exemption before any frame succeeds', () => {
  const port = new FakePort(),
    backend = new FakeRenderer(),
    worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: () => backend })
  backend.autoReady = false
  try {
    worker.openWindow(1)
    port.receive(attach())
    assert.equal(worker.getStatus(1)?.pending, true)
    backend.publish('lost')
    assert.equal(worker.getStatus(1)?.pending, undefined)
    backend.publish('restoring')
    assert.equal(worker.getStatus(1)?.state, 'restoring')
    assert.equal(worker.getStatus(1)?.pending, undefined)
    backend.autoReady = true
    worker.present([], 3, 4, 1)
    assert.equal(worker.getStatus(1)?.state, 'ready')
  } finally {
    worker.dispose()
  }
})

for (const result of [true, undefined] as const)
  test(`a successful ${String(result)} present ends pending even before the backend reports ready`, () => {
    const port = new FakePort(),
      statuses: RendererStatus[] = []
    let emit: ((status: RendererStatus) => void) | undefined
    const worker = new WorkerWindowSurfaces(port.port, 7, {
      createRenderer: () => ({
        present: () => result,
        subscribe(listener) {
          emit = listener
          listener({ state: 'restoring', generation: 0 })
          return () => {
            emit = undefined
          }
        },
        dispose() {},
      }),
    })
    worker.subscribe((status) => statuses.push(status))
    try {
      worker.openWindow(1)
      assert.equal(statuses.at(-1)?.pending, true)
      port.receive(attach())
      assert.equal(statuses.at(-1)?.state, 'restoring')
      assert.equal(statuses.at(-1)?.pending, undefined)
      assert.equal(worker.getStatus(1)?.pending, undefined)
      emit!({ state: 'restoring', generation: 1 })
      assert.equal(worker.getStatus(1)?.pending, undefined)
      emit!({ state: 'ready', generation: 2 })
      assert.equal(statuses.at(-1)?.state, 'ready')
    } finally {
      worker.dispose()
    }
  })

for (const failure of ['host', 'factory'] as const)
  test(`worker retries a ${failure} failure with a new epoch and never adopts the old canvas`, async () => {
    const port = new FakePort(),
      backend = new FakeRenderer()
    let factories = 0
    const worker = new WorkerWindowSurfaces(port.port, 7, {
      createRenderer() {
        factories++
        if (failure === 'factory' && factories === 1) throw new Error('GPU creation failed')
        return backend
      },
    })
    try {
      worker.openWindow(1)
      const waiting = worker.waitWindowReady(1),
        outcomes: string[] = []
      void waiting.promise.then(
        () => outcomes.push('ready'),
        () => outcomes.push('rejected'),
      )
      port.receive(
        failure === 'host' ? { type: 'failed', ...identity(), message: 'DOM failed' } : attach(),
      )
      assert.equal(worker.getStatus(1)?.state, 'failed')
      assert.equal(worker.getStatus(1)?.pending, undefined)
      await Promise.resolve()
      assert.deepEqual(outcomes, [])
      worker.retry(1)
      assert.equal(worker.getStatus(1)?.state, 'restoring')
      assert.equal(worker.getStatus(1)?.pending, undefined)
      assert.deepEqual(
        port.posted.map(({ message }) => [message.type, message.surfaceEpoch]),
        [
          ['request', 1],
          ['detach', 1],
          ['request', 2],
        ],
      )
      const before = factories
      port.receive(attach())
      port.receive({ type: 'failed', ...identity(), message: 'Late failure' })
      assert.equal(factories, before)
      await Promise.resolve()
      assert.deepEqual(outcomes, [])
      port.receive(attach(1, 2))
      await waiting.promise
      waiting.cancel()
      assert.deepEqual(outcomes, ['ready'])
      assert.equal(worker.getStatus(1)?.state, 'ready')
      assert.equal(factories, before + 1)
      worker.closeWindow(1)
      worker.retry(1)
      port.receive(attach(1, 2))
      assert.equal(factories, before + 1)
      assert.equal(backend.disposals, 1)
    } finally {
      worker.dispose()
    }
  })

test('a cancelled readiness wait can retire an unattached Window without creating GPU resources', async () => {
  const port = new FakePort()
  let created = 0
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer() {
      created++
      return new FakeRenderer()
    },
  })
  worker.openWindow(1)
  const waiting = worker.waitWindowReady(1),
    rejected = assert.rejects(waiting.promise, /readiness wait was cancelled/)
  waiting.cancel()
  await rejected
  worker.closeWindow(1)
  port.receive(attach())
  assert.equal(created, 0)
  worker.dispose()
  assert.equal(port.closed, 1)
})

test('context recovery keeps the same surface and one ready Window cannot clear another failure', () => {
  const port = new FakePort(),
    backends = new Map<number, FakeRenderer>(),
    statuses: RendererStatus[] = []
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer(_canvas, identity) {
      const backend = new FakeRenderer()
      backends.set(identity.windowId, backend)
      return backend
    },
  })
  worker.subscribe((status) => statuses.push(status))
  try {
    worker.openWindow(1)
    port.receive(attach())
    worker.openWindow(2)
    port.receive(attach(2))
    backends.get(1)!.publish('failed', 'broken A')
    backends.get(2)!.publish('lost')
    backends.get(2)!.publish('restoring')
    assert.equal(worker.getStatus(2)?.state, 'ready')
    assert.equal(statuses.at(-1)?.state, 'failed')
    assert.match(statuses.at(-1)?.message ?? '', /Window 1: broken A/)
    assert.equal(worker.present([], 2, 3, 2), true)
    worker.retry(1)
    assert.equal(backends.get(1)!.retries, 1)
    assert.equal(statuses.at(-1)?.state, 'ready')
    assert.deepEqual(
      port.posted.map(({ message }) => message.type),
      ['request', 'request'],
    )
  } finally {
    worker.dispose()
  }
  assert.deepEqual(
    [...backends.values()].map((backend) => backend.disposals),
    [1, 1],
  )
})

test('disposing during renderer construction releases the new backend and ignores further port replies', () => {
  const port = new FakePort(),
    backend = new FakeRenderer()
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer() {
      worker.closeWindow(1)
      return backend
    },
  })
  worker.openWindow(1)
  port.receive(attach())
  assert.equal(backend.disposals, 1)
  assert.equal(backend.frames.length, 0)
  assert.equal(worker.getStatus(1), undefined)
  worker.dispose()
  port.receive(attach())
  assert.equal(backend.disposals, 1)
})

test('a renderer without status subscriptions can retry a failed frame on its existing surface', () => {
  const port = new FakePort(),
    frames: number[][] = []
  let recovered = false,
    disposed = 0
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer: () => ({
      present(_layers, width, height) {
        frames.push([width, height])
        if (!recovered) throw new Error('Temporary draw failure')
        return true
      },
      retry: () => {
        recovered = true
      },
      dispose: () => {
        disposed++
      },
    }),
  })
  try {
    worker.openWindow(1)
    worker.present([], 30, 40, 1)
    port.receive(attach())
    assert.equal(worker.getStatus(1)?.state, 'failed')
    worker.retry(1)
    assert.equal(worker.getStatus(1)?.state, 'ready')
    assert.deepEqual(frames, [
      [30, 40],
      [30, 40],
    ])
    assert.equal(port.posted.length, 1)
  } finally {
    worker.dispose()
  }
  assert.equal(disposed, 1)
})

test('worker disposal retains both backend cleanup errors while retiring all surfaces and closing the port', () => {
  const port = new FakePort(),
    disposed: number[] = []
  const worker = new WorkerWindowSurfaces(port.port, 7, {
    createRenderer(_canvas, id) {
      return {
        present: () => true,
        subscribe(listener) {
          listener({ state: 'ready', generation: 1 })
          return () => {
            if (id.windowId === 1) throw new Error('unsubscribe failure')
          }
        },
        dispose() {
          disposed.push(id.windowId)
          if (id.windowId === 1) throw new Error('GPU cleanup failure')
        },
      }
    },
  })
  worker.openWindow(1)
  port.receive(attach())
  worker.openWindow(2)
  port.receive(attach(2))
  assert.throws(
    () => worker.dispose(),
    (error: unknown) => {
      assert.ok(error instanceof AggregateError)
      assert.deepEqual(
        error.errors.map((item: Error) => item.message),
        ['unsubscribe failure', 'GPU cleanup failure'],
      )
      return true
    },
  )
  assert.deepEqual(disposed, [1, 2])
  assert.deepEqual(
    port.posted.map(({ message }) => [message.type, message.windowId]),
    [
      ['request', 1],
      ['request', 2],
      ['detach', 1],
      ['detach', 2],
    ],
  )
  assert.equal(port.closed, 1)
  assert.equal(port.listeners.size, 0)
  port.receive(attach(3))
  assert.equal(worker.getStatuses().size, 0)
})

class SoftwareCanvas extends EventTarget {
  width = 1
  height = 1
  lost = false
  queryLoss = true
  fail = false
  commits = 0
  last: number[] = []
  get handle() { return this as unknown as OffscreenCanvas }
  getContext(name: string) {
    assert.equal(name, '2d')
    return {
      isContextLost: this.queryLoss ? () => this.lost : undefined,
      createImageData: (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }),
      putImageData: (image: ImageData, x: number, y: number) => {
        if (this.fail) throw new Error('Cannot commit software frame')
        assert.deepEqual([x, y, image.width, image.height], [0, 0, this.width, this.height])
        this.last = [...image.data]
        this.commits++
      },
    }
  }
}

test('software Windows keep independent frames, replay after loss and retry failures without changing surface identity', async () => {
  const port = new FakePort(), pool = new SoftwareWindowPool()
  const worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: canvas => pool.attach(canvas) })
  const first = new SoftwareCanvas(), second = new SoftwareCanvas()
  const scene = (channel: number): FrameLayer[] => {
    const area = { width: 2, height: 1, x: 0, y: 0 }
    return [{ ...area, id: 3, type: 1, revision: 1, source: area, clip: area, opacity: 1,
      pixels: { width: 2, height: 1, data: Uint8Array.of(channel, 1, 2, 0, 3, 4, channel, 0) } }]
  }
  const color = (channel: number) => [channel, 1, 2, 255, 3, 4, channel, 255]
  try {
    worker.openWindow(1)
    worker.openWindow(2)
    const waiting = [worker.waitWindowReady(1).promise, worker.waitWindowReady(2).promise]
    assert.equal(worker.present(scene(5), 2, 1, 1), false)
    port.receive({ ...attach(1), canvas: first.handle })
    port.receive({ ...attach(2), canvas: second.handle })
    await Promise.all(waiting)
    assert.equal(worker.present(scene(42), 2, 1, 2), true)
    assert.deepEqual(first.last, color(5))
    assert.deepEqual(second.last, color(42))
    first.lost = true
    const loss = new Event('contextlost', { cancelable: true })
    first.dispatchEvent(loss)
    assert.equal(loss.defaultPrevented, false)
    assert.equal(worker.getStatus(1)?.state, 'lost')
    assert.equal(worker.present(scene(21), 2, 1, 2), true)
    const before = first.commits
    worker.retry(1)
    assert.equal(first.commits, before)
    first.lost = false
    first.dispatchEvent(new Event('contextrestored'))
    assert.equal(worker.getStatus(1)?.state, 'ready')
    assert.equal(first.commits, before + 1)
    assert.deepEqual(first.last, color(5))
    first.fail = true
    assert.equal(worker.present(scene(99), 2, 1, 1), false)
    assert.equal(worker.getStatus(1)?.state, 'failed')
    assert.deepEqual(first.last, color(5))
    first.fail = false
    worker.retry(1)
    assert.equal(worker.getStatus(1)?.state, 'ready')
    assert.deepEqual(first.last, color(99))
    worker.recreateWindow(1)
    assert.equal(worker.windowSurfaceEpoch(1), 1)
    assert.deepEqual(first.last, color(99))
    assert.deepEqual(second.last, color(21))
    worker.closeWindow(1)
    const committed = first.commits
    first.dispatchEvent(new Event('contextrestored'))
    assert.equal(first.commits, committed)
    assert.deepEqual([first.width, first.height], [0, 0])
    assert.equal(worker.present(scene(17), 2, 1, 2), true)
    assert.deepEqual(second.last, color(17))
  } finally { worker.dispose(); pool.dispose() }
  assert.deepEqual([second.width, second.height], [0, 0])
  assert.equal(port.closed, 1)
  assert.throws(() => pool.attach(first.handle), /disposed/)
})

test('missing 2D output remains retryable on a new canvas and only an attached software Window is announced', async () => {
  let notices = 0
  const port = new FakePort(), pool = new SoftwareWindowPool(() => { notices++ })
  const worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: canvas => pool.attach(canvas) })
  const canvas = new SoftwareCanvas()
  canvas.queryLoss = false
  try {
    worker.openWindow(1)
    const waiting = worker.waitWindowReady(1)
    port.receive({ ...attach(1), canvas: { getContext: () => null } })
    assert.equal(worker.getStatus(1)?.state, 'failed')
    assert.match(worker.getStatus(1)?.message ?? '', /OffscreenCanvas 2D/)
    assert.equal(notices, 0)
    worker.retry(1)
    assert.equal(worker.windowSurfaceEpoch(1), 2)
    port.receive({ ...attach(1, 1), canvas: canvas.handle })
    assert.equal(canvas.commits, 0)
    port.receive({ ...attach(1, 2), canvas: canvas.handle })
    await waiting.promise
    assert.equal(worker.getStatus(1)?.state, 'ready')
    assert.deepEqual(canvas.last, [8,10,15,255])
    canvas.dispatchEvent(new Event('contextlost'))
    worker.retry(1)
    assert.equal(worker.getStatus(1)?.state, 'lost')
    canvas.dispatchEvent(new Event('contextrestored'))
    assert.equal(worker.getStatus(1)?.state, 'ready')
    worker.recreateWindow(1)
    assert.equal(notices, 1)
  } finally { worker.dispose(); pool.dispose() }
})

// Stand in for just the scratch 2D context. Keep the production port and
// generation/epoch checks, including replacement on the same owned canvas.
async function withPictureReadback(run: () => Promise<void> | void) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas')
  class Scratch {
    constructor(public width: number, public height: number) {}
    getContext() {
      let source: { lastByte: number; lost?: boolean; onRead?(): void }
      return {
        imageSmoothingEnabled: true,
        drawImage(input: typeof source) { source = input },
        getImageData: () => {
          source.onRead?.()
          const data = new Uint8ClampedArray(this.width * this.height * 4)
          data[data.length - 1] = source.lastByte
          return { data }
        },
        isContextLost: () => source.lost,
      }
    }
  }
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, value: Scratch })
  try { await run() }
  finally {
    if (previous) Object.defineProperty(globalThis, 'OffscreenCanvas', previous)
    else Reflect.deleteProperty(globalThis, 'OffscreenCanvas')
  }
}

test('a delayed canvas read or late receipt cannot confirm pixels after the Worker resumes', t => withPictureReadback(async () => {
  let now = 0, cost = 0
  t.mock.method(performance, 'now', () => now)
  const port = new FakePort(), control = new ExecutionControl()
  const worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: () => new FakeRenderer() })
  try {
    worker.openWindow(1)
    const surface = { width: 2, height: 2, lastByte: 0, onRead: () => { now += cost } }
    port.receive({ ...attach(), canvas: surface })
    worker.present([], 2, 2, 1)
    const start = port.posted.length
    assert.equal(await worker.waitForPicture(1, control), false, 'Fully transparent Worker snapshot')
    surface.lastByte = 7
    cost = 10001
    assert.equal(await worker.waitForPicture(1, control), false)
    assert.equal(port.posted.length, start)
    cost = 19
    for (const wait of [141, 140]) {
      const deadline = performance.timeOrigin + now + 160
      const pending = worker.waitForPicture(1, control), message = port.posted.at(-1)!.message
      if (message.type !== 'picture') assert.fail('Missing picture request')
      assert.equal(message.expiresAt, deadline)
      now += wait
      port.receive({ type: 'pictureResult', ...identity(), serial: message.serial, matched: true, attempts: 1 })
      assert.equal(await pending, wait === 140)
    }
  } finally { worker.dispose() }
}))

test('page checks both deadlines, visibility and backing size before accepting the captured pixels', t => withPictureReadback(() => {
  let now = 0, reads = 0, next = 0, change: (() => void) | undefined
  t.mock.method(performance, 'now', () => now)
  const port = new FakePort(), frames = new Map<number, () => void>()
  const document = { hidden: false, defaultView: {
    requestAnimationFrame(callback: () => void) { frames.set(++next, callback); return next },
    cancelAnimationFrame(handle: number) { frames.delete(handle) },
  } }
  const surface = Object.assign(canvas().element, { width: 2, height: 2, ownerDocument: document, isConnected: true,
    lastByte: 7, onRead() { reads++; change?.() } })
  const page = new BrowserWindowSurfaces(port.port, 7, { attach: () => surface, detach() {} })
  const pixels = new Uint8ClampedArray(16)
  pixels[15] = 7
  let serial = 0
  const observe = (remaining: number, delay: number, during?: () => void) => {
    change = during
    const expiresAt = performance.timeOrigin + now + remaining
    port.receive({ ...identity(), type: 'picture', serial: ++serial, expiresAt, picture: { width: 2, height: 2, pixels } })
    now += delay
    const callback = frames.get(next)
    frames.delete(next)
    callback?.()
    const message = port.posted.at(-1)!.message
    if (message.type !== 'pictureResult') assert.fail('Missing picture reply')
    assert.equal(message.serial, serial)
    assert.equal(frames.size, 0)
    return [message.matched, message.attempts]
  }
  try {
    port.receive(request())
    assert.deepEqual(observe(-1, 0), [false, 0])
    assert.deepEqual(observe(60, 60), [false, 0])
    assert.deepEqual(observe(160, 120), [false, 0])
    assert.equal(reads, 0)
    assert.deepEqual(observe(160, 15, () => { now += 10001 }), [false, 1])
    assert.deepEqual(observe(30, 15, () => { now += 15 }), [false, 1])
    assert.deepEqual(observe(160, 15, () => { document.hidden = true }), [false, 1])
    document.hidden = false
    assert.deepEqual(observe(160, 15, () => { surface.width = 3 }), [false, 1])
    surface.width = 2
    assert.deepEqual(observe(160, 15, () => { now += 19 }), [true, 1])
  } finally { page.dispose() }
}))

test('stationary movie receipts identify the exact window, canvas epoch and submission', () => withPictureReadback(async () => {
  const port = new FakePort(), control = new ExecutionControl()
  const worker = new WorkerWindowSurfaces(port.port, 7, { createRenderer: () => new FakeRenderer() })
  const reply = (id: number, serial: number, epoch = 1, generation = 7) =>
    port.receive({ type: 'pictureResult', ...identity(id, epoch, generation), serial, matched: true, attempts: 1 })
  try {
    for (const id of [1, 2]) {
      worker.openWindow(id)
      assert.equal(await worker.waitForPicture(id, control), false)
      port.receive({ ...attach(id), canvas: { width: id === 1 ? 200 : 4096, height: id === 1 ? 128 : 2160, lastByte: id } })
      assert.equal(worker.present([], 1, 1, id), true)
    }
    const left = worker.waitForPicture(1, control), right = worker.waitForPicture(2, control)
    for (const [index, size] of [200 * 128, 256 * 160].entries()) {
      const { message, transfer } = port.posted[2 + index]!
      if (message.type !== 'picture') assert.fail('Missing picture request')
      assert.equal(message.picture.pixels.length, size * 4)
      assert.equal(message.picture.pixels.at(-1), index + 1)
      assert.equal(message.serial, 1)
      assert.equal(transfer?.[0], message.picture.pixels.buffer)
    }
    reply(1, 1, 2)
    reply(1, 1, 1, 8)
    port.receive({ type: 'pictureResult', ...identity(), serial: 1, matched: true, attempts: 0 })
    reply(2, 1)
    assert.equal(await right, true)
    const newer = worker.waitForPicture(1, control)
    assert.equal(await left, false)
    reply(1, 1)
    worker.recreateWindow(1)
    assert.equal(await newer, false)
    const rebuilt = worker.waitForPicture(1, control)
    reply(1, 2)
    reply(1, 3)
    assert.equal(await rebuilt, true)
    const replaced = worker.waitForPicture(1, control)
    worker.present([], 1, 1, 1)
    assert.equal(await replaced, false)
    const retired = worker.waitForPicture(2, control)
    worker.closeWindow(2)
    assert.equal(await retired, false)
    const cancelled = worker.waitForPicture(1, control)
    control.cancel()
    reply(1, 5)
    assert.equal(await cancelled, false)
    assert.equal(await worker.waitForPicture(1, new ExecutionControl()), false, 'No reply must not block the VM')
    const final = worker.waitForPicture(1, new ExecutionControl())
    worker.dispose()
    assert.equal(await final, false)
  } finally { worker.dispose() }
}))

test('the page waits through a late resize and an outdated pixel, then retires stale refreshes', () => withPictureReadback(() => {
  const port = new FakePort(), frames = new Map<number, () => void>()
  let next = 0
  const view = {
    requestAnimationFrame(callback: () => void) { frames.set(++next, callback); return next },
    cancelAnimationFrame(handle: number) { frames.delete(handle) },
  }
  const tick = () => {
    const [id, callback] = [...frames][0]!
    frames.delete(id)
    callback()
  }
  const document = { hidden: false, defaultView: view }
  const surface = () => Object.assign(canvas().element, {
    width: 1, height: 1, ownerDocument: document, isConnected: true, lastByte: 6, lost: false,
  })
  const first = surface(), second = surface()
  const page = new BrowserWindowSurfaces(port.port, 7, {
    attach: (_id, epoch) => epoch === 1 ? first : second, detach() {},
  })
  const pixels = new Uint8ClampedArray(2 * 2 * 4)
  pixels[pixels.length - 1] = 7
  const requestPicture = (serial: number, epoch = 1) => ({
    ...identity(1, epoch), type: 'picture' as const, serial, picture: { width: 2, height: 2, pixels },
  })
  const receipts = () => port.posted.flatMap(({ message }) =>
    message.type === 'pictureResult' ? [[message.surfaceEpoch, message.serial, message.matched]] : [])
  try {
    port.receive(request())
    port.receive({ ...requestPicture(1), picture: { width: 2, height: 2, pixels: pixels.slice(1) } })
    port.receive({ ...requestPicture(1), picture: { width: 2, height: 2, pixels: new Uint8ClampedArray(16) } })
    port.receive({ ...requestPicture(1), expiresAt: NaN })
    port.receive(requestPicture(1, 2))
    port.receive({ ...requestPicture(1), generation: 2 })
    assert.equal(frames.size, 0)
    port.receive(requestPicture(1))
    tick()
    first.width = first.height = 2
    tick()
    assert.deepEqual(receipts(), [], 'The last byte of the old frame still differs')
    first.lastByte = 7
    tick()
    assert.deepEqual(receipts(), [[1, 1, true]])
    assert.deepEqual(port.posted.at(-1)?.message,
      { type: 'pictureResult', ...identity(), serial: 1, matched: true, attempts: 3 })
    port.receive(requestPicture(1))
    assert.equal(frames.size, 0, 'Duplicate request')
    first.lastByte = 6
    port.receive(requestPicture(2))
    for (let i = 0; i < 4; i++) tick()
    assert.deepEqual(receipts().at(-1), [1, 2, false])
    assert.equal(frames.size, 0)
    document.hidden = true
    port.receive(requestPicture(3))
    assert.deepEqual(receipts().at(-1), [1, 3, false])
    document.hidden = false
    first.lost = true
    port.receive(requestPicture(4))
    tick()
    assert.deepEqual(receipts().at(-1), [1, 4, false])
    first.lost = false
    port.receive(requestPicture(5))
    const stale = [...frames.values()][0]!
    port.receive(requestPicture(6))
    stale()
    assert.deepEqual(receipts().at(-1), [1, 5, false])
    assert.equal(frames.size, 1)
    port.receive(request(1, 2))
    assert.equal(frames.size, 0)
    second.width = second.height = 2
    second.lastByte = 7
    port.receive(requestPicture(99))
    port.receive(requestPicture(1, 2))
    tick()
    assert.deepEqual(receipts().slice(4), [[1, 5, false], [2, 1, true]])
    port.receive(requestPicture(2, 2))
    const retired = [...frames.values()][0]!
    page.retireWindow(1)
    retired()
    assert.equal(frames.size, 0)
    assert.equal(receipts().length, 6)
  } finally { page.dispose() }
}))
