import { setTimeout as observe } from 'node:timers/promises'
import { test, expect, nativeEvents } from '../helpers/native-activity-browser.ts'
import { audioPosition, injectAudioProbe, loadMedia } from '../helpers/media-browser.ts'
import { evaluate } from '../helpers/browser-expression.ts'

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: native background and freeze hold real audio/video positions`, async ({
    native,
    baseURL,
  }) => {
    const { page } = native
    await injectAudioProbe(page)
    const movie = await loadMedia(page, backend, baseURL)
    await evaluate(page, 'global.sentinel=91', '91')
    await native.hide()
    await expect(page.locator('#status')).toHaveText('后台已暂停')
    await expect(movie).toHaveJSProperty('paused', true)
    const audio = await audioPosition(page),
      video = await movie.evaluate((el) => (el as HTMLVideoElement).currentTime)
    await observe(350)
    expect(await audioPosition(page)).toBe(audio)
    expect(await movie.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBe(video)
    await native.freeze()
    await observe(450)
    await native.thaw()
    await expect(page.locator('#status')).toHaveText('后台已暂停')
    expect(await audioPosition(page)).toBe(audio)
    expect(await movie.evaluate((el) => (el as HTMLVideoElement).currentTime)).toBe(video)
    expect((await nativeEvents(page)).some((item) => item.event === 'freeze' && item.trusted)).toBe(
      true,
    )
    await native.show()
    await expect(movie).toHaveJSProperty('paused', false)
    await expect.poll(() => audioPosition(page)).not.toBe(audio)
    await evaluate(page, 'sentinel', '91')
    await evaluate(page, 'sound.status', 'play')
    await page.locator('#stop').click()
    await expect(page.locator('video')).toHaveCount(0)
  })

for (const backend of ['asyncify', 'jspi'])
  test(`${backend}: a suspended device recovers on real foregrounding without overriding pause or mute`,
    async ({ native, baseURL }, info) => {
      const { page } = native, observations: unknown[] = []
      await injectAudioProbe(page)
      const movie = await loadMedia(page, backend, baseURL), toggle = page.locator('#sound-toggle')
      const device = async (suspend = false) => page.evaluate(async suspend => {
        const node = (globalThis as typeof globalThis & { __audioProbe: AudioWorkletNode }).__audioProbe
        const context = node.context as AudioContext
        if (suspend) await context.suspend()
        return { state: context.state, time: context.currentTime, rate: context.sampleRate,
          movie: document.querySelector('video')?.currentTime }
      }, suspend)
      try {
        await expect(toggle).toHaveText('静音')
        await toggle.click()
        await expect(toggle).toHaveText('取消静音')
        await page.locator('#pause').click()
        await expect(page.locator('#status')).toHaveText('已暂停')
        await expect(movie).toHaveJSProperty('paused', true)
        const held = await audioPosition(page), before = await device(true)
        observations.push({ held, before })
        expect(before.state).toBe('suspended')
        await expect(page.locator('#sound-enable')).toBeEnabled()
        await expect(toggle).toHaveText('取消静音')
        await native.hide()
        const hidden = await device()
        observations.push({ hidden })
        expect(hidden.state).toBe('suspended')
        await native.show()
        await expect.poll(async () => (await device()).state).toBe('running')
        await expect(toggle).toHaveText('取消静音')
        await expect(page.locator('#status')).toHaveText('已暂停')
        await expect.poll(async () => (await device()).time).toBeGreaterThan(before.time + .1)
        const after = await device()
        observations.push({ after })
        expect(await audioPosition(page)).toBe(held)
        expect(after.movie).toBe(before.movie)
        await expect(movie).toHaveJSProperty('paused', true)

        await page.locator('#pause').click()
        await expect(page.locator('#status')).toHaveText('运行中')
        await expect(movie).toHaveJSProperty('paused', false)
        await expect.poll(() => audioPosition(page)).not.toBe(held)
        await expect.poll(async () => (await device()).movie).not.toBe(before.movie)
        await expect(toggle).toHaveText('取消静音')
        await toggle.click()
        await expect(toggle).toHaveText('静音')
        await evaluate(page, 'sound.status', 'play')
        await evaluate(page, 'movie.__videoStatus', 'play')
        observations.push({ continued: await device(), audio: await audioPosition(page) })
        const events = await nativeEvents(page)
        for (const visibility of ['hidden', 'visible'])
          expect(events.some(row => row.trusted && row.event === 'visibilitychange' && row.visibility === visibility)).toBe(true)
      } finally {
        await info.attach('audio-device-return', { body: JSON.stringify(observations), contentType: 'application/json' })
        if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
        await expect(movie).toHaveCount(0)
      }
    })
