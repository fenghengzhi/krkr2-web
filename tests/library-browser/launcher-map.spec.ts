import { test, expect } from '../helpers/library-browser.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { kanaDistribution, kanaEdition, kanaLauncher, storyDistribution, storyEdition, trialEdition } from '../helpers/edition-story.ts'
import { launchExpected, launcherStory, sceneExpected } from '../helpers/launcher-story.ts'
import { discLaunchExpected, discSceneExpected, recordedLabel, recordedStoryBytes } from '../helpers/udf-revisions.ts'
import { sessionLabel, sessionStory } from '../helpers/udf-sessions.ts'

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) for (const kind of ['zip', 'disc', 'editions', 'sessions', 'anthology', 'kana']) {
  const sessions = kind === 'sessions', disc = kind === 'disc' || sessions, anthology = kind === 'anthology',
    kana = kind === 'kana', editions = kind === 'editions' || anthology || kana, multiple = kana || editions && binary
  test(`${backend}/${binary ? 'bytecode' : 'source'}: ${sessions ? 'multi-session UDF disc, ' : disc ? 'updated WORM disc, ' : anthology ? 'four ZIP levels, ' : kana ? 'decomposed Japanese launcher and editions, ' : editions ? 'nested ZIP editions, ' : ''}configured XP3 separator and launcher messages survive a library restart and branch restore`, async ({ page }, info) => {
    test.setTimeout(multiple ? 200000 : 120000)
    const update = sessions ? sessionStory(binary, binary ? 'DAOX' : 'CCD', binary) : undefined,
      bundle = kana ? kanaDistribution(binary) : editions ? storyDistribution(binary, multiple, anthology) : undefined,
      editionPath = (trial = false) => bundle!.prefix + '>' + (kana ? kanaEdition(trial) : trial ? trialEdition : storyEdition),
      selectEdition = (trial = false) => kana ? editionPath(trial).normalize('NFC') + '>' + kanaLauncher : editionPath(trial),
      title = (sessions ? 'Appended story ' : disc ? 'Recorded story ' : editions ? 'Edition story ' : 'Story map ') + backend + ' ' + binary,
      item = (name: string) => page.locator('.library-game').filter({ has: page.getByRole('heading', { name, exact: true }) }),
      input = update?.files ?? (disc ? { name: 'Story.iso', mimeType: 'application/octet-stream', buffer: recordedStoryBytes(binary) }
        : { name: bundle?.name ?? 'Story.zip', mimeType: 'application/zip',
          buffer: bundle?.bytes ??
            distributionZip(Object.entries(launcherStory(binary)).map(([path, bytes]) => member(path, bytes))) }),
      canvas = page.locator('#stage canvas[data-window-id]'), errors: string[] = [], observations: unknown[] = [],
      { read } = kagGameControls(page, observations)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async (trial = false) => {
      await expect(page.getByText('launcher-ready:menu', { exact: true })).toBeVisible({ timeout: 45000 })
      const leave = page.locator('.leave-fullscreen')
      if (await leave.isVisible()) await leave.click()
      await expect(canvas).toBeVisible()
      if (disc) {
        expect(await read('Storages.searchCD("' + (update ? sessionLabel : recordedLabel) + '")')).toBe('G')
        if (update) expect(await read('Storages.searchCD("ORIGINAL")')).toBe('')
        expect(await read('System.exePath')).toBe('file://./g/release/')
      }
      if (editions) {
        await expect(page.locator('#project-status')).toContainText(editionPath(trial))
        expect(await read('Storages.isExistentStorage("game://./collection-only.tjs")')).toBe('0')
        expect(await read('Scripts.evalStorage(System.exePath+"edition.tjs")')).toBe(trial ? 'trial' : 'full')
        expect(await read('Storages.isExistentStorage("game://./wrapper-only.tjs")')).toBe('0')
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
    }, store = async (name: string) => {
      await page.locator('#library-title').fill(name)
      await page.locator('#save-library').click()
      await expect(item(name)).toBeVisible()
      if (editions) await expect(item(name)).toContainText(editionPath(name !== title))
      await expect(page.locator('#cancel-library')).toBeHidden()
    }, stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      if (disc) await page.locator('#cdda-discs').fill('G=' + (update?.path ?? 'Story.iso'))
      if (update && binary) await page.locator('#project-executable').fill(update.path)
      if (multiple && !anthology) await page.locator('#project-executable').fill(selectEdition())
      await page.locator('#files').setInputFiles(input)
      if (multiple && anthology) {
        const choices = page.locator('#distribution-choices')
        await expect(choices.getByRole('button', { name: editionPath(true), exact: true })).toBeVisible()
        await expect(page.locator('#files')).toHaveValue('')
        await choices.getByRole('button', { name: editionPath(), exact: true }).click()
        await expect(page.locator('#project-executable')).toHaveValue(editionPath())
        await expect(choices.getByRole('button')).toHaveCount(0)
      }
      await ready()
      await click(0, 'east')
      await click(1, 'east')
      await click(2, 'west')
      await store(title)
      await stop()
      await page.reload()
      if (multiple) {
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#project-executable').fill(selectEdition(true))
        await page.locator('#files').setInputFiles(input)
        await ready(true)
        expect(await read('Storages.isExistentStorage(System.dataPath+"route.kdt")')).toBe('0')
        await click(2, 'west')
        await click(1, 'west')
        await store(title + ' trial')
        await stop()
        await page.reload()
      }
      if (disc) await page.locator('#cdda-discs').fill('H=Other.iso')
      if (editions) {
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#project-executable').fill(selectEdition(true))
      }
      await item(title).getByRole('button', { name: '启动', exact: true }).click()
      await ready()
      await click(3, 'east')
      if (multiple) {
        await stop()
        await page.reload()
        await item(title + ' trial').getByRole('button', { name: '启动', exact: true }).click()
        await ready(true)
        await click(3, 'west')
      }
      expect(errors).toEqual([])
    } finally {
      const beforeStop = await page.locator('#status, #project-status, #logs').allTextContents().catch(() => [])
      await info.attach('launcher-map', { body: JSON.stringify({ kind, disc, binary, observations, errors, beforeStop }, null, 2),
        contentType: 'application/json' })
      await stop()
    }
  })
}
