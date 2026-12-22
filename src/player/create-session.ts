import { EngineSession, type EngineEvent, type SessionDependencies } from '../engine/session.ts'
import { TjsWasmRuntime } from '../backends/script/tjs-wasm/runtime.ts'
import type { ModuleFactory, WasmManifest } from '../backends/script/tjs-wasm/module.ts'
import { createScriptBackend } from './script-backend.ts'
import { WorkerWindowSurfaces } from '../workers/window-surfaces.ts'
import { afterCanvasUpdate } from '../workers/canvas-update.ts'
import { BrowserGraphics } from '../backends/text/browser/graphics.ts'
import { BrowserDrawingWorkers } from '../backends/render/drawing-workers.ts'
import { readScript, readText, writeText } from '../backends/files/text-codecs.ts'
import { inflateImage, deflateImage } from '../backends/files/blob-source.ts'
import { createSessionArchiveReader } from '../backends/files/archive-reader.ts'
import type { ArchiveReader, Resource } from '../engine/ports/storage.ts'
import { IndexedDbSaveStore } from '../backends/files/indexeddb-saves.ts'
import { WebAppLocks } from '../backends/files/web-app-locks.ts'
import { fillWebRandomBytes } from '../backends/system/web-crypto.ts'
import { normalizeSystemDataPath } from '../engine/system/environment.ts'
import { copySystemColorPalette } from '../engine/graphics/system-colors.ts'
import { copySystemDisplayMetrics } from '../engine/system/display.ts'
import { PortAudioBackend } from '../backends/audio/port-backend.ts'
import { PortVideoBackend } from '../backends/video/port-backend.ts'
import { configureLegacyMedia, legacyMediaManifestFile } from '../backends/video/legacy/transcode.ts'
import { PortClipboardBackend } from '../backends/clipboard/port-backend.ts'
import { PortHelpBackend } from '../backends/help/port-backend.ts'
import { PortWindowGeometry } from '../backends/window/port-geometry.ts'
import type { InitializeRequest, ScriptBackendLinked, SessionEvent } from '../protocol/session.ts'
import { fontManifestFile, imageZlibManifestFile, imageJpegManifestFile } from './build-info.ts'
import { loadImageZlibKernel } from '../backends/image-zlib/module.ts'
import { LazyImageInflaterProvider } from '../engine/graphics/image-inflater-provider.ts'
import { loadImageJpegKernel } from '../backends/image-jpeg/module.ts'
import { LazyImageJpegProvider } from '../engine/graphics/image-jpeg-provider.ts'
import { loadFontKernel } from '../backends/text/freetype/module.ts'
import { copyGameProject, type GameEncodings, type GameProject } from '../engine/storage/project.ts'
import { copyCddaDiscs } from '../engine/ports/cdda.ts'
import { copyJpegPrecision } from './jpeg-precision.ts'

export function createSession(request: InitializeRequest, project?: GameProject, distribution?: ArchiveReader,
  encodings: GameEncodings = {}, discImports?: Resource[], bootPatches?: Resource[]): EngineSession {
  // Reject invalid configuration before any port backend or surface owns the
  // transferred channels. Player validates template syntax before preparation;
  // only here is the frozen executable directory available for path bounds.
  const dataPath = request.dataPath
  const jpegPrecision = copyJpegPrecision(request.jpegPrecision)
  const cddaDiscs = copyCddaDiscs(request.cddaDiscs)
  const storageProject = copyGameProject(project)
  normalizeSystemDataPath(dataPath, storageProject?.executableDirectory)
  const systemColors = copySystemColorPalette(request.systemColors)
  const systemDisplay = copySystemDisplayMetrics(request.systemDisplay)
  configureLegacyMedia(new URL('../' + legacyMediaManifestFile, request.manifestUrl).href)
  const arguments_ = new Map<string, string>(request.debugMode ? [['-debug', 'yes']] : [])
  if (dataPath !== undefined) arguments_.set('-datapath', dataPath)
  if (jpegPrecision !== undefined) arguments_.set('-jpegdec', jpegPrecision)
  let sequence = 0
  const event = (entry: EngineEvent) => {
    const message: SessionEvent = { ...entry, generation: request.generation, sequence: ++sequence }
    request.events.postMessage(message)
  }
  const archives = createSessionArchiveReader(distribution, encodings.zipEncoding)
  const renderer = new WorkerWindowSurfaces(request.surfaces, request.generation, {
    onSoftwareRendering: () => event({ type: 'log', level: 'info', text: 'WebGL2 输出不可用，使用 Canvas 2D 软件绘制。' }),
  })
  const observePictures: NonNullable<SessionDependencies['afterWindowUpdate']> = async (control, windows) => {
    await Promise.all([afterCanvasUpdate(control), ...windows.map(id => renderer.waitForPicture(id, control))])
  }
  const session: EngineSession = new EngineSession({
    archives,
    project: storageProject, ...encodings,
    cddaDiscs,
    bootPatches,
    discImports: distribution && discImports ? { resources: discImports, archives: distribution } : undefined,
    systemFonts: request.systemFonts,
    systemColors,
    drawingWorkers: new BrowserDrawingWorkers(),
    systemDisplay,
    activity: request.activity,
    application: request.application,
    windowMoveSupported: request.windowMoveSupported === true,
    // GameWindows supplies measured DOM geometry. Legacy custom embeddings
    // without this optional port explicitly use the unframed engine platform.
    windowGeometry: request.geometry ? new PortWindowGeometry(request.geometry, request.generation) : undefined,
    arguments: arguments_,
    yieldToHost: () => new Promise((resolve) => setTimeout(resolve, 0)),
    afterVideoPresentation: observePictures,
    afterWindowUpdate: observePictures,
    renderer,
    graphics: new BrowserGraphics(() =>
      loadFontKernel(new URL('../' + fontManifestFile, request.manifestUrl).href, session.control),
      () => event({ type: 'log', level: 'info', text: '系统字体查询超时，继续选择后备字体。' })),
    inflateImage,
    imageInflater: new LazyImageInflaterProvider(() => loadImageZlibKernel(
      new URL('../' + imageZlibManifestFile, request.manifestUrl).href, session.control), () => session.control),
    imageJpeg: new LazyImageJpegProvider(() => loadImageJpegKernel(
      new URL('../' + imageJpegManifestFile, request.manifestUrl).href, session.control), () => session.control),
    deflateImage,
    now: () => performance.now(),
    schedule: (callback, delay) => {
      const timer = setTimeout(callback, delay)
      return () => clearTimeout(timer)
    },
    decodeScript: readScript,
    readText,
    writeText,
    saveStore: new IndexedDbSaveStore(request.gameId, () => session.saveProfile()),
    appLocks: new WebAppLocks(request.gameId),
    fillRandomBytes: fillWebRandomBytes,
    audio: new PortAudioBackend(request.audio),
    video: new PortVideoBackend(request.video),
    clipboard: request.clipboard
      ? new PortClipboardBackend(request.clipboard, request.generation)
      : undefined,
    help: request.help ? new PortHelpBackend(request.help, request.generation) : undefined,
    event,
    async createRuntime(handler, control, options) {
      const controller = new AbortController()
      const unsubscribe = control.onCancel(() => controller.abort())
      try {
        const response = await fetch(request.manifestUrl, {
          signal: controller.signal,
          cache: 'no-cache',
        })
        if (!response.ok) throw new Error('WASM assets are missing. Run npm run build:wasm.')
        const manifest = (await response.json()) as WasmManifest
        if (manifest.abi !== 5) throw new Error('WASM manifest ABI mismatch')
        if (manifest.capabilities?.objectIdentity !== 1)
          throw new Error('WASM manifest is missing native object identity support')
        if (manifest.capabilities?.nativeReleaseState !== 1)
          throw new Error('WASM manifest is missing native release-state support')
        if (manifest.capabilities?.nativeOwnerComparison !== 1)
          throw new Error('WASM manifest is missing native owner comparison support')
        if (manifest.capabilities?.nativeClipboard !== 1)
          throw new Error('WASM manifest is missing native Clipboard support')
        if (manifest.capabilities?.nativePad !== 1)
          throw new Error('WASM manifest is missing native Pad support')
        if (manifest.capabilities?.nativeEvents !== 1)
          throw new Error('WASM manifest is missing native Timer / AsyncTrigger support')
        if (manifest.capabilities?.nativeSoundBuffers !== 1)
          throw new Error('WASM manifest is missing native sound buffer support')
        if (manifest.capabilities?.nativeMenuItem !== 2)
          throw new Error('WASM manifest is missing native MenuItem registration support (v2)')
        if (manifest.capabilities?.nativeDrawDevice !== 1)
          throw new Error('WASM manifest is missing native PassThroughDrawDevice support')
        if (manifest.capabilities?.nativeDebug !== 1)
          throw new Error('WASM manifest is missing native Debug support')
        if (manifest.capabilities?.nativePhaseVocoder !== 1)
          throw new Error('WASM manifest is missing native PhaseVocoder support')
        if (manifest.capabilities?.nativeSystem !== 9)
          throw new Error('WASM manifest is missing native System support')
        if (manifest.capabilities?.nativeRandom !== 1)
          throw new Error('WASM manifest is missing native random entropy support')
        if (manifest.capabilities?.nativeMessages !== 4)
          throw new Error('WASM manifest is missing native TVP message support')
        if (manifest.capabilities?.nativeMidi !== 1)
          throw new Error('WASM manifest is missing native MIDI output support')
        if (manifest.capabilities?.nativeStorages !== 3)
          throw new Error('WASM manifest is missing native Storages support')
        if (manifest.capabilities?.nativeTextStreams !== 2)
          throw new Error('WASM manifest is missing native text stream support')
        if (manifest.capabilities?.nativeHelp !== 1)
          throw new Error('WASM manifest is missing native help support')
        if (manifest.capabilities?.nativeKagDispatch !== 3)
          throw new Error('WASM manifest is missing native KAG dispatch support (v3)')
        if (options.lowMemory && manifest.capabilities?.nativeLowMemory !== 1)
          throw new Error('WASM manifest is missing low memory startup support')
        const supportsJspi = 'Suspending' in WebAssembly && typeof WebAssembly.Suspending === 'function' &&
          'promising' in WebAssembly && typeof WebAssembly.promising === 'function'
        return await createScriptBackend(request.backend, manifest.variants, supportsJspi,
          request.scriptStartup === 'recover', control, text => event({ type: 'log', level: 'info', text }),
          async (variant, assets, linked) => {
            const moduleUrl = new URL(assets.mjs.file, request.manifestUrl).href
            const wasmUrl = new URL(assets.wasm.file, request.manifestUrl).href
            const imported = (await import(/* @vite-ignore */ moduleUrl)) as { default: ModuleFactory }
            control.check()
            return TjsWasmRuntime.create(async config => {
              const module = await imported.default(config)
              linked()
              if (request.scriptStartup) {
                const message: ScriptBackendLinked = { type: 'script-backend-linked', backend: variant,
                  generation: request.generation, sequence: ++sequence }
                request.events.postMessage(message)
              }
              return module
            }, handler, { variant, debugMode: options.debugMode, lowMemory: options.lowMemory,
              control, locateFile: () => wasmUrl })
          })
      } finally {
        unsubscribe()
      }
    },
  })
  session.control.onCancel(() => archives.dispose())
  return session
}
