import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  EngineSession,
  type EngineEvent,
  type SessionDependencies,
} from '../../src/engine/session.ts'
import { TjsWasmRuntime } from '../../src/backends/script/tjs-wasm/runtime.ts'
import { readScript, readText, writeText } from '../../src/backends/files/text-codecs.ts'
import { inflateImage, deflateImage } from '../../src/backends/files/blob-source.ts'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import type { ModuleFactory, NativeModule, WasmManifest, WasmVariant } from '../../src/backends/script/tjs-wasm/module.ts'
import { createHeadlessImageInflaterProvider } from './image-zlib.ts'
import { createHeadlessImageJpegProvider } from './image-jpeg.ts'
import type { Resource } from '../../src/engine/ports/storage.ts'

const directory = resolve('.generated/wasm')
const manifest: WasmManifest = JSON.parse(readFileSync(resolve(directory, 'manifest.json'), 'utf8'))
export async function loadHeadlessRuntime(
  variant: WasmVariant,
  inspectModule?: (module: NativeModule) => void,
): Promise<SessionDependencies['createRuntime']> {
  const assets = manifest.variants[variant]
  if (!assets) throw new Error(`Missing ${variant} test kernel`)
  const { default: factory } = (await import(
    pathToFileURL(resolve(directory, assets.mjs.file)).href
  )) as { default: ModuleFactory }
  const wasmBinary = new Uint8Array(readFileSync(resolve(directory, assets.wasm.file)))
  const load: ModuleFactory = inspectModule ? async options => {
    const module = await factory(options)
    inspectModule(module)
    return module
  } : factory
  const create: SessionDependencies['createRuntime'] = (handler, control, options) =>
    TjsWasmRuntime.create(load, handler, { control, wasmBinary, variant, ...options })
  return create
}
export const createHeadlessRuntime = await loadHeadlessRuntime('asyncify')

export function createHeadlessSession(overrides: Partial<SessionDependencies> = {}) {
  const logs: string[] = []
  const events: EngineEvent[] = []
  const archives = createSessionArchiveReader()
  const session: EngineSession = new EngineSession({
    archives,
    yieldToHost: () => new Promise((resolve) => setTimeout(resolve, 0)),
    inflateImage,
    imageInflater: createHeadlessImageInflaterProvider(() => session.control),
    imageJpeg: createHeadlessImageJpegProvider(() => session.control),
    deflateImage,
    createRuntime: createHeadlessRuntime,
    renderer: { present() {}, dispose() {} },
    graphics: {
      decode: async () => {
        throw new Error('Unexpected image decoding')
      },
      text: () => {
        throw new Error('Unexpected text drawing')
      },
    },
    now: () => performance.now(),
    schedule: (callback, delay) => {
      const timer = setTimeout(callback, delay)
      return () => clearTimeout(timer)
    },
    decodeScript: readScript,
    readText,
    writeText,
    event: (event) => {
      events.push(event)
      if (event.type === 'log') logs.push(event.text)
    },
    ...overrides,
  })
  session.control.onCancel(() => archives.dispose())
  return { session, logs, events }
}

export async function headless(
  files: Record<string, string | Uint8Array> = {},
  overrides: Partial<SessionDependencies> = {},
  configFiles?: readonly Resource[],
) {
  const { session, logs, events } = createHeadlessSession(overrides)
  const resources = Object.entries(files).map(([name, text]) => {
    const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text
    return { name, size: bytes.length, read: async () => bytes }
  })
  await session.initialize(configFiles ?? resources)
  session.mount(resources)
  return { session, logs, events }
}
