import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { menuLifetimeCoverage, menuLifetimeDefinitions } from '../helpers/menu-lifetime-coverage.ts'

test('menu diagnosis rejects omissions, duplicate names and conflicting journal and TAP results', () => {
  const names = menuLifetimeDefinitions
  assert.equal(names.length, 26)
  const hidden = names.filter(name => name.includes('ownerless commands'))
  assert.equal(hidden.length, 2)
  const journal = { registered: names, started: names, passed: names }
  const report = (rows: readonly string[]) => [
    ...rows.map((name, i) => `ok ${i + 1} - ${name}`),
    `1..${rows.length}`, `# tests ${rows.length}`, `# pass ${rows.length}`,
    '# fail 0', '# cancelled 0', '# skipped 0', '# todo 0', '',
  ].join('\n')
  const tap = report(names)
  assert.equal(menuLifetimeCoverage(journal, tap).complete, true)
  const earlier = names.filter(name => !hidden.includes(name))
  const incomplete = menuLifetimeCoverage({ registered: earlier, started: earlier, passed: earlier }, report(earlier))
  assert.equal(incomplete.complete, false)
  assert.deepEqual(incomplete.streams.started.missing, hidden)
  for (const field of ['registered', 'started', 'passed'] as const) {
    const duplicate = [names[1]!, ...names.slice(1)]
    const result = menuLifetimeCoverage({ ...journal, [field]: duplicate }, tap)
    assert.equal(result.complete, false)
    assert.deepEqual(result.streams[field].repeated, [names[1]])
  }
  for (const other of [tap.replace(hidden[0]!, 'a replacement case'), tap.replace('1..26', '1..24'),
    tap.replace('# pass 26', '# pass 24'), tap + '# skipped 1\n', tap + 'not ok 27 - wrapper\n'])
    assert.equal(menuLifetimeCoverage(journal, other).complete, false)
})

// Reproduce the parent reporting a completed file even after its child died
// with SIGTRAP. All input streams and output files live in this temporary tree.
test('Node coverage distinguishes failed assertions, terminated subprocesses and missing child summaries', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'node-evidence-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const ci = join(cwd, 'out/ci'), files = ['a', 'b', 'c', 'd'].map(id => 'tests/integration/' + id + '.test.ts')
  mkdirSync(ci, { recursive: true })
  mkdirSync(join(cwd, 'tests/integration'), { recursive: true })
  for (const file of files) writeFileSync(join(cwd, file), '')
  writeFileSync(join(ci, 'node-integration-files.txt'), files.join('\n') + '\n')
  const identity = { commit: 'a'.repeat(40), runId: '123', attempt: '1' }
  const run = (script: string, shard = 1) => {
    const result = spawnSync(process.execPath, [resolve('scripts', script)], {
      cwd, encoding: 'utf8', env: { ...process.env, KRKR_NODE_SUITE: 'integration', KRKR_NODE_SHARD: String(shard),
        GITHUB_SHA: identity.commit, GITHUB_RUN_ID: identity.runId, GITHUB_RUN_ATTEMPT: identity.attempt },
    })
    if (result.error) throw result.error
    assert.equal(result.signal, null, result.stderr)
    return result.status
  }
  function fileReport(shard: number, mode: 'success' | 'assertion' | 'signal' | 'missing' | 'duplicate' | 'counts') {
    const name = files[shard - 1]!, file = join(cwd, name), success = mode !== 'signal' && mode !== 'assertion'
    const counts = { tests: 3, passed: success ? 3 : 2, failed: success ? 0 : 1, skipped: 0, cancelled: 0, todo: 0 }
    const child = { event: 'test:summary', data: { success, counts, file } }
    const records = [
      { event: 'reporter:started', data: identity },
      { event: 'test:enqueue', data: { name, file } },
      { event: 'test:dequeue', data: { name, file } },
      { event: 'test:complete', data: { name, file, details: { passed: success,
        error: mode === 'signal' ? { signal: 'SIGTRAP' } : undefined } } },
      ...(mode === 'missing' || mode === 'signal' ? [] : mode === 'duplicate' ? [child, child] : [child]),
      { event: 'test:summary', data: { success, counts: mode === 'counts' ? { ...counts, tests: 4, passed: 4 } : counts } },
      { event: 'reporter:finished', data: { sourceEnded: true } },
    ]
    writeFileSync(join(ci, 'node-execution-events.jsonl'),
      records.map((row, index) => JSON.stringify({ sequence: index + 1, ...row })).join('\n') + '\n')
    assert.equal(run('report-node-files.mjs', shard), mode === 'success' ? 0 : 1)
    const path = join(ci, 'node-files.json'), report = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(report.coverageComplete, mode === 'success' || mode === 'assertion')
    const target = join(cwd, 'out/node-reports/node-reports-integration-' + shard + '-of-4')
    mkdirSync(target, { recursive: true })
    copyFileSync(path, join(target, 'node-files.json'))
    writeFileSync(join(target, 'node-integration-' + shard + '-of-4-files.txt'), name + '\n')
    return report
  }
  const aggregate = (status: number) => {
    assert.equal(run('report-integration-coverage.mjs'), status)
    return JSON.parse(readFileSync(join(cwd, 'out/integration-coverage.json'), 'utf8'))
  }
  for (const shard of [1, 3, 4]) fileReport(shard, 'success')
  assert.deepEqual(fileReport(2, 'signal').unfinished, [files[1]])
  const interrupted = aggregate(1)
  assert.equal(interrupted.complete, false)
  assert.equal(interrupted.counts, undefined)
  assert.deepEqual(interrupted.missing, [files[1]])
  assert.deepEqual(fileReport(2, 'missing').unfinished, [files[1]])
  fileReport(2, 'duplicate')
  fileReport(2, 'counts')
  assert.deepEqual(fileReport(2, 'assertion').unfinished, [])
  const failed = aggregate(1)
  assert.equal(failed.complete, true)
  assert.deepEqual(failed.failed, [files[1]])
  assert.equal(failed.counts.failed, 1)
  fileReport(2, 'success')
  assert.equal(aggregate(0).counts.passed, 12)
})
