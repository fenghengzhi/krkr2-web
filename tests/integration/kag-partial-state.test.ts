import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { kagPartialFiles, kagPartialExpected, kagPartialSource } from '../helpers/kag-partial-state.ts'

for (const compiled of [false, true]) {
  test(`${compiled ? 'bytecode' : 'source'}: KAG chapter bookmarks inherit their callers and resume at the selected label`, async () => {
    const setup = compiled
      ? 'Scripts.compileStorage("partial.tjs","savedata/partial.cjs",false,true,false);Scripts.execStorage("savedata/partial.cjs");'
      : 'Scripts.execStorage("partial.tjs");'
    const files = { ...kagPartialFiles, 'partial.tjs': kagPartialSource,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;' + setup }
    const { session } = await headless(files)
    let callers: Uint8Array | undefined
    try {
      await session.start()
      for (const [id, expected] of Object.entries(kagPartialExpected))
        assert.equal(await session.evaluate(`kagPartialObserve(${JSON.stringify(id)})`), expected, id)
      callers = session.exportSaves().find(file => file.path === 'partial-callers.tjs')?.bytes
      if (compiled) assert.equal(Buffer.from(session.exportSaves().find((f) => f.path === 'savedata/partial.cjs')!.bytes).toString('ascii', 0, 4), 'TJS2')
    } finally { await session.stop() }
    assert(callers?.length)
    const reopened = await headless({ ...files, 'partial-callers.tjs': callers })
    try {
      await reopened.session.start()
      assert.equal(await reopened.session.evaluate(`(function(){
        var p=new PartialStoryParser(),route=partialReplayCallers(p);invalidate p;return route;
      })()`), 'partial-inner.ks|*resume|2|resumed|middle|1|home|0')
    } finally { await reopened.session.stop() }
  })
}
