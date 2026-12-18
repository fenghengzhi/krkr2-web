import { expect, test, type Page } from '@playwright/test'
import { wave } from '../helpers/audio.ts'
import { enableGameSound } from '../helpers/enable-game-sound.ts'

interface SoundObservation {
  context: AudioContext
  gain: GainNode
  analyser: AnalyserNode
  events: { action: string; target: string; trusted: boolean; state?: string }[]
}
type SoundWindow = Window & { soundObservation: SoundObservation }

async function observeOutput(page: Page) {
  await page.addInitScript(() => {
    const view = window as unknown as SoundWindow, events: SoundObservation['events'] = []
    for (const action of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'click']) {
      document.addEventListener(action, event => {
        const button = event.target instanceof Element && event.target.closest('button')
        if (button && button.id.startsWith('sound-')) events.push({
          action, target: button.id, trusted: event.isTrusted, state: view.soundObservation?.context.state,
        })
      }, true)
    }
    // A Wave-only game has one gain connecting the real mixer to the
    // destination. Observe the samples *after* the player's mute control.
    const createGain = AudioContext.prototype.createGain
    AudioContext.prototype.createGain = function (this: AudioContext) {
      const gain = createGain.call(this), analyser = this.createAnalyser()
      analyser.fftSize = 1024
      gain.connect(analyser)
      view.soundObservation = { context: this, gain, analyser, events }
      return gain
    }
  })
}

const readOutput = (page: Page) => page.evaluate(() => {
  const { context, gain, analyser, events } = (window as unknown as SoundWindow).soundObservation,
    data = new Float32Array(analyser.fftSize)
  analyser.getFloatTimeDomainData(data)
  return { state: context.state, time: context.currentTime, level: gain.gain.value,
    peak: data.reduce((peak, value) => Math.max(peak, Math.abs(value)), 0), events }
})
const changeDevice = (page: Page, resume: boolean) => page.evaluate(async resume => {
  const { context } = (window as unknown as SoundWindow).soundObservation
  if (resume) await context.resume()
  else await context.suspend()
  return context.state
}, resume)

for (const backend of ['asyncify', 'jspi']) for (const gesture of ['pointer', 'space'])
  test(`${backend}/${gesture}: device recovery during activation cannot mute music and explicit mute survives recovery`, async ({ page }, info) => {
    test.setTimeout(60000)
    const observations: unknown[] = [], errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await observeOutput(page)
    await page.goto(`/?backend=${backend}`)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const enable = page.locator('#sound-enable'), toggle = page.locator('#sound-toggle'),
      status = page.locator('#sound-status')
    const audible = async (stage: string) => {
      await expect(status).toHaveText('声音已开启。')
      await expect(enable).toBeHidden()
      await expect(toggle).toHaveText('静音')
      await expect.poll(async () => (await readOutput(page)).peak).toBeGreaterThan(.2)
      const value = await readOutput(page)
      expect(value.state).toBe('running')
      expect(value.level).toBe(1)
      observations.push({ stage, value })
      return value
    }
    try {
      await page.locator('#files').setInputFiles([
        { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(`
var music = new WaveSoundBuffer(null);
music.open("tone.wav"); music.looping=true; music.play();
Debug.message("sound-menu-ready");`) },
        { name: 'tone.wav', mimeType: 'audio/wav', buffer: Buffer.from(
          wave(Array.from({ length: 48000 }, (_, i) => .5 * Math.sin(i * Math.PI / 32)), 48000)) },
      ])
      await expect(page.getByText('sound-menu-ready', { exact: true })).toBeVisible()
      await enableGameSound(page)
      const before = await audible('music')
      expect(await changeDevice(page, false)).toBe('suspended')
      await expect(enable).toBeVisible()
      await enable.scrollIntoViewIfNeeded()
      if (gesture === 'pointer') {
        const box = (await enable.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
      } else {
        await enable.focus()
        await page.keyboard.down('Space')
      }
      try {
        const press = await readOutput(page)
        observations.push({ stage: 'held', value: press })
        expect(press.events.slice(before.events.length)).toContainEqual({
          action: gesture === 'pointer' ? 'pointerdown' : 'keydown',
          target: 'sound-enable', trusted: true, state: 'suspended',
        })
        expect(await changeDevice(page, true)).toBe('running')
        await expect(enable).toBeHidden()
      } finally {
        if (gesture === 'pointer') await page.mouse.up()
        else await page.keyboard.up('Space')
      }
      const recovered = await audible('returned-during-press')
      expect(recovered.events.some(event => event.action === 'click' && event.target === 'sound-toggle')).toBe(false)

      // Interrupt again, choose mute before activation, explicitly resume.
      expect(await changeDevice(page, false)).toBe('suspended')
      await expect(enable).toBeEnabled()
      await toggle.click()
      await expect(toggle).toHaveText('取消静音')
      await expect(status).toHaveText('开启后仍会保持静音。')
      const silent = await readOutput(page)
      observations.push({ stage: 'muted-before-resume', value: silent })
      expect(silent.level).toBe(0)
      expect(silent.state).toBe('suspended')
      if (gesture === 'pointer') await enable.click()
      else await enable.press('Space')
      await expect(status).toHaveText('声音已静音。')
      await expect.poll(async () => (await readOutput(page)).time).toBeGreaterThan(silent.time + .15)
      const muted = await readOutput(page)
      observations.push({ stage: 'running-muted', value: muted })
      expect(muted.state).toBe('running')
      expect(muted.level).toBe(0)
      expect(muted.peak).toBe(0)
      expect(muted.events.slice(silent.events.length)).toContainEqual({
        action: 'click', target: 'sound-enable', trusted: true, state: 'suspended',
      })
      await toggle.press('Enter')
      await audible('unmuted')
      await expect(page.locator('#logs .error')).toHaveCount(0)
      expect(errors).toEqual([])
    } finally {
      await info.attach('sound-activation', { contentType: 'application/json',
        body: JSON.stringify({ errors, observations, last: await readOutput(page).catch(String) }) })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(toggle).toBeDisabled()
      await expect(enable).toBeDisabled()
      await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
    }
  })
