import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { transitionEventCases, transitionEventsSource } from '../helpers/transition-events.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: a completed transition keeps its final image until event delivery resumes`, async () => {
    const failures: unknown[] = [], { session, events } = await headless({
      'transition-events.tjs': transitionEventsSource,
      'startup.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;' + (binary
        ? 'Scripts.compileStorage("transition-events.tjs","savedata/transition-events.cjs",false,true,false);Scripts.execStorage("savedata/transition-events.cjs");'
        : 'Scripts.execStorage("transition-events.tjs");'),
    })
    try {
      await session.start()
      for (const row of transitionEventCases) {
        assert.equal(await session.evaluate(`transitionEventObserve(${JSON.stringify(row.id)})`), row.expected, row.id)
        assert.equal(session.snapshot().eventDisabled, false)
      }
      assert.equal(events.filter(event => event.type === 'log' && event.level === 'error').length, 0)
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(value => value === 0))
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Transition event delivery or cleanup failed', { cause: failures[0] })
  })
