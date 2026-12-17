import { test, expect } from '../helpers/library-browser.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { launchExpected, launcherStory, sceneExpected } from '../helpers/launcher-story.ts'
import { discLaunchExpected, discSceneExpected, recordedLabel, recordedStoryBytes } from '../helpers/udf-revisions.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) for (const disc of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${disc ? 'updated WORM disc, ' : ''}configured XP3 separator and launcher messages survive a library restart and branch restore`, async ({ page }, info) => {
    test.setTimeout(120000)
    const buffer = disc ? recordedStoryBytes(binary) :
      distributionZip(Object.entries(launcherStory(binary)).map(([path, bytes]) => member(path, bytes))),
      title = (disc ? 'Recorded story ' : 'Story map ') + backend + ' ' + binary,
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
      canvas = page.locator('#stage canvas[data-window-id]'), errors: string[] = [], observations: unknown[] = [],
      { read } = kagGameControls(page, observations)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async () => {
      await expect(page.getByText('launcher-ready:menu', { exact: true })).toBeVisible({ timeout: 45000 })
      const leave = page.locator('.leave-fullscreen')
      if (await leave.isVisible()) await leave.click()
      await expect(canvas).toBeVisible()
      if (disc) {
        expect(await read('Storages.searchCD("' + recordedLabel + '")')).toBe('G')
        expect(await read('System.exePath')).toBe('file://./g/release/')
      }
      expect(await read('launchState()')).toBe(disc ? discLaunchExpected : launchExpected)
      expect(await read('routeName')).toBe('menu')
      if (binary) expect(await read('Storages.isExistentStorage(System.dataPath+"play.cjs")')).toBe('1')
    }, click = async (button: number, route: string) => {
      await canvas.scrollIntoViewIfNeeded()
      const bounds = await canvas.boundingBox()
      if (!bounds) throw new Error('Missing game window')
      await canvas.click({ position: { x: (button + 0.5) * bounds.width / 4, y: bounds.height / 2 } })
      await expect(page.getByText(`launcher-route:${button}:${route}`, { exact: true })).toBeVisible()
      expect(await read('routeState()')).toBe(disc ? discSceneExpected(route) : sceneExpected(route))
    }, stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      if (disc) await page.locator('#cdda-discs').fill('G=Story.iso')
      await page.locator('#files').setInputFiles(disc
        ? { name: 'Story.iso', mimeType: 'application/octet-stream', buffer }
        : { name: 'Story.zip', mimeType: 'application/zip', buffer })
      await ready()
      await click(0, 'east')
      await click(1, 'east')
      await click(2, 'west')
      await page.locator('#library-title').fill(title)
      await page.locator('#save-library').click()
      await expect(item).toBeVisible()
      await expect(page.locator('#cancel-library')).toBeHidden()
      await stop()
      await page.reload()
      if (disc) await page.locator('#cdda-discs').fill('H=Other.iso')
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready()
      await click(3, 'east')
      expect(errors).toEqual([])
    } finally {
      await info.attach('launcher-map', { body: JSON.stringify({ disc, binary, observations, errors }, null, 2), contentType: 'application/json' })
      await stop()
    }
  })
