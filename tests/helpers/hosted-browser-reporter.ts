import { appendFileSync } from 'node:fs'
import { relative } from 'node:path'
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter'

/** The ordinary JSON reporter finishes at suite end. Keep a separate plan
 * and per-attempt log so a hosted cancellation leaves named, countable gaps.
 * A test begin, interrupted attempt or reporter finish is never a pass. */
export default class HostedBrowserReporter implements Reporter {
  private sequence = 0
  private failed = false
  private record(event: string, data: object): void {
    if (this.failed) return
    try {
      appendFileSync('out/ci/browser-events.jsonl',
        JSON.stringify({ sequence: ++this.sequence, time: new Date().toISOString(), event, ...data }) + '\n')
    } catch (error) {
      this.failed = true
      process.stderr.write('Browser event recording stopped: ' + String(error) + '\n')
    }
  }
  onBegin(config: FullConfig, suite: Suite): void {
    this.record('plan', {
      commit: process.env.GITHUB_SHA, runId: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
      project: process.env.KRKR_TEST_BROWSER, suite: process.env.KRKR_TEST_SUITE, shard: config.shard,
      tests: suite.allTests().map(test => ({
        id: test.id, file: relative(process.cwd(), test.location.file), line: test.location.line,
        titles: test.titlePath(), expected: test.expectedStatus,
      })),
    })
  }
  onTestBegin(test: TestCase, result: TestResult): void {
    this.record('begin', { id: test.id, retry: result.retry, worker: result.workerIndex })
  }
  onTestEnd(test: TestCase, result: TestResult): void {
    this.record('end', { id: test.id, retry: result.retry, worker: result.workerIndex,
      status: result.status, expected: test.expectedStatus, durationMs: result.duration })
  }
  onEnd(result: FullResult): void {
    this.record('finish', { status: result.status })
  }
}
