import type { Page } from '@playwright/test'
import type { HandoffProbe, ProbeWindow } from './video-handoff-capture.ts'
import type { VideoAudioChannelObservation } from './video-audio-channel-probe.ts'

export const videoFirstFrameRecoverySource = (replay: boolean, rebuild = false) => String.raw`
var recoveryWindow=new Window();recoveryWindow.caption="Cutscene recovery";recoveryWindow.setInnerSize(160,80);
var recoveryRoot=new Layer(recoveryWindow,null);recoveryWindow.add(recoveryRoot);recoveryRoot.setSize(160,80);
recoveryRoot.holdAlpha=false;recoveryRoot.fillRect(0,0,160,80,0xff102030);
var recoveryLeft=new Layer(recoveryWindow,recoveryRoot),recoveryRight=new Layer(recoveryWindow,recoveryRoot);
recoveryWindow.add(recoveryLeft);recoveryWindow.add(recoveryRight);
recoveryLeft.setPos(0,0,64,48);recoveryRight.setPos(80,0,64,48);recoveryLeft.visible=recoveryRight.visible=true;
var recoveryMovie=new VideoOverlay(recoveryWindow);recoveryMovie.mode=vomLayer;
recoveryMovie.layer1=recoveryLeft;recoveryMovie.layer2=recoveryRight;
Debug.message("cutscene-opening");
recoveryMovie.open("cutscene.mp4");Debug.message("cutscene-opened");
recoveryMovie.pause();Debug.message("cutscene-paused");
${replay ? 'recoveryMovie.enabledAudioStream=1;' : 'recoveryMovie.frame=10;'}
var recoveryRound=0,recoveryButton=new Layer(recoveryWindow,recoveryRoot);recoveryWindow.add(recoveryButton);
recoveryButton.setPos(0,56,160,24);recoveryButton.holdAlpha=false;
recoveryButton.fillRect(0,0,160,24,0xff408060);recoveryButton.visible=true;
recoveryButton.onClick=function(){
 ${rebuild ? 'if(global.recoveryRound==1){global.recoveryMovie.play();global.Debug.message("cutscene-resumed:"+global.recoveryMovie.enabledAudioStream);return;}' : ''}
 global.recoveryMovie.enabledAudioStream=${replay ? '0' : 'global.recoveryRound==1?0:1'};
 global.Debug.message("cutscene-recovered:"+global.recoveryRound+":"+global.recoveryMovie.__videoStatus+":"+global.recoveryMovie.frame);
 global.recoveryRound++;
};
recoveryWindow.visible=true;recoveryWindow.update();Debug.message("cutscene-recovery-ready");
`

export type RecoveryMode = 'recover' | 'denied' | 'cancel' | 'replay' | 'rebuild'
export interface FirstFrameRecoveryGate {
  arm: RecoveryMode | undefined
  attempts: Array<{ mode: string; muted: boolean; private: boolean; oldTime: number | null; at: number; gains?: number[];
    ended: boolean; source: string }>
  ends: Array<{ paused: boolean; ended: boolean; trusted: boolean; position: number; duration: number; source: string }>
  frames: Array<{ mode: string; time: number; counter: number; at: number; clock: number; phase: 'warmup' | 'target' | 'withheld' }>
  seeks: Array<{ mode: string; time: number; private: boolean; visibility: string; parkingOpacity: string | null }>
  blockedRewinds: number
  replayRegistrations: number
  progress: { clock: number; total: number; dropped: number; muted: boolean }[]
  stop?: { at: number; trusted: boolean; pending: number; private: boolean; muted: boolean; clock: number;
    oldTime: number | null; source: string; warmup: boolean }
  stopSample?: { frame: ReturnType<HandoffProbe['capture']>; audio: VideoAudioChannelObservation }
  stopError?: string
  release(): void
  late(): void
  pending(): number
}
export type FirstFrameRecoveryWindow = Window & { firstFrameRecoveryGate: FirstFrameRecoveryGate }

/** Model only the archived missing paused submission. Every delivered callback
 * is still from the real browser and every pixel from its actual MP4 decoder.
 * The denied branch delays a real initial callback; recovery requests a fresh
 * one after the real muted play. The recovered branch also models the archived
 * zero-seek missing notification, after an actual later warmup frame. Neither
 * that real seek nor its decoded image is modified. No clock/image is invented. */
export async function installFirstFrameRecoveryGate(page: Page): Promise<void> {
  await page.addInitScript(() => {
    type Waiting = { video: HTMLVideoElement; callback: VideoFrameRequestCallback;
      native?: number; frame?: { now: number; metadata: VideoFrameCallbackMetadata }; cancelled: boolean }
    const request = HTMLVideoElement.prototype.requestVideoFrameCallback,
      cancel = HTMLVideoElement.prototype.cancelVideoFrameCallback,
      quality = HTMLVideoElement.prototype.getVideoPlaybackQuality,
      play = HTMLMediaElement.prototype.play,
      currentTime = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime')!,
      videos = new WeakMap<HTMLVideoElement, { mode: RecoveryMode; released: boolean }>(),
      waiting = new Map<number, Waiting>(), late: Waiting[] = []
    let next = -1
    const gate: FirstFrameRecoveryGate = { arm: undefined, attempts: [], frames: [], ends: [], seeks: [], progress: [],
      blockedRewinds: 0, replayRegistrations: 0,
      release() {
        for (const [id, entry] of waiting) if (entry.frame && !entry.cancelled) {
          const state = videos.get(entry.video)!
          state.released = true; waiting.delete(id)
          entry.callback(entry.frame.now, entry.frame.metadata)
        }
      },
      late() { for (const entry of late) if (entry.frame) entry.callback(entry.frame.now, entry.frame.metadata); late.length = 0 },
      pending: () => waiting.size,
    }
    ;(window as unknown as FirstFrameRecoveryWindow).firstFrameRecoveryGate = gate
    // Observe the user's actual Stop before the host handles it. A slow
    // assertion on the runner must not mistake a completed rebuild for
    // cancellation of a still-private decoder.
    document.addEventListener('click', event => {
      if (!(event.target instanceof Element) || !event.target.closest('#stop')) return
      for (const entry of waiting.values()) {
        const video = entry.video, state = videos.get(video)
        if (state?.mode !== 'cancel') continue
        const old = document.querySelector<HTMLVideoElement>('video[data-video-id]')
        gate.stop = { at: performance.now(), trusted: event.isTrusted, pending: waiting.size,
          private: !video.hasAttribute('data-video-id'), muted: video.muted, clock: video.currentTime,
          oldTime: old?.currentTime ?? null, source: video.currentSrc, warmup: state.released && !!entry.frame }
        // Freeze both graphs and every published pixel in the capture phase
        // of this trusted click. Do not hold the click for a driver round trip.
        try {
          if (!old || !old.paused || old.seeking || old.readyState < 2) throw new Error('Missing paused game picture at Stop')
          const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-window-id="${old.dataset.windowId}"]`)
          if (!canvas) throw new Error('Missing game canvas at Stop')
          const owner = window as unknown as ProbeWindow & { videoAudioChannels(): VideoAudioChannelObservation }
          gate.stopSample = { audio: owner.videoAudioChannels(), frame: owner.handoffReadbacks.capture(old, canvas) }
        } catch (error) { gate.stopError = String(error) }
        break
      }
    }, true)
    Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { ...currentTime,
      set(value: number) {
        const state = this instanceof HTMLVideoElement && videos.get(this)
        if (state) {
          const parking = this.closest('.video-parking')
          gate.seeks.push({ mode: state.mode, time: value, private: !this.hasAttribute('data-video-id'),
            visibility: getComputedStyle(this).visibility, parkingOpacity: parking && getComputedStyle(parking).opacity })
        }
        currentTime.set!.call(this, value)
      },
    })
    const armNative = (id: number, entry: Waiting) => {
      entry.native = request.call(entry.video, (now, metadata) => {
        entry.native = undefined; entry.frame = { now, metadata }
        const state = videos.get(entry.video)!
        gate.frames.push({ mode: state.mode, time: metadata.mediaTime, counter: metadata.presentedFrames, at: now,
          clock: entry.video.currentTime, phase: state.mode === 'rebuild' || (!state.released && (state.mode === 'replay' || state.mode === 'cancel'))
            ? 'withheld' : 'warmup' })
        if (state.released && state.mode !== 'cancel' && state.mode !== 'rebuild' && !entry.cancelled) {
          // Hold only the real zero sample until a genuinely later sample is
          // available. This ensures the old unconditional rewind is exercised.
          if (state.mode === 'recover' && metadata.mediaTime === 0) {
            entry.frame = undefined
            armNative(id, entry)
            return
          }
          waiting.delete(id); entry.callback(now, metadata)
        }
      })
    }
    HTMLVideoElement.prototype.requestVideoFrameCallback = function (callback) {
      let state = videos.get(this)
      if (!state && gate.arm && !this.hasAttribute('data-video-id')) {
        state = { mode: gate.arm, released: false }; gate.arm = undefined; videos.set(this, state)
        if (state.mode === 'rebuild') this.addEventListener('timeupdate', () => {
          if (this.paused || gate.progress.length >= 96) return
          const { totalVideoFrames, droppedVideoFrames } = quality.call(this)
          gate.progress.push({ clock: this.currentTime, total: totalVideoFrames, dropped: droppedVideoFrames, muted: this.muted })
        })
        if (state.mode === 'replay') this.addEventListener('ended', (event) => {
          gate.ends.push({ paused: this.paused, ended: this.ended, trusted: event.isTrusted,
            position: this.currentTime, duration: this.duration, source: this.currentSrc })
        }, { once: true })
      }
      if (state?.released && (state.mode === 'recover' || state.mode === 'replay')) {
        const video = this, mode = state.mode
        return request.call(this, (now, metadata) => {
          gate.frames.push({ mode, time: metadata.mediaTime, counter: metadata.presentedFrames, at: now,
            clock: video.currentTime, phase: 'target' })
          // The browser really decoded and sought here. Withhold only the
          // internal return-to-zero notification seen missing in Firefox.
          if (mode === 'recover' && metadata.mediaTime === 0 && gate.seeks.some((seek) => seek.mode === 'recover' && seek.time === 0)) {
            gate.blockedRewinds++
            return
          }
          callback(now, metadata)
        })
      }
      if (!state || state.released) return request.call(this, callback)
      if (state.mode === 'replay' && this.ended && this.paused) gate.replayRegistrations++
      const id = next--, entry: Waiting = { video: this, callback, cancelled: false }
      waiting.set(id, entry); armNative(id, entry)
      return id
    }
    HTMLVideoElement.prototype.cancelVideoFrameCallback = function (id) {
      const entry = waiting.get(id)
      if (!entry) { if (id >= 0) cancel.call(this, id); return }
      waiting.delete(id); entry.cancelled = true; late.push(entry)
      if (entry.native !== undefined) cancel.call(this, entry.native)
    }
    HTMLVideoElement.prototype.getVideoPlaybackQuality = function () {
      const result = quality.call(this), state = videos.get(this)
      return state && !state.released ? { creationTime: result.creationTime, corruptedVideoFrames: 0,
        droppedVideoFrames: 0, totalVideoFrames: 0 } : result
    }
    HTMLMediaElement.prototype.play = function () {
      const state = this instanceof HTMLVideoElement && videos.get(this)
      if (!state || state.released) return play.call(this)
      const video = this as HTMLVideoElement, old = document.querySelector<HTMLVideoElement>('video[data-video-id]')
      const probe = Reflect.get(window, 'videoAudioChannels') as undefined | (() => { graphs: { gains: number[] }[] }),
        graphs = probe?.().graphs
      gate.attempts.push({ mode: state.mode, muted: video.muted, private: !video.hasAttribute('data-video-id'),
        oldTime: old?.currentTime ?? null, at: performance.now(), gains: graphs?.[graphs.length - 1]?.gains,
        ended: video.ended, source: video.currentSrc })
      if (state.mode === 'denied') return Promise.reject(new DOMException('Fixture autoplay denied', 'NotAllowedError'))
      // Keep the host callback pending for the whole first pass. Only a
      // restart of the same naturally ended element can release a real frame.
      if (state.mode === 'replay' && !video.ended) return play.call(video)
      state.released = true
      // Suppress only this element's callback. The muted playback clock and
      // quality counters now come straight from the decoder. Any replacement
      // has a distinct identity and gets the browser's own unmodified rVFC.
      if (state.mode === 'rebuild') return play.call(video)
      for (const [id, entry] of waiting) if (entry.video === video) {
        if (entry.native !== undefined) cancel.call(video, entry.native)
        entry.frame = undefined
        armNative(id, entry)
      }
      return play.call(video)
    }
  })
}
