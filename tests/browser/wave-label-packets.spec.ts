import { expect, test } from '@playwright/test'
import { wave } from '../helpers/audio.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'
import { attachPhaseCapture, beginPhaseCapture, closePhaseCapture, endPhaseCapture, expectPhaseVoiceClosed,
  inspectPhaseTransport, observeNativePhaseMixer, openPhaseCapture } from '../helpers/web-phase-vocoder.ts'

const names = Array.from({ length: 257 }, (_, index) => 'cue' + index)
const script = String.raw`
System.exitOnNoWindowStartup=false;
var burstMusic,burstSeen=[],burstLimit=0,burstStops=0;
class BurstMusic extends WaveSoundBuffer {
 var armed=false;
 function BurstMusic(){super.WaveSoundBuffer(null);}
 function onLabel(name){
  global.burstSeen.add(name);
  if(global.burstSeen.count==global.burstLimit){
   global.Debug.message("burst-cut:"+global.burstSeen.count);
   invalidate this;
  }
 }
 function onStatusChanged(value){
  if(!armed || value!="stop")return;
  global.burstStops++;
  global.Debug.message("burst-ended:"+global.burstSeen.count);
 }
}
function burstOpen(){
 global.burstMusic=new BurstMusic();burstMusic.open("phrase.wav");
}
function burstPlay(limit){
 if(limit){invalidate burstMusic;burstOpen();}
 burstSeen.clear();global.burstLimit=limit;global.burstStops=0;
 burstMusic.armed=true;burstMusic.play();return 1;
}
burstOpen();Debug.message("burst-ready");
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(backend + '/' + (binary ? 'bytecode' : 'source') + ' coincident Wave labels arrive in order until the script retires its player',
    async ({ page }, info) => {
      test.setTimeout(90000)
      const failures: unknown[] = [], errors: string[] = []
      page.on('pageerror', error => errors.push(error.message))
      await observeNativePhaseMixer(page)
      await page.goto('/?backend=' + backend)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) })
      try {
        await page.locator('#files').setInputFiles([
          file('startup.tjs', binary
            ? 'Scripts.compileStorage("burst.tjs",System.dataPath+"burst.cjs",false,true,false);Scripts.execStorage(System.dataPath+"burst.cjs");'
            : 'Scripts.execStorage("burst.tjs");'),
          file('burst.tjs', script),
          { name: 'phrase.wav', mimeType: 'audio/wav', buffer: Buffer.from(wave(Array(2000).fill(.25), 8000)) },
          file('phrase.wav.sli', '#2.00\n' + names.map(name => "Label {Position=400;Name='" + name + "';}\n").join('') +
            "Label {Position=2000;Name='tail';}\n"),
        ])
        await expect(page.getByText('burst-ready', { exact: true })).toBeVisible()
        await enableGameSound(page)
        await openPhaseCapture(page)
        for (const limit of [0, 129]) {
          const before = await inspectPhaseTransport(page)
          await evaluate(page, 'burstPlay(' + limit + ')', '1')
          const marker = limit ? 'burst-cut:129' : 'burst-ended:258'
          await expect(page.getByText(marker, { exact: true })).toBeVisible({ timeout: 15000 })
          // A same-port reply after the script action includes all messages
          // from the triggering quantum, even if the VM has since closed it.
          await beginPhaseCapture(page, .1)
          const capture = await endPhaseCapture(page), after = await inspectPhaseTransport(page)
          await attachPhaseCapture(info, limit ? 'burst-invalidated' : 'burst-ended', capture, { limit, before, after })
          expect(after.largestPacket).toBe(128)
          expect(after.labelPackets! - before.labelPackets!).toBe(2)
          expect(after.packedLabels! - before.packedLabels!).toBe(256)
          const events = [...capture.gapEvents!, ...capture.events].flatMap(({ message }) =>
            message.type === 'event' ? [message.event] : [])
          const labels = events.flatMap(event => event.type === 'label' ? [event] : [])
          expect(events.filter(event => event.type === 'error')).toEqual([])
          expect(labels.filter(event => event.label !== 'tail').map(event => event.label)).toEqual(names)
          expect(labels.slice(0, 257).every(event => event.snapshot.position === 400)).toBe(true)
          if (!limit) {
            expect(labels.at(-1)?.label).toBe('tail')
            expect(events.at(-1)?.type).toBe('ended')
          }
          const expected = limit ? names.slice(0, limit) : [...names, 'tail']
          await evaluate(page, 'burstSeen.join(",")==' + JSON.stringify(expected.join(',')), '1')
          await evaluate(page, 'burstStops+"|"+int(isvalid burstMusic)', limit ? '0|0' : '1|1')
          if (limit) await expectPhaseVoiceClosed(page, labels[0]!.id)
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } catch (error) { failures.push(error) }
      try { await info.attach('burst-script', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' }) }
      catch (error) { failures.push(error) }
      try { await closePhaseCapture(page) } catch (error) { failures.push(error) }
      try {
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Wave label delivery or cleanup failed', { cause: failures[0] })
    })
