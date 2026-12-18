// Run after one hosted Node suite, including after a nonzero test exit.
// File events describe execution coverage. Only the runner's suite summary
// counts individual tests. The original log, TAP and exit status are retained.
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const suite = process.env.KRKR_NODE_SUITE
if (suite !== 'conformance' && suite !== 'integration') throw new Error('Unknown Node suite')
const commit = process.env.GITHUB_SHA, runId = process.env.GITHUB_RUN_ID, attempt = process.env.GITHUB_RUN_ATTEMPT
const files = readFileSync('out/ci/node-' + suite + '-files.txt', 'utf8').trimEnd().split('\n')
const phases = ['test:enqueue', 'test:dequeue', 'test:complete']
const rows = new Map(files.map(name => [name, { name, phases: [] }]))
const errors = []
if (rows.size !== files.length || files.some(name => !name.startsWith('tests/' + suite + '/') || !name.endsWith('.test.ts')))
  errors.push('Invalid file list')
const log = 'out/ci/node-execution-events.jsonl'
let records = 0, final, summary
if (existsSync('out/ci/node-execution-events-error.json')) errors.push('Reporter recorded a gap')
if (existsSync(log)) {
  const lines = createInterface({ input: createReadStream(log), crlfDelay: Infinity })
  for await (const line of lines) {
    records++
    let entry
    try { entry = JSON.parse(line) }
    catch { errors.push('Unreadable event at line ' + records); continue }
    const { event, data, sequence } = entry
    if (sequence !== records) errors.push('Missing or repeated event at line ' + records)
    if (records === 1 && (event !== 'reporter:started' || data.commit !== commit ||
        data.runId !== runId || data.attempt !== attempt)) errors.push('Reporter provenance mismatch')
    final = entry
    if (event === 'test:summary' && typeof data.file !== 'string') {
      if (summary) errors.push('Multiple overall Node summaries')
      summary = data
    }
    if (!phases.includes(event) || !/^tests\/(conformance|integration)\/[^/]+\.test\.ts$/.test(data.name)) continue
    const row = rows.get(data.name)
    if (!row) { errors.push('Unexpected test file ' + data.name); continue }
    row.phases.push(event)
    if (event === 'test:complete') row.passed = data.details?.passed
  }
}
const unfinished = files.filter(name => {
  const row = rows.get(name)
  return row.phases.join() !== phases.join() || typeof row.passed !== 'boolean'
})
const failedFiles = files.filter(name => rows.get(name).passed === false)
if (unfinished.length) errors.push('File events incomplete, duplicated or out of order')
if (final?.event !== 'reporter:finished' || !final.data.sourceEnded) errors.push('Reporter did not finish')
if (!summary?.counts?.tests || typeof summary.success !== 'boolean') errors.push('No overall Node result')
const coverageComplete = errors.length === 0
const report = { suite, commit, runId, attempt, plannedFiles: files.length, records, coverageComplete,
  unfinished, failedFiles, errors, summary, files: [...rows.values()] }
writeFileSync('out/ci/node-files.json', JSON.stringify(report, null, 2) + '\n')
console.log({ suite, plannedFiles: files.length, coverageComplete, unfinished, failedFiles, errors, counts: summary?.counts })
if (!coverageComplete || !summary?.success || failedFiles.length) process.exitCode = 1
