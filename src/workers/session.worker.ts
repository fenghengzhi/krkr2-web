import { exposeRpc } from 'vite-plugin-worker-rpc/runtime'
import { createSession } from '../player/create-session.ts'
import { importSources } from '../backends/files/import-resources.ts'
import { IndexedDbSaveStore } from '../backends/files/indexeddb-saves.ts'
import { resolveFiles, type SourceFile } from '../backends/files/source-files.ts'
import { readRemoteManifest } from '../backends/files/remote-manifest.ts'
import { HttpRangePool } from '../backends/files/http-range.ts'
import { IndexedDbHttpCache } from '../backends/files/indexeddb-http-cache.ts'
import { gameIdentity, projectIdentity } from '../player/game-identity.ts'
import { localLauncherConfigs } from '../player/launcher-configs.ts'
import { copyGameEncodings, copyProjectSelection, type GameEncodings, type GameProject, type ProjectSelection } from '../engine/storage/project.ts'
import { discOnlyInput, prepareProject } from '../engine/storage/distribution.ts'
import { DistributionChoiceError } from '../engine/storage/distribution-path.ts'
import { copyImportDirectories } from '../engine/storage/import-directories.ts'
import { discAddress, discStoragePath, nativeDiscPath } from '../engine/storage/public-path.ts'
import { createSessionArchiveReader } from '../backends/files/archive-reader.ts'
import { prepareDroppedResources } from '../backends/files/drop-resources.ts'
import { BlobSource } from '../backends/files/blob-source.ts'
import type { Resource } from '../engine/ports/storage.ts'
import { PROTOCOL_VERSION, type InputAdmissionAck, type RemoteGameFile, type SessionApi } from '../protocol/session.ts'
import type { EngineSession, SessionAdmission } from '../engine/session.ts'
import { LibraryService, type LibraryLease } from '../player/library/service.ts'

let generation = 0
let session: EngineSession | undefined
const sources = new HttpRangePool()
// The outer ZIP feeds the game's own archive decoder. Separate their cursors
// so an inner read can request more outer bytes while its decoder is active.
let distributionReader: ReturnType<typeof createSessionArchiveReader> | undefined
let preparedEncodings: GameEncodings = {}
sources.signal.addEventListener('abort', () => distributionReader?.dispose(), { once: true })
let prepared: SourceFile[] | undefined
let preparedResources: Resource[] | undefined
let preparedDirectories: readonly string[] | undefined
let discImports: Resource[] | undefined
let bootPatches: Resource[] | undefined
let configFiles: Resource[] | undefined
let preparedProject: GameProject | undefined
let gameId: string | undefined
let preparing = false
let libraryLease: LibraryLease | undefined
let frameTimer: ReturnType<typeof setInterval> | undefined
let frameDelay = 0
function syncFrames() {
  const snapshot = session?.snapshot()
  const activity =
    snapshot && !['stopping', 'stopped', 'failed'].includes(snapshot.state)
      ? snapshot.activity.state
      : undefined
  const delay = activity === 'visible' ? 16 : activity === 'hidden' ? 250 : 0
  if (delay === frameDelay) return
  if (frameTimer) clearInterval(frameTimer)
  frameTimer = undefined
  frameDelay = delay
  if (delay)
    frameTimer = setInterval(() => {
      try {
        session?.present()
      } catch (error) {
        if (frameTimer) clearInterval(frameTimer)
        frameTimer = undefined
        frameDelay = 0
        session?.fail(error)
      }
    }, delay)
}
let mounting = false
let pendingClicks = 0
function active(): EngineSession {
  if (!session) throw new Error('Session has not been initialized')
  return session
}
function openSaveStore(): IndexedDbSaveStore {
  if (!session || !gameId) throw new Error('Session has not been initialized')
  return new IndexedDbSaveStore(gameId)
}
function reserveInput(): void {
  if (pendingClicks >= 64) throw new Error('Input queue is full; wait for the current script')
  pendingClicks++
}
function admitInput(accept: (target: EngineSession) => SessionAdmission): InputAdmissionAck {
  const target = active()
  reserveInput()
  let admission: SessionAdmission
  try {
    admission = accept(target)
  } catch (error) {
    pendingClicks--
    throw error
  }
  return observeInputAdmission(target, admission)
}
function observeInputAdmission(target: EngineSession, admission: SessionAdmission, reserved = true): InputAdmissionAck {
  // The page owns only the admission ACK. Keep the slot and the captured
  // Session until this particular callback operation settles, including when
  // a newer UI action or shutdown has overtaken its acknowledgment.
  void admission.completion.then(
    () => {
      if (reserved) pendingClicks--
    },
    (error: unknown) => {
      if (reserved) pendingClicks--
      if (target.control.cancelled) return
      try {
        target.fail(error)
      } catch (failure) {
        // Failure reporting may itself lose a disposed event port. The
        // detached completion must never become an unhandled rejection.
        console.error('Unable to report an admitted input failure', failure)
      }
    },
  )
  return { status: admission.status }
}
async function completeInput(operation: (target: EngineSession) => Promise<void>): Promise<void> {
  const target = active()
  reserveInput()
  try {
    await operation(target)
  } finally {
    pendingClicks--
  }
}
const api: SessionApi = {
  async remoteCacheStats() {
    return sources.cacheStats()
  },
  async prepare(files, selection, entry, discs, cacheRemote) {
    sources.signal.throwIfAborted()
    if (session || preparing || prepared) throw new Error('Worker already owns a game source')
    preparing = true
    let deadline = performance.now() + 8
    const checkpoint = async () => {
      sources.signal.throwIfAborted()
      if (performance.now() >= deadline) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        deadline = performance.now() + 8
      }
      // Indexed resources retain this checkpoint after prepare. Preserve the
      // same pause/cancel boundary as resources indexed by mount().
      const activeSession = session
      if (activeSession) {
        await activeSession.control.wait()
        activeSession.control.check()
      }
      sources.signal.throwIfAborted()
    }
    try {
      let filesReady: SourceFile[], identity: string, requested: ProjectSelection,
        project: GameProject | undefined, resources: Resource[] | undefined, directories: readonly string[] | undefined,
        manifestFiles: RemoteGameFile[] | undefined
      if ('libraryId' in files) {
        libraryLease = await (await LibraryService.open()).acquire(files.libraryId, sources.signal)
        filesReady = libraryLease.files
        directories = libraryLease.record.directories
        identity = libraryLease.record.gameId
        requested = libraryLease.record.project ? { mode: 'root', ...libraryLease.record.project } : { mode: 'collection' }
      } else {
        requested = copyProjectSelection(selection ?? ('manifestUrl' in files ? { mode: 'auto' } : undefined))
        if (cacheRemote === true && ('manifestUrl' in files || Array.isArray(files) && files.some((file) => 'url' in file)))
          sources.enableBlockCache(new IndexedDbHttpCache())
        if ('manifestUrl' in files) {
          manifestFiles = await readRemoteManifest(files.manifestUrl, sources)
          files = manifestFiles
        } else if ('directories' in files) {
          directories = copyImportDirectories(files.directories, files.files)
          files = files.files
        }
        filesReady = await resolveFiles(files, checkpoint, sources)
        identity = await gameIdentity(filesReady, checkpoint)
      }
      preparedEncodings = copyGameEncodings(libraryLease?.record ?? requested)
      if (requested.mode !== 'collection' || directories?.length || (!libraryLease && discOnlyInput(filesReady.map((file) => file.path), discs))) {
        distributionReader = createSessionArchiveReader(undefined, preparedEncodings.zipEncoding)
        resources = await importSources(filesReady, checkpoint, { lazyArchives: true })
        const mount = await prepareProject(resources, { ...requested, ...preparedEncodings }, distributionReader, checkpoint,
          entry, libraryLease?.record.cddaDiscs ?? discs, undefined, directories)
        resources = mount.resources
        directories = mount.directories
        discImports = mount.discImports
        bootPatches = mount.bootPatches
        configFiles = mount.configFiles
        project = mount.project
        const actual = await projectIdentity(libraryLease?.record.sourceGameId ?? identity, project)
        if (libraryLease && actual !== identity)
          throw new Error('Library project identity mismatch; import the game again')
        identity = actual
      }
      sources.signal.throwIfAborted()
      prepared = filesReady
      preparedResources = resources
      preparedDirectories = directories
      preparedProject = project
      gameId = identity
      if (manifestFiles) return { gameId: identity, files: manifestFiles }
      // Report optional launcher choices once, before game code can fail.
      // Reuse the installed resource names without rereading the package or
      // exposing remote inputs, saved overlays or game-authored log text.
      if (Array.isArray(files) && files.every(file => 'blob' in file)) {
        const launcherConfigs = localLauncherConfigs(resources ?? filesReady, requested, project)
        if (launcherConfigs.length) return { gameId: identity, launcherConfigs }
      }
      return identity
    } catch (error) {
      sources.close()
      await libraryLease?.close()
      if (error instanceof DistributionChoiceError) return { distributionChoices: error.choices }
      throw error
    } finally {
      preparing = false
    }
  },
  async initialize(request) {
    sources.signal.throwIfAborted()
    if (session) throw new Error('Worker already owns a session')
    if (request.version !== PROTOCOL_VERSION) throw new Error('Worker protocol mismatch')
    if (request.clipboard !== undefined && !(request.clipboard instanceof MessagePort))
      throw new Error('Invalid clipboard channel')
    if (request.help !== undefined && !(request.help instanceof MessagePort))
      throw new Error('Invalid help channel')
    if (request.geometry !== undefined && !(request.geometry instanceof MessagePort))
      throw new Error('Invalid Window geometry channel')
    if (request.windowMoveSupported !== undefined && typeof request.windowMoveSupported !== 'boolean')
      throw new Error('Invalid Window move capability')
    if (!prepared || request.gameId !== gameId)
      throw new Error('Prepare the game sources before initializing')
    // Saved bindings belong to this game, independently of the importing form
    // or embedding host. Legacy records still accept the host's existing option.
    const savedDiscs = libraryLease?.record.cddaDiscs
    session = createSession(savedDiscs === undefined ? request : { ...request, cddaDiscs: savedDiscs },
      preparedProject, distributionReader, preparedEncodings, discImports, bootPatches)
    discImports = undefined
    bootPatches = undefined
    generation = request.generation
    session.control.onCancel(() => sources.close())
    await session.initialize(configFiles ?? preparedResources)
    configFiles = undefined
    sources.signal.throwIfAborted()
    syncFrames()
    return session.snapshot()
  },
  async mount() {
    if (mounting) throw new Error('A mount operation is already in progress')
    const target = active()
    if (target.snapshot().state !== 'ready') throw new Error('Session is not ready for mounting')
    if (!prepared) throw new Error('Game sources are not prepared')
    mounting = true
    try {
      let deadline = performance.now() + 8
      const resources = preparedResources ?? await importSources(prepared, async () => {
        target.control.check()
        if (performance.now() >= deadline) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
          deadline = performance.now() + 8
        }
        await target.control.wait()
        target.control.check()
      }, { lazyArchives: true })
      target.control.check()
      target.mount(resources, preparedDirectories)
      prepared = undefined
      preparedResources = undefined
      preparedDirectories = undefined
      return target.snapshot()
    } finally {
      mounting = false
    }
  },
  async changeDisc(change, files) {
    const target = active()
    if (files && (!Array.isArray(files) || !files.length || files.length > 10000 ||
        files.some((file) => !file || !(file.blob instanceof Blob) || typeof file.path !== 'string' || 'url' in file)))
      throw new Error('请选择有效的本地光盘文件。')
    const check = async () => { target.control.check(); sources.signal.throwIfAborted() }
    await target.changeDisc(change, files ? async () =>
      importSources(await resolveFiles(files, check), check, { lazyArchives: true }) : undefined)
  },
  async start(entry) {
    if (mounting) throw new Error('Wait for file import to finish')
    const saved = libraryLease?.record.project
    if (saved?.bootDisc && preparedProject?.bootDisc === saved.bootDisc) {
      const path = discAddress(nativeDiscPath(entry) ?? entry)
      if (path && path.drive === discAddress(saved.executableDirectory)?.drive)
        entry = discStoragePath(discAddress(preparedProject.executableDirectory)!.drive, path.path)
    }
    await active().start(entry)
    return active().snapshot()
  },
  async evaluate(source) {
    return active().evaluate(source)
  },
  async evaluateForConsole(source) {
    return active().evaluateForConsole(source)
  },
  async executionProgress() {
    return active().executionProgress()
  },
  async pause() {
    active().pause()
    return active().snapshot()
  },
  async resume() {
    active().resume()
    return active().snapshot()
  },
  async retryGraphics() {
    active().retryGraphics()
    return active().snapshot()
  },
  async setActivity(activity) {
    active().setActivity(activity)
    syncFrames()
    return active().snapshot()
  },
  async applicationActivation(requestGeneration, value) {
    if (requestGeneration !== generation) return { status: 'ignored' }
    // This is one replacing application source, independent of the physical
    // input queue. Its own event/receipt budgets and settlement still apply.
    const target = active()
    return observeInputAdmission(target, target.acceptApplicationActivation(value), false)
  },
  async click(x, y) {
    await completeInput((target) => target.click(x, y))
  },
  async inspect() {
    return active().snapshot()
  },
  async pointerMove(x, y) {
    await completeInput((target) => target.pointerMove(x, y))
  },
  async pointerState(x, y, windowId, pointerSequence, physicalScreen) {
    active().pointerState(x, y, windowId, pointerSequence, physicalScreen)
  },
  async screenPointerState(screen) {
    active().screenPointerState(screen)
  },
  async input(packet) {
    return admitInput((target) => target.acceptInput(packet, false))
  },
  async dropFiles(request) {
    if (!request || request.generation !== generation) return { status: 'ignored' }
    const target = active()
    reserveInput()
    let admission: SessionAdmission
    try {
      admission = await target.acceptFileDrop(request, prepareDroppedResources(request.tree))
    } catch (error) { pendingClicks--; throw error }
    return observeInputAdmission(target, admission)
  },
  async cancelFileDrop(request) {
    if (request?.generation === generation) active().cancelFileDrop(request)
  },
  async keyState(keys) {
    active().keyState(keys)
  },
  async exitFullScreen(windowId) {
    await active().exitFullScreen(windowId)
  },
  async activateWindow(windowId) {
    return admitInput((target) => target.acceptActivateWindow(windowId))
  },
  async closeWindow(windowId) {
    return admitInput((target) => target.acceptCloseWindow(windowId))
  },
  async moveWindow(windowId, left, top) {
    active().moveWindow(windowId, left, top)
  },
  async windowMove(message) {
    return active().windowMove(message)
  },
  async windowPopup(message) {
    return admitInput((target) => target.acceptWindowPopup(message))
  },
  async resizeWindow(windowId, width, height) {
    await active().resizeWindow(windowId, width, height)
  },
  async refreshWindowGeometry(windowId) {
    await active().refreshWindowGeometry(windowId)
  },
  async menuClick(id, popup) {
    return admitInput((target) => target.acceptMenuClick(id, popup))
  },
  async menuDismiss(popup) {
    active().menuDismiss(popup)
  },
  async setDebugVisibility(panel, visible) {
    active().setDebugVisibility(panel, visible)
    return active().snapshot()
  },
  async setSystemFonts(fonts) {
    active().setSystemFonts(fonts)
  },
  async setSystemDisplay(requestGeneration, update) {
    if (requestGeneration !== generation) return
    active().setSystemDisplay(update)
  },
  async selectFont(id, face) {
    active().selectFont(id, face)
  },
  async padFont(requestGeneration, id, epoch) {
    if (requestGeneration !== generation) return null
    return active().padFont(id, epoch)
  },
  async pad(message) {
    if (message.generation !== generation) return { status: 'ignored' }
    return active().pad(message)
  },
  async selectSystemDialog(id, value) {
    return active().selectSystemDialog(id, value)
  },
  async openStorageFile(id, filterIndex, file) {
    if (!(file instanceof File)) throw new Error('请选择设备上的文件。')
    return active().openStorageFile(id, filterIndex, file.name, new BlobSource(file))
  },
  async browseStorageSelector(id, directory) {
    return active().browseStorageSelector(id, directory)
  },
  async previewFont(id, face, kind) {
    return active().previewFont(id, face, kind)
  },
  async stop() {
    sources.close()
    prepared = undefined
    preparedResources = undefined
    preparedDirectories = undefined
    discImports = undefined
    bootPatches = undefined
    preparedProject = undefined
    configFiles = undefined
    if (frameTimer) clearInterval(frameTimer)
    frameTimer = undefined
    frameDelay = 0
    await session?.stop()
    await libraryLease?.close()
    libraryLease = undefined
  },
  async listSaveFiles(scope) {
    return active().listSaveFiles(scope)
  },
  async exportSaves(scope, selected) {
    return active().exportSaves(scope, selected)
  },
  async importSaves(files, scope) {
    await active().importSaves(files, scope)
  },
  async listSaveVersions() {
    const store = openSaveStore()
    try { return await store.sources() } finally { store.close() }
  },
  async saveVersionPaths(id) {
    const target = active(), store = openSaveStore()
    try { return { paths: await store.sourcePaths(id), destination: target.saveProfile().directory } }
    finally { store.close() }
  },
  async copyVersionSaves(id, directory, replace, selected) {
    if (typeof replace !== 'boolean') throw new Error('无效的存档复制选项')
    const target = active(), store = openSaveStore()
    try { return await target.copyVersionSaves(() => store.readDirectory(id, directory, selected), replace) }
    finally { store.close() }
  },
}
exposeRpc(api, self)
