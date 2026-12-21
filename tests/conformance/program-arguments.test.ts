import assert from 'node:assert/strict'
import test from 'node:test'
import { ProgramArguments } from '../../src/engine/system/program-arguments.ts'
import { parseEngineConfig } from '../../src/engine/system/config-file.ts'
import { WebAppLocks } from '../../src/backends/files/web-app-locks.ts'

test('command line edits retain lower priority rows and exact name boundaries', () => {
  const command = new ProgramArguments(new Map([['-route', 'west=main']]))
  const extras = new Map<string, string[]>()
  command.append(parseEngineConfig('route=west=other\r\nroute=east=night\r\nROUTE=loud\r\nroute=hidden\r\nempty=\r\nflag', extras), extras)
  assert.equal(command.get('-route'), 'west=main')
  assert.equal(command.get('-route=west'), 'main')
  assert.equal(command.get('-route=west=other'), 'yes')
  assert.equal(command.get('-ROUTE'), 'loud')
  assert.equal(command.get('-route=hi'), undefined)
  assert.equal(command.get('-route=hidden'), 'yes')
  assert.equal(command.get('-flag=yes'), 'yes')
  assert.equal(command.get('-empty'), '')
  assert.equal(command.get('-empty='), 'yes')
  assert.deepEqual(command.set('-route=east', 'morning'), { key: '-route', previous: 'west=main', current: 'west=main' })
  assert.equal(command.get('-route=east'), 'morning')
  command.set('-route=north', 'port=day')
  assert.equal(command.options.get('-route'), 'north=port=day')
  assert.equal(command.get('-route=north=port'), 'day')
  command.set('-route', 'quiet')
  assert.equal(command.get('-route=north'), undefined)
  command.set('-route=west', 'depart')
  assert.equal(command.get('-route=west'), 'depart')
  assert.equal(command.get('-route=west=other'), 'yes')
  command.set('-route\0more', 'bay\0other')
  assert.equal(command.get('-route\0suffix'), 'bay')
  assert.equal(command.get('-route=east'), 'morning')
})

test('a Web Lock grants one caller, supports immediate retry on a miss and releases at close', async () => {
  const calls: string[] = [], released: string[] = []
  let granted = false
  const locks = {
    async request(name: string, options: LockOptions, run: (lock: Lock | null) => Promise<void>) {
      assert.equal(options.ifAvailable, true)
      calls.push(name)
      await Promise.resolve()
      const lock = granted ? { name, mode: 'exclusive' as const } : null
      await run(lock)
      if (lock) released.push(name)
    },
  } as unknown as LockManager
  const app = new WebAppLocks('trip', locks)
  try {
    assert.equal(await app.acquire('chapter'), false)
    granted = true
    const first = app.acquire('chapter'), same = app.acquire('chapter')
    assert.deepEqual(await Promise.all([first, same]), [true, false])
    assert.equal(await app.acquire('chapter'), false)
    assert.equal(calls.length, 2)
    assert.equal(released.length, 0)
  } finally { await app.close() }
  assert.deepEqual(released, [calls[1]])
  await assert.rejects(app.acquire('chapter'), /closed/)
})
