import assert from 'node:assert/strict'
import test from 'node:test'
import { fillWebRandomBytes } from '../../src/backends/system/web-crypto.ts'
import type { EngineEvent } from '../../src/engine/session.ts'
import { MemorySaveStore } from '../../src/engine/ports/saves.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { initialRoutes, launchTripFiles, lockTicket, resumedRoutes, savedTrip, ticketFormat } from '../helpers/launch-trip.ts'
import { systemLaunchCases, systemLaunchSource } from '../helpers/system-launch.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected System backend')
const createRuntime = await loadHeadlessRuntime(variant)
type Dialog = Extract<EngineEvent, { type: 'system-dialog' }>

for (const binary of [false, true]) {
  const mode = variant + (binary ? '/bytecode' : '/source')
  test(mode + ' launch checks use native arguments, settings, key edges and application locks', { timeout: 60000 }, async () => {
    const { session } = await headless({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("launch.tjs","savedata/launch.cjs",false,true,false);Scripts.execStorage("savedata/launch.cjs");'
        : 'Scripts.execStorage("launch.tjs");',
      'launch.tjs': 'System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;\n' + systemLaunchSource + String.raw`
var observations=[];
${systemLaunchCases.map(row => `observations.add(systemLaunchObserve("${row.id}"));`).join('\n')}
function readEdges(){
 var current=System.getKeyState(0x20000000000041);
 System.getKeyState(66,false);
 return [current,System.getKeyState(65,false),System.getKeyState(66,false),System.getKeyState(67,false)].join("|");
}
`,
    }, { createRuntime, fillRandomBytes: fillWebRandomBytes })
    try {
      await session.start()
      assert.equal(await session.evaluate('observations.join(";")'), systemLaunchCases.map(row => row.expected).join(';'))
      session.keyState([65, 66, 67])
      assert.equal(await session.evaluate('readEdges()'), '1|0|0|1')
      assert.equal(await session.evaluate('readEdges()'), '1|0|0|0')
      assert.equal(await session.evaluate('System.exitOnWindowClose'), '0')
    } finally { await session.stop() }
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
  })

  test(mode + ' only the active launcher writes the bonus route and a new owner resumes both callers', { timeout: 60000 }, async () => {
    const files = launchTripFiles(binary), saveStore = new MemorySaveStore()
    const start = async () => {
      const f = await headless(files, { createRuntime, saveStore, fillRandomBytes: fillWebRandomBytes,
        project: { directory: '', executableDirectory: '', executable: 'krkr.exe' } })
      try { await f.session.start(); await f.session.idle() }
      catch (error) { await f.session.stop(); throw error }
      return f
    }
    const first = await start()
    const { session, events, logs } = first
    let serial = ''
    const file = (name: string) => session.exportSaves().find(row => row.path === 'savedata/' + name)?.bytes
    const input = () => events.flatMap(event => event.type === 'window-input' ? [event.input] : []).at(-1)
    const choose = async (passenger: string | null) => {
      const opening = session.evaluate('bookJourney()')
      let ended = false
      void opening.then(() => { ended = true }, () => { ended = true })
      const deadline = Date.now() + 10000
      for (;;) {
        if (ended) {
          await opening
          assert.fail('Journey returned without asking for a passenger')
        }
        const dialog = [...events].reverse().find((e): e is Dialog => e.type === 'system-dialog')?.request
        if (dialog && session.inspectOwnership().modalWaits === 1) {
          assert.equal(dialog.kind, 'input-string')
          assert.deepEqual([dialog.caption, dialog.text, dialog.value], ['Boarding pass', 'Passenger for EAST', 'Mio'])
          assert.equal(session.selectSystemDialog(dialog.id, passenger), true)
          break
        }
        assert(Date.now() < deadline, JSON.stringify({ logs, state: session.inspectOwnership() }))
        await new Promise(resolve => setTimeout(resolve, 1))
      }
      await opening
      await session.idle()
      assert.equal(session.inspectOwnership().modalScopes, 0)
    }
    try {
      assert(logs.includes('ticket-routes:' + initialRoutes), JSON.stringify(logs))
      assert.equal(input()?.gamepad?.delay, 57)
      await session.evaluate('(System.setArgument("-paddelay","4294967369"),System.setArgument("-padinterval",21),0)')
      await session.idle()
      assert.deepEqual([input()?.gamepad?.delay, input()?.gamepad?.interval], [73, 21])
      await choose(null)
      assert(logs.includes('ticket-cancelled:0'))
      assert.equal(await session.evaluate('tripTicket'), '')
      assert.equal(file('journey.kdt'), undefined)
      assert.equal(file('krkr.cfu'), undefined)
      const other = await start()
      try {
        assert(other.logs.includes('trip-in-use'))
        assert.equal(await other.session.evaluate('System.createAppLock(tripLock)'), '0')
        assert.equal(other.session.snapshot().windows?.length ?? 0, 0)
        await choose('Mio 雪')
        assert(logs.includes('ticket-saved:1|' + savedTrip), JSON.stringify(logs))
        serial = await session.evaluate('tripTicket')
        assert.match(serial, ticketFormat)
        assert.equal(await other.session.evaluate(lockTicket(serial)), '0')
        assert.equal(Buffer.from(file('journey.kdt')!).subarray(0, 8).toString('ascii'), 'KBAD100\0')
        assert.equal(Buffer.from(file('krkr.cfu')!).toString('utf8'), 'route=continue=EAST\r\n')
        assert.equal(await session.evaluate('System.getArgument("-route")'), 'opening=WEST')
        await session.evaluate('(function(){invalidate global.tripWindow;return 0;})()')
        await session.idle()
        assert.equal(session.snapshot().state, 'running')
        assert.equal(session.snapshot().windows?.length ?? 0, 0)
        assert.equal(await other.session.evaluate('System.createAppLock(tripLock)'), '0')
        assert.equal(await other.session.evaluate(lockTicket(serial)), '0')
      } finally { await other.session.stop() }
    } finally { await session.stop() }
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    const next = await start()
    try {
      assert(next.logs.includes('ticket-routes:' + resumedRoutes), JSON.stringify(next.logs))
      assert(next.logs.includes('ticket-resumed:' + savedTrip))
      assert.equal(await next.session.evaluate('tripTicket'), serial)
      assert.equal(await next.session.evaluate(lockTicket(serial)), '0')
      assert.equal(await next.session.evaluate('System.getArgument("-paddelay")'), '57')
    } finally { await next.session.stop() }
  })
}
