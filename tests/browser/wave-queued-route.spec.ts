import { expect, test } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { concertFiles, concertScript, queuedRouteFiles } from '../helpers/wave-queued-route.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture,
  expectPhaseVoiceClosed, nativePhasePosition, observeNativePhaseMixer, openPhaseCapture } from '../helpers/web-phase-vocoder.ts'

// Play from a conditional link while paused. The alternate is selected
// after play() but before the user can save the currently queued chorus.
const stage = concertScript + String.raw`
var stageWindow=new Window();stageWindow.caption="Concert";stageWindow.setInnerSize(240,64);
var stagePanel=new Layer(stageWindow,null);stageWindow.add(stagePanel);
stagePanel.setSize(240,64);stagePanel.holdAlpha=false;stagePanel.fillRect(0,0,240,64,0xff1b2736);
stagePanel.fillRect(4,4,72,56,0xff2c5383);stagePanel.fillRect(84,4,72,56,0xff3b7757);
stagePanel.fillRect(164,4,72,56,0xff714633);
var again=Storages.isExistentStorage(concertPath);
function stageChoose(x){
 if(x<80)Debug.message("concert-save:"+concertSave());
 else if(x<160){concert.paused=false;Debug.message("concert-listening");}
 else Debug.message("concert-return:"+concertReturn());
}
stageWindow.onMouseDown=function(x,y,button,shift){if(button==0)global.stageChoose(x);};
stageWindow.visible=true;
Debug.message("concert-ready:"+int(again)+"|"+concertStart(again,true));
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: the queued chorus survives a flag switch, a paused save and a new player`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const errors: string[] = [], failures: unknown[] = []
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const game = { ...queuedRouteFiles(), ...concertFiles, 'concert.tjs': stage, 'startup.tjs': binary
        ? 'Scripts.compileStorage("concert.tjs","savedata/concert.cjs",false,true,false);Scripts.execStorage("savedata/concert.cjs");'
        : 'Scripts.execStorage("concert.tjs");' }
      const files = Object.entries(game).map(([name, source]) => ({
        name, mimeType: 'application/octet-stream',
        buffer: typeof source === 'string' ? Buffer.from(source, 'utf8') : Buffer.from(source),
      }))
      const canvas = page.locator('.game-window[aria-label="Concert"] canvas[data-window-id]')
      const click = async (x: number) => {
        const point = await pointerPixel(canvas, x, 32)
        await page.mouse.click(point.x, point.y)
      }
      const idle = 'stage.ks|1|2048|256|1|1|'
      for (const reload of [false, true]) {
        const round = reload ? 'resume' : 'start'
        try {
          if (reload) await page.reload()
          await page.locator('#files').setInputFiles(files)
          await expect(page.getByText(`concert-ready:${Number(reload)}|${idle}`, { exact: true })).toBeVisible()
          await enableGameSound(page)
          await openPhaseCapture(page)
          const held = await nativePhasePosition(page)
          expect(held.snapshot).toMatchObject({ position: 2048, status: 'play', paused: true })
          expect(held.snapshot.flags[0]).toBe(1)
          if (!reload) {
            await click(40)
            await expect(page.getByText('concert-save:' + idle, { exact: true })).toBeVisible()
          }
          await evaluate(page, 'Scripts.evalStorage(concertPath).sample', '2048')
          await evaluate(page, 'concertState()', idle)
          await beginPhaseCapture(page, .125)
          const silence = await endPhaseCapture(page)
          await attachPhaseCapture(info, round + '-paused', silence, { held })
          expect(silence.channels).toHaveLength(2)
          for (const plane of silence.channels) expect(plane.every(value => value === 0)).toBe(true)
          await evaluate(page, 'concertState()', idle)

          await beginPhaseCapture(page, 2)
          await click(120)
          await expect(page.getByText('concert-listening', { exact: true })).toBeVisible()
          const output = await endPhaseCapture(page)
          await attachPhaseCapture(info, round + '-music', output, { held, reload })
          expect(output.channels).toHaveLength(2)
          const [left, right] = output.channels
          const start = left!.findIndex(sample => sample !== 0)
          expect(start).toBeGreaterThanOrEqual(0)
          expect(left!.length - start).toBeGreaterThan(output.sampleRate * .375)
          // Ignore only the inter-phrase linear interpolation here. The
          // controlled mixer tests check those exact boundary samples.
          for (const [index, value] of [.5, .125, reload ? .25 : .5].entries()) {
            const from = start + Math.ceil(output.sampleRate * (index * .125 + .001))
            const to = start + Math.floor(output.sampleRate * ((index + 1) * .125 - .001))
            for (let i = from; i < to; i++)
              if (left![i] !== value || right![i] !== -value / 2)
                throw new Error(`${round} phrase ${index}, frame ${i - start}: ${left![i]},${right![i]}`)
          }
          const prefix = reload ? 'chorus,intro,alternate' : 'chorus,intro,chorus'
          await evaluate(page, '[concert.cues[0],concert.cues[1],concert.cues[2]].join(",")', prefix)
          await click(200)
          await expect(page.locator('#logs')).toContainText('concert-return:exit|LOBBY|0|' + prefix)
          await expectPhaseVoiceClosed(page, held.snapshot.id)
          await expect(page.locator('#logs .error')).toHaveCount(0)
        } catch (error) { failures.push(error) }
        try { await info.attach(round + '-console', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
        catch (error) { failures.push(error) }
        try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
        try {
          if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
          await expect(page.locator('#status')).toHaveText('待机')
          await expect(canvas).toHaveCount(0)
          await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
          expect(errors).toEqual([])
        } catch (error) { failures.push(error) }
        if (failures.length) break
      }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Concert bookmark or cleanup failed', { cause: failures[0] })
    })
