import assert from 'node:assert/strict'
import test from 'node:test'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { headless } from '../helpers/headless.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'
import { labelOrderExpected, labelOrderFiles, labelOrderSource } from '../helpers/wave-label-order.ts'

for (const binary of [false, true]) test(`${binary ? 'bytecode' : 'source'}: Wave named starts follow lazy native label dictionaries and play the selected looping phrase`, { timeout: 60000 }, async () => {
  const clock = new AudioClock(), output: number[][] = [[], []], failures: unknown[] = [],
    audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule }, (left, right) => {
      output[0]!.push(...left); output[1]!.push(...right)
    }, 1000), { session } = await headless({ ...labelOrderFiles(), 'label-order.tjs': labelOrderSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("label-order.tjs",System.dataPath+"label-order.cjs",false,true,false);Scripts.execStorage(System.dataPath+"label-order.cjs");'
        : 'Scripts.execStorage("label-order.tjs");' }, { audio, now: () => clock.now, schedule: clock.schedule })
  const take = async (frames: number, value: number) => {
    await settleAudioPages(audio); output.forEach((plane) => { plane.length = 0 })
    clock.advance(frames); await session.idle()
    assert.deepEqual(output, [Array(frames).fill(value), Array(frames).fill(-.125)])
  }
  try {
    await session.start()
    assert.equal(await session.evaluate('labelOrderObserve(false)'), labelOrderExpected['wave-label-before'])
    assert.equal(await session.evaluate('labelOrderObserve(true)'), labelOrderExpected['wave-label-after'])
    assert.equal(await session.evaluate('labelOrderStart()'), '1000')
    await take(20, .25)
    assert.equal(await session.evaluate('orderLabels.join(",")'), 'chorus')
    await take(2000, .25)
    assert.equal(await session.evaluate('orderLabels.join(",")'), 'chorus,chorus')
    assert.equal(await session.evaluate('orderMusic.labels.chorus.samplePosition'), '1000')
    await session.evaluate('(orderMusic.paused=true,0)')
    const paused = await session.evaluate('orderMusic.samplePosition')
    output.forEach((plane) => { plane.length = 0 }); clock.advance(120); await session.idle()
    assert.deepEqual(output, [[], []]); assert.equal(await session.evaluate('orderMusic.samplePosition'), paused)
    await session.evaluate('(orderMusic.paused=false,0)'); await take(20, .25)
    // A first lookup AFTER the paused first Play sees the native sorted
    // vector instead. It deliberately selects the independent 4..6s loop.
    assert.equal(await session.evaluate(`(function(){orderMusic.open("label-order.wav");orderMusic.paused=true;orderMusic.play();
      var labels=orderMusic.labels;orderMusic.samplePosition=labels.chorus.samplePosition;orderMusic.paused=false;
      return labels.chorus.samplePosition;})()`), '4000')
    await take(20, .5); await take(2000, .5)
    await session.evaluate('(orderMusic.stop(),0)')
    output.forEach((plane) => { plane.length = 0 }); clock.advance(20); await session.idle()
    assert.deepEqual(output, [[], []])
    if (binary) assert.equal(Buffer.from(session.exportSaves().find((file) => file.path.endsWith('/label-order.cjs'))!.bytes).toString('ascii', 0, 4), 'TJS2')
  } catch (error) { failures.push(error) }
  try {
    await session.stop(); assert.equal(clock.tasks.size, 0)
    assert(Object.values(session.inspectOwnership()).every((count) => count === 0))
  } catch (error) { failures.push(error) }
  if (failures.length === 1) throw failures[0]
  if (failures.length) throw new AggregateError(failures, 'Named Wave phrase or cleanup failed', { cause: failures[0] })
})
