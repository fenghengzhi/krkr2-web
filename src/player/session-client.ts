import type { PadMessage } from '../protocol/pad.ts'
import type { WindowMoveMessage } from '../engine/ports/window-move.ts'
import type { WindowPopupMessage } from '../engine/ports/window-popup.ts'
import { copySystemDisplayUpdate, type SystemDisplayUpdate } from '../engine/system/display.ts'
import { createRpcClient, type RpcClient } from 'vite-plugin-worker-rpc/runtime'
import { transfer } from 'vite-plugin-worker-rpc/client'
import type { SaveExportEntry, SaveFile, SaveScope } from '../engine/ports/saves.ts'
import type { InputPacket, PhysicalPointerScreen } from '../engine/ports/input.ts'
import type { FontDescriptor } from '../engine/ports/fonts.ts'
import type { ImageJpegPrecision } from '../engine/ports/image-jpeg.ts'
import type { CddaDisc, DiscChange } from '../engine/ports/cdda.ts'
import type { ProjectSelection } from '../engine/storage/project.ts'
import { DistributionChoiceError } from '../engine/storage/distribution-path.ts'
import type { DebugPanel } from '../engine/diagnostics/panels.ts'
import type { MenuPopupIdentity } from '../engine/scene/menus.ts'
import { wasmManifestFile } from './build-info.ts'
import type { ScriptStartup } from './script-startup.ts'
import { observeWorkerFailure } from './worker-failure.ts'
import { initialActivity, type ActivityState } from '../engine/ports/activity.ts'
import { initialApplicationActivation, type ApplicationActivation } from '../engine/ports/application.ts'
import {
  PROTOCOL_VERSION,
  type BackendPreference,
  type GameFile,
  type GameInput,
  type LauncherConfig,
  type LocalGameFile,
  type SessionApi,
  type SessionEvent,
  type ScriptBackendLinked,
} from '../protocol/session.ts'

let nextGeneration = 1
export class SessionClient {
  private readonly rpc: RpcClient
  readonly generation = nextGeneration++
  private readonly channel = new MessageChannel()
  private lastSequence = 0
  private disposed = false
  private initialized = false
  private startup?: ScriptStartup
  private preparedFiles?: GameFile[]
  get importFiles(): GameFile[] | undefined { return this.preparedFiles }
  private preparedConfigs: readonly LauncherConfig[] = []
  get launcherConfigs(): readonly LauncherConfig[] { return this.preparedConfigs }
  private activity = initialActivity()
  private application = initialApplicationActivation()
  private systemFonts: FontDescriptor[] = []
  private systemDisplay?: SystemDisplayUpdate
  private unwatch?: () => void
  constructor(onEvent: (event: SessionEvent) => void, disconnected?: (error: Error) => void) {
    this.rpc = createRpcClient(
      () => {
        let worker: Worker
        try {
          worker = new Worker(new URL('../workers/session.worker.ts', import.meta.url), {
            type: 'module',
            name: `krkr2-session-${this.generation}`,
          })
        } catch (error) {
          // No Worker exists to answer a subsequent stop request.
          this.release(false)
          throw error
        }
        this.unwatch = observeWorkerFailure(worker, () => {
          this.finishStartup(true)
          this.release(false)
        }, disconnected)
        return worker
      },
      { pool: 1 },
    )
    this.channel.port1.onmessage = (message: MessageEvent<SessionEvent | ScriptBackendLinked>) => {
      const event = message.data
      if (
        this.disposed ||
        event.generation !== this.generation ||
        event.sequence <= this.lastSequence
      )
        return
      this.lastSequence = event.sequence
      if (event.type === 'script-backend-linked') {
        this.startup?.linked(event.backend)
        return
      }
      onEvent(event)
    }
  }
  private call<K extends keyof SessionApi>(
    method: K,
    ...args: Parameters<SessionApi[K]>
  ): ReturnType<SessionApi[K]> {
    if (this.disposed)
      return Promise.reject(new Error('Session client is disposed')) as ReturnType<SessionApi[K]>
    return this.rpc.call(method, args) as ReturnType<SessionApi[K]>
  }
  async initialize(
    surfaces: MessagePort,
    backend: BackendPreference,
    gameId: string,
    audio: MessagePort,
    video: MessagePort,
    debugMode = false,
    clipboard?: MessagePort,
    dataPath?: string,
    systemColors?: readonly number[],
    help?: MessagePort,
    windowMoveSupported = false,
    geometry?: MessagePort,
    jpegPrecision?: ImageJpegPrecision,
    cddaDiscs?: readonly CddaDisc[],
    startup?: ScriptStartup,
  ) {
    this.startup = startup
    const request = {
      version: PROTOCOL_VERSION,
      generation: this.generation,
      surfaces,
      events: this.channel.port2,
      manifestUrl: new URL(wasmManifestFile, document.baseURI).href,
      backend,
      ...(startup && { scriptStartup: startup.interrupted ? 'recover' as const : 'watch' as const }),
      debugMode,
      jpegPrecision,
      cddaDiscs,
      gameId,
      audio,
      video,
      clipboard,
      help,
      windowMoveSupported,
      geometry,
      dataPath,
      systemColors,
      systemDisplay: this.systemDisplay?.metrics,
      activity: this.activity,
      application: this.application,
      systemFonts: this.systemFonts,
    }
    const snapshot = await this.call(
      'initialize',
      transfer(request, [
        surfaces,
        this.channel.port2,
        audio,
        video,
        ...(clipboard ? [clipboard] : []),
        ...(help ? [help] : []),
        ...(geometry ? [geometry] : []),
      ]),
    )
    this.initialized = true
    // The event and RPC ports have independent queues. The successful
    // initialize reply can arrive before the earlier backend notification.
    if (snapshot.backend === 'jspi' || snapshot.backend === 'asyncify')
      this.startup?.linked(snapshot.backend)
    // Initialization carries dimensions, while this ordered update also
    // establishes the source revision and catches layout changes during load.
    if (this.systemDisplay) await this.call('setSystemDisplay', this.generation, this.systemDisplay)
    if (this.systemFonts !== request.systemFonts)
      await this.call('setSystemFonts', this.systemFonts)
    if (this.application.sequence > request.application.sequence)
      await this.call('applicationActivation', this.generation, this.application)
    if (this.activity.sequence > request.activity.sequence)
      return this.call('setActivity', this.activity)
    return snapshot
  }
  setActivity(activity: ActivityState): Promise<unknown> {
    if (this.disposed) return Promise.resolve()
    this.activity = { ...activity }
    return this.initialized ? this.call('setActivity', this.activity) : Promise.resolve()
  }
  setApplicationActivation(value: ApplicationActivation): Promise<unknown> {
    if (this.disposed || value.sequence <= this.application.sequence) return Promise.resolve()
    this.application = { ...value }
    return this.initialized ? this.call('applicationActivation', this.generation, this.application) : Promise.resolve()
  }
  setSystemDisplay(update: SystemDisplayUpdate): Promise<void> {
    if (this.disposed) return Promise.resolve()
    const next = copySystemDisplayUpdate(update)
    if (this.systemDisplay && next.revision <= this.systemDisplay.revision) return Promise.resolve()
    this.systemDisplay = next
    return this.initialized
      ? this.call('setSystemDisplay', this.generation, next)
      : Promise.resolve()
  }
  padFont(id: number, epoch: number) {
    return this.call('padFont', this.generation, id, epoch)
  }
  pad(message: PadMessage) {
    if (message.generation !== this.generation)
      return Promise.resolve({ status: 'ignored' as const })
    return this.call('pad', message)
  }
  async prepare(files: GameInput, project?: ProjectSelection, entry?: string, discs?: readonly CddaDisc[], cacheRemote = false): Promise<string> {
    const result = await this.call('prepare', files, project, entry, discs, cacheRemote)
    if (this.disposed) throw new Error('Session client is disposed')
    if (typeof result !== 'string' && 'distributionChoices' in result)
      throw new DistributionChoiceError(result.distributionChoices)
    // The library copies exactly the sources that established this game's
    // identity, even if the remote directory listing is edited after launch.
    this.preparedConfigs = typeof result !== 'string' && 'launcherConfigs' in result ? result.launcherConfigs : []
    this.preparedFiles = typeof result !== 'string' && 'files' in result ? result.files
      : Array.isArray(files) ? files : 'files' in files ? files.files : undefined
    return typeof result === 'string' ? result : result.gameId
  }
  remoteCacheStats() {
    return this.call('remoteCacheStats')
  }
  mount() {
    return this.call('mount')
  }
  start(entry = 'startup.tjs') {
    return this.call('start', entry)
  }
  evaluate(source: string) {
    return this.call('evaluate', source)
  }
  evaluateForConsole(source: string) {
    return this.call('evaluateForConsole', source)
  }
  executionProgress() {
    return this.call('executionProgress')
  }
  pause() {
    return this.call('pause')
  }
  resume() {
    return this.call('resume')
  }
  changeDisc(change: DiscChange, files?: LocalGameFile[]) {
    return this.call('changeDisc', change, files)
  }
  retryGraphics() {
    return this.call('retryGraphics')
  }
  click(x: number, y: number) {
    return this.call('click', x, y)
  }
  pointerMove(x: number, y: number) {
    return this.call('pointerMove', x, y)
  }
  pointerState(x: number, y: number, windowId?: number, pointerSequence?: number, physicalScreen?: PhysicalPointerScreen) {
    if (!this.initialized) return Promise.resolve()
    return this.call('pointerState', x, y, windowId, pointerSequence, physicalScreen)
  }
  screenPointerState(screen: PhysicalPointerScreen) {
    if (!this.initialized) return Promise.resolve()
    return this.call('screenPointerState', screen)
  }
  /** Browser send queues await admission only; callback completion stays in the Worker. */
  async input(packet: InputPacket): Promise<void> {
    if (!this.initialized) return
    await this.call('input', packet)
  }
  keyState(keys: number[]) {
    if (!this.initialized) return Promise.resolve()
    return this.call('keyState', keys)
  }
  exitFullScreen(windowId?: number) {
    return this.call('exitFullScreen', windowId)
  }
  async activateWindow(windowId: number): Promise<void> {
    await this.call('activateWindow', windowId)
  }
  async closeWindow(windowId: number): Promise<void> {
    await this.call('closeWindow', windowId)
  }
  moveWindow(windowId: number, left: number, top: number) {
    return this.call('moveWindow', windowId, left, top)
  }
  windowMove(message: WindowMoveMessage) {
    return this.call('windowMove', message)
  }
  async windowPopup(message: WindowPopupMessage): Promise<void> {
    if (!this.initialized) return
    await this.call('windowPopup', message)
  }
  resizeWindow(windowId: number, width: number, height: number) {
    return this.call('resizeWindow', windowId, width, height)
  }
  refreshWindowGeometry(windowId: number) {
    return this.call('refreshWindowGeometry', windowId)
  }
  async menuClick(id: number, popup?: MenuPopupIdentity): Promise<void> {
    await this.call('menuClick', id, popup)
  }
  menuDismiss(popup?: MenuPopupIdentity) {
    return this.call('menuDismiss', popup)
  }
  setDebugVisibility(panel: DebugPanel, visible: boolean) {
    return this.call('setDebugVisibility', panel, visible)
  }
  setSystemFonts(fonts: FontDescriptor[]) {
    this.systemFonts = fonts
    return this.initialized ? this.call('setSystemFonts', fonts) : Promise.resolve()
  }
  selectFont(id: number, face: string | null) {
    return this.call('selectFont', id, face)
  }
  selectSystemDialog(id: number, value: string | null) {
    return this.call('selectSystemDialog', id, value)
  }
  openStorageFile(id: number, filterIndex: number, file: File) {
    return this.call('openStorageFile', id, filterIndex, file)
  }
  browseStorageSelector(id: number, directory: string) {
    return this.call('browseStorageSelector', id, directory)
  }
  dropFiles(request: import('../protocol/session.ts').WindowFileDropRequest) {
    return this.call('dropFiles', request)
  }
  cancelFileDrop(request: Omit<import('../protocol/session.ts').WindowFileDropRequest, 'tree'>) {
    return this.call('cancelFileDrop', request)
  }
  previewFont(id: number, face: string, kind: 'sample' | 'label' = 'sample') {
    return this.call('previewFont', id, face, kind)
  }
  inspect() {
    return this.call('inspect')
  }
  listSaveFiles(scope: SaveScope = 'all') {
    return this.call('listSaveFiles', scope)
  }
  exportSaves(scope: SaveScope = 'all', selected?: readonly SaveExportEntry[]) {
    return this.call('exportSaves', scope, selected)
  }
  importSaves(files: SaveFile[], scope: SaveScope = 'all') {
    return this.call('importSaves', files, scope)
  }
  listSaveVersions() { return this.call('listSaveVersions') }
  saveVersionPaths(id: string) { return this.call('saveVersionPaths', id) }
  copyVersionSaves(id: string, directory: string, replace: boolean, selected?: readonly string[]) {
    return this.call('copyVersionSaves', id, directory, replace, selected)
  }
  get isDisposed(): boolean {
    return this.disposed
  }
  finishStartup(lostWorker = false): void {
    this.startup?.finish(lostWorker)
    this.startup = undefined
  }
  async stop(): Promise<void> {
    this.finishStartup()
    if (this.disposed) return
    const timeout = new Error('Worker did not stop in time and was terminated')
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        this.call('stop'),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // RPC disposal synchronously rejects pending calls, including Stop.
            // Settle this race with the actual timeout reason before cleanup.
            reject(timeout)
          }, 2000)
        }),
      ])
      this.dispose()
    } catch (error) {
      if (error === timeout) {
        try {
          this.dispose()
        } catch (cleanup) {
          throw new AggregateError([timeout, cleanup], timeout.message, { cause: timeout })
        }
      }
      // A real Stop failure can be retried, for example after saving failed.
      throw error
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  dispose(): void {
    this.release(true)
  }
  private release(disposeRpc: boolean): void {
    if (this.disposed) return
    this.finishStartup()
    this.disposed = true
    // Input shutdown publishes a final pointer and key state. No receiver
    // remains once a transport error has retired the session.
    this.initialized = false
    this.unwatch?.()
    this.unwatch = undefined
    this.preparedFiles = undefined
    this.preparedConfigs = []
    if (disposeRpc) this.rpc.dispose()
    this.channel.port1.close()
    this.channel.port2.close()
  }
}
