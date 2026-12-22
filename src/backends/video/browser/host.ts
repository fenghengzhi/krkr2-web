import { PausableTimeouts } from '../../shared/pausable-timeouts.ts'
import { waitForVideo } from '../wait.ts'
import {
  emptyVideoSnapshot,
  type VideoCommand,
  type VideoEvent,
  type VideoMixingBitmap,
  type VideoResult,
  type VideoSettings,
  type VideoSnapshot,
  type VideoTimeline,
} from '../../../engine/ports/video.ts'
import { videoFrameAt, videoPresentedFrameAt, videoReportedFrameAt,
  videoClockFrameAt, videoClockFrameTime, videoClockMilliseconds, videoClockSnapshot } from '../../../engine/media/video-time.ts'
import { videoOutputRectangle } from '../../../engine/media/video-mixing.ts'
import { defaultVideoColors, videoColorRanges, videoColorSetting, type VideoColorControl } from '../../../engine/media/video-color.ts'
import { setMovieColorFilter, type MovieColorFilter } from './color-filter.ts'
import type { Pixels } from '../../../engine/ports/graphics.ts'
import type { WindowView } from '../../../engine/scene/window.ts'
import type { VideoMessage, VideoRequest } from '../../../protocol/video.ts'
import type { WebAudioHost } from '../../audio/web/host.ts'
import type { CursorRasterLayer, CursorScene } from '../../input/cursor.ts'
import { needsMp4Preparation, selectVideoTimeline } from '../../../formats/video/mp4.ts'
import { legacyVideoFormat, movieStorageExtension } from '../legacy/format.ts'
import { VideoEncodedResources, type VideoEncodedSource, type VideoEncodedVariant } from './encoded-source.ts'
import { VideoSampleHistory, videoSeekTime, frozenSeekTime, matchesVideoClock, videoSeekIndexPending, seekVideoClock, waitForClockPresentation, privateSampleTarget,
  pausedSeekExcursion, pausedVisibleRetry, frameRetryTarget, positionPresentationTarget, preparedOpeningTarget, departedFrame,
  initialFrameSample,
  type ClockPresentationTarget, type ClockPresentationRecovery, type PrivateSeekRejection } from './clock-seek.ts'
import { VideoPeriod } from '../../../engine/media/video-period.ts'
import { mfAudioGains, mfClockSnapshot, mfFrameTime } from '../../../engine/media/video-mf.ts'
import { canRetainOpeningPicture, canRetainSelectedOpening, canRetryFirstSampleSeek, canRetryOpeningRewind, firstFrameRecoveryExcursion, firstFrameRecoveryPosition, needsFreshOpening,
  holdInitialVideoClock, observeOpeningRewind, pausedOpeningAddress, pauseVideoForClock, confirmPlaybackClock, recoverVideoFirstFrame, VideoPlaybackPause,
  watchSilentProgress, type SilentProgress } from './first-frame-recovery.ts'
import { finalLayerSample, lateLayerOpening, layerPlaybackFrame, LayerReadback, layerReadbackIsEarly, retryLayerSubmission } from './layer-readback.ts'
import { PresentationRefresh } from './presentation-refresh.ts'
import { confirmedHeldOpening, watchHeldOpening, type HeldOpening } from './held-opening.ts'
import { canReplayLayerZero, coverPausedVideo, editedOpeningReplayStart, pausedOpeningPosition, pausedSeekLeadIn, replayPausedSample, startupOpeningLeadIn,
  rewindPreparedOpening, scheduleVisibleSeekRetry, seekAddressedOpening, seekPausedOpening, VideoSeekRetries } from './paused-seek.ts'
import {
  createVideoMixingSurface,
  releaseVideoMixingSurface,
  videoMixingBudget,
  type VideoMixingSurface,
} from './mixing-bitmap.ts'
interface Movie {
  id: number
  epoch: number
  windowId: number
  element: HTMLVideoElement
  container: HTMLDivElement
  source: VideoEncodedSource
  variant: VideoEncodedVariant
  mime: string
  converted: boolean
  /** A converted Layer with audio was silently rewound after Prepare. */
  preparedAudioRestart?: boolean
  decoderRestart?: Promise<void>
  playbackPause: VideoPlaybackPause
  /** Last clock read by the game during this uninterrupted playback. */
  inspectedPlayingTime?: number
  lastSelectedIndex: number
  presentedTime?: number
  presentedFrames?: number
  /** Complete observed-sample history, owned and retired with this decoder. */
  seenSamples: VideoSampleHistory
  switching?: VideoStage
  bytes: number
  settings: VideoSettings
  colorFilter?: MovieColorFilter
  status: VideoSnapshot['status']
  /** Only vomMFEVR separates the requested transport state (above) from
   * the last state confirmed by the player. Autoplay can still be blocked. */
  mfStatus?: VideoSnapshot['status']
  timeline?: VideoTimeline
  mixerMetadata?: { width: number; height: number; timeline?: VideoTimeline }
  callback?: number
  readback: LayerReadback
  refresh: PresentationRefresh
  cancelPlayRefresh?: () => void
  inFlight?: number
  inFlightMode?: VideoSettings['mode']
  frameCallbackDone?: boolean
  /** Once playback has delivered real layer/mixer frames, their continuation
   * owns the cue. A newer media clock must not overtake the delivered image. */
  hasPlaybackFrame: boolean
  endedPending?: boolean
  queuedTail?: number
  cancelTailWait?: () => void
  retriedTail?: boolean
  blocked: boolean
  disposed: boolean
  period: VideoPeriod
  prepareToken: number
  /** Only the Play immediately following a fresh Layer Prepare at zero. */
  preparingLayer?: { epoch?: number; rejectedCounter?: number }
  seeking: boolean
  seekOperation?: object
  privateSeek?: { epoch: number; position: number }
  privateDecoder?: {
    result: Promise<unknown>
    picture?: HTMLCanvasElement
    cancel(): void
    suspend?(): void
    resume?(): void
  }
  firstFrameRecovery?: ReturnType<typeof recoverVideoFirstFrame>
  heldOpening?: ReturnType<typeof watchHeldOpening>
  abort: AbortController
  audio: ReturnType<WebAudioHost['connectMedia']>
  surface?: OffscreenCanvas
  mixing?: VideoMixingSurface
}
interface VideoPreparation {
  abort: AbortController
  deadline: ReturnType<PausableTimeouts['deadline']>
  phase: 'pending' | 'pause' | 'selection' | 'load' | 'range' | 'seek' | 'presentation'
  expireOpening?: () => void
  timedOut?: Error
}
interface VideoStage extends VideoPreparation {
  id: number
  epoch: number
  windowId: number
  source: VideoEncodedSource
  previous?: Movie
  retriedOpeningRewind?: boolean
  pauseSeconds?: number
  movie?: Movie
  variant?: VideoEncodedVariant
  disposed: boolean
}
interface FirstFrameWait {
  expire?: () => void
  retriedFirstSample?: boolean
  rejectedPicture?: PrivateSeekRejection
  warmup?: { beforePause?: number; stopped: number; playingMilliseconds: number; playbackRate: number }
  restoring?: 'pause' | 'replay' | 'rewind' | 'excursion' | 'first-picture' | 'lead-in' | 'clock'
  discarded?: SilentProgress
  rearmed?: SilentProgress
  frozen?: HeldOpening
}
class StalledOpeningClock extends Error {
  constructor(readonly frozen: HeldOpening) { super('No initial presentation at the frozen audio switch clock') }
}
class UnpresentedWarmup extends Error {
  constructor(readonly progress: SilentProgress) { super('Muted video advanced without a first presentation') }
}
class OverstatedFragmentDuration extends Error {
  constructor(actual: number, end: number) {
    super(`Video decoder repeated fragment timing (duration ${actual}s, last sample ends at ${end}s)`)
  }
}
class TruncatedSeekRange extends Error {}
class DelayedAudioOpening extends Error {
  constructor(readonly firstPictureMs: number) { super('Selected audio begins after the frozen zero clock') }
}
class RelativeFragmentDuration extends Error {
  constructor(readonly duration: number, readonly start: number) {
    super(`Video decoder measured fragment duration ${duration}s from ${start}s`)
  }
}
interface VideoWindow {
  epoch: number
  view?: WindowView
  surface?: VideoSurface
}
interface VideoSurface {
  canvas: HTMLCanvasElement
  plane: HTMLElement
  ownedPlane: boolean
  activation: HTMLButtonElement
  observer: ResizeObserver
}
export class WebVideoHost {
  private readonly timeouts = new PausableTimeouts()
  private readonly seekRetries = new VideoSeekRetries(() => this.isPaused)
  setRequestTimeoutsPaused(paused: boolean): void {
    this.timeouts.setPaused(paused)
  }
  private movies = new Map<number, Movie>()
  private readonly encoded = new VideoEncodedResources()
  private readonly stages = new Map<number, VideoStage>()
  private mixingBytes = 0
  private retainedFrameBytes = 0
  private closed = false
  private closing?: Promise<void>
  private paused = false
  private pagePaused = false
  private get isPaused(): boolean {
    return this.paused || this.pagePaused
  }
  setPagePaused(paused: boolean): void {
    if (this.closed || this.pagePaused === paused) return
    this.pagePaused = paused
    this.applyPause()
  }
  private pausePlayback(movie: Movie, stage?: VideoStage): Promise<void> {
    const schedule = (callback: () => void, delay: number) => this.timeouts.start(delay, callback)
    const video = movie.element
    const beforePause = !video.paused && !video.seeking && !video.ended && video.readyState >= 2 && !video.error
      ? video.currentTime : undefined
    const origin = stage && movie.status === 'play' && !video.paused && !video.seeking
      ? { signal: stage.abort.signal,
          inspected: movie.inspectedPlayingTime,
          beforePause,
          confirmed: (seconds: number) => { stage.pauseSeconds = seconds } }
      : !stage && beforePause !== undefined && !movie.seeking && !movie.decoderRestart && !movie.privateDecoder
        ? { beforePause, frameAt: (ms: number) => this.snapshot(movie, ms).frame,
            suspended: movie.status === 'play' && this.isPaused
              ? (seconds: number) => { movie.playbackPause.suspendedClock = seconds } : undefined }
        : undefined
    movie.inspectedPlayingTime = undefined
    return movie.playbackPause.start(video, movie.abort.signal, schedule, stage?.abort.signal,
      signal => confirmPlaybackClock(video, movie.timeline, signal, schedule, seconds => {
        this.current(movie)
        return this.seekSeconds(movie, seconds, { exact: true, signal, pause: true })
      }, origin))
  }
  private resumeAfterPause(movie: Movie, pending: Promise<void>): void {
    void pending.then(() => {
      if (movie.status === 'play') this.play(movie)
    }).catch(error => { if (!movie.disposed) this.fail(error) })
  }
  private restoreSuspendedClock(movie: Movie): boolean {
    if (movie.playbackPause.suspendedClock === undefined || movie.status !== 'play' || movie.disposed ||
        movie.switching || movie.privateDecoder || movie.decoderRestart || movie.seeking) return false
    const pending = movie.playbackPause.restoreIfReset(movie.element, seconds => {
      this.current(movie)
      return this.seekSeconds(movie, seconds, { exact: true, pause: true })
    })
    if (!pending) return false
    this.resumeAfterPause(movie, pending)
    return true
  }
  private applyPause(): void {
    const movies = new Set(this.movies.values())
    for (const stage of this.stages.values()) if (stage.movie) movies.add(stage.movie)
    for (const movie of movies) {
      movie.refresh.setPaused(this.isPaused)
      if (this.isPaused) {
        movie.inspectedPlayingTime = undefined
        movie.heldOpening?.reset()
        movie.firstFrameRecovery?.suspend()
        movie.privateDecoder?.suspend?.()
        // A suspended page may never get another paint. Retire an already
        // ended tail now so resuming the page cannot restart that decoder.
        if (movie.cancelTailWait && movie.element.ended) this.finishPlayback(movie, true)
        this.cancelFrame(movie)
        if (movie.status !== 'play' || movie.decoderRestart || movie.privateDecoder || movie.firstFrameRecovery) {
          // Private opening/seek playback has its own suspend and restore rules.
          if (!movie.playbackPause.pending) movie.element.pause()
        } else if (!movie.switching && !movie.playbackPause.pending) {
          // Page and game suspension may overlap. If both end before the
          // pause event, only this owner may resume the committed decoder.
          this.resumeAfterPause(movie, this.pausePlayback(movie))
        }
      } else {
        movie.firstFrameRecovery?.resume()
        movie.privateDecoder?.resume?.()
        if (movie.status === 'play') this.play(movie)
      }
    }
    if (!this.isPaused) this.seekRetries.resume()
  }
  private nextEvent = 1
  private readonly windows = new Map<number, VideoWindow>()
  private readonly retiredWindows = new Set<number>()
  private parking?: HTMLDivElement
  private readonly port: MessagePort
  private readonly audio: WebAudioHost
  constructor(port: MessagePort, audio: WebAudioHost)
  constructor(port: MessagePort, canvas: HTMLCanvasElement, audio: WebAudioHost)
  constructor(
    port: MessagePort,
    canvasOrAudio: HTMLCanvasElement | WebAudioHost,
    audio?: WebAudioHost,
  ) {
    this.port = port
    this.audio = audio ?? (canvasOrAudio as WebAudioHost)
    // The legacy standalone host has one unnamed window. Session opens always
    // carry the native Window identity and use explicit surface attachment.
    if (audio) this.attachWindow(0, 0, canvasOrAudio as HTMLCanvasElement)
    port.onmessage = (event: MessageEvent<VideoRequest | VideoMessage>) => {
      const message = event.data
      if ('type' in message) {
        if (message.type === 'ack')
          for (const movie of this.movies.values())
            if (movie.inFlight === message.serial) {
              movie.inFlight = undefined
              movie.inFlightMode = undefined
              if (movie.queuedTail !== undefined) {
                const submitted = movie.queuedTail
                movie.queuedTail = undefined
                if (this.tailSample(movie) !== undefined && submitted === movie.presentedTime) {
                  try { this.emitPlaybackFrame(movie, submitted) } catch (error) { this.fail(error) }
                }
              }
              if (movie.endedPending) {
                movie.endedPending = false
                // Its last frame/cue may have paused, sought or replaced the
                // graph. Only an unchanged, still-ended graph can now stop.
                if (this.atPlaybackEnd(movie)) this.finishPlayback(movie)
              }
            }
        return
      }
      let release = message.holdSource ? () => port.postMessage({
        type: 'sourceReleased', serial: message.serial,
      } satisfies VideoMessage) : undefined
      void this.command(message.command, () => {
        const callback = release
        release = undefined
        return callback
      }, message.selectionMetadata)
        .finally(() => release?.())
        .then(
          (result) => {
            port.postMessage(
              { type: 'reply', serial: message.serial, result } satisfies VideoMessage,
              result.events.flatMap((event) =>
                event.type === 'frame' && event.pixels
                  ? [event.pixels.data.buffer as ArrayBuffer]
                  : [],
              ),
            )
            // Open first reports its synchronous stop. The completed graph
            // can now post ready. Pause and Stop have already joined the
            // native pause event. Play has its own asynchronous confirmation.
            const command = message.command
            if (command.op === 'open' || command.op === 'pause' || command.op === 'stop') {
              const movie = this.movies.get(command.id)
              if (movie && movie.epoch === command.epoch && movie.settings.mode === 3 &&
                  movie.status === (command.op === 'open' ? 'stop' : command.op))
                this.confirmMFStatus(movie, command.op === 'open' ? 'ready' : command.op)
            }
          },
          (error) =>
            port.postMessage({
              type: 'reply',
              serial: message.serial,
              error: error instanceof Error ? error.message : String(error),
            } satisfies VideoMessage),
        )
        .catch((error) => {
          if (!this.closed) this.fail(error)
        })
    }
  }
  private window(id: number): VideoWindow {
    let window = this.windows.get(id)
    if (!window) {
      window = { epoch: -1 }
      this.windows.set(id, window)
    }
    return window
  }
  setWindow(view: WindowView, id = 0): void {
    if (this.closed || this.retiredWindows.has(id)) return
    this.window(id).view = view
    this.layout(id)
  }
  /** A synchronous description of the host-owned raster stack. Read actual
   * DOM rectangles so responsive layout, video output sizing and clipping agree
   * with the pixels beneath a destination-dependent cursor. Layer-mode movies
   * are already inside the game canvas and must not be painted a second time. */
  cursorScene(id: number, epoch: number): CursorScene | undefined {
    const window = this.windows.get(id), surface = window?.surface
    if (this.closed || window?.epoch !== epoch || !surface || !surface.plane.isConnected)
      return undefined
    const layers: CursorRasterLayer[] = [],
      movies = new Map<HTMLDivElement, Movie>([...this.movies.values()].filter((movie) => movie.windowId === id)
        .map((movie) => [movie.container, movie]))
    for (const child of surface.plane.children) {
      const movie = movies.get(child as HTMLDivElement)
      if (!movie || movie.disposed || movie.settings.mode === 1) continue
      const style = getComputedStyle(movie.container)
      if (style.display === 'none' || style.visibility !== 'visible') continue
      const rectangle = movie.container.getBoundingClientRect()
      if (!rectangle.width || !rectangle.height) continue
      layers.push({ rectangle, clip: rectangle, background: style.backgroundColor })
      // During a private seek the decoder can be between samples, or even
      // playing. Compose the same retained picture the player sees.
      const video = movie.element, picture = movie.privateDecoder?.picture
      const source = picture ?? video, sourceStyle = getComputedStyle(source)
      if ((picture ? picture.parentElement === movie.container && picture.width && picture.height :
          video.readyState >= 2 && video.videoWidth && video.videoHeight) &&
          sourceStyle.display !== 'none' && sourceStyle.visibility === 'visible')
        layers.push({ source, rectangle: source.getBoundingClientRect(), clip: rectangle,
          opacity: Number(sourceStyle.opacity), colorMatrix: movie.colorFilter?.matrix,
          smoothing: sourceStyle.imageRendering !== 'pixelated' && sourceStyle.imageRendering !== 'crisp-edges' })
      const bitmap = movie.mixing?.canvas
      if (bitmap?.parentElement === movie.container) {
        const bitmapStyle = getComputedStyle(bitmap)
        if (bitmapStyle.display !== 'none' && bitmapStyle.visibility === 'visible')
          layers.push({ source: bitmap, rectangle: bitmap.getBoundingClientRect(), clip: rectangle,
            opacity: Number(bitmapStyle.opacity),
            smoothing: bitmapStyle.imageRendering !== 'pixelated' && bitmapStyle.imageRendering !== 'crisp-edges' })
      }
    }
    return { plane: surface.plane, layers }
  }
  attachWindow(id: number, epoch: number, canvas: HTMLCanvasElement, plane?: HTMLElement): void {
    if (this.closed || this.retiredWindows.has(id)) return
    const window = this.window(id)
    if (epoch <= window.epoch) return
    // Epochs are consumed even if DOM acquisition fails. A retry must acquire a
    // new surface, and an old ResizeObserver cannot move movies back to it.
    this.releaseSurface(id, window)
    window.epoch = epoch
    const target = plane ?? document.createElement('div'),
      activation = document.createElement('button')
    const observer = new ResizeObserver(() => {
      if (this.windows.get(id) === window && window.surface === surface) this.layout(id)
    })
    const surface: VideoSurface = {
      canvas,
      plane: target,
      ownedPlane: !plane,
      activation,
      observer,
    }
    try {
      target.classList.add('video-plane')
      target.dataset.windowId = String(id)
      target.dataset.surfaceEpoch = String(epoch)
      Object.assign(target.style, {
        position: 'absolute',
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: '2',
      })
      activation.textContent = '播放视频'
      activation.hidden = true
      Object.assign(activation.style, {
        position: 'absolute',
        left: '50%',
        top: '50%',
        transform: 'translate(-50%,-50%)',
        pointerEvents: 'auto',
        zIndex: '20',
      })
      activation.onclick = () => {
        if (window.surface === surface) this.activate(id)
      }
      target.append(activation)
      if (!plane) canvas.parentElement?.append(target)
      window.surface = surface
      observer.observe(canvas)
      for (const movie of this.movies.values())
        if (movie.windowId === id) target.insertBefore(movie.container, activation)
      this.layout(id)
      this.trimParking()
    } catch (error) {
      // Every acquired observer and node is released, but the acquisition error
      // stays primary if cleanup also fails.
      window.surface = surface
      try {
        this.releaseSurface(id, window)
      } catch {}
      throw error
    }
  }
  detachWindow(id: number, epoch: number): void {
    if (this.closed || this.retiredWindows.has(id)) return
    const window = this.window(id)
    if (epoch < window.epoch) return
    // A detach can beat its asynchronous attach. Consume that epoch even when
    // no DOM was acquired, so the late attachment cannot resurrect it.
    window.epoch = epoch
    this.releaseSurface(id, window)
  }
  /** Retire a native Window, as opposed to replacing its graphics surface. */
  removeWindow(id: number): void {
    if (this.retiredWindows.has(id)) return
    this.retiredWindows.add(id)
    const window = this.windows.get(id)
    let primary: unknown,
      failed = false
    const attempt = (action: () => void) => {
      try {
        action()
      } catch (error) {
        if (!failed) primary = error
        failed = true
      }
    }
    for (const stage of [...this.stages.values()])
      if (stage.windowId === id) attempt(() => this.retireStage(stage))
    for (const movie of this.movies.values())
      if (movie.windowId === id) attempt(() => this.remove(movie.id))
    if (window) attempt(() => this.releaseSurface(id, window))
    this.windows.delete(id)
    attempt(() => this.trimParking())
    if (failed) throw primary
  }
  private park(movie: Movie, preparing = false): void {
    if (!this.parking) {
      const parking = document.createElement('div')
      parking.className = 'video-parking'
      parking.inert = true
      parking.setAttribute('aria-hidden', 'true')
      Object.assign(parking.style, {
        position: 'fixed',
        left: '0',
        top: '0',
        width: '1px',
        height: '1px',
        overflow: 'hidden',
        pointerEvents: 'none',
        opacity: '0',
      })
      document.body.append(parking)
      this.parking = parking
    }
    // A track candidate needs a paintable surface through its *last* seek.
    // Its inert parking parent has zero opacity. Moving the decoder back into
    // a hidden container after preload can suppress its only paused callback.
    movie.container.style.visibility = preparing ? 'visible' : 'hidden'
    this.parking.append(movie.container)
  }
  private trimParking(): void {
    if (this.parking && !this.parking.childElementCount) {
      this.parking.remove()
      this.parking = undefined
    }
  }
  private releaseSurface(id: number, window: VideoWindow): void {
    const surface = window.surface
    if (!surface) return
    window.surface = undefined
    let primary: unknown,
      failed = false
    const attempt = (action: () => void) => {
      try {
        action()
      } catch (error) {
        if (!failed) primary = error
        failed = true
      }
    }
    attempt(() => surface.observer.disconnect())
    // Keep decoded media, its clock and audio graph during graphics recovery.
    // Connected hidden parking also lets a pre-attachment open decode frame 0.
    for (const movie of this.movies.values())
      if (movie.windowId === id) attempt(() => this.park(movie))
    attempt(() => {
      surface.activation.onclick = null
      surface.activation.remove()
    })
    attempt(() => {
      if (surface.ownedPlane) surface.plane.remove()
      else surface.plane.classList.remove('video-plane')
    })
    if (failed) throw primary
  }
  private layout(id?: number): void {
    for (const [windowId, window] of this.windows) {
      if (id !== undefined && windowId !== id) continue
      const surface = window.surface
      if (!surface) continue
      const { canvas, plane, activation } = surface,
        width = canvas.clientWidth,
        height = canvas.clientHeight,
        view = window.view
      Object.assign(plane.style, {
        left: `${canvas.offsetLeft}px`,
        top: `${canvas.offsetTop}px`,
        width: `${width}px`,
        height: `${height}px`,
        visibility: view?.visible === false ? 'hidden' : 'visible',
      })
      const geometry = view?.geometry,
        sx = width / Math.max(1, geometry?.viewport.width ?? view?.width ?? 800),
        sy = height / Math.max(1, geometry?.viewport.height ?? view?.height ?? 600)
      let blocked = false
      for (const movie of this.movies.values()) {
        if (movie.windowId !== windowId) continue
        const s = movie.settings,
          layer = s.mode === 1,
          output = videoOutputRectangle(s, {
            zoomNumer: view?.zoomNumer ?? 1,
            zoomDenom: view?.zoomDenom ?? 1,
            geometry,
          }),
          displayWidth = s.width > 0 ? Math.max(0, output.width) : 0,
          displayHeight = s.height > 0 ? Math.max(0, output.height) : 0
        Object.assign(movie.container.style, {
          position: 'absolute',
          // Overlay/mixer rectangles use GetWindowHandle's client offset,
          // already represented by this viewport plane. Only vomLayer pixels
          // travel through the scrolling PaintBox; adding layerLeft here is wrong.
          left: `${output.left * sx}px`,
          top: `${output.top * sy}px`,
          // CSS rejects a negative dimension and would keep the previous
          // picture on screen. Collapse the output only, keeping the media
          // element connected and the script's signed rectangle intact.
          width: `${displayWidth * sx}px`,
          height: `${displayHeight * sy}px`,
          visibility: layer || !displayWidth || !displayHeight || !s.visible || view?.visible === false ? 'hidden' : 'visible',
          overflow: 'hidden',
          backgroundColor: `#${(s.mixingMovieBGColor & 0xffffff).toString(16).padStart(6, '0')}`,
        })
        Object.assign(movie.element.style, {
          display: 'block',
          width: '100%',
          height: '100%',
          objectFit: 'fill',
          opacity: !layer && movie.privateDecoder ? '0' : String(s.mode === 2 ? s.mixingMovieAlpha : 1),
        })
        blocked ||= movie.blocked && movie.status === 'play'
      }
      activation.hidden = !blocked || view?.visible === false
    }
  }
  activate(windowId?: number): void {
    this.audio.activate()
    // Only retry media elements whose game status still permits play.
    for (const movie of this.movies.values())
      if (movie.status === 'play' && (windowId === undefined || movie.windowId === windowId))
        this.play(movie)
  }
  private get(id: number): Movie {
    const movie = this.movies.get(id)
    if (!movie || movie.disposed) throw new Error('Video is closed')
    return movie
  }
  private current(movie: Movie, epoch = movie.epoch): void {
    if (movie.disposed || this.movies.get(movie.id) !== movie || movie.epoch !== epoch)
      throw new Error('Video operation was closed or superseded')
  }
  private clockTimeline(movie: Movie): VideoTimeline | undefined {
    // The original mixer caches its renderer's initial average frame period.
    // Overlay/layer query the connected renderer; presentation lookup always
    // uses the active track's sample timeline separately.
    return movie.mixerMetadata?.timeline ?? movie.timeline
  }
  private clockSeconds(movie: Movie): number {
    const seconds = movie.element.duration
    return movie.variant.fragments?.presentationSeconds(seconds) ?? seconds
  }
  private clockDuration(movie: Movie): number {
    return this.clockSeconds(movie) * 1000
  }
  private atPlaybackEnd(movie: Movie): boolean {
    const { element, variant } = movie
    return element.ended || !!variant.fragments?.reachedAudioEnd(element.duration, element.currentTime)
  }
  private snapshot(movie: Movie, time = movie.privateSeek?.epoch === movie.epoch
    ? movie.privateSeek.position : movie.element.currentTime * 1000): VideoSnapshot {
    const end = this.clockDuration(movie), duration = Number.isFinite(end) ? end : 0, timeline = movie.timeline
    // The decoder may keep ticking through an excluded audio priming
    // packet or past the last sample of a doubled fragment clock.
    if (end < movie.element.duration * 1000) time = Math.min(time, end)
    return {
      ...emptyVideoSnapshot(movie.id, movie.epoch),
      ...movie.settings,
      periodEventFrame: movie.period.frame,
      periodEventPast: movie.period.past,
      id: movie.id,
      epoch: movie.epoch,
      status: movie.mfStatus ?? movie.status,
      ...(movie.settings.mode === 3 ? mfClockSnapshot(movie.timeline, time, duration)
        : videoClockSnapshot(this.clockTimeline(movie), time, duration)),
      originalWidth: movie.mixerMetadata?.width ?? movie.element.videoWidth,
      originalHeight: movie.mixerMetadata?.height ?? movie.element.videoHeight,
      numberOfAudioStream: timeline?.audioStreams ?? 0,
      numberOfVideoStream: timeline?.videoStreams ?? 1,
    }
  }
  private confirmMFStatus(movie: Movie, status: 'ready' | 'play' | 'pause' | 'stop'): void {
    if (movie.disposed || this.movies.get(movie.id) !== movie || movie.settings.mode !== 3 ||
        movie.mfStatus === status) return
    movie.mfStatus = status
    this.emit({ type: 'status', id: movie.id, epoch: movie.epoch, snapshot: this.snapshot(movie) })
  }
  private emit(event: VideoEvent, frame = false, movie?: Movie): void {
    if (this.closed) return
    const serial = this.nextEvent++
    if (frame && movie) {
      movie.inFlight = serial
      movie.inFlightMode = movie.settings.mode
      movie.frameCallbackDone = false
      if (event.type === 'frame' && event.deferredPeriod) event.deliveryToken = serial
    }
    const message: VideoMessage = { type: 'event', event, serial }
    this.port.postMessage(
      message,
      event.type === 'frame' && event.pixels ? [event.pixels.data.buffer as ArrayBuffer] : [],
    )
  }
  private pixels(movie: Movie): Pixels | undefined {
    if (movie.settings.mode !== 1 || movie.element.readyState < 2) return
    return this.decodedPixels(movie)
  }
  private decodedPixels(movie: Movie, clear = false): Pixels {
    if (movie.element.readyState < 2) throw new Error('Video has no decoded image')
    const width = movie.element.videoWidth,
      height = movie.element.videoHeight
    if (width <= 0 || height <= 0 || width > 4096 || height > 4096)
      throw new Error('Video frame exceeds bitmap dimensions')
    const surface = (movie.surface ??= new OffscreenCanvas(width, height))
    if (surface.width !== width || surface.height !== height) {
      surface.width = width
      surface.height = height
    }
    const context = surface.getContext('2d', { willReadFrequently: true })!
    if (clear) context.clearRect(0, 0, width, height)
    context.drawImage(movie.element, 0, 0)
    return {
      width,
      height,
      data: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer),
    }
  }
  private frame(movie: Movie, options: { snapshot?: VideoSnapshot; callbackFrame?: number; verified?: Pixels } = {}):
    VideoEvent & { type: 'frame' } {
    const snapshot = options.snapshot ?? this.snapshot(movie)
    return {
      type: 'frame',
      id: movie.id,
      epoch: movie.epoch,
      snapshot,
      callbackFrame: options.callbackFrame ?? snapshot.frame,
      pixels: options.verified ?? this.pixels(movie),
    }
  }
  private cancelFrame(movie: Movie): void {
    this.cancelTail(movie)
    movie.cancelPlayRefresh?.()
    movie.cancelPlayRefresh = undefined
    movie.readback.cancel()
    if (movie.callback !== undefined) {
      const callback = movie.callback
      movie.callback = undefined
      movie.element.cancelVideoFrameCallback(callback)
    }
  }
  private cancelTail(movie: Movie): void {
    if (movie.cancelTailWait) movie.endedPending = false
    movie.cancelTailWait?.()
    movie.cancelTailWait = undefined
    movie.queuedTail = undefined
    movie.retriedTail = false
  }
  private tailSample(movie: Movie): number | undefined {
    if (movie.status !== 'play' || movie.disposed || movie.switching || movie.seeking || this.isPaused ||
        movie.settings.mode !== 1 || movie.settings.loop || movie.settings.segmentLoopEndFrame > 0 ||
        movie.prepareToken || movie.period.past || movie.period.frame < 0) return
    return finalLayerSample(movie.timeline, this.clockDuration(movie), movie.period.frame)
  }
  private emitPlaybackFrame(movie: Movie, submitted: number): void {
    const opening = movie.preparingLayer, epoch = movie.epoch
    if (opening?.epoch === epoch) {
      // The first readback can already be several samples late even if
      // rVFC was armed before play(). Rewind a silent Layer at most once.
      // The running decoder still has to deliver a new frame for Prepare.
      const counter = movie.presentedFrames
      if (opening.rejectedCounter === undefined && counter !== undefined && Number.isSafeInteger(counter) && counter > 0 &&
          movie.settings.mode === 1 && movie.prepareToken && lateLayerOpening(movie.element, movie.timeline)) {
        opening.rejectedCounter = counter
        void this.seekSeconds(movie, 0, { resolvedTarget: true }).catch(error => {
          if (!movie.disposed && movie.epoch === epoch && movie.preparingLayer === opening) this.fail(error)
        })
        return
      }
      movie.preparingLayer = undefined
    }
    // Use the same instant for the script's clock and the renderer check.
    // A mixer always uses the clock. A Layer also has a real submitted PTS.
    const snapshot = this.snapshot(movie)
    const callbackFrame = snapshot.mode === 1
      ? layerPlaybackFrame(movie.timeline, snapshot.frame, submitted, movie.hasPlaybackFrame ? this.tailSample(movie) : undefined)
      : snapshot.frame
    if (callbackFrame === undefined) return
    const event = this.frame(movie, { snapshot, callbackFrame })
    event.prepareToken = movie.prepareToken
    event.deferredPeriod = true
    this.emit(event, true, movie)
    if (movie.cancelTailWait) {
      this.cancelTail(movie)
      movie.endedPending = true
    }
  }
  private observePresentation(movie: Movie, metadata: VideoFrameCallbackMetadata): void {
    movie.presentedTime = metadata.mediaTime * 1000
    movie.presentedFrames = metadata.presentedFrames
    if (movie.timeline)
      movie.seenSamples.record(videoPresentedFrameAt(movie.timeline, movie.presentedTime))
  }
  private arm(movie: Movie): void {
    if (movie.disposed || movie.switching || movie.decoderRestart || movie.playbackPause.pending || this.isPaused ||
        (movie.endedPending && this.atPlaybackEnd(movie) && !movie.cancelTailWait) ||
        movie.status !== 'play' || movie.callback !== undefined)
      return
    const epoch = movie.epoch, prepareToken = movie.prepareToken
    const callback = movie.element.requestVideoFrameCallback((now, metadata) => {
      // A callback already queued by the browser can survive cancellation.
      // Neither an earlier epoch nor an earlier Prepare may consume this arm.
      if (movie.callback !== callback) return
      movie.callback = undefined
      movie.cancelPlayRefresh?.()
      movie.cancelPlayRefresh = undefined
      if (movie.epoch !== epoch || movie.prepareToken !== prepareToken) { this.arm(movie); return }
      if (movie.disposed || movie.switching || this.isPaused || movie.seeking || movie.status !== 'play') return
      const rejected = movie.preparingLayer?.rejectedCounter
      if (rejected !== undefined && (!Number.isSafeInteger(metadata.presentedFrames) || metadata.presentedFrames <= rejected ||
          !Number.isFinite(metadata.mediaTime) || !Number.isFinite(metadata.presentationTime) || metadata.presentationTime < 0)) {
        this.arm(movie)
        return
      }
      // Don't displace an already submitted final picture while the
      // preceding Layer update is waiting for a screen receipt.
      const queued = movie.queuedTail === undefined ? undefined : this.tailSample(movie)
      if (queued !== undefined && videoPresentedFrameAt(movie.timeline!, metadata.mediaTime * 1000) !== queued) {
        this.arm(movie)
        return
      }
      this.observePresentation(movie, metadata)
      try {
        if (this.advanceClock(movie, false)) return
        const s = movie.settings, submitted = metadata.mediaTime * 1000, tail = this.tailSample(movie)
        const final = tail !== undefined && videoPresentedFrameAt(movie.timeline!, submitted) === tail
        movie.queuedTail = undefined
        // A late callback from an earlier picture must not be labelled with
        // the EOF clock. Keep waiting for the actual final submission.
        if (movie.element.ended && tail !== undefined && !final && movie.hasPlaybackFrame) {
          this.arm(movie)
          return
        }
        if (movie.inFlight === undefined && (s.mode === 1 || s.mode === 2)) {
          const early = () => s.mode === 1 && !movie.element.ended &&
            layerReadbackIsEarly(movie.timeline, movie.element.currentTime * 1000, submitted)
          movie.readback.submit(now, early, () => {
            if (movie.disposed || movie.switching || movie.seeking || this.isPaused || movie.status !== 'play' ||
                movie.inFlight !== undefined || movie.epoch !== epoch || movie.prepareToken !== prepareToken) return
            try { this.emitPlaybackFrame(movie, submitted) } catch (error) { this.fail(error) }
          })
        } else if (final) {
          // A screen receipt may outlive the preceding TJS callback. Keep
          // just this real PTS, and copy its pixels only after the receipt.
          movie.queuedTail = submitted
        }
        // EC_UPDATE tests its cue after the immediate game frame callback.
        // The Worker will send periodTake after that callback's mutations.
      } catch (error) {
        this.fail(error)
      }
      this.arm(movie)
    })
    movie.callback = callback
  }
  private period(movie: Movie, frame: number): void {
    if (movie.prepareToken && movie.settings.mode === 1) return
    const consumedPeriodFrame = movie.period.frame
    if (!movie.period.take(frame)) return
    movie.settings.periodEventFrame = movie.period.frame
    this.emit({ type: 'period', id: movie.id, epoch: movie.epoch, snapshot: this.snapshot(movie),
      reason: 1, consumedPeriodFrame })
  }
  private advanceClock(movie: Movie, fallbackPeriod = true): boolean {
    if (movie.disposed || movie.switching || movie.decoderRestart || movie.playbackPause.pending || this.isPaused ||
        movie.seeking || movie.status !== 'play') return true
    const s = movie.settings, raw = movie.element.currentTime * 1000
    const end = movie.variant.fragments && this.clockDuration(movie)
    const time = end !== undefined && end < raw ? end : raw
    // The MF presenter reports session states and whole-movie loops. It
    // does not generate the EC_UPDATE used for segment and frame cues.
    if (s.mode === 3) return false
    // Segment boundaries use the media clock in both native presentation modes
    // and take precedence over that update's frame/ordinary-period delivery.
    const clockTimeline = this.clockTimeline(movie)
    if (!movie.prepareToken && s.segmentLoopEndFrame > 0 && clockTimeline) {
      if (videoClockFrameAt(clockTimeline, time) >= s.segmentLoopEndFrame) {
        const epoch = movie.epoch, targetFrame = Math.max(0, s.segmentLoopStartFrame),
          active = () => !movie.disposed && this.movies.get(movie.id) === movie &&
            movie.epoch === epoch && movie.status === 'play'
        const duration = this.clockDuration(movie)
        // A script may configure the segment before opening any movie. Only
        // resolve the destination against this graph when its boundary fires.
        const targetTime = Math.min(duration, videoClockMilliseconds(clockTimeline, targetFrame))
        if (targetTime === duration && this.atPlaybackEnd(movie)) return false
        void this.seek(movie, targetTime).then(
          () => {
            if (!active()) return
            movie.period.seekFrame(targetFrame)
            this.emit({
              type: 'period',
              id: movie.id,
              epoch: movie.epoch,
              snapshot: this.snapshot(movie),
              reason: 3,
            })
            if (targetTime < duration) this.play(movie)
            else this.finishPlayback(movie)
          },
          (error) => {
            if (active()) this.fail(error)
          },
        )
        return true
      }
    }
    if (fallbackPeriod && movie.hasPlaybackFrame && !movie.retriedTail && movie.callback !== undefined &&
        !movie.element.paused && !movie.element.ended && !movie.readback.pending && !movie.element.seeking &&
        movie.element.ownerDocument.visibilityState === 'visible') {
      const last = this.tailSample(movie)
      if (last !== undefined && retryLayerSubmission(movie.timeline!, last, movie.presentedTime, time)) {
        this.cancelFrame(movie)
        movie.retriedTail = true
        this.arm(movie)
      }
    }
    // Overlay and a renderer which has delivered no playback frame retain the
    // clock fallback. Once layer/mixer delivery starts, EC_UPDATE's curFrame
    // owns the cue, even between callbacks: timeupdate can round to frame 17
    // before the last actual delivered frame 16 is replaced. A later delivered
    // frame >= the cue consumes it once; a missing rVFC never fabricates a frame.
    if (fallbackPeriod && !movie.readback.pending && (s.mode === 0 || !movie.hasPlaybackFrame) &&
        (movie.inFlight === undefined || movie.frameCallbackDone))
      this.period(movie, videoClockFrameAt(clockTimeline, time))
    return false
  }
  private fail(error: unknown): void {
    this.emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
  private play(movie: Movie): void {
    if (movie.disposed || movie.switching || movie.playbackPause.pending || movie.decoderRestart || this.isPaused) return
    if (movie.endedPending && this.atPlaybackEnd(movie)) return
    // A fully frozen page may have missed the late timeupdate entirely.
    if (this.restoreSuspendedClock(movie)) return
    movie.playbackPause.suspendedClock = undefined
    movie.inspectedPlayingTime = undefined
    const epoch = movie.epoch
    this.arm(movie)
    const first = movie.callback
    void movie.element.play().then(
      () => {
        if (movie.disposed || epoch !== movie.epoch) return
        movie.blocked = false
        if (movie.settings.mode === 3 && movie.status === 'play' && !this.isPaused && !movie.element.paused)
          this.confirmMFStatus(movie, 'play')
        // A playing handoff can stall the page after the candidate's final
        // paused frame. Only guard the first outstanding playback request.
        if (first !== undefined && movie.callback === first && movie.status === 'play' &&
            !this.isPaused && !movie.switching && !movie.element.paused && !movie.seeking)
          movie.cancelPlayRefresh ??= movie.refresh.watch(movie.element)
        this.layout()
      },
      (error) => {
        if (movie.disposed || epoch !== movie.epoch) return
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          movie.blocked = true
          this.layout()
        } else if (!(error instanceof DOMException && error.name === 'AbortError')) this.fail(error)
      },
    )
  }
  private async wait(
    movie: Movie,
    name: string,
    ready: () => boolean,
    start?: () => void,
    recheckInterval?: number,
    timeoutMessage = `Video ${name} timed out`,
    operation?: AbortSignal,
  ): Promise<void> {
    if (ready() && !start) return
    return new Promise((resolve, reject) => {
      let settled = false, cancelRecheck = () => {}
      const done = (error?: unknown) => {
        if (settled) return
        settled = true
        cancelTimeout()
        cancelRecheck()
        movie.element.removeEventListener(name, success)
        movie.element.removeEventListener('error', failure)
        movie.abort.signal.removeEventListener('abort', cancel)
        operation?.removeEventListener('abort', cancel)
        error ? reject(error) : resolve()
      }
      const success = () => {
          try { if (ready()) done() } catch (error) { done(error) }
        },
        failure = () =>
          done(
            new Error(
              `Video decode failed (${movie.element.error?.message ?? movie.element.error?.code ?? 'unknown'})`,
            ),
          ),
        cancel = () => done(new Error('Video operation cancelled'))
      const cancelTimeout = this.timeouts.start(15000, () =>
        done(new Error(timeoutMessage)),
      )
      movie.element.addEventListener(name, success)
      movie.element.addEventListener('error', failure, { once: true })
      movie.abort.signal.addEventListener('abort', cancel, { once: true })
      operation?.addEventListener('abort', cancel, { once: true })
      if (movie.abort.signal.aborted || operation?.aborted) {
        cancel()
        return
      }
      try {
        start?.()
        if (ready()) done()
        if (!settled && recheckInterval !== undefined) {
          const recheck = () => {
            success()
            if (!settled) cancelRecheck = this.timeouts.start(recheckInterval, recheck)
          }
          cancelRecheck = this.timeouts.start(recheckInterval, recheck)
        }
      } catch (error) {
        done(error)
      }
    })
  }
  private async seek(movie: Movie, position: number): Promise<void> {
    if (!Number.isFinite(position) || position < 0 || position > this.clockDuration(movie))
      throw new Error('Video position is outside the stream')
    return this.seekSeconds(movie, position / 1000)
  }
  private checkSeek(movie: Movie, epoch: number, loop = false, pause = false): void {
    // Pause or Stop can take over a natural-loop rewind or a pending
    // page pause. Finish only that shared seek for the new owner.
    const stopping = (loop && movie.decoderRestart || pause && movie.playbackPause.pending) &&
      (movie.status === 'pause' || movie.status === 'stop')
    if (movie.disposed || (movie.epoch !== epoch && !stopping))
      throw new Error('Video seek was closed or superseded')
  }
  private async seekTarget(movie: Movie, time: number, publicSeek = false, loop = false): Promise<number> {
    const epoch = movie.epoch, current = () => this.checkSeek(movie, epoch, loop)
    current()
    // Firefox can show the first PTS at a preloaded clock of zero even
    // though the settable range starts later. Preserve that stopped clock
    // for a handoff. An explicit paused seek uses an addressable endpoint,
    // just as it does after playback. Join any seek already in flight.
    if (Math.abs(movie.element.currentTime - time) <= 1e-8)
      return publicSeek && !movie.element.seeking ? videoSeekTime(movie.element, time) : time
    if (videoSeekIndexPending(movie.element, movie.timeline, time))
      await this.wait(movie, 'progress', () => {
        current()
        return !videoSeekIndexPending(movie.element, movie.timeline, time)
      }, undefined, 100, `Video seekable index did not reach ${time} seconds`)
    current()
    return videoSeekTime(movie.element, time)
  }
  private async seekSeconds(movie: Movie, time: number, options: {
    exact?: boolean; resolvedTarget?: boolean; refreshPaused?: boolean; signal?: AbortSignal; loop?: boolean; pause?: boolean
  } = {}): Promise<void> {
    const epoch = movie.epoch, { exact, resolvedTarget, refreshPaused } = options
    if (!Number.isFinite(time) || time < 0 || time > movie.element.duration)
      throw new Error('Video position is outside the stream')
    movie.playbackPause.suspendedClock = undefined
    if (exact && !refreshPaused && !movie.element.seeking && movie.element.readyState >= 2 && movie.element.currentTime === time) return
    const target = exact || resolvedTarget ? videoSeekTime(movie.element, time) : await this.seekTarget(movie, time, false, options.loop)
    this.checkSeek(movie, epoch, options.loop, options.pause)
    if (exact && target !== time) throw new Error('Selected track cannot seek to the current video position')
    if (resolvedTarget && target !== time) throw new Error('Video seek target is no longer addressable')
    time = target
    const operation = movie.seekOperation = {}
    movie.inspectedPlayingTime = undefined
    movie.seeking = true
    this.cancelFrame(movie)
    try {
      await seekVideoClock(movie.element, time, (ready, start) => this.wait(movie, 'seeked', () => {
        this.checkSeek(movie, epoch, options.loop, options.pause)
        return ready()
      }, start, 100, undefined, options.signal), refreshPaused, exact ? frozenSeekTime(movie.element, time) : time)
    } finally {
      // An older waiter may settle after another public seek has started.
      // Only its owner can clear the new seek's playback/cue barrier.
      if (movie.seekOperation === operation) {
        movie.seekOperation = undefined
        movie.seeking = false
        this.arm(movie)
      }
    }
  }
  private async seekClockPresented(movie: Movie, position: number, current: () => void, exactSeconds?: number,
    target?: ClockPresentationTarget, resolvedTarget = false, recovery?: ClockPresentationRecovery): Promise<void> {
    current()
    // A selected-track replacement must preserve its frozen old-graph clock,
    // including when the new track cannot address it. Only public/startup
    // seeks adopt the nearest position in the media element's seekable ranges.
    if (exactSeconds === undefined && !resolvedTarget) position = await this.seekTarget(movie, position / 1000) * 1000
    current()
    const atPosition = !movie.element.seeking && movie.element.readyState >= 2 &&
      Math.abs(movie.element.currentTime * 1000 - position) <= 0.00001
    const sample = !target && atPosition ? initialFrameSample(recovery, position) : undefined
    // At a stopped clock the last callback can still describe the
    // neighbouring picture. Reissue the setter with a callback armed.
    const refresh = !!target?.refreshPaused ||
      !!sample && (movie.presentedTime === undefined || !sample.contains(movie.presentedTime))
    // A parked decoder can visit a neighbouring sample privately. Always
    // keep the original DOM seconds as the target for clock validation.
    const seek = (milliseconds: number, refreshPaused = refresh && milliseconds === position) =>
      exactSeconds !== undefined && milliseconds === position
        ? this.seekSeconds(movie, exactSeconds, { exact: true, refreshPaused })
        : this.seekSeconds(movie, milliseconds / 1000, { resolvedTarget: true, refreshPaused })
    // A true no-op has no seek event or new compositor submission to await.
    if (!refresh && atPosition && movie.presentedTime !== undefined && (!target || target.contains(movie.presentedTime))) {
      await seek(position)
      current()
      return
    }
    await waitForClockPresentation(movie.element, position, movie.presentedFrames ?? 0,
      movie.abort.signal, current, seek,
      (expired) => this.timeouts.start(15000, expired), (metadata) => this.observePresentation(movie, metadata),
      movie.timeline && movie.presentedTime !== undefined && movie.seenSamples.available
        ? { timeline: movie.timeline, previousTime: movie.presentedTime, seenSamples: movie.seenSamples }
        : undefined, target, recovery, () => movie.refresh.watch(movie.element))
  }
  private schedulePrivateRetry(video: HTMLVideoElement, retry: () => void, delay?: number): () => void {
    // An explicit delay drains a neighbour's callback, even if we just
    // became hidden. Only the one-shot requests for another seek need to
    // wait for both pause owners. Keep the enclosing deadline unchanged.
    return delay !== undefined ? this.timeouts.start(delay, retry)
      : this.seekRetries.schedule(video.ownerDocument, run => this.timeouts.start(1000, run), retry)
  }
  private replaySettings(movie: Movie, parked = false) {
    const video = movie.element, muted = video.muted, rate = video.playbackRate
    return {
      apply() {
        movie.audio.set(0, 0)
        video.muted = true
        video.playbackRate = .5
      },
      restore: () => {
        if (movie.disposed) return
        video.playbackRate = rate
        video.muted = muted
        if (!parked) this.applyAudio(movie)
      },
    }
  }
  private seekOpeningEdit(movie: Movie, position: number, firstAddress = false, preparedTime?: number) {
    const { element: video, timeline, epoch } = movie
    if (!timeline || movie.privateDecoder || movie.switching || movie.status === 'play' || video.error) return
    const middle = pausedOpeningPosition(video, timeline, position, preparedTime)
    if (middle === undefined && !(firstAddress && video.paused && !video.seeking && video.readyState >= 2 &&
        movie.presentedTime !== undefined && videoPresentedFrameAt(timeline, movie.presentedTime) === 0)) return
    const width = video.videoWidth, height = video.videoHeight, mode = movie.settings.mode, layer = mode === 1,
      reserved = width * height * 4 * (layer ? 2 : 3)
    if (!width || !height || width > 4096 || height > 4096 ||
        reserved > 128 * 1024 * 1024 - this.retainedFrameBytes) return
    const cover = layer ? undefined : coverPausedVideo(video)
    const marker = { epoch, position }, controller = new AbortController(), cancel = () => controller.abort()
    movie.privateSeek = marker
    this.retainedFrameBytes += reserved
    movie.abort.signal.addEventListener('abort', cancel, { once: true })
    let expired = false
    const clear = this.timeouts.start(15000, () => { expired = true; cancel() })
    const concealed = () => movie.settings.mode === mode && (layer ||
      (!!cover && video.style.opacity === '0' && cover.canvas.parentElement === movie.container &&
        cover.canvas.width === width && cover.canvas.height === height))
    const current = () => {
      this.current(movie, epoch)
      if (controller.signal.aborted || movie.privateSeek !== marker || !concealed() ||
          video.videoWidth !== width || video.videoHeight !== height)
        throw new Error('Video opening seek was cancelled or superseded')
    }
    const options = {
      position, timeline, previousFrames: movie.presentedFrames ?? 0, signal: controller.signal, current,
      seek: (time: number) => this.seekSeconds(movie, time / 1000, { resolvedTarget: true, signal: controller.signal }),
      capture: () => this.decodedPixels(movie, true).data,
      watchRefresh: () => movie.refresh.watch(video),
    }
    // Keep the original cover through every attempt. Capturing a new one
    // here would expose the private midpoint and charge a fourth picture.
    // The two readback slots are reused after the moving comparison.
    let preview: ReturnType<typeof replayPausedSample> | undefined
    const replay: ClockPresentationRecovery['replay'] = (previousFrames, signal) => {
      current()
      if (middle === undefined || mode === 3 || this.isPaused || movie.switching ||
          movie.status === 'play' || !video.isConnected || video.ownerDocument.visibilityState !== 'visible') return
      const start = editedOpeningReplayStart(video, timeline, position, middle)
      if (start === undefined) return
      const settings = this.replaySettings(movie)
      const restore = () => {
        preview = undefined
        if (movie.privateSeek === marker) settings.restore()
      }
      try {
        settings.apply()
        preview = replayPausedSample(video, {
          position: middle, start, signal, previousFrames, current, timeline, useInterval: true,
          capture: options.capture, watchRefresh: options.watchRefresh,
          schedule: (run, delay) => this.timeouts.start(delay, run),
          seek: (time, operation) => this.seekSeconds(movie, time / 1000, { resolvedTarget: true, signal: operation }),
        })
        return preview.result.finally(restore)
      } catch (error) { restore(); throw error }
    }
    const submitOpening = (middle: number) => {
      const settings = { ...options, middle, scheduleRetry: (retry: () => void) => this.schedulePrivateRetry(video, retry),
        replay,
        openingVisit: {
          history: movie.seenSamples,
          schedule: (retry: () => void, delay = 100) => this.timeouts.start(delay, retry),
          canVisit: () => !this.isPaused && !movie.switching && movie.status !== 'play' && concealed(),
        } }
      return preparedTime !== undefined && video.currentTime * 1000 < timeline.times[1]!
        ? rewindPreparedOpening(video, settings, settings.openingVisit.schedule)
        : seekPausedOpening(video, settings)
    }
    const request = middle === undefined
      ? seekAddressedOpening(video, { ...options, history: movie.seenSamples,
          canVisit: () => !this.isPaused && video.isConnected && video.ownerDocument.visibilityState === 'visible',
          schedule: (retry, delay) => this.schedulePrivateRetry(video, retry, delay) })
      : submitOpening(middle)
    const result = request.then(opening => {
      current()
      if ('retainedFrames' in opening) {
        if (opening.submitted) this.observePresentation(movie, opening.submitted)
        movie.presentedFrames = opening.retainedFrames
        return
      }
      const { metadata, pixels } = opening
      this.observePresentation(movie, metadata)
      // Deliver the exact second readback, without drawing an unverified
      // third copy after the public clock and picture have been restored.
      return layer ? { width, height, data: pixels } : undefined
    }).catch(error => {
      if (!movie.disposed && movie.epoch === epoch && movie.privateSeek === marker) {
        // A failed comparison invalidates the old presentation even if the
        // DOM already reports zero. A later seek must not treat it as proven.
        movie.presentedTime = undefined
        if (!video.error && video.currentTime !== position / 1000) video.currentTime = position / 1000
      }
      if (expired) throw new Error('Video opening seek presentation timed out', { cause: error })
      throw error
    }).finally(() => {
      clear()
      movie.abort.signal.removeEventListener('abort', cancel)
      this.retainedFrameBytes -= reserved
      if (movie.privateSeek === marker) {
        movie.privateSeek = undefined
        movie.privateDecoder = undefined
      }
      cover?.release()
    })
    movie.privateDecoder = { result, cancel, picture: cover?.canvas,
      suspend: () => preview?.suspend(), resume: () => preview?.resume() }
    return result
  }
  private replayPausedSeek(movie: Movie, position: number, previousFrames: number, signal: AbortSignal,
    target: ClockPresentationTarget, parked?: { stage: VideoStage; seconds: number; retainedTime?: number; openingClock?: number }) {
    const video = movie.element, timeline = movie.timeline, epoch = movie.epoch,
      hidden = !!parked || movie.settings.mode === 1
    if (this.isPaused || !timeline || movie.privateDecoder || movie.switching || movie.status === 'play' ||
        video.error || !video.isConnected || video.ownerDocument.visibilityState !== 'visible' ||
        movie.settings.mode === 3) return
    // Sample selection is independent of visibility. An interior clock
    // needs a lead-in before its actual PTS and a cover on visible planes.
    // A public SetFrame at a truncated PTS can replay that exact sample
    // behind the Layer. The two readbacks must still match after restoring
    // the script clock. A language switch always uses its outgoing picture.
    const useInterval = !target.truncatedFrame && (hidden || target.interiorClock === position)
    const start = parked?.openingClock !== undefined
      ? editedOpeningReplayStart(video, timeline, parked.openingClock, position)
      : !parked && movie.settings.mode === 1 && position === 0 && canReplayLayerZero(video, timeline)
        ? 0 : pausedSeekLeadIn(video, timeline, position, useInterval, parked?.retainedTime)
    if (start === undefined) return
    const width = video.videoWidth, height = video.videoHeight, pictureBytes = width * height * 4
    // A nominal frame setter can stop immediately before the indexed PTS.
    // Retain one more full image only if it fits the shared readback pool.
    const verifyPrevious = !parked && target.truncatedFrame === true &&
      pictureBytes * (hidden ? 3 : 4) <= 128 * 1024 * 1024 - this.retainedFrameBytes
    const reserved = pictureBytes * ((hidden ? 2 : 3) + Number(verifyPrevious))
    if (!width || !height || width > 4096 || height > 4096 ||
        reserved > 128 * 1024 * 1024 - this.retainedFrameBytes) return
    // A parked decoder is still opening or selecting a new track. The
    // game keeps its Layer artwork or the outgoing movie in front.
    const cover = hidden ? undefined : coverPausedVideo(video), settings = this.replaySettings(movie, !!parked)
    const marker = { epoch, position }
    movie.privateSeek = marker
    this.retainedFrameBytes += reserved
    const current = () => {
      if (parked) this.stageCurrent(parked.stage)
      else this.current(movie, epoch)
      if (signal.aborted || movie.privateSeek !== marker || movie.switching ||
          (parked && parked.stage.movie !== movie) ||
          video.videoWidth !== width || video.videoHeight !== height)
        throw new Error('Paused video replay was closed or superseded')
    }
    const restore = () => {
      this.retainedFrameBytes -= reserved
      cover?.release()
      if (movie.privateSeek !== marker) return
      movie.privateSeek = undefined
      movie.privateDecoder = undefined
      settings.restore()
    }
    try {
      settings.apply()
      const replay = replayPausedSample(video, {
        position, start, signal, previousFrames, current, timeline, useInterval, verifyPrevious,
        retainedTime: parked?.retainedTime,
        watchRefresh: () => movie.refresh.watch(video),
        schedule: (callback, delay) => this.timeouts.start(delay, callback),
        seek: (milliseconds, operation) => parked && milliseconds === position
          ? this.seekSeconds(movie, parked.seconds, { exact: true, signal: operation })
          : this.seekSeconds(movie, milliseconds / 1000, { resolvedTarget: true, signal: operation }),
        capture: () => this.decodedPixels(movie, true).data,
      })
      const result = replay.result.catch(async error => {
        // Never leave a failed or superseded preview playing or expose its
        // earlier clock to a subsequent command on the same decoder.
        if (!parked && !movie.disposed && movie.privateSeek === marker && movie.epoch === epoch &&
            (video.seeking || video.currentTime !== position / 1000)) {
          if (signal.aborted) video.currentTime = position / 1000
          else await this.seekSeconds(movie, position / 1000, { resolvedTarget: true, signal })
        }
        throw error
      }).finally(restore)
      movie.privateDecoder = { ...replay, result, picture: cover?.canvas }
      return result
    } catch (error) { restore(); throw error }
  }
  private async seekPresented(movie: Movie, position: number, frameSeek = false, opening?: ClockPresentationTarget): Promise<Pixels | undefined> {
    const epoch = movie.epoch, requested = position
    position = await this.seekTarget(movie, position / 1000, true) * 1000
    this.current(movie, epoch)
    // SetFrame(0) can move a preloaded decoder from zero to a positive
    // seekable start. Require a new submission of picture zero there.
    // An exact indexed first PTS can be backdated by the compositor.
    const timeline = movie.timeline!, firstAddress = frameSeek && requested === 0 && position > 0 &&
      movie.element.currentTime === 0 && videoPresentedFrameAt(timeline, position) === 0
    const edit = this.seekOpeningEdit(movie, position, firstAddress)
    if (edit) return edit
    const target = opening ?? (frameSeek
        ? frameRetryTarget(timeline, position, movie.settings.mode === 1 && !firstAddress)
        : positionPresentationTarget(timeline, position)),
      privateSeek = { epoch, position }
    // A Layer can seek away immediately behind its two existing images.
    // Visible modes first retry in place, then cover the decoder before
    // attempting to play through a frame the paused graph never submitted.
    const schedule = (callback: () => void, delay: number) => this.timeouts.start(delay, callback)
    const recovery: ClockPresentationRecovery | undefined = movie.settings.mode !== 3 ? {
      // An explicit delay only drains an intermediate callback. It must
      // finish even while hidden, unlike the two actual recovery attempts.
      schedule: (retry, delay) => delay !== undefined ? schedule(retry, delay)
        : this.seekRetries.schedule(movie.element.ownerDocument, run =>
          !frameSeek && (movie.settings.mode === 0 || movie.settings.mode === 2)
            ? scheduleVisibleSeekRetry(movie.element, timeline, position, target, schedule, run,
              () => !this.isPaused && !movie.disposed && !movie.switching && movie.epoch === epoch && movie.status !== 'play')
            : schedule(run, 1000), retry),
      excursion: movie.settings.mode === 1 ? { timeline, history: movie.seenSamples } : undefined,
      departed: frameSeek ? departedFrame(timeline, movie.element.currentTime * 1000, position) : undefined,
      alternate: () => {
        if (this.isPaused || movie.status === 'play' ||
            movie.element.ownerDocument.visibilityState !== 'visible') return
        if (movie.settings.mode === 0 || movie.settings.mode === 2)
          return pausedVisibleRetry(movie.element, position, target)
        if (movie.settings.mode !== 1) return
        const time = pausedSeekExcursion(movie.element, timeline, position)
        if (time !== undefined) movie.privateSeek = privateSeek
        return time
      },
      contains: target.contains,
      replayContains: target.truncatedFrame ? frameRetryTarget(timeline, position, true).exact : undefined,
      interiorClock: movie.settings.mode === 1 ? undefined : target.interiorClock,
      boundaryClock: frameSeek && movie.settings.mode === 1 && position === requested ? target.boundaryClock : undefined,
      replay: (previous, signal) => this.replayPausedSeek(movie, position, previous, signal, target),
    } : undefined
    // A normal time seek still selects the containing source sample. Firefox
    // can report the requested clock inside that sample (the frozen interleaved
    // stream reports 1 s between PTS 0.938070 and 1.021403), not its exact PTS.
    // Require a fresh submission and the requested clock as well as that sample
    // interval. Nominal frame seeks retain the fresh timestamp requirement.
    // Recovery also checks the sample when the clock is strictly inside it.
    try {
      await this.seekClockPresented(movie, position, () => this.current(movie, epoch), undefined,
        frameSeek && !firstAddress ? undefined : target, true, recovery)
    } finally {
      if (movie.privateSeek === privateSeek) movie.privateSeek = undefined
    }
  }
  private verifyRetainedFrame(movie: Movie, expected: Pixels): void {
    const actual = this.decodedPixels(movie, true)
    if (actual.width !== expected.width || actual.height !== expected.height ||
        actual.data.length !== expected.data.length)
      throw new Error('Selected audio track changed the decoded image dimensions')
    for (let at = 0; at < actual.data.length; at++)
      if (actual.data[at] !== expected.data[at])
        throw new Error('Selected audio track did not preserve the complete presented image')
  }
  private async seekSelectedFrame(movie: Movie, stage: VideoStage, seconds: number, retained: boolean) {
    const { element: video } = movie, timeline = movie.timeline!, position = seconds * 1000
    const target = positionPresentationTarget(timeline, position)
    // The outgoing clock may come from a truncated SetFrame call. Keep
    // both the containing picture and a uniquely rounded boundary eligible.
    // The independent pixel comparison after all callbacks is still required
    // for every paused language change.
    const rounded = videoPresentedFrameAt(timeline, position)
    const expected = rounded === undefined ? target : {
      contains: (time: number) => target.contains(time) || videoPresentedFrameAt(timeline, time) === rounded,
      exact: (time: number) => target.exact(time) || videoPresentedFrameAt(timeline, time) === rounded,
    }
    const later = position < timeline.duration && videoFrameAt(timeline, position) > 0
    const recovery: ClockPresentationRecovery | undefined = later ? {
      schedule: (retry, delay) => this.schedulePrivateRetry(video, retry, delay),
      excursion: { timeline, history: movie.seenSamples },
      departed: departedFrame(timeline, video.currentTime * 1000, position),
      alternate: () => {
        if (this.isPaused || video.ownerDocument.visibilityState !== 'visible' || video.error ||
            !video.isConnected || stage.movie !== movie) return
        // No intermediate image, time or audio escapes the parked graph.
        // If a usable earlier sample is unavailable, keep the same-clock
        // retry for a uniquely indexed boundary.
        return pausedSeekExcursion(video, timeline, position) ?? pausedVisibleRetry(video, position, expected)
      },
      contains: expected.contains,
      replay: (previous, signal) => this.replayPausedSeek(movie, position, previous, signal, expected, {
        stage, seconds, retainedTime: retained ? stage.previous?.presentedTime : undefined,
      }),
    } : undefined
    const start = video.currentTime
    try {
      await this.seekClockPresented(movie, position, () => this.stageCurrent(stage), seconds,
        retained && later ? expected : undefined, false, recovery)
    } catch (error) {
      if (stage.abort.signal.aborted) throw error
      throw new Error(`${error instanceof Error ? error.message : String(error)}; selected frame ${JSON.stringify({
        start, seconds, retained, historicalPresentation: stage.previous?.presentedTime,
        position: video.currentTime, presented: movie.presentedTime, frames: movie.presentedFrames,
        seeking: video.seeking, paused: video.paused, readyState: video.readyState,
      })}`, { cause: error })
    }
  }
  private async restoreOpeningPicture(movie: Movie, stage: VideoStage, seconds: number,
    purpose: 'warmup' | 'selection' = 'warmup'): Promise<'retained' | 'displaced' | 'unconfirmed'> {
    const video = movie.element
    const frames = movie.presentedFrames ?? 0,
      eligible = purpose === 'selection' ? canRetainSelectedOpening : canRetainOpeningPicture
    if (!movie.timeline || !Number.isSafeInteger(frames) || frames <= 0 ||
        !eligible(video, movie.timeline, movie.presentedTime, seconds)) return 'unconfirmed'
    if (purpose === 'selection' || !(seconds * 1000 < movie.timeline.times[0]!))
      return await this.returnWithOpeningPixels(movie, stage, seconds, purpose === 'selection') ? 'retained' : 'unconfirmed'
    return this.returnToLeadIn(movie, stage, seconds)
  }
  private async returnToLeadIn(movie: Movie, stage: VideoStage,
    seconds: number): Promise<'retained' | 'displaced' | 'unconfirmed'> {
    const timeline = movie.timeline, frames = movie.presentedFrames
    if (!timeline || frames === undefined || !Number.isSafeInteger(frames) || frames <= 0 ||
        movie.presentedTime === undefined || videoReportedFrameAt(timeline, movie.presentedTime) !== 0)
      return 'unconfirmed'
    const result = await observeOpeningRewind(movie.element, timeline, frames, movie.abort.signal,
      () => this.returnWithOpeningPixels(movie, stage, seconds), (finish, delay) => this.timeouts.start(delay, finish))
    this.stageCurrent(stage)
    movie.presentedFrames = result.count
    if (result.displaced !== undefined) {
      movie.presentedTime = result.displaced
      movie.seenSamples.record(videoPresentedFrameAt(timeline, result.displaced))
      return 'displaced'
    }
    return result.retained ? 'retained' : 'unconfirmed'
  }
  private async seekFirstSample(movie: Movie, stage: VideoStage, first: number, opening: FirstFrameWait,
    stillWaiting: () => boolean): Promise<void> {
    const { element, timeline } = movie
    if (!timeline || opening.retriedFirstSample || element.currentTime !== 0 || !(timeline.audioStreams > 0))
      return this.seek(movie, first)
    if (!Number.isFinite(first) || first < 0 || first > this.clockDuration(movie))
      throw new Error('Video position is outside the stream')
    // Resolve a growing seekable index before starting the retry clock.
    const seconds = await this.seekTarget(movie, first / 1000)
    this.stageCurrent(stage)
    const controller = new AbortController()
    const pending = this.seekSeconds(movie, seconds, { resolvedTarget: true, signal: controller.signal })
    const operation = movie.seekOperation
    if (!operation || seconds !== first / 1000) return pending
    // Keep the original waiter and real frame request. A new seek waiter
    // could outlive this stage or release its presentation barrier early.
    const stop = this.schedulePrivateRetry(element, () => {
      try {
        this.stageCurrent(stage)
        if (stage.movie !== movie || movie.element !== element || movie.seekOperation !== operation ||
            !stillWaiting() || !canRetryFirstSampleSeek(element, timeline)) return
        opening.retriedFirstSample = true
        element.currentTime = seconds
      } catch (error) { controller.abort(error) }
    })
    try { await pending }
    catch (error) { throw controller.signal.reason ?? error }
    finally { stop() }
  }
  private async restoreOpeningClock(movie: Movie, stage: VideoStage, seconds: number): Promise<void> {
    const { element: video, timeline } = movie
    if (stage.previous || stage.retriedOpeningRewind || seconds !== 0 || video.currentTime === 0 ||
        !timeline || !(timeline.times[0] > 0))
      return this.seekSeconds(movie, seconds, { exact: true })

    // Keep the original waiter, deadline, pre-seek pixels and compositor
    // registration. A second seek operation could outlive this opening.
    const controller = new AbortController()
    const pending = this.seekSeconds(movie, 0, { exact: true, signal: controller.signal })
    const operation = movie.seekOperation
    if (!operation) return pending
    const ownsSeek = () => {
      this.stageCurrent(stage)
      return stage.movie === movie && movie.seekOperation === operation
    }
    const opening = movie.presentedTime !== undefined && movie.presentedFrames !== undefined
      ? { presentedTime: movie.presentedTime, presentedFrames: movie.presentedFrames } : undefined
    const schedule = (reverted?: typeof opening) => this.schedulePrivateRetry(video, () => {
      try {
        if (!ownsSeek() || !canRetryOpeningRewind(video, timeline, reverted)) return
        if (reverted && (movie.presentedTime !== reverted.presentedTime || movie.presentedFrames !== reverted.presentedFrames)) return
        stage.retriedOpeningRewind = true
        video.currentTime = 0
      } catch (error) { controller.abort(error) }
    })
    const stopStalled = schedule()
    // WebKit acknowledged the repeated zero at the original 1/6 s PTS.
    // Permit one more write only after this seeked, on this same waiter.
    // A late zero, lost range or another owner retires the request.
    let stopReverted: (() => void) | undefined
    const landed = () => {
      if (!opening || stopReverted) return
      try {
        if (!ownsSeek() || !canRetryOpeningRewind(video, timeline, opening)) return
        stopStalled()
        stopReverted = schedule(opening)
      } catch (error) { controller.abort(error) }
    }
    video.addEventListener('seeked', landed)
    try { await pending }
    catch (error) { throw controller.signal.reason ?? error }
    finally {
      video.removeEventListener('seeked', landed)
      stopStalled()
      stopReverted?.()
    }
  }
  private async returnWithOpeningPixels(movie: Movie, stage: VideoStage, seconds: number, selection = false): Promise<boolean> {
    const video = movie.element
    if (!video.paused || video.seeking || video.error || video.readyState < 2) return false
    const width = video.videoWidth, height = video.videoHeight, bytes = width * height * 4
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || width > 4096 || height > 4096 ||
        bytes * 2 > 128 * 1024 * 1024 - this.retainedFrameBytes) return false
    this.retainedFrameBytes += bytes * 2
    try {
      const before = this.decodedPixels(movie, true)
      // A draw that wrote no pixels cannot be evidence of a retained frame.
      if (!before.data.some(value => value !== 0)) return false
      await this.restoreOpeningClock(movie, stage, seconds)
      this.stageCurrent(stage)
      if (!video.paused || video.seeking || video.error || video.readyState < 2 ||
          !(Math.abs(video.currentTime - seconds) <= 1e-6) || video.videoWidth !== width || video.videoHeight !== height) {
        if (selection) throw new Error('Selected video track lost the paused opening clock')
        movie.presentedTime = undefined
        return false
      }
      // Clear the scratch canvas so a decoder that drew nothing after seek
      // cannot accidentally pass the comparison using the first readback.
      const after = this.decodedPixels(movie, true)
      for (let i = 0; i < before.data.length; i++) if (before.data[i] !== after.data[i]) {
        if (selection) throw new Error('Selected video track changed the confirmed opening picture')
        // At zero the old callback would otherwise make the next seek a
        // no-op even though the just-read picture demonstrably changed.
        movie.presentedTime = undefined
        return false
      }
      return true
    } finally { this.retainedFrameBytes -= bytes * 2 }
  }
  private fragmentIndexReady(movie: Movie): boolean {
    const clock = movie.variant.fragments
    if (!clock) return true
    const duration = movie.element.duration
    if (clock.overstated(duration)) throw new OverstatedFragmentDuration(duration, clock.sampleEnd)
    if (clock.missingDelay(duration, movie.element.currentTime))
      throw new RelativeFragmentDuration(duration, movie.element.currentTime)
    // A zero-length playback edit can hide even the populated media
    // headers. Do not publish a duration estimated from just the first GOP.
    return (!clock.original && !movie.timeline?.openEndedFragmentEdit) ||
      (Number.isFinite(duration) && duration >= clock.sampleEnd - .001001)
  }
  private async loadFirstFrame(movie: Movie, opening: FirstFrameWait, replacementSeconds?: number): Promise<boolean> {
    // loadeddata may precede the first decoded/presented image. In particular,
    // an immediate paused seek can otherwise be overwritten by that initial
    // image, and layer readback can copy transparent pixels instead of a frame.
    opening.restoring = undefined
    opening.warmup = undefined
    opening.rejectedPicture = undefined
    let restoreTime: number | undefined, initialSampleSeek: number | undefined, recovered = false, replayed = false,
      playingSince: number | undefined, beforePause: number | undefined, primary: unknown
    const presentation: { element?: HTMLDivElement } = {},
      stage = this.stages.get(movie.id)!, element = movie.element,
      // Only a private replacement has another authoritative destination.
      // A target in the first sample (including its initial empty edit) keeps
      // the ordinary first-frame restoration. Do not make unrelated opens
      // depend on a later selected-track seek.
      target = replacementSeconds === undefined ? undefined : replacementSeconds * 1000,
      laterTarget = !!stage.previous && target !== undefined && Number.isFinite(target) && target > 0 &&
        !!movie.timeline && target < movie.timeline.duration && videoFrameAt(movie.timeline, target) > 0
    const privateSurface = () => !!presentation.element?.isConnected &&
      element.parentElement === presentation.element && presentation.element.style.opacity === '0'
    const ensurePrivatePresentation = () => {
      if (presentation.element || (stage.previous && movie.container.parentElement === this.parking)) return
      const surface = presentation.element = document.createElement('div')
      surface.className = 'video-presentation-surface'
      surface.inert = true
      surface.setAttribute('aria-hidden', 'true')
      Object.assign(surface.style, { position: 'fixed', left: '0', top: '0',
        width: '1px', height: '1px', overflow: 'hidden', visibility: 'visible',
        opacity: '0', pointerEvents: 'none' })
      // Keep a staged replacement under its parking owner. Visible initial
      // overlays also need a private surface before recovery starts playback.
      ;(movie.container.closest('.video-parking') ?? document.body).append(surface)
      surface.append(element)
    }
    try {
      await new Promise<void>((resolve, reject) => {
        let loaded = false,
          presented = false,
          settled = false
        let callback: number | undefined, registration = 0
        let remainingIndexChecks = 10
        let stopWatching = () => {}, cancelIndexWait = () => {}, holdingInitialClock = false, waitedForOpening = false
        let cancelRefresh: (() => void) | undefined
        const resumeRecovery = () => movie.firstFrameRecovery?.resume()
        const done = (error?: unknown) => {
          if (settled) return
          settled = true
          const failures: unknown[] = error === undefined ? [] : [error]
          let pause: Promise<void> | undefined
          opening.expire = undefined
          for (const release of [stopWatching, () => cancelIndexWait(), () => cancelRefresh?.(),
            () => { movie.heldOpening?.close(); movie.heldOpening = undefined },
            () => { if (callback !== undefined) element.cancelVideoFrameCallback(callback) },
            () => movie.abort.signal.removeEventListener('abort', cancel),
            () => {
              element.removeEventListener('canplaythrough', resumeRecovery)
              element.ownerDocument.removeEventListener('visibilitychange', resumeRecovery)
              const recovery = movie.firstFrameRecovery
              movie.firstFrameRecovery = undefined
              if (recovery?.started && !failures.length) {
                opening.restoring = 'pause'
                replayed = recovery.replayed
                playingSince = recovery.playingSince
                // Capture the last moving clock before close() calls pause.
                // A queued pause event may publish an older time, even a
                // nonzero time strictly inside the opening picture.
                if (!element.paused && !element.seeking && !element.ended && element.readyState >= 2)
                  beforePause = element.currentTime * 1000
                pause = pauseVideoForClock(element, movie.abort.signal, {
                  schedule: (callback, delay) => this.timeouts.start(delay, callback),
                  stop: () => recovery.close(),
                })
              } else recovery?.close()
            }]) {
            try { release() } catch (failure) { failures.push(failure) }
          }
          const finish = () => {
            if (failures.length > 1)
              reject(new AggregateError(failures, 'Video first frame or presentation cleanup failed', { cause: failures[0] }))
            else if (failures.length) reject(failures[0])
            else resolve()
          }
          if (pause) void pause.then(finish, (error) => { failures.push(error); finish() })
          else finish()
        }
        const complete = () => {
          if (loaded && presented) done()
        }
        const requestPresentation = (keepGathering = false) => {
          const attempt = ++registration, previous = callback
          if (previous !== undefined && !keepGathering) element.cancelVideoFrameCallback(previous)
          callback = element.requestVideoFrameCallback((_now, metadata) => {
            if (settled || registration !== attempt) return
            callback = undefined
            try {
              this.observePresentation(movie, metadata)
              presented = true
              cancelRefresh?.()
              complete()
            } catch (error) { done(error) }
          })
          // Removing the final request can discard pending WebKit metadata.
          // Only overlap requests at the very same stopped opening clock.
          if (previous !== undefined && keepGathering) element.cancelVideoFrameCallback(previous)
        }
        const cancel = () => done(new Error('Video operation cancelled'))
        movie.abort.signal.addEventListener('abort', cancel, { once: true })
        if (movie.abort.signal.aborted) return cancel()
        opening.expire = () => {
          // Preserve the actual stalled phase before rollback retires the
          // candidate. These observations never release the presentation gate:
          // loadeddata/decoded counters alone do not prove a submitted frame.
          let observation: unknown
          try {
            const element = movie.element, rect = element.getBoundingClientRect(),
              style = getComputedStyle(element), container = getComputedStyle(movie.container),
              quality = element.getVideoPlaybackQuality?.()
            observation = { phase: 'load-first-frame', loaded, presented, callbackHandle: callback, registration,
              id: movie.id, epoch: movie.epoch, windowId: movie.windowId, mode: movie.settings.mode,
              videoStream: movie.settings.enabledVideoStream, audioStream: movie.settings.enabledAudioStream,
              currentTime: element.currentTime, seeking: element.seeking, paused: element.paused,
              readyState: element.readyState, networkState: element.networkState,
              width: element.videoWidth, height: element.videoHeight, connected: element.isConnected,
              documentVisibility: element.ownerDocument.visibilityState,
              rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
              videoStyle: { display: style.display, visibility: style.visibility, opacity: style.opacity },
              containerStyle: { display: container.display, visibility: container.visibility, opacity: container.opacity },
              presentedTime: movie.presentedTime, presentedFrames: movie.presentedFrames,
              independentTime: element.dataset.presentedTime, independentFrames: element.dataset.presentedFrames,
              initialSampleSeek, retriedFirstSample: opening.retriedFirstSample,
              holdingInitialClock, waitedForOpening, replacementSeconds,
              duration: element.duration, fragmentEnd: movie.variant.fragments?.sampleEnd,
              originalFragmentHeaders: movie.variant.fragments?.original,
              recoveryStarted: recovered, recoveryReplayed: movie.firstFrameRecovery?.replayed,
              rearmedPaused: movie.firstFrameRecovery?.rearmedPaused,
              discardedWarmup: opening.discarded, rearmedWarmup: opening.rearmed,
              replacedAtFrozenClock: opening.frozen,
              autoplayDenied: movie.firstFrameRecovery?.denied,
              quality: quality && { total: quality.totalVideoFrames, dropped: quality.droppedVideoFrames,
                creationTime: quality.creationTime } }
          } catch (error) { observation = { observationError: String(error) } }
          done(new Error('Video first frame timed out; ' + JSON.stringify(observation)))
        }
        try {
          // Loading a second hidden/layer movie must not depend on its game's
          // visibility, clipping or a surface that has not yet been presented.
          // Give the actual decoder a connected, nonzero presentation surface;
          // opacity keeps it out of the game image until the actual first frame
          // is presented. Ordinary preloading does not start playback.
          const rect = movie.element.getBoundingClientRect(), style = getComputedStyle(movie.element)
          // Keep the initial output attached to the same surface through
          // loadeddata and the forward seek past a leading audio edit.
          const privateOpening = !stage.previous && movie.settings.mode !== 1 && (movie.timeline?.times[0] ?? 0) > 0
          if (privateOpening || !movie.element.isConnected || style.visibility !== 'visible' || style.display === 'none' ||
              rect.width <= 0 || rect.height <= 0) ensurePrivatePresentation()
          requestPresentation()
          const afterLoad = async (): Promise<void> => {
            if (settled) return
            if (!presented) cancelRefresh ??= movie.refresh.watch(element)
            // A finite empty-moov file can count the whole initial movie
            // or its leading offset twice. Retry before any startup seek.
            // Some decoders expose only the intersection of picture and
            // sound. Wait briefly for a growing index, then require the
            // exact authored endpoints before trying a silent audio tail.
            const tail = movie.variant.fragments?.tailIndex(element)
            if (tail === 'short') throw new TruncatedSeekRange('Video seek range ends with the shorter soundtrack')
            if (!this.fragmentIndexReady(movie) || (tail === 'pending' && remainingIndexChecks-- > 0)) {
              // The decoder can expose only the first buffered segment.
              // Keep the presentation request armed and the original deadline.
              loaded = false
              movie.heldOpening?.reset()
              cancelIndexWait = this.timeouts.start(100, () => { void afterLoad().catch(done) })
              return
            }
            const first = movie.timeline?.times[0], start = element.currentTime
            // A delayed voice can expose a full seek range starting at
            // zero while clamping every earlier seek to its first packet.
            // Supply coded silence for that edit on the private decoder
            // only. Keep the previous decoder and the exact target.
            if (replacementSeconds === 0 && stage.previous?.status === 'pause' &&
                stage.previous.settings.enabledVideoStream === movie.settings.enabledVideoStream &&
                first !== undefined && movie.variant.fragments?.needsOpening(element, first))
              throw new DelayedAudioOpening(first)
            // During the original open the native callback can follow
            // loadeddata by one display tick. Give it one index check before
            // an irreversible seek. A replacement must keep the old clock.
            const frozen = stage.previous ? replacementSeconds : waitedForOpening ? undefined : 0
            holdingInitialClock = !presented && (!!opening.frozen || holdInitialVideoClock(element, first, frozen))
            if (holdingInitialClock) {
              waitedForOpening = true
              const previous = stage.previous
              if (!opening.frozen && !opening.discarded && previous?.status === 'pause' && movie.timeline &&
                  previous.settings.enabledVideoStream === movie.settings.enabledVideoStream &&
                  frozen !== undefined && !this.isPaused) {
                movie.heldOpening ??= watchHeldOpening(element, previous.element, movie.timeline, frozen,
                  previous.presentedTime, previous.presentedFrames)
                const stalled = movie.heldOpening?.check(performance.now())
                if (stalled) return done(new StalledOpeningClock(stalled))
              }
              // Keep the real request armed. A replacement can resume
              // startup seeking if its index grows to include the old clock,
              // except for the final attempt explicitly held at that clock.
              // The same deadline and cancellation own this wait too.
              loaded = true
              if (!opening.frozen)
                cancelIndexWait = this.timeouts.start(100, () => { void afterLoad().catch(done) })
              return
            }
            movie.heldOpening?.close()
            movie.heldOpening = undefined
            if (!presented && first !== undefined && first > start * 1000 && element.paused) {
              // An MP4 edit may start the video after its audio. At the original
              // clock there is no picture to submit. Seek the private staged
              // element to the first sample while its real callback is armed.
              // Even a visible overlay must not show an intermediate picture
              // while the paused decoder restores the audio clock.
              ensurePrivatePresentation()
              loaded = false
              restoreTime = start
              await this.seekFirstSample(movie, stage, first, opening, () => !settled && !presented && callback !== undefined)
              if (settled) return
              // A decoded-frame counter after seeked is not presentation.
              // Only this actual initial seek grants the nonzero-count path;
              // a clamped seek into a later sample does not qualify.
              if (first > 0 && Math.abs(element.currentTime * 1000 - first) < 0.001)
                initialSampleSeek = first
            }
            loaded = true
            if (!presented && movie.timeline?.times.length && movie.timeline.times[0]! >= 0) {
              const replaceable = !!stage.previous || movie.settings.mode === 1
              const allowed = () => !settled && !presented && !this.closed && !this.isPaused &&
                element.ownerDocument.visibilityState === 'visible' && !movie.disposed && movie.element === element &&
                !stage.disposed && !stage.abort.signal.aborted && this.stages.get(movie.id) === stage &&
                stage.movie === movie && !movie.seeking && !element.error &&
                (initialSampleSeek === undefined || replaceable || privateSurface())
              movie.firstFrameRecovery = recoverVideoFirstFrame(element, {
                schedule: (callback, delay) => this.timeouts.start(delay, callback),
                // A first overlay or mixer must keep its original decoder.
                // It may also exhaust every picture before its callback is
                // delivered. Only replay while that decoder is still private.
                replayOnEnded: {
                  allowed: () => replaceable || privateSurface(),
                  rearm: () => {
                    // A pending silent-progress refresh must not replace
                    // the new registration after the automatic rewind.
                    stopWatching()
                    requestPresentation()
                  },
                },
                allowed,
                initialSampleSeek: () => initialSampleSeek !== undefined && !element.seeking &&
                  Math.abs(element.currentTime * 1000 - initialSampleSeek) < 0.001,
                rearmPaused: replaceable ? undefined : () => requestPresentation(true),
                started: () => {
                  ensurePrivatePresentation()
                  restoreTime ??= element.currentTime
                  recovered = true
                  const replace = replaceable && !opening.discarded && !opening.frozen
                  stopWatching = watchSilentProgress(element, allowed, progress => {
                    if (replace) return done(new UnpresentedWarmup(progress))
                    // An overlay or mixer opening must keep its decoder.
                    // As for a replacement, give the original request one
                    // more paint before rearming while playback is private.
                    // Neither the clock nor a refresh can complete the open.
                    const attempt = registration
                    stopWatching = movie.refresh.watch(element, () => {
                      if (!allowed() || attempt !== registration || element.paused || element.ended ||
                          element.error || element.seeking || !element.muted || element.readyState < 2 ||
                          !element.isConnected || element.currentTime < progress.to) return
                      try {
                        opening.rearmed = progress
                        requestPresentation()
                      } catch (error) { done(error) }
                    })
                  }, replace ? 'replace' : 'rearm', movie.timeline)
                },
                failed: done,
              })
              element.addEventListener('canplaythrough', resumeRecovery)
              element.ownerDocument.addEventListener('visibilitychange', resumeRecovery)
            }
            complete()
          }
          void this.wait(movie, 'loadeddata', () => element.readyState >= 2, () => {
            element.src = movie.variant.url
            element.load()
          }).then(afterLoad).catch(done)
        } catch (error) {
          done(error)
        }
      })
      // A paused preload can submit the first sample without ever needing
      // muted playback. Its return seek can still replace the picture.
      const pausedAddress = !recovered && !laterTarget && initialSampleSeek !== undefined &&
        restoreTime !== undefined && movie.timeline
        ? pausedOpeningAddress(element, movie.timeline, restoreTime) : undefined
      if ((recovered || pausedAddress !== undefined) && !laterTarget) {
        // The candidate may have advanced before its first callback.
        // Restore the actual first sample while it is still private, requiring
        // a fresh real presentation when seeking back, before restoring an
        // initial empty edit's original zero clock. No warmed frame is published.
        const timeline = movie.timeline!, first = Math.max(0, timeline.times[0]!)
        // Include the wait for the native pause event. A prompt pause()
        // call alone says nothing about when the decoder really stopped.
        const playingMilliseconds = playingSince === undefined ? 0 : performance.now() - playingSince
        if (recovered) opening.warmup = { beforePause, stopped: element.currentTime * 1000,
          playingMilliseconds, playbackRate: element.playbackRate }
        // A real replay callback may precede seeked on the automatic rewind.
        // Finish that seek before deciding whether a second frame is needed.
        // Never reuse a different sample, an old registration or a moving clock.
        if (replayed && element.paused && element.seeking &&
            Math.abs(element.currentTime - first / 1000) <= 1e-8 &&
            movie.presentedTime !== undefined && videoPresentedFrameAt(timeline, movie.presentedTime) === 0) {
          opening.restoring = 'replay'
          await this.seekSeconds(movie, first / 1000)
          this.stageCurrent(stage)
        }
        // WebKit can deliver a 43 ms opening, pause at 53 ms and then
        // never resubmit 43 ms after an unnecessary detour to 83 ms. Only
        // retain the actual warmup submission if its entire image survives
        // returning to the earlier audio clock. Otherwise re-establish it.
        // The library's 12 fps movie also submitted PTS 0 before settling at
        // 26.659 ms. Preserve that proven picture on an ordinary zero-clock
        // replacement too. An exhausted decoder still needs its replay proof.
        // Plan the fallback before changing the stopped clock. Otherwise
        // even a failed comparison at zero would erase the reason to seek.
        // A paused video replacement can also need two moves within its
        // opening sample: warmup back to zero, then zero to the frozen
        // clock. Each move has to preserve this candidate's whole picture.
        const selectedOpening = stage.previous?.status === 'pause' && restoreTime === 0 &&
          target !== undefined && target > .001 && target < (timeline.times[1] ?? timeline.duration) - .001
        const retain = !stage.previous || !replayed && first === 0 && (replacementSeconds === 0 || selectedOpening)
        // A stale clock can outlive the pause event. Keep this decoder private
        // and demand a new submission even if its old PTS and clock agree.
        const refreshOpening = needsFreshOpening(element, timeline, playingMilliseconds, beforePause)
        const excursion = pausedAddress === undefined && (retain || replayed || refreshOpening)
          ? firstFrameRecoveryExcursion(element, timeline, movie.presentedTime, refreshOpening, beforePause) : undefined
        let displaced = false
        if (restoreTime !== undefined && (pausedAddress !== undefined || !refreshOpening && retain)) {
          opening.restoring = 'rewind'
          const rewind = pausedAddress !== undefined
            ? await this.returnToLeadIn(movie, stage, pausedAddress)
            : await this.restoreOpeningPicture(movie, stage, restoreTime)
          if (rewind === 'retained') return false
          // The return to audio zero may have already shown picture 1.
          // Seeking to that same picture can stall indefinitely on WebKit.
          displaced = rewind === 'displaced'
        }
        if (!excursion && movie.presentedTime === undefined && first === 0)
          throw new Error('Video lost its presented opening image at zero')
        const scheduleRetry = (retry: () => void) => this.schedulePrivateRetry(element, retry)
        const onRejected = (detail: PrivateSeekRejection) => { opening.rejectedPicture = detail }
        if (excursion !== undefined && !displaced) {
          // The first real warmup submission may still be the first sample
          // even though pause publishes a later clock. Seeking straight back
          // can reuse that buffer without another rVFC. Change the private
          // decoder to a different, really presented sample before returning;
          // neither this image nor its zero-gain audio is exposed to the game.
          opening.restoring = 'excursion'
          await this.seekClockPresented(movie, excursion.position, () => this.stageCurrent(stage), undefined,
            privateSampleTarget(element, timeline, excursion.frame, scheduleRetry, {
              history: movie.seenSamples, onRejected, schedule: (retry, delay = 100) => this.timeouts.start(delay, retry),
              warmup: !stage.previous && !replayed && refreshOpening && beforePause !== undefined
                ? { beforePause, elapsed: playingMilliseconds * element.playbackRate } : undefined,
              afterSeekActive: !stage.previous ? () => !this.isPaused && stage.movie === movie && movie.element === element &&
                !movie.seeking && !movie.disposed && privateSurface() : undefined,
              canVisit: !stage.previous ? () => !this.isPaused && stage.movie === movie && movie.seeking : undefined,
            }))
        }
        const openingPosition = firstFrameRecoveryPosition(element, timeline, restoreTime)
        const address = pausedAddress ?? (restoreTime === undefined ? undefined : videoSeekTime(element, restoreTime))
        const returnToStart = address !== undefined && address >= 0 && address * 1000 <= first
        const leadIn = returnToStart && !stage.previous && movie.settings.mode === 1
          ? startupOpeningLeadIn(element, timeline, address * 1000, openingPosition,
            displaced ? movie.presentedTime : undefined) : undefined
        const openingTarget = privateSampleTarget(element, timeline, 0, returnToStart ? scheduleRetry : undefined, {
          history: movie.seenSamples, leadIn, onRejected,
          schedule: (retry, delay = 100) => this.timeouts.start(delay, retry),
          canVisit: () => !this.isPaused && stage.movie === movie && element.paused,
        })
        // The Layer is still showing the game's own artwork. If the
        // second midpoint also lacks a callback, give this uncommitted
        // decoder a single muted pass from its actual audio lead-in.
        if (leadIn) leadIn.replay = (previous, signal) =>
          this.replayPausedSeek(movie, leadIn.middle, previous, signal, openingTarget, {
            stage, seconds: leadIn.middle / 1000, openingClock: leadIn.clock,
          })
        if (refreshOpening || displaced || pausedAddress !== undefined) {
          openingTarget.refreshPaused = true
          openingTarget.requireNewCounter = true
        }
        opening.restoring = 'first-picture'
        opening.rejectedPicture = undefined
        await this.seekClockPresented(movie, openingPosition, () => this.stageCurrent(stage), undefined, openingTarget)
        opening.rejectedPicture = undefined
        if (returnToStart && element.currentTime !== address) {
          // Once a private sample has been recovered, seeked alone cannot
          // prove it survived returning to the beginning of the audio.
          opening.restoring = 'lead-in'
          const retained = pausedAddress !== undefined || leadIn !== undefined
            ? await this.returnToLeadIn(movie, stage, address) === 'retained'
            : movie.presentedTime !== undefined && videoReportedFrameAt(timeline, movie.presentedTime) === 0 &&
              await this.returnWithOpeningPixels(movie, stage, address)
          if (!retained)
            throw new Error('Video lost its recovered opening picture while restoring the start clock')
          return false
        }
      }
      // Restoring an initial empty edit can clamp to the browser's earliest
      // seekable position. The real first frame is already proven above; keep
      // the browser's actual clock rather than waiting forever for zero.
      if (restoreTime !== undefined && !laterTarget) {
        opening.restoring = 'clock'
        await this.seekSeconds(movie, restoreTime)
      }
      // The replacement still needs its target's real presentation and, for
      // a paused audio switch, the complete old image. A real warmup frame is
      // not permission to commit this private decoder at an arbitrary clock.
      return laterTarget && (recovered || restoreTime !== undefined)
    } catch (error) { primary = error; throw error }
    finally {
      const surface = presentation.element
      if (surface) {
        try {
          try {
            if (movie.disposed) movie.element.remove()
            else movie.container.insertBefore(movie.element, movie.container.firstChild)
          } finally { surface.remove() }
        } catch (error) {
          if (primary !== undefined) throw new AggregateError([primary, error],
            'Video first frame or presentation cleanup failed', { cause: primary })
          throw error
        }
      }
    }
  }
  private applyAudio(movie: Movie): void {
    const s = movie.settings
    movie.audio.set(s.enabledAudioStream === -1 ? 0 : s.audioVolume, s.audioBalance)
  }
  private applySettings(movie: Movie, settings: VideoSettings, parked = false): void {
    if (settings.periodEventFrame >= 0 && !movie.timeline?.times.length)
      throw new Error('This video container has no supported frame index')
    if (!Number.isInteger(settings.enabledAudioStream) || settings.enabledAudioStream < -1 ||
        (settings.enabledAudioStream > 0 && (!movie.timeline || settings.enabledAudioStream >= movie.timeline.audioStreams)))
      throw new Error('Invalid video audio stream')
    if (!Number.isSafeInteger(settings.enabledVideoStream) || settings.enabledVideoStream < 0 ||
        settings.enabledVideoStream >= (movie.timeline?.videoStreams ?? 1))
      throw new Error('Invalid video stream')
    let color
    if (settings.mode === 2) {
      color = { ...defaultVideoColors }
      if (settings.color) for (const control of Object.keys(videoColorRanges) as VideoColorControl[])
        color[control] = videoColorSetting(control, settings.color[control])
    }
    if (settings.periodEventFrame !== movie.settings.periodEventFrame)
      movie.period.set(settings.periodEventFrame, this.snapshot(movie).frame)
    movie.colorFilter = setMovieColorFilter(movie.element, movie.container, color ?? defaultVideoColors, movie.colorFilter)
    if (settings.mode !== movie.settings.mode) {
      movie.preparingLayer = undefined
      movie.preparedAudioRestart = false
      movie.readback.cancel()
      this.cancelTail(movie)
      movie.hasPlaybackFrame = false
      movie.inFlightMode = undefined
    }
    movie.settings = { ...settings, color,
      ...(movie.timeline?.audioStreams === 0 ? { enabledAudioStream: -1 } : {}) }
    movie.element.playbackRate = settings.playRate
    movie.element.preservesPitch = false
    if (!parked) this.applyAudio(movie)
    this.layout()
  }
  private mixing(movie: Movie, bitmap: VideoMixingBitmap | null): void {
    if (movie.settings.mode !== 2) return
    const previous = movie.mixing
    if (!bitmap) {
      this.releaseMixing(movie)
      return
    }
    const next = createVideoMixingSurface(
      bitmap,
      videoMixingBudget - this.mixingBytes + (previous?.bytes ?? 0),
    )
    try {
      next.canvas.dataset.videoId = String(movie.id)
      next.canvas.dataset.mixingWindowId = String(movie.windowId)
      movie.container.append(next.canvas)
    } catch (error) {
      try {
        releaseVideoMixingSurface(next)
      } catch {}
      throw error
    }
    movie.mixing = next
    this.mixingBytes += next.bytes - (previous?.bytes ?? 0)
    if (previous) releaseVideoMixingSurface(previous)
  }
  private releaseMixing(movie: Movie): void {
    const surface = movie.mixing
    if (!surface) return
    movie.mixing = undefined
    this.mixingBytes -= surface.bytes
    releaseVideoMixingSurface(surface)
  }
  /** A set request has a single 20s port timeout. All private work must
   * fit inside the host's shorter deadline, including old-clock settlement,
   * an encoded Blob read and a last compositor turn after the seek. */
  private preparation(change: boolean): VideoPreparation {
    const work: VideoPreparation = {
      abort: new AbortController(),
      phase: change ? 'pending' : 'selection',
      deadline: this.timeouts.deadline(15000, () => {
        if (work.abort.signal.aborted) return
        // Preserve the first-frame diagnostics and opening-clock error.
        if (work.expireOpening) return work.expireOpening()
        const message = !change ? 'Video open timed out' : work.phase === 'pending'
          ? 'Video settings timed out waiting for the previous operation'
          : 'Selected track could not present the current video position in time'
        work.timedOut = new Error(message + ' (' + work.phase + ')')
        work.abort.abort(work.timedOut)
      }),
    }
    return work
  }
  private async selectVariant(stage: VideoStage, index: number, timeline: VideoTimeline, mime: string): Promise<void> {
    stage.phase = 'selection'
    const signal = stage.abort.signal
    // The selector retains its source until the last underlying read settles.
    // Attach the release path before racing cancellation, including the gap
    // between URL creation and this promise's continuation.
    const selection = this.encoded.select(stage.source, index, timeline, mime, () => this.stageCurrent(stage),
      stage.previous?.variant.fragments?.original).then(variant => {
        if (stage.disposed || signal.aborted) variant.release()
        else stage.variant = variant
      })
    await waitForVideo(selection, signal)
    this.stageCurrent(stage)
  }
  private stageCurrent(stage: VideoStage): void {
    stage.deadline.check()
    if (stage.timedOut) throw stage.timedOut
    if (this.closed || stage.disposed || stage.abort.signal.aborted || this.stages.get(stage.id) !== stage ||
        this.retiredWindows.has(stage.windowId) || (stage.previous &&
          (this.movies.get(stage.id) !== stage.previous || stage.previous.epoch !== stage.epoch)))
      throw new Error('Video operation was closed or superseded')
  }
  private retireStage(stage: VideoStage): void {
    if (stage.disposed) return
    stage.disposed = true
    stage.deadline.cancel()
    if (this.stages.get(stage.id) === stage) this.stages.delete(stage.id)
    if (stage.previous?.switching === stage) stage.previous.switching = undefined
    const errors: unknown[] = []
    for (const release of [() => stage.abort.abort(new Error('Video operation cancelled')), () => {
      if (stage.movie) this.disposeMovie(stage.movie)
      else {
        try { stage.variant?.release() } finally { stage.source.release() }
      }
    }]) {
      try { release() } catch (error) { errors.push(error) }
    }
    if (errors.length) throw errors.length === 1 ? errors[0] : new AggregateError(errors, 'Video candidate cleanup failed')
  }
  private createElement(stage: VideoStage): HTMLVideoElement {
    const element = document.createElement('video')
    element.playsInline = true
    element.preload = 'auto'
    element.controls = false
    if (!stage.previous) {
      element.dataset.videoId = String(stage.id)
      element.dataset.windowId = String(stage.windowId)
    }
    return element
  }
  private disconnectDecoder(element: HTMLVideoElement, audio?: Movie['audio']): void {
    const failures: unknown[] = []
    for (const release of [() => audio?.close(), () => element.pause(),
      () => element.removeAttribute('src'), () => element.load()]) {
      try { release() } catch (error) { failures.push(error) }
    }
    if (failures.length) throw failures[0]
  }
  private connectMedia(element: HTMLVideoElement, settings: VideoSettings, timeline?: VideoTimeline) {
    if (settings.mode !== 3) return this.audio.connectMedia(element)
    const channels = timeline?.firstAudioChannels
    return this.audio.connectMedia(element, (volume, balance) => mfAudioGains(volume, balance, channels))
  }
  private createMovie(stage: VideoStage, epoch: number, settings: VideoSettings,
    timeline: VideoTimeline | undefined, mime: string, selected: number): Movie {
    const element = this.createElement(stage)
    let audio: Movie['audio'] | undefined, container: HTMLDivElement | undefined
    try {
      audio = this.connectMedia(element, settings, timeline)
      audio.set(0, 0)
      container = document.createElement('div')
      container.append(element)
      const movie: Movie = { id: stage.id, epoch, windowId: stage.windowId, element, container,
        source: stage.source, variant: stage.variant!, mime,
        converted: stage.previous?.converted ?? false,
        mfStatus: settings.mode === 3 ? 'stop' : undefined,
        bytes: stage.source.size, lastSelectedIndex: selected, settings: { ...settings }, status: 'stop',
        timeline, mixerMetadata: stage.previous?.mixerMetadata,
        blocked: false, disposed: false, period: new VideoPeriod(settings.periodEventFrame, stage.previous?.period.past), seeking: false,
        prepareToken: stage.previous?.prepareToken ?? 0,
        hasPlaybackFrame: false, readback: new LayerReadback(window), playbackPause: new VideoPlaybackPause(),
        refresh: new PresentationRefresh(this.isPaused),
        seenSamples: new VideoSampleHistory(timeline?.times.length ?? 0),
        abort: stage.abort, audio }
      stage.movie = movie
      return movie
    } catch (error) {
      // The stage still owns the source and URL when DOM/audio acquisition has
      // not reached a Movie. Preserve the original construction failure.
      for (const release of [() => this.disconnectDecoder(element, audio), () => container?.remove()]) {
        try { release() } catch {}
      }
      throw error
    }
  }
  private replaceOpeningDecoder(movie: Movie, stage: VideoStage,
    correction?: OverstatedFragmentDuration | RelativeFragmentDuration | TruncatedSeekRange | DelayedAudioOpening): void {
    this.stageCurrent(stage)
    if (stage.movie !== movie || movie.disposed || (!correction && movie.presentedTime !== undefined) || movie.firstFrameRecovery ||
        movie.element.parentElement !== movie.container || movie.status !== 'stop')
      throw new Error('Video decoder is no longer awaiting its first presentation')
    // The failed wait has already retired its callbacks and returned the
    // element from any private surface. Keep the source, selected tracks and
    // parked owner. Never disturb the committed movie.
    if (correction) {
      const fragments = movie.variant.fragments
      if (!fragments) throw new Error('Missing MP4 fragment clock')
      if (correction instanceof TruncatedSeekRange)
        fragments.extendTail(movie.element)
      else if (correction instanceof DelayedAudioOpening)
        fragments.includeOpening(movie.element, correction.firstPictureMs)
      else if (correction instanceof RelativeFragmentDuration)
        fragments.includeDelay(correction.duration, correction.start)
      else fragments.restore()
      // The callback may have arrived before loadeddata. No such submission
      // or count is evidence of an image on the new decoder.
      movie.presentedTime = movie.presentedFrames = undefined
      movie.seenSamples.dispose()
      movie.seenSamples = new VideoSampleHistory(movie.timeline?.times.length ?? 0)
    }
    const previous = movie.element, previousAudio = movie.audio, element = this.createElement(stage)
    element.style.cssText = previous.style.cssText
    const audio = this.connectMedia(element, movie.settings, movie.timeline)
    try {
      audio.set(0, 0)
      this.stageCurrent(stage)
      movie.container.replaceChild(element, previous)
    } catch (error) {
      try { this.disconnectDecoder(element, audio) } catch (cleanup) {
        throw new AggregateError([error, cleanup], 'Video decoder replacement failed', { cause: error })
      }
      throw error
    }
    movie.element = element
    movie.audio = audio
    this.disconnectDecoder(previous, previousAudio)
  }
  private bindMovie(movie: Movie): void {
    const element = movie.element
    element.ontimeupdate = () => {
      try {
        if (this.restoreSuspendedClock(movie) || this.advanceClock(movie)) return
        // A longer audio track has no picture callback at its endpoint.
        // For a confirmed doubled clock wait for actual playback through
        // that sample, then use the normal frame/period and loop barriers.
        if (element === movie.element && !element.ended && !element.paused && !element.seeking &&
            this.atPlaybackEnd(movie)) {
          element.pause()
          this.finishPlayback(movie)
        }
      } catch (error) { this.fail(error) }
    }
    element.onended = () => {
      if (element.ended && !this.advanceClock(movie)) this.finishPlayback(movie)
    }
    element.addEventListener('error', () => {
      if (!movie.disposed)
        this.fail(new Error(`Video playback failed: ${element.error?.message ?? element.error?.code}`))
    }, { signal: movie.abort.signal })
  }
  private restartLoop(movie: Movie): Promise<void> {
    const { element, timeline } = movie
    if (!element.ended || movie.settings.mode !== 1 || !movie.converted || !timeline?.audioStreams) {
      // At natural EOF the decoder is already paused. A public seek or a
      // track change must not supersede the zero seek and strand a 'play'
      // graph at a paused clock. Join it just like a converted AAC reload.
      movie.decoderRestart = this.seekSeconds(movie, 0, { loop: true })
        .finally(() => { movie.decoderRestart = undefined })
      return movie.decoderRestart
    }
    // A zero seek after natural EOF can feed the *previous* AAC tail to
    // Web Audio on the next pass. Restart the decoder from the same verified
    // Blob. The two game Layers retain their last pixels and there is still
    // just one element, one audio graph and one encoded-source lease.
    return this.reloadConvertedLayer(movie, timeline, 'Looping')
  }
  private reloadConvertedLayer(movie: Movie, timeline: VideoTimeline, operation: 'Looping' | 'Prepared'): Promise<void> {
    const element = movie.element
    this.cancelFrame(movie)
    movie.inspectedPlayingTime = undefined
    movie.seeking = true
    const width = element.videoWidth, height = element.videoHeight
    movie.decoderRestart = this.wait(movie, 'loadeddata', () => element.readyState >= 2 && !element.seeking,
      () => element.load(), 100, operation + ' video did not reload its first sample').then(() => {
      if (movie.disposed) throw new Error('Video operation cancelled')
      if (element.videoWidth !== width || element.videoHeight !== height || !Number.isFinite(element.duration) ||
          !Number.isFinite(element.currentTime) || (element.currentTime !== 0 && Math.abs(element.currentTime - videoSeekTime(element, 0)) > 1e-6))
        throw new Error(operation + ' video did not return to the opening clock and dimensions')
      element.playbackRate = movie.settings.playRate
      element.preservesPitch = false
      movie.seenSamples.dispose()
      movie.seenSamples = new VideoSampleHistory(timeline.times.length)
      movie.presentedFrames = movie.presentedTime = undefined
    }).finally(() => {
      movie.seeking = false
      movie.decoderRestart = undefined
    })
    return movie.decoderRestart
  }
  private finishPlayback(movie: Movie, expired = false): void {
    if (movie.disposed || movie.decoderRestart || movie.seeking || movie.status !== 'play') return
    // A real final submission may still be waiting for its compositor
    // refresh. Deliver that picture before checking the callback barrier.
    movie.readback.finish()
    // Wait for the game callback/cue, not its separate screen receipt: disabled
    // user events still finish this internal continuation and allow natural EOF.
    if (movie.inFlight !== undefined && !movie.frameCallbackDone) { movie.endedPending = true; return }
    const tail = this.tailSample(movie)
    if (!expired && tail !== undefined && movie.hasPlaybackFrame && movie.element.ended &&
        (movie.queuedTail !== undefined || movie.callback !== undefined &&
          (movie.presentedTime === undefined || videoPresentedFrameAt(movie.timeline!, movie.presentedTime) !== tail))) {
      // Give a queued compositor submission or screen receipt one bounded
      // opportunity. Expiry only permits natural EOF, never an invented cue.
      movie.endedPending = true
      movie.cancelTailWait ??= this.timeouts.start(350, () => {
        movie.cancelTailWait = undefined
        movie.endedPending = false
        if (movie.element.ended) this.finishPlayback(movie, true)
      })
      return
    }
    this.cancelTail(movie)
    movie.endedPending = false
    if (movie.settings.loop) {
      const epoch = movie.epoch,
        active = () => !movie.disposed && this.movies.get(movie.id) === movie &&
          movie.epoch === epoch && movie.status === 'play'
      void this.restartLoop(movie).then(() => {
        if (!active()) return
        movie.period.rewind()
        this.emit({ type: 'period', id: movie.id, epoch: movie.epoch, snapshot: this.snapshot(movie), reason: 0 })
        this.play(movie)
      }, (error) => { if (active()) this.fail(error) })
    } else {
      movie.status = 'stop'
      if (movie.settings.mode === 3) movie.mfStatus = 'stop'
      this.cancelFrame(movie)
      this.emit({ type: 'ended', id: movie.id, epoch: movie.epoch, snapshot: this.snapshot(movie) })
    }
  }
  private async loadMovie(movie: Movie, replacementSeconds?: number): Promise<boolean> {
    const stage = this.stages.get(movie.id)!, opening: FirstFrameWait = {}
    // A replacement shares the first decoder's deadline. A timeout, decode
    // failure or denied autoplay never gives it another 15 seconds.
    let skippedRestore: boolean, expired = false, restoreTimeout: string | undefined
    stage.phase = 'load'
    stage.expireOpening = () => {
      expired = true
      if (opening.expire) opening.expire()
      else {
        // The initial callback already arrived. A pause or private seek
        // still belongs to this same opening, including any decoder retry.
        // Snapshot the live decoder. Aborting can release the media and
        // reset both its clock and its pending seek synchronously.
        restoreTimeout = 'Video first frame timed out restoring its opening clock'
        const video = movie.element
        try {
          restoreTimeout += ' ' + JSON.stringify({ phase: opening.restoring, currentTime: video.currentTime,
            warmup: opening.warmup, retriedFirstSample: opening.retriedFirstSample,
            rejectedPicture: opening.rejectedPicture,
            paused: video.paused, seeking: video.seeking, readyState: video.readyState,
            presentedTime: movie.presentedTime, presentedFrames: movie.presentedFrames })
        } catch { /* Unavailable media properties must not prevent cancellation. */ }
        stage.abort.abort()
      }
    }
    try {
      for (;;) {
        try {
          skippedRestore = await this.loadFirstFrame(movie, opening, replacementSeconds)
          this.stageCurrent(stage)
          if (movie.variant.fragments?.tailIndex(movie.element) === 'short')
            throw new TruncatedSeekRange('Video seek range ends with the shorter soundtrack')
          if (!this.fragmentIndexReady(movie)) throw new Error('Video lost its complete fragment index')
          if (opening.frozen && (!movie.timeline || !confirmedHeldOpening(movie.element, movie.timeline,
              opening.frozen, movie.presentedTime, movie.presentedFrames)))
            throw new Error('Selected audio track lost its frozen opening picture')
          break
        } catch (error) {
          // A late durationchange during a private clock restoration can
          // outlive the first-frame wait. Do not start an unbounded new wait.
          if (restoreTimeout) throw new Error(restoreTimeout, { cause: error })
          if (expired) throw error
          // Corrections are single-use for each selection. Replacing the
          // decoder never renews its opening deadline.
          if (error instanceof TruncatedSeekRange || error instanceof RelativeFragmentDuration || error instanceof DelayedAudioOpening ||
              (error instanceof OverstatedFragmentDuration && movie.variant.fragments && !movie.variant.fragments.original))
            this.replaceOpeningDecoder(movie, stage, error)
          else if (error instanceof StalledOpeningClock && !opening.frozen && !opening.discarded) {
            opening.frozen = error.frozen
            this.replaceOpeningDecoder(movie, stage)
          } else if (error instanceof UnpresentedWarmup && !opening.discarded && !opening.frozen) {
            opening.discarded = error.progress
            this.replaceOpeningDecoder(movie, stage)
          } else throw error
          this.stageCurrent(stage)
        }
      }
    } finally { stage.expireOpening = undefined }
    if (!movie.element.videoWidth || movie.element.videoWidth > 4096 || movie.element.videoHeight > 4096 ||
        !Number.isFinite(movie.element.duration)) throw new Error('Invalid video dimensions or duration')
    if (movie.settings.mode === 2 && !movie.mixerMetadata)
      movie.mixerMetadata = { width: movie.element.videoWidth, height: movie.element.videoHeight, timeline: movie.timeline }
    return skippedRestore
  }
  private async open(command: Extract<VideoCommand, { op: 'open' }>, takeRelease?: () => (() => void) | undefined,
    selectionMetadata?: VideoRequest['selectionMetadata']): Promise<VideoResult> {
    const windowId = command.windowId ?? 0
    if (this.retiredWindows.has(windowId)) throw new Error('Video Window is closed')
    if (!Number.isSafeInteger(windowId) || windowId < 0)
      throw new Error('Invalid video Window identity')
    this.window(windowId)
    const previous = this.movies.get(command.id)
    const pending = this.stages.get(command.id)
    if ((previous && command.epoch < previous.epoch) || (pending && command.epoch < pending.epoch))
      throw new Error('Video open was superseded')
    this.remove(command.id)
    if (new Set([...this.movies.keys(), ...this.stages.keys()]).size >= 16)
      throw new Error('Video resource budget exceeded')
    const extension = movieStorageExtension(command.name),
      blob = command.bytes instanceof Uint8Array ? undefined : command.bytes.blob,
      mime = legacyVideoFormat(command.name) && blob instanceof Blob && (blob.type === 'video/mp4' || blob.type === 'video/webm')
        ? blob.type : extension === '.webm'
          ? 'video/webm'
          : extension === '.mp4' || extension === '.m4v' || extension === '.mov'
            ? 'video/mp4'
            : ''
    const timeline = command.timeline && selectVideoTimeline(command.timeline, command.settings.enabledVideoStream),
      source = this.encoded.source(command.bytes, takeRelease, selectionMetadata),
      stage: VideoStage = Object.assign(this.preparation(false),
        { id: command.id, epoch: command.epoch, windowId, source, disposed: false }),
      selected = Math.max(0, command.settings.enabledAudioStream)
    try {
      this.stages.set(stage.id, stage)
      if (timeline && needsMp4Preparation(timeline)) await this.selectVariant(stage, selected, timeline, mime)
      else stage.variant = this.encoded.original(source, mime)
      this.stageCurrent(stage)
      const movie = this.createMovie(stage, command.epoch, command.settings, timeline, mime, selected)
      movie.converted = command.converted === true
      // Legacy direct hosts do not supply the object latch. Their initial
      // setting is equivalent to setting a cue on an unopened frame-zero graph.
      movie.period.past = command.periodEventPast ?? (command.settings.periodEventFrame <= 0)
      movie.prepareToken = command.prepareToken ?? 0
      this.movies.set(movie.id, movie)
      const surface = this.windows.get(windowId)?.surface
      if (surface) surface.plane.insertBefore(movie.container, surface.activation)
      else this.park(movie)
      this.layout(windowId)
      await this.loadMovie(movie)
      this.stageCurrent(stage)
      this.current(movie)
      this.applySettings(movie, command.settings)
      this.bindMovie(movie)
      this.stageCurrent(stage)
      this.stages.delete(stage.id)
      return { snapshot: this.snapshot(movie), events: [] }
    } catch (error) {
      if (this.movies.get(stage.id) === stage.movie) this.movies.delete(stage.id)
      try { this.retireStage(stage) } catch {}
      try { this.layout() } catch {}
      throw stage.timedOut ?? error
    } finally { stage.deadline.cancel() }
  }
  private finishPresentationBatch(stage: VideoStage): Promise<void> {
    // A video callback can resume the entire promise chain between two
    // callbacks for the same frame. Leave both decoders connected and
    // paused until the browser has finished delivering that batch. Waiting
    // for another video frame would deadlock a stopped or paused movie.
    const signal = stage.abort.signal
    return new Promise<void>((resolve, reject) => {
      const stop = this.timeouts.start(0, () => {
        signal.removeEventListener('abort', cancel)
        resolve()
      })
      const cancel = () => {
        stop()
        reject(new Error('Video operation cancelled'))
      }
      if (signal.aborted) cancel()
      else signal.addEventListener('abort', cancel, { once: true })
    })
  }
  private async settings(movie: Movie, settings: VideoSettings, pending?: VideoPreparation): Promise<Movie> {
    const index = settings.enabledAudioStream < 0 ? movie.lastSelectedIndex : settings.enabledAudioStream,
      videoChanged = settings.enabledVideoStream !== movie.settings.enabledVideoStream
    if (!videoChanged && index === movie.lastSelectedIndex) {
      this.applySettings(movie, settings)
      return movie
    }
    if (!Number.isSafeInteger(index) || !movie.timeline ||
        (movie.timeline.audioStreams > 0 && index >= movie.timeline.audioStreams))
      throw new Error('Invalid video audio stream')
    const timeline = selectVideoTimeline(movie.timeline, settings.enabledVideoStream)
    // The timer closes over this same object, including time already spent
    // waiting for a previous pause, rewind or private decoder to settle.
    const stage: VideoStage = Object.assign(pending ?? this.preparation(true), {
      id: movie.id, epoch: movie.epoch, windowId: movie.windowId, previous: movie,
      source: movie.source.retain(), disposed: false,
    })
    stage.phase = 'pause'
    movie.playbackPause.suspendedClock = undefined
    movie.switching = stage
    let committed = false, candidate: Movie | undefined, retained: Pixels | undefined, reserved = 0
    try {
      this.stages.set(stage.id, stage)
      // Switching is deliberately not gapless. Freeze the authoritative media
      // clock before preparing the candidate, so no period/loop/ended boundary
      // or old-epoch layer frame is consumed during the asynchronous handoff.
      const progressing = movie.status === 'play' && !movie.element.paused
      this.cancelFrame(movie)
      // A synchronous paused flag need not contain the final media clock yet.
      // The archived WebKit warmup publishes its stopped position at the real
      // pause event. Track replacement must freeze that same settled clock;
      // it cannot seek the new language to an earlier cached getter value.
      await this.pausePlayback(movie, stage)
      this.stageCurrent(stage)
      // Keep the original DOM seconds as the new element's target. A
      // seconds -> milliseconds -> seconds roundtrip can lose one ULP and
      // move a quantized paused clock to the preceding microsecond.
      const stopped = stage.pauseSeconds ?? movie.element.currentTime, end = this.clockSeconds(movie),
        clockSeconds = end < movie.element.duration ? Math.min(stopped, end) : stopped,
        position = clockSeconds * 1000,
        bytes = movie.element.videoWidth * movie.element.videoHeight * 4
      // Paused playback reserves both complete readbacks before allocation.
      // Decoder/GPU memory and delayed GC are separate from these buffers.
      if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > 64 * 1024 * 1024 ||
          (!progressing && !videoChanged && bytes * 2 > 128 * 1024 * 1024 - this.retainedFrameBytes))
        throw new Error('Video retained frame resource budget exceeded')
      if (movie.presentedTime === undefined) throw new Error('Video has no observed presentation')
      if (!progressing && !videoChanged) {
        this.retainedFrameBytes += reserved = bytes * 2
        retained = this.decodedPixels(movie, true)
        if (!retained.data.some(value => value !== 0)) throw new Error('No readable paused picture for language change')
      }
      await this.selectVariant(stage, index, timeline, movie.mime)
      candidate = this.createMovie(stage, stage.epoch, settings, timeline, movie.mime, index)
      this.park(candidate, true)
      const skippedRestore = await this.loadMovie(candidate, clockSeconds)
      this.stageCurrent(stage)
      // encoded.select keeps this same video track, sample times and payloads.
      // HTML duration describes the selected media graph, including its audio
      // tail: the bilingual MPEG's two tracks report 4 and 4.005333 s in Firefox.
      // That difference is not a video-timeline change. Still require matching
      // dimensions and the exact stopped clock/real presentation below.
      if (!videoChanged && (candidate.element.videoWidth !== movie.element.videoWidth || candidate.element.videoHeight !== movie.element.videoHeight))
        throw new Error('Selected audio track changed the video presentation timeline')
      const element = candidate.element
      const canSeek = () => {
        if (!element.seeking && element.currentTime === clockSeconds) return true
        const ranges = element.seekable
        for (let index = 0; index < ranges.length; index++)
          if (ranges.start(index) <= clockSeconds && clockSeconds <= ranges.end(index)) return true
        return false
      }
      if (clockSeconds <= element.duration && !canSeek()) {
        // Firefox can expose only the first fragment at loadeddata. Wait for
        // the candidate's index before arming the frame callback for the seek.
        // Index updates may also occur after the last network progress event.
        stage.phase = 'range'
        await this.wait(candidate, 'progress', canSeek, undefined, 100)
        this.stageCurrent(stage)
      }
      // The new language keeps zero gain until its clock and image have
      // survived the entire handoff, including any private playback.
      stage.phase = 'seek'
      this.applySettings(candidate, settings, true)
      const targetFrame = videoFrameAt(timeline, position),
        presentedFrame = candidate.presentedTime === undefined ? undefined : videoReportedFrameAt(timeline, candidate.presentedTime)
      if (skippedRestore && Math.abs(element.currentTime - clockSeconds) <= 1e-8 &&
          (presentedFrame === undefined || (presentedFrame !== targetFrame &&
            presentedFrame !== videoReportedFrameAt(timeline, position)))) {
        // A delayed warmup callback can describe an earlier sample even when
        // its stopped clock happens to equal the target. A same-time setter
        // cannot promise a new frame. Move to the preceding sample privately,
        // without waiting for its presentation, then perform the real target
        // seek below. Never use the stale warmup to satisfy a no-op handoff.
        // The first sample can follow an empty edit and its mathematical PTS
        // can precede the browser's first seekable clock by a rounded fraction.
        // This private intermediate position may clamp; the player's final
        // clock below must still remain exact.
        const beforeTarget = videoSeekTime(element, timeline.times[targetFrame - 1]! / 1000)
        if (Math.abs(beforeTarget - clockSeconds) <= 1e-8)
          throw new Error('Selected track has no earlier addressable sample for a fresh target presentation')
        await this.seekSeconds(candidate, beforeTarget)
        this.stageCurrent(stage)
      }
      if (retained) {
        if (!skippedRestore && movie.status === 'pause' && Number.isSafeInteger(candidate.presentedFrames) &&
            (candidate.presentedFrames ?? 0) > 0 &&
            canRetainSelectedOpening(element, timeline, candidate.presentedTime, clockSeconds)) {
          // An audio-only switch at e.g. 25.614 ms may already have the
          // only real submission for the first 83.333 ms. Match the new
          // graph against the old one here and again after the final seek.
          this.verifyRetainedFrame(candidate, retained)
          await this.seekSeconds(candidate, clockSeconds, { exact: true })
        } else await this.seekSelectedFrame(candidate, stage, clockSeconds, true)
      } else {
        // During playback the latest displayed frame can precede the media
        // clock. A new decoder seeking that clock may present its next frame;
        // comparing it to the old displayed bytes wrongly rejects the switch.
        // Require the frozen clock and this candidate's fresh presentation.
        // Audio-only switches paused at transaction start still compare every
        // pixel. A video switch intentionally changes the image and may change
        // its dimensions/cadence. Never clamp its clock or claim the old image
        // as a fresh selected-track presentation; an unsupported seek rolls back.
        // The new track can be a different size and frame rate. In a
        // paused switch, preserve its own confirmed first picture when
        // the frozen clock is strictly inside that same sample.
        const opening = videoChanged && movie.status === 'pause' && !skippedRestore &&
          await this.restoreOpeningPicture(candidate, stage, clockSeconds, 'selection')
        if (opening !== 'retained') await this.seekSelectedFrame(candidate, stage, clockSeconds, false)
      }
      this.stageCurrent(stage)
      stage.phase = 'presentation'
      await this.finishPresentationBatch(stage)
      this.stageCurrent(stage)
      // Neither callback delivery nor an old seek completion authorizes a
      // different picture or an advancing clock after yielding to the page.
      if (element.error || !element.paused || element.seeking || element.readyState < 2 ||
          !matchesVideoClock(element.currentTime, position))
        throw new Error('Selected track lost the frozen video clock before commit')
      if (!this.fragmentIndexReady(candidate)) throw new Error('Selected track lost its complete fragment index')
      if (retained) this.verifyRetainedFrame(candidate, retained)
      this.stageCurrent(stage)
      this.applyAudio(candidate)
      candidate.period = new VideoPeriod(movie.period.frame, movie.period.past)
      candidate.blocked = movie.blocked
      this.bindMovie(candidate)
      const surface = this.windows.get(movie.windowId)?.surface
      if (surface) surface.plane.insertBefore(candidate.container,
        movie.container.parentElement === surface.plane ? movie.container : surface.activation)
      else this.park(candidate)
      if (movie.mixing) candidate.container.append(movie.mixing.canvas)
      candidate.element.dataset.videoId = String(movie.id)
      candidate.element.dataset.windowId = String(movie.windowId)
      candidate.status = movie.status
      this.movies.set(movie.id, candidate)
      this.layout(movie.windowId)
      candidate.mixing = movie.mixing
      movie.mixing = undefined
      movie.switching = undefined
      this.stages.delete(stage.id)
      committed = true
      // The new graph is still paused. Retire the old graph before allowing
      // playback, so two selected tracks can never be audible together.
      const cleanupErrors: unknown[] = []
      for (const complete of [() => this.disposeMovie(movie), () => this.trimParking(),
        () => { if (candidate!.status === 'play') this.play(candidate!) }]) {
        try { complete() } catch (error) { cleanupErrors.push(error) }
      }
      if (cleanupErrors.length) throw cleanupErrors.length === 1 ? cleanupErrors[0]
        : new AggregateError(cleanupErrors, 'Video selected track was installed but old resource cleanup failed')
      return candidate
    } catch (error) {
      if (!committed) {
        if (candidate && this.movies.get(movie.id) === candidate) this.movies.set(movie.id, movie)
        if (movie.mixing && movie.mixing.canvas.parentElement !== movie.container) {
          try { movie.container.append(movie.mixing.canvas) } catch {}
        }
        const withdrawn = stage.disposed
        try { this.retireStage(stage) } catch {}
        if (!withdrawn && !this.closed && !movie.disposed && this.movies.get(movie.id) === movie &&
            movie.epoch === stage.epoch && !movie.switching) {
          try { this.layout(movie.windowId) } catch {}
          if (movie.status === 'play') this.play(movie)
        }
      }
      throw stage.timedOut ?? error
    } finally {
      stage.deadline.cancel()
      retained = undefined
      this.retainedFrameBytes -= reserved
    }
  }
  private async command(command: VideoCommand, takeRelease?: () => (() => void) | undefined,
    selectionMetadata?: VideoRequest['selectionMetadata']): Promise<VideoResult> {
    if (command.op === 'shutdown') {
      await this.close()
      return { events: [] }
    }
    if (command.op === 'cancel') {
      this.paused = true
      let primary: unknown,
        failed = false
      for (const id of new Set([...this.movies.keys(), ...this.stages.keys()])) {
        try {
          this.remove(id)
        } catch (error) {
          if (!failed) primary = error
          failed = true
        }
      }
      if (failed) throw primary
      return { events: [] }
    }
    if (this.closed) throw new Error('Video host is closed')
    if (command.op === 'pauseAll') {
      this.paused = command.paused
      this.applyPause()
      return { events: [] }
    }
    if (command.op === 'open') return this.open(command, takeRelease, selectionMetadata)
    if (command.op === 'close') {
      const movie = this.movies.get(command.id), stage = this.stages.get(command.id)
      if ((movie && command.epoch < movie.epoch) || (stage && command.epoch < stage.epoch)) return { events: [] }
      this.remove(command.id)
      return { events: [] }
    }
    if (command.op === 'frameDone') {
      const movie = this.movies.get(command.id)
      // A seek/pause may change epoch on this same decoder. The unique frame
      // token still owns its callback; a replaced decoder cannot match it.
      if (movie && movie.inFlight === command.token) {
        // An unbound Layer drops the frame with only a screen ack, retaining
        // its clock fallback. This completion proves that the frame consumer
        // actually ran. A mode change invalidates only this cue ownership,
        // not the original callback token's EOF cleanup responsibility.
        if (movie.inFlightMode === movie.settings.mode && (movie.settings.mode === 1 || movie.settings.mode === 2))
          movie.hasPlaybackFrame = true
        movie.frameCallbackDone = true
        if (movie.endedPending) {
          movie.endedPending = false
          if (this.atPlaybackEnd(movie)) this.finishPlayback(movie)
        }
      }
      return { events: [] }
    }
    const movie = this.get(command.id)
    if (command.op !== 'set' || !(movie.decoderRestart || movie.privateDecoder || movie.playbackPause.pending))
      return this.movieCommand(movie, command)
    const work = this.preparation(true)
    try { return await this.movieCommand(movie, command, work) }
    finally { work.deadline.cancel() }
  }
  private async movieCommand(movie: Movie, command: Exclude<Extract<VideoCommand, { id: number }>,
    { op: 'open' | 'frameDone' }>, work?: VideoPreparation): Promise<VideoResult> {
    // Only the waiter is withdrawn. The committed decoder still owns its
    // pending pause event, including any correction of its reported clock.
    const join = (pending: Promise<unknown>) => work ? waitForVideo(pending, work.abort.signal) : pending
    const events: VideoEvent[] = []
    if (command.epoch < movie.epoch) throw new Error('Video operation was superseded')
    if (movie.decoderRestart) {
      // Stop and Pause revoke the old playback epoch before the pending
      // rewind can restart sound. Close, cancellation and replacement Open
      // already bypass this wait and abort it through disposeMovie.
      if (command.op === 'stop' || command.op === 'pause') {
        movie.epoch = command.epoch
        movie.status = command.op
      }
      await join(movie.decoderRestart)
      this.current(movie)
      if (command.epoch < movie.epoch) throw new Error('Video operation was superseded')
    }
    const opening = this.stages.get(movie.id)
    if (opening && !opening.previous)
      throw new Error('Video is still opening; only close or replacement open is available')
    if (movie.privateDecoder && command.op !== 'inspect' && command.op !== 'mixing') {
      const replay = movie.privateDecoder
      replay.cancel()
      await join(replay.result.catch(() => {}))
      this.current(movie)
      if (command.epoch < movie.epoch) throw new Error('Video operation was superseded')
    }
    let interrupted: Movie | undefined
    // Retire a superseded handoff before waiting. Its pause may have
    // stopped this very decoder without publishing the final clock yet.
    // Close, replacement Open and Cancel bypass this wait and abort it.
    for (;;) {
      if (command.op !== 'inspect' && command.op !== 'mixing' && movie.switching) {
        interrupted = movie
        this.retireStage(movie.switching)
      }
      if (command.op !== 'seek' && command.op !== 'rewind') this.restoreSuspendedClock(movie)
      const pending = movie.playbackPause.pending
      if (!pending) break
      // Take ownership of a page or handoff pause now, before a quick
      // visibility change could restart playback. The command joins the
      // existing wait below. Two script commands still reply in order.
      if (movie.status === 'play' && (command.op === 'pause' || command.op === 'stop')) break
      await join(pending)
      this.current(movie)
      if (command.epoch < movie.epoch) throw new Error('Video operation was superseded')
    }
    work?.deadline.check()
    if (work?.timedOut) throw work.timedOut
    const waitingForTail = !!movie.cancelTailWait
    if (movie.epoch !== command.epoch) {
      if (command.op !== 'play' || movie.preparingLayer?.epoch !== undefined) movie.preparingLayer = undefined
      movie.refresh.cancel()
      this.cancelFrame(movie)
    }
    movie.epoch = command.epoch
    if (command.op === 'set') {
      const previous = movie
      // A fallback cue may have fired while this command was crossing
      // the port or waiting for a pause. Do not put it back on the graph.
      const settings = command.preservePeriod
        ? { ...command.settings, periodEventFrame: movie.period.frame } : command.settings
      movie = await this.settings(movie, settings, work)
      if (movie !== previous && (movie.settings.mode === 1 || movie.settings.mode === 2)) events.push(this.frame(movie))
    }
    else if (command.op === 'periodTake') {
      if (!Number.isInteger(command.frame) || command.frame < 0 || command.frame > 0x7fffffff)
        throw new Error('Invalid presented video period frame')
      if (movie.period.take(command.frame)) {
        movie.settings.periodEventFrame = movie.period.frame
        events.push({ type: 'period', id: movie.id, epoch: movie.epoch, snapshot: this.snapshot(movie), reason: 1 })
      }
    }
    else if (command.op === 'period') {
      if (!Number.isInteger(command.frame) || command.frame < -0x80000000 || command.frame > 0x7fffffff)
        throw new Error('Invalid video period frame')
      if (command.frame >= 0 && !movie.timeline?.times.length)
        throw new Error('This video container has no supported frame index')
      movie.period.set(command.frame, this.snapshot(movie).frame)
      movie.settings.periodEventFrame = movie.period.frame
    }
    else if (command.op === 'mixing') this.mixing(movie, command.bitmap)
    else if (command.op === 'seek' || command.op === 'rewind') {
      const mf = movie.settings.mode === 3
      if (mf && (movie.mfStatus !== 'play' || movie.status !== 'play' || movie.element.paused)) {
        this.arm(movie)
        return { snapshot: this.snapshot(movie), events }
      }
      const duration = this.clockDuration(movie), time =
        command.op === 'seek'
          ? command.frame !== undefined
            ? (mf ? mfFrameTime : videoClockFrameTime)(this.clockTimeline(movie), command.frame, duration)
            : command.position!
          : 0
      if (duration < movie.element.duration * 1000 && time > duration)
        throw new Error('Video position is outside the stream')
      let verified: Pixels | undefined
      movie.preparedAudioRestart = false
      if (!(command.op === 'rewind' && command.silent) && movie.status !== 'play' && movie.timeline?.times.length)
        verified = await this.seekPresented(movie, time, command.op === 'seek' && command.frame !== undefined)
      else if (command.op === 'rewind' && command.silent && movie.prepareToken && movie.settings.mode === 1) {
        // The real first picture must replace a later decoded frame without
        // a second Layer update or period event. A leading edit can have a
        // different earliest addressable time. Preserve that clock policy.
        const opening = preparedOpeningTarget(movie.element, movie.timeline, movie.presentedTime)
        if (opening) await this.seekPresented(movie, 0, false, opening)
        else {
          const prepared = Number.isSafeInteger(movie.presentedFrames) && (movie.presentedFrames ?? 0) > 0
            ? movie.presentedTime : undefined
          await (this.seekOpeningEdit(movie, 0, false, prepared) ?? this.seekSeconds(movie, 0, { refreshPaused: true }))
        }
        this.current(movie, command.epoch)
        // WebKit can resume AAC ahead of the picture clock after Prepare,
        // even when the first picture is at zero. Keep the proven image
        // until Play. A later explicit seek must keep the game's target.
        movie.preparedAudioRestart = movie.converted && !!movie.timeline?.audioStreams &&
          movie.timeline.times[0]! >= 0 && movie.status === 'pause' && movie.element.paused &&
          !movie.element.seeking && movie.element.currentTime === 0
      } else await this.seek(movie, time)
      this.current(movie, command.epoch)
      if (command.op === 'rewind') movie.period.rewind()
      else if (command.frame !== undefined) movie.period.seekFrame(command.frame)
      if (!mf && !(command.op === 'rewind' && command.silent)) events.push(this.frame(movie, { verified }))
    } else if (command.op === 'prepare') {
      if (!Number.isSafeInteger(command.token) || command.token < 0)
        throw new Error('Invalid video prepare token')
      this.cancelFrame(movie)
      movie.prepareToken = command.token
      if (command.token) movie.preparedAudioRestart = false
      movie.preparingLayer = command.token && movie.settings.mode === 1 && movie.status === 'pause' &&
        movie.element.paused && !movie.element.seeking && movie.element.currentTime === 0 ? {} : undefined
    } else if (command.op === 'play') {
      const restart = movie.preparedAudioRestart && !movie.prepareToken && movie.status === 'pause' &&
        movie.element.paused && !movie.element.seeking && !movie.element.ended && movie.element.currentTime === 0
      movie.preparedAudioRestart = false
      if (this.atPlaybackEnd(movie) || (movie.mfStatus === 'stop' && movie.element.currentTime > 0)) await this.seek(movie, 0)
      this.current(movie, command.epoch)
      if (movie.preparingLayer && movie.preparingLayer.epoch === undefined)
        movie.preparingLayer.epoch = command.epoch
      movie.status = 'play'
      if (restart && movie.timeline) {
        // As at EOF, waiters join the reload. Stop and Pause take ownership
        // immediately, even when issued with the same playback epoch.
        try {
          await this.reloadConvertedLayer(movie, movie.timeline, 'Prepared')
          this.current(movie, command.epoch)
        } catch (error) {
          if (!movie.disposed && movie.epoch === command.epoch && movie.status === 'play') movie.status = 'pause'
          throw error
        }
      }
      if (movie.status === 'play') this.play(movie)
    } else if (command.op === 'stop' || command.op === 'pause') {
      if (command.op === 'stop') movie.preparedAudioRestart = false
      const playing = movie.status === 'play', blocked = movie.blocked
      movie.status = command.op
      movie.blocked = false
      this.cancelFrame(movie)
      try {
        await this.pausePlayback(movie)
        movie.playbackPause.suspendedClock = undefined
      } catch (error) {
        // A rejected DOM pause can leave playback running. Keep delivering
        // its real frames without replaying or seeking that moving decoder.
        if (playing && !movie.disposed && movie.epoch === command.epoch && !movie.element.paused) {
          movie.status = 'play'
          movie.blocked = blocked
          this.arm(movie)
        }
        throw error
      }
      this.current(movie, command.epoch)
      this.layout()
    }
    this.current(movie, command.epoch)
    // Geometry and other mutations can supersede a track change without
    // changing the playback epoch. Only the winning command may restart
    // the retained decoder, and only if it still owns playing status.
    if (waitingForTail && !movie.cancelTailWait && movie.element.ended && movie.status === 'play')
      this.finishPlayback(movie, true)
    else if (interrupted === movie && command.op !== 'play' && movie.status === 'play' && movie.element.paused)
      this.play(movie)
    else this.arm(movie)
    if (command.op === 'inspect' && movie.status === 'play' && !movie.switching && !movie.privateSeek &&
        !movie.decoderRestart && !movie.seeking && !this.isPaused && !movie.element.paused &&
        !movie.element.seeking && !movie.element.ended && !movie.element.error && movie.element.readyState >= 2) {
      const seconds = movie.element.currentTime
      movie.inspectedPlayingTime = seconds
      return { snapshot: this.snapshot(movie, seconds * 1000), events }
    }
    return { snapshot: this.snapshot(movie), events }
  }
  private remove(id: number): void {
    const stage = this.stages.get(id)
    const movie = this.movies.get(id)
    if (!movie && !stage) return
    this.movies.delete(id)
    let primary: unknown,
      failed = false
    try {
      if (stage) this.retireStage(stage)
    } catch (error) {
      primary = error
      failed = true
    }
    try { if (movie) this.disposeMovie(movie) }
    catch (error) { if (!failed) primary = error; failed = true }
    try {
      this.layout()
    } catch (error) {
      if (!failed) {
        primary = error
        failed = true
      }
    }
    if (failed) throw primary
  }
  private disposeMovie(movie: Movie): void {
    if (movie.disposed) return
    movie.disposed = true
    movie.playbackPause.suspendedClock = undefined
    movie.seenSamples.dispose()
    movie.inFlight = undefined
    let primary: unknown,
      failed = false
    const attempt = (action: () => void) => {
      try {
        action()
      } catch (error) {
        if (!failed) {
          primary = error
          failed = true
        }
      }
    }
    attempt(() => movie.abort.abort())
    attempt(() => movie.refresh.cancel())
    attempt(() => this.releaseMixing(movie))
    attempt(() => this.cancelFrame(movie))
    attempt(() => {
      movie.element.onended = movie.element.ontimeupdate = null
    })
    attempt(() => this.disconnectDecoder(movie.element, movie.audio))
    attempt(() => movie.container.remove())
    attempt(() => this.trimParking())
    attempt(() => {
      if (movie.surface) {
        movie.surface.width = 1
        movie.surface.height = 1
        movie.surface = undefined
      }
    })
    attempt(() => movie.variant.release())
    attempt(() => movie.source.release())
    if (failed) throw primary
  }
  close(): Promise<void> {
    if (this.closing) return this.closing
    this.closed = true
    this.closing = Promise.resolve().then(() => {
      let primary: unknown,
        failed = false
      const attempt = (action: () => void) => {
        try {
          action()
        } catch (error) {
          if (!failed) {
            primary = error
            failed = true
          }
        }
      }
      for (const id of new Set([...this.movies.keys(), ...this.stages.keys()])) attempt(() => this.remove(id))
      for (const [id, window] of this.windows) attempt(() => this.releaseSurface(id, window))
      this.windows.clear()
      this.retiredWindows.clear()
      attempt(() => this.trimParking())
      if (failed) throw primary
    })
    return this.closing
  }
}
