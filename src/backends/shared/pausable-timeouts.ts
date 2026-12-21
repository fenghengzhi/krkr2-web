type Clock = {
  now(): number
  schedule(callback: () => void, delay: number): () => void
}
type Timeout = {
  remaining: number
  started: number
  generation: number
  cancel?: () => void
  expire(): void
}

/** Preserve transport budgets while the platform cannot deliver replies. */
export class PausableTimeouts {
  private paused = false
  private pending = new Set<Timeout>()
  constructor(
    private readonly clock: Clock = {
      now: () => performance.now(),
      schedule(callback, delay) {
        const timer = setTimeout(callback, delay)
        return () => clearTimeout(timer)
      },
    },
  ) {}

  start(delay: number, expire: () => void): () => void {
    const job = this.create(delay, expire)
    return () => this.cancel(job)
  }

  /** A media event or promise can run before an already due timer. Check
   * the very same active-time budget at publication, even in that order. */
  deadline(delay: number, expire: () => void) {
    const job = this.create(delay, expire)
    return {
      check: () => {
        if (this.paused || !this.pending.has(job) || this.clock.now() - job.started < job.remaining) return
        this.cancel(job)
        job.expire()
      },
      cancel: () => this.cancel(job),
    }
  }

  private create(delay: number, expire: () => void): Timeout {
    const job: Timeout = { remaining: delay, started: 0, generation: 0, expire }
    this.pending.add(job)
    if (!this.paused) this.arm(job)
    return job
  }

  private cancel(job: Timeout): void {
    this.pending.delete(job)
    job.generation++
    job.cancel?.()
    job.cancel = undefined
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return
    this.paused = paused
    for (const job of this.pending) {
      if (paused) {
        if (job.cancel) {
          job.remaining = Math.max(0, job.remaining - (this.clock.now() - job.started))
          job.generation++
          job.cancel()
          job.cancel = undefined
        }
      } else this.arm(job)
    }
  }

  private arm(job: Timeout): void {
    const generation = ++job.generation
    job.started = this.clock.now()
    job.cancel = this.clock.schedule(() => {
      if (this.paused || !this.pending.has(job) || job.generation !== generation) return
      this.pending.delete(job)
      job.cancel = undefined
      job.expire()
    }, job.remaining)
  }
}
