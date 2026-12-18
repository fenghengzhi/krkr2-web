import type { ApplicationActivation } from '../engine/ports/application.ts'
import { observePageFocus } from '../backends/shared/page-focus.ts'

/** Only actual changes of application activation enter the session queue. */
export class PageApplicationMonitor {
  private readonly abort = new AbortController()
  constructor(changed: (value: ApplicationActivation) => void) {
    let sequence = 0, previous: boolean | undefined
    observePageFocus({ signal: this.abort.signal }, ({ active }) => {
      if (active === previous) return
      previous = active
      changed({ sequence: ++sequence, active })
    })
  }
  close(): void { this.abort.abort() }
}
