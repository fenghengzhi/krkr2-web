import { test, expect } from '@playwright/test'
import { injectActivity, loadActivity } from '../helpers/activity-browser.ts'
import { injectAudioProbe, injectVideoClockProbe, attachVideoClockProbe, loadMedia } from '../helpers/media-browser.ts'

test('transport clicks survive unchanged labels being refreshed during a held press', async ({
  page,
}) => {
  await injectActivity(page)
  await loadActivity(page, 'asyncify')
  const button = page.locator('#pause')
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  const count = await page.locator('#logs p').filter({ hasText: 'activity-tick=' }).count()
  await expect
    .poll(() => page.locator('#logs p').filter({ hasText: 'activity-tick=' }).count())
    .toBeGreaterThan(count + 1)
  await page.mouse.up()
  await expect(page.locator('#status')).toHaveText('已暂停')
  await expect(button).toHaveText('继续')
  await button.click()
  await expect(page.locator('#status')).toHaveText('运行中')
  await page.locator('#stop').click()
})

test('sound toggle clicks survive AudioWorklet reports during a held press', async ({ page }, info) => {
  await injectAudioProbe(page)
  await injectVideoClockProbe(page)
  const button = page.locator('#sound-toggle'), meter = page.locator('#sound-level')
  const frames = () => meter.evaluate(el => Number(el.getAttribute('data-frames')))
  const presses: unknown[] = []
  const heldPress = async () => {
    await expect(button).toHaveText('静音')
    await expect.poll(() => meter.evaluate(el => (el as HTMLMeterElement).value)).toBeGreaterThan(0.01)
    await button.scrollIntoViewIfNeeded()
    const box = (await button.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    try {
      const before = await frames()
      await page.waitForTimeout(350)
      await expect.poll(frames).toBeGreaterThan(before)
      presses.push({ before, after: await frames(), log: await page.locator('#logs').innerText() })
      await expect(button).toHaveText('静音')
    } finally { await page.mouse.up() }
    await expect(button).toHaveText('取消静音')
    await expect(meter).toHaveJSProperty('value', 0)
    await button.click()
    await expect(button).toHaveText('静音')
    await expect.poll(() => meter.evaluate(el => (el as HTMLMeterElement).value)).toBeGreaterThan(0.01)
  }
  try {
    // A movie can take longer than the audio device to open. Exercise
    // the first reports as well as the original concurrent playback case.
    await loadMedia(page, 'asyncify', '', heldPress)
    await heldPress()
    expect(presses).toHaveLength(2)
  } finally {
    await info.attach('worklet-presses', { body: JSON.stringify({ presses, log: await page.locator('#logs').innerText() }),
      contentType: 'application/json' })
    await attachVideoClockProbe(page, info)
    if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
  }
  await expect(page.locator('#status')).toHaveText('待机')
  await expect(page.locator('video')).toHaveCount(0)
})
