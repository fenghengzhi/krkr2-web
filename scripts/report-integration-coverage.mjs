// Use the checked-out test directory as the independent inventory. In
// particular, a missing artifact cannot shrink this run's expected coverage.
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { integrationFiles, integrationPlans } from './node-integration-plan.mjs'

const { GITHUB_SHA: commit, GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: attempt } = process.env
const files = readdirSync('tests/integration').filter(name => name.endsWith('.test.ts'))
  .map(name => 'tests/integration/' + name).sort()
const seen = new Set(), duplicates = [], failed = [], errors = [], shards = []
const counts = { tests: 0, passed: 0, failed: 0, cancelled: 0, skipped: 0, todo: 0 }
const found = new Set(existsSync('out/node-reports') ? readdirSync('out/node-reports')
  .filter(name => name.startsWith('node-reports-integration-')) : [])
for (const { shard, part } of integrationPlans) {
  try {
    const name = 'integration-' + shard + '-of-4' + (part ? '-part-' + part + '-of-2' : '')
    found.delete('node-reports-' + name)
    const directory = 'out/node-reports/node-reports-' + name + '/'
    const report = JSON.parse(readFileSync(directory + 'node-files.json', 'utf8'))
    if (report.suite !== 'integration' || report.shard !== shard || report.part !== part || report.commit !== commit ||
        report.runId !== runId || !/^[1-9]\d*$/.test(report.attempt) || Number(report.attempt) > Number(attempt))
      throw new Error('Wrong run, commit, shard or part')
    const expected = integrationFiles(files, shard, part)
    const plan = readFileSync(directory + 'node-' + name + '-files.txt', 'utf8').trimEnd().split('\n')
    if (plan.length !== expected.length || report.plannedFiles !== plan.length || report.files.length !== plan.length ||
        report.files.some((row, i) => row.name !== plan[i] || row.name !== expected[i])) throw new Error('File list mismatch')
    for (const file of report.files) {
      if (file.phases.join() !== 'test:enqueue,test:dequeue,test:complete' || typeof file.passed !== 'boolean' ||
          file.complete !== true || file.summary?.success !== file.passed || file.signal) continue
      if (seen.has(file.name)) duplicates.push(file.name)
      seen.add(file.name)
      if (!file.passed) failed.push(file.name)
    }
    shards.push({ shard, part, attempt: report.attempt, planned: plan.length, unfinished: report.unfinished,
      complete: report.coverageComplete, success: report.summary?.success, counts: report.summary?.counts })
    if (!report.coverageComplete || report.errors.length || report.unfinished.length)
      throw new Error('Incomplete execution record')
    if (Object.keys(counts).some(key => !Number.isSafeInteger(report.summary?.counts?.[key]) ||
        report.summary.counts[key] < 0)) throw new Error('Missing suite counts')
    for (const key of Object.keys(counts)) counts[key] += report.summary.counts[key]
  } catch (error) { errors.push({ shard, part, message: String(error) }) }
}
for (const name of found) errors.push({ message: 'Unexpected integration report ' + name })
const missing = files.filter(file => !seen.has(file))
const inventory = new Set(files), extra = [...seen].filter(file => !inventory.has(file))
const complete = files.length > 0 && !missing.length && !extra.length && !duplicates.length &&
  !errors.length && shards.length === integrationPlans.length
const success = complete && !failed.length && !counts.failed && !counts.cancelled && shards.every(s => s.success === true)
const result = { commit, runId, attempt, planned: files.length, observed: seen.size, complete, success,
  counts: complete ? counts : undefined, shards, missing, failed, extra, duplicates, errors }
mkdirSync('out', { recursive: true })
writeFileSync('out/integration-coverage.json', JSON.stringify(result, null, 2) + '\n')
const overview = JSON.stringify({ ...result, missing: missing.length, extra: extra.length, duplicates: duplicates.length,
  failed: failed.slice(0, 8), shards: shards.map(s => [s.shard, s.part, s.attempt, s.complete, s.success]) })
console.log('::' + (success ? 'notice' : 'error') + ' title=Node integration coverage::' + overview.replaceAll('%', '%25'))
if (!success) process.exitCode = 1
