import type { VideoTimeline } from '../ports/video.ts'

// The MF clock is in 100 ns ticks. Its renderer divides by a single
// integral period, even for a file with nonuniform presentation times.
function frameTicks(timeline: VideoTimeline | undefined): number {
  const ticks = timeline && Math.round(timeline.frameDuration * 10000)
  return ticks && Number.isSafeInteger(ticks) && ticks > 0 ? ticks : 0
}
export function mfClockSnapshot(timeline: VideoTimeline | undefined, time: number, duration: number) {
  const period = frameTicks(timeline)
  const frames = (ms: number) => period ? Math.trunc(Math.round(Math.max(0, ms) * 10000) / period) : -1
  return {
    position: Math.max(0, Math.trunc(time)),
    frame: frames(time),
    fps: period ? 1000 / timeline!.frameDuration : 0,
    numberOfFrame: frames(duration),
    totalTime: Math.max(0, Math.trunc(duration)),
  }
}
export function mfFrameTime(timeline: VideoTimeline | undefined, frame: number, duration: number): number {
  const period = frameTicks(timeline)
  if (!period) throw new Error('This video container has no supported frame clock')
  const ticks = frame * period
  if (!Number.isSafeInteger(frame) || frame < 0 || !Number.isSafeInteger(ticks) ||
      ticks >= Math.round(duration * 10000))
    throw new Error('Video frame is outside the stream')
  return ticks / 10000
}

// The Kirikiri Z reference uses a different default volume
// factor from the 2.32 DirectShow graphs. The MF renderer implements the
// attenuation getter and keeps its balance separate from the master gain.
const logFactor = 3322
function attenuation(value: number): number {
  const step = Math.min(100, Math.max(0, Math.trunc(value / 1000)))
  return step ? Math.trunc(Math.log10(step / 100) * logFactor) : -10000
}
function readLevel(db: number): number {
  return db <= -10000 ? 0 : Math.trunc(100 * 10 ** (db / logFactor)) * 1000
}
export function mfVolumeReadback(volume: number): number {
  return readLevel(attenuation(volume))
}
const side = (balance: number) => attenuation(100000 - Math.trunc(Math.abs(balance) / 1000) * 1000)
export function mfBalanceReadback(balance: number): number {
  return Math.sign(balance) * (100000 - readLevel(side(balance)))
}
export function mfAudioGains(volume: number, balance: number, channels = 2) {
  const db = attenuation(volume)
  const gain = db <= -10000 ? 0 : Math.fround(10 ** (db / 2000))
  if (channels !== 2) return { left: gain, right: gain }
  const quiet = Math.fround(gain * Math.fround(10 ** (side(balance) / 2000)))
  return { left: balance > 0 ? quiet : gain, right: balance < 0 ? quiet : gain }
}
