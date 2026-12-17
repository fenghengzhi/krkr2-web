import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { releaseCases, releaseExpected, releaseSource } from '../probes/tag-release.ts'

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') +
  ': dictionary payloads finalize at the stock register reuse or compact boundary', async () => {
  // Run independently of the larger KAG suite so a failed chapter import
  // cannot prevent the same call-depth lifecycle controls from running.
  const { session } = await headless({
    'release.tjs': releaseSource,
    'startup.tjs': 'System.exitOnNoWindowStartup=false;' + (binary
      ? 'Scripts.compileStorage("release.tjs",System.dataPath+"release.cjs",false,true,false);Scripts.execStorage(System.dataPath+"release.cjs");'
      : 'Scripts.execStorage("release.tjs");'),
  })
  try {
    await session.start()
    const rows: [string, string][] = []
    for (const id of releaseCases) rows.push([id, await session.evaluate(`tagReleaseSample("${id}")`)])
    assert.deepEqual(Object.fromEntries(rows), releaseExpected)
  } finally { await session.stop() }
  assert.equal(session.snapshot().handles, 0)
  assert(Object.values(session.inspectOwnership()).every(count => count === 0))
})
