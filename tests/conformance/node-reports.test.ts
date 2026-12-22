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
  const ci = join(cwd, 'out/ci'), files = [...'abcdefghij'].map(id => 'tests/integration/' + id + '.test.ts')
  // Independently specify the assignment, including the odd middle file.
  const plans = [
    { shard: 1, indices: [0, 4, 8] }, { shard: 2, part: 1, indices: [1, 5] },
    { shard: 2, part: 2, indices: [9] }, { shard: 3, indices: [2, 6] }, { shard: 4, indices: [3, 7] },
  ]
  mkdirSync(ci, { recursive: true })
  mkdirSync(join(cwd, 'tests/integration'), { recursive: true })
  for (const file of files) writeFileSync(join(cwd, file), '')
  writeFileSync(join(ci, 'node-integration-files.txt'), files.join('\n') + '\n')
  const identity = { commit: 'a'.repeat(40), runId: '123', attempt: '1' }
  const run = (script: string, shard = 1, part?: number) => {
    const result = spawnSync(process.execPath, [resolve('scripts', script)], {
      cwd, encoding: 'utf8', env: { ...process.env, KRKR_NODE_SUITE: 'integration', KRKR_NODE_SHARD: String(shard),
        KRKR_NODE_PART: part ? String(part) : '', GITHUB_SHA: identity.commit, GITHUB_RUN_ID: identity.runId,
        GITHUB_RUN_ATTEMPT: identity.attempt },
    })
    if (result.error) throw result.error
    assert.equal(result.signal, null, result.stderr)
    return result.status
  }
  function fileReport(index: number, mode: 'success' | 'assertion' | 'signal' | 'missing' | 'duplicate' | 'counts') {
    const { shard, part, indices } = plans[index]!, names = indices.map(i => files[i]!)
    const success = mode !== 'signal' && mode !== 'assertion'
    const counts = { tests: 3, passed: success ? 3 : 2, failed: success ? 0 : 1, skipped: 0, cancelled: 0, todo: 0 }
    const total = { ...counts, tests: 3 * names.length, passed: counts.passed * names.length }
    const records = [
      { event: 'reporter:started', data: identity },
      ...names.flatMap(name => {
        const file = join(cwd, name), child = { event: 'test:summary', data: { success, counts, file } }
        return [
          { event: 'test:enqueue', data: { name, file } },
          { event: 'test:dequeue', data: { name, file } },
          { event: 'test:complete', data: { name, file, details: { passed: success,
            error: mode === 'signal' ? { signal: 'SIGTRAP' } : undefined } } },
          ...(mode === 'missing' || mode === 'signal' ? [] : mode === 'duplicate' ? [child, child] : [child]),
        ]
      }),
      { event: 'test:summary', data: { success, counts: mode === 'counts' ? { ...total, tests: 4, passed: 4 } : total } },
      { event: 'reporter:finished', data: { sourceEnded: true } },
    ]
    writeFileSync(join(ci, 'node-execution-events.jsonl'),
      records.map((row, index) => JSON.stringify({ sequence: index + 1, ...row })).join('\n') + '\n')
    assert.equal(run('report-node-files.mjs', shard, part), mode === 'success' ? 0 : 1)
    const path = join(ci, 'node-files.json'), report = JSON.parse(readFileSync(path, 'utf8'))
    assert.equal(report.coverageComplete, mode === 'success' || mode === 'assertion')
    const suffix = shard + '-of-4' + (part ? '-part-' + part + '-of-2' : '')
    const target = join(cwd, 'out/node-reports/node-reports-integration-' + suffix)
    mkdirSync(target, { recursive: true })
    copyFileSync(path, join(target, 'node-files.json'))
    writeFileSync(join(target, 'node-integration-' + suffix + '-files.txt'), names.join('\n') + '\n')
    return report
  }
  const aggregate = (status: number) => {
    assert.equal(run('report-integration-coverage.mjs'), status)
    return JSON.parse(readFileSync(join(cwd, 'out/integration-coverage.json'), 'utf8'))
  }
  for (const index of [0, 1, 3, 4]) fileReport(index, 'success')
  const missing = aggregate(1)
  assert.equal(missing.observed, 9)
  assert.equal(missing.counts, undefined)
  assert.deepEqual(missing.missing, [files[9]])
  assert.deepEqual(fileReport(2, 'signal').unfinished, [files[9]])
  const interrupted = aggregate(1)
  assert.equal(interrupted.complete, false)
  assert.equal(interrupted.counts, undefined)
  assert.deepEqual(interrupted.missing, [files[9]])
  assert.deepEqual(fileReport(2, 'missing').unfinished, [files[9]])
  fileReport(2, 'duplicate')
  fileReport(2, 'counts')
  assert.deepEqual(fileReport(2, 'assertion').unfinished, [])
  const failed = aggregate(1)
  assert.equal(failed.complete, true)
  assert.deepEqual(failed.failed, [files[9]])
  assert.equal(failed.counts.failed, 1)
  const last = fileReport(2, 'success')
  assert.equal(aggregate(0).counts.passed, 30)
  const unexpected = join(cwd, 'out/node-reports/node-reports-integration-2-of-4')
  mkdirSync(unexpected)
  assert.match(aggregate(1).errors[0].message, /Unexpected integration report/)
  rmSync(unexpected, { recursive: true })
  const directory = join(cwd, 'out/node-reports/node-reports-integration-2-of-4-part-2-of-2')
  writeFileSync(join(directory, 'node-files.json'), JSON.stringify({ ...last, part: 1 }))
  assert.deepEqual(aggregate(1).missing, [files[9]])
  // Even a plan and report that agree cannot move a file between halves.
  writeFileSync(join(directory, 'node-integration-2-of-4-part-2-of-2-files.txt'), files[5] + '\n')
  last.files[0].name = files[5]
  writeFileSync(join(directory, 'node-files.json'), JSON.stringify(last))
  assert.match(aggregate(1).errors[0].message, /File list mismatch/)
})
