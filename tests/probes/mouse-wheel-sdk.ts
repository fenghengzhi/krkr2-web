import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { wheelWindow } from '../helpers/wheel-message.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
assert.equal(process.env.RUNNER_OS, 'Windows')
const output = resolve('out/verification/native-eri/mouse-wheel'), game = resolve(output, 'game'),
  sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex'),
  save = (name: string, value: unknown) => writeFileSync(resolve(output, name), JSON.stringify(value, null, 2) + '\n'),
  startup = Buffer.from('\ufeff' + wheelWindow + String.raw`
var wheelAttempts=0;
var wheelFinish=new Timer(function(){
 if(global.wheelRows.count>=2 || ++global.wheelAttempts>=60) {
   global.wheelFinish.enabled=false;
   global.wheelRows.add("done");global.wheelRows.save("native-events.txt");System.exit();
 }
},"");wheelFinish.enabled=false;wheelFinish.interval=100;
var wheelReady=new Timer(function(){
 global.wheelReady.enabled=false;global.wheelWindow.bringToFront();
 global.wheelRoot.setCursorPos(0,0);
 [global.wheelWindow.HWND,global.wheelRoot.cursorX,global.wheelRoot.cursorY].save("native-ready.txt");
 global.wheelFinish.enabled=true;
},"");wheelReady.enabled=false;wheelReady.interval=150;wheelReady.enabled=true;
`, 'utf16le'),
  inputs = { commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT,
    startupSha256: sha(startup), driverSha256: sha(readFileSync('tests/probes/original-mouse-click.ps1')),
    point: [63, 39], delta: 120 }

if (process.argv[2] === 'prepare') {
  mkdirSync(game, { recursive: true })
  writeFileSync(resolve(game, 'startup.tjs'), startup)
  save('inputs.json', inputs)
} else {
  assert.equal(process.argv[2], 'compare')
  const json = (name: string) => JSON.parse(readFileSync(resolve(output, name), 'utf8').replace(/^\ufeff/, '')),
    sdk = json('sdk-process.json'), driver = json('input-observation.json'),
    path = resolve(game, 'native-events.txt'), bytes = existsSync(path) ? readFileSync(path) : Buffer.alloc(0),
    lines = bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8').replace(/^\ufeff/, '').trimEnd().split(/\r?\n/),
    x = driver.origin?.x + 63, y = driver.origin?.y + 39,
    expected = [`window|0|120|${x}|${y}`, `layer|0|120|${x}|${y}`, 'done']
  const errors: string[] = []
  try {
    assert.deepEqual(json('inputs.json'), inputs)
    assert(readFileSync(resolve(game, 'startup.tjs')).equals(startup))
    assert.equal(sdk.commit, inputs.commit); assert.equal(sdk.run, inputs.run); assert.equal(sdk.attempt, inputs.attempt)
    assert.equal(sdk.engineSha256, 'b1e9b84905f29489d2a9caba0c45e125c971b19f71156b0cf3f506835c18e19d')
    assert.equal(sdk.state, 'observed'); assert.equal(sdk.timedOut, false); assert.equal(sdk.exitCode, 0)
    assert.equal(driver.pid, sdk.pid); assert.equal(driver.commit, inputs.commit)
    assert.equal(driver.controlledSendInput, true); assert.equal(driver.complete, true)
    assert(Number.isInteger(x) && Number.isInteger(y) && (x !== 63 || y !== 39))
    assert.deepEqual(driver.events, [{ kind: 'point', x: 63, y: 39 }, { kind: 'wheel', sent: 1, x, y, delta: 120 }])
    assert.deepEqual(lines, expected)
  } catch (error) { errors.push(String(error)) }
  save('comparison.json', { inputs, sdk, driver, lines, expected, rawSha256: sha(bytes), errors, complete: !errors.length,
    scope: 'Windows SendInput over the owned game. Check WM_MOUSEWHEEL coordinates against GetCursorPos at 1:1 zoom. No physical wheel or DirectInput timing claim.' })
  assert.deepEqual(errors, [])
}
