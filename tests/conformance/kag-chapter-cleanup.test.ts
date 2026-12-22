import assert from 'node:assert/strict'
import test from 'node:test'
import { fromScript, list, record } from '../../src/engine/kag/data.ts'
import { KagService } from '../../src/engine/kag/service.ts'
import { scriptRecord, type HostContext, type ScriptValue } from '../../src/engine/script/runtime.ts'

const lifetime: Parameters<KagService['create']>[2] = {
  nativeLifetimeIdentifier: () => undefined,
  observe: owner => ({ ...owner, type: 'weak-object' }),
  unobserve() {},
  matchesOwner: (a, b) => a.id === b.id,
  registerNativeLifetime() {},
}
const context: HostContext = {
  retain: () => assert.fail('Unexpected reference'),
  release: () => assert.fail('Unexpected release'),
  snapshot: () => assert.fail('Unexpected snapshot'),
}

// Pause exactly at the TJS effect. Exercise both replies without relying on
// whether a particular VM propagates an exception from a script destructor.
for (const end of ['KAG.resume', 'KAG.cancel']) test(`chapter cleanup completes via ${end} after a nested load`, async () => {
  const files: Record<string, string> = { 'journey.ks': '*station\nA\n*pier\nB\n*hotel\nC\n', 'dawn.ks': '*morning\nWX\n' }
  const service = new KagService(async name => {
    assert(Object.hasOwn(files, name))
    return files[name]
  }, () => true)
  const owner = (id: number) => ({ type: 'object' as const, runtime: 1, id })
  const parser = service.create(owner(1), owner(2), lifetime)
  const other = service.create(owner(3), owner(4), lifetime)
  const request = (operation: string, ...args: ScriptValue[]) => service.host(operation, args, context, lifetime)
  const packet = async (operation: string, ...args: ScriptValue[]) => record(fromScript(await request(operation, ...args)))
  const stored = () => packet('KAG.store', parser)
  async function drive(method: string, argument?: string) {
    let step = await packet('KAG.begin', parser, method, argument)
    for (let i = 0; !step.done; i++) {
      assert(i < 40)
      const { token, kind, args } = step
      assert(typeof token === 'bigint')
      let reply: ScriptValue = undefined
      switch (kind) {
        case 'readRestoreParams': reply = scriptRecord({ macroArgStackDepth: 2n, count: 2n }); break
        case 'restoreParams': reply = 2n; break
        case 'restoreCallCount': reply = 0n; break
        case 'restoreField':
          if (list(args)[0] === 'storageName') reply = 'journey.ks'
          if (list(args)[0] === 'curLabel') reply = '*station'
          break
        case 'clearTag': case 'callback': case 'popParams': break
        default: assert.fail(`Unexpected effect ${String(kind)}`)
      }
      step = await packet('KAG.resume', parser, token, reply)
    }
    return step.value
  }
  try {
    await drive('restore')
    await drive('callLabel', '*pier')
    await drive('callLabel', '*hotel')
    assert.deepEqual(await drive('getNextTag'), { tagname: 'ch', text: 'C' })
    await drive('popMacroArgs')
    await drive('popMacroArgs')
    assert.equal((await stored()).macroArgStackDepth, 0n)
    const { kind, token, args } = await packet('KAG.begin', parser, 'clear')
    assert.equal(kind, 'clearParams')
    assert.deepEqual(args, [2n])
    assert(typeof token === 'bigint')
    const pending = await stored()
    assert.equal(pending.storageName, '')
    assert.equal(pending.curLabel, '*hotel')
    assert.equal(pending.macroArgStackDepth, 2n)
    assert.equal(list(pending.callStack).length, 2)
    await request('KAG.cancel', other, token)
    assert.equal(service.pending, 1)
    await drive('loadScenario', 'dawn.ks')
    assert.deepEqual(await drive('getNextTag'), { tagname: 'ch', text: 'W' })
    await request('KAG.interrupt', parser)
    await request(end, parser, token)
    await request('KAG.cancel', parser, token)
    assert.equal(service.pending, 0)
    await assert.rejects(request('KAG.resume', parser, token), /Stale KAG parser continuation/)
    const state = await stored()
    assert.deepEqual(state.callStack, [])
    assert.equal(state.macroArgStackDepth, 0n)
    assert.equal(state.macroArgStackBase, 0n)
    assert.equal(state.storageName, 'dawn.ks')
    assert.equal(state.curLabel, '*morning')
    assert.equal(state.curPos, 1n)
    assert.deepEqual(await drive('getNextTag'), { tagname: 'interrupt' })
    assert.deepEqual(await drive('getNextTag'), { tagname: 'ch', text: 'X' })
  } finally {
    service.clear()
  }
})
