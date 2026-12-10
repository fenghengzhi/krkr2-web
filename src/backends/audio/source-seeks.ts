import type { AudioCommand, AudioResult, MixerCommand, PcmReadRequest } from '../../engine/ports/audio.ts'
import { streamPageFrames } from '../../engine/media/stream-pcm.ts'

type Seek = Extract<MixerCommand, { op: 'seekSource' | 'playSource' }>
interface SourceOperation { streamId: number; completed: number; cancel(error: Error): void }
/** Source seek/play waits for actual required-page delivery, not a device
 * tick or all background reads. Decoder permits remain with their owner. */
export class SourceSeeks {
  private readonly active = new Map<number, SourceOperation>()
  private nextPreparation = 1
  private readonly reads = new Set<{ request: PcmReadRequest; done: Promise<unknown> }>()
  constructor(private readonly timeout: (expire: () => void) => () => void = (expire) => {
    const timer = setTimeout(expire, 20000); return () => clearTimeout(timer)
  }) {}
  track<T>(request: PcmReadRequest, work: Promise<T>): Promise<T> {
    const read = { request, done: work as Promise<unknown> }
    this.reads.add(read)
    return work.finally(() => {
      this.reads.delete(read)
      const operation = this.active.get(request.id)
      if (operation?.streamId === request.streamId) operation.completed++
    })
  }
  cancel(command?: AudioCommand): void {
    if (!command || command.op === 'shutdown') {
      for (const operation of this.active.values()) operation.cancel(new Error('Audio source operation was closed or cancelled'))
      this.active.clear()
    } else if ('id' in command && (['open', 'openSource', 'load', 'create', 'close', 'unload', 'play', 'stop', 'releaseWaveBuffer'].includes(command.op) ||
        (command.op === 'set' && command.property === 'position'))) {
      this.active.get(command.id)?.cancel(new Error('Audio source operation was superseded'))
      this.active.delete(command.id)
    }
  }
  async run(command: Seek, send: (command: Seek) => Promise<AudioResult>): Promise<AudioResult> {
    if (command.op === 'seekSource') {
      if (!Number.isSafeInteger(this.nextPreparation)) throw new Error('Audio seek preparation identity exhausted')
      command = { ...command, preparation: this.nextPreparation++ }
    }
    let failure: Error | undefined, reject!: (error: Error) => void
    const cancelled = new Promise<never>((_resolve, fail) => { reject = fail }),
      cancel = (error: Error) => { failure ??= error; reject(failure) },
      check = () => { if (failure) throw failure },
      operation = command.op === 'playSource' ? 'play startup' : 'seek target'
    void cancelled.catch(() => {})
    const progress: SourceOperation = { streamId: command.streamId, completed: 0, cancel }
    this.active.set(command.id, progress)
    const clearTimeout = this.timeout(() => cancel(new Error(`Audio ${operation} page timed out`)))
    let empty = 0, first = true, completed = 0
    const events: AudioResult['events'] = []
    try {
      for (;;) {
        check()
        const attempt = first ? { ...command, restart: true } : command
        first = false
        const result = await Promise.race([send(attempt), cancelled])
        check()
        events.push(...result.events)
        if (result.sourceReady === true) return { ...result, events }
        if (result.sourceReady !== false) throw new Error(`Audio ${operation} reply omitted readiness`)
        const target = Math.floor((command.op === 'seekSource' ? command.position : result.snapshot?.position ?? 0) / streamPageFrames) * streamPageFrames,
          all = [...this.reads].filter(({ request }) => request.id === command.id && request.streamId === command.streamId),
          targetReads = all.filter(({ request }) => request.position === target),
          waiting = targetReads.length ? targetReads : all
        if (!waiting.length) {
          // Several successive units may each request a different cached
          // page which arrives before this continuation. Each real completed
          // read permits another attempt; unrelated voices cannot mask a
          // missing request. No-progress replies still have just one retry.
          if (completed !== progress.completed) { completed = progress.completed; empty = 0 }
          if (++empty > 1) throw new Error(`Audio ${operation} has no pending page request`)
          continue
        }
        empty = 0
        // If all four slots were occupied, one completion permits the target
        // request. Once it exists, unrelated prefetch cannot delay the seek.
        await Promise.race([Promise.race(waiting.map((read) => read.done)), cancelled])
      }
    } catch (error) {
      if (command.op === 'seekSource') {
        // Retire only this preparation, including when a newer seek uses
        // the same target. The command is sent even after timeout/cancel;
        // the already-settled cancellation keeps a suspended endpoint from
        // extending the failed public call while its cleanup is in flight.
        try { await Promise.race([send({ ...command, cancel: true }), cancelled]) }
        catch (cleanup) {
          if (failure === undefined) throw new AggregateError([error, cleanup],
            `${error instanceof Error ? error.message : String(error)}; audio seek preparation retirement failed`, { cause: error })
        }
      }
      throw error
    } finally {
      clearTimeout()
      if (this.active.get(command.id) === progress) this.active.delete(command.id)
    }
  }
}
