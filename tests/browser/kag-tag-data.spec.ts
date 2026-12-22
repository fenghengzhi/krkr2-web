import { expect, test } from '@playwright/test'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { integerStartup } from '../helpers/integer-saves.ts'
import { lanternGame, lanternRoute, tagDataFiles } from '../helpers/kag-tag-data.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { exportSystemSaves, prepareSystemPage, stopSystemPage } from '../helpers/web-system-core.ts'
import { xp3Fixture } from '../helpers/xp3-fixtures.ts'

const original = process.env.KRKR_KAG_SDK_IMPORT === '1'
for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: the lantern route in a ${original ? 'Windows' : 'Web'} bookmark survives the return from the island`,
    async ({ page }, info) => {
      test.setTimeout(90000)
      const { errors } = await prepareSystemPage(page, backend)
      const files: Record<string, string | Uint8Array> = {
        ...tagDataFiles,
        'startup.tjs': integerStartup(binary),
        'route.tjs': `var fromWindows=${original},lanternFormat="${binary ? 'b' : ''}";\n` + lanternGame,
      }
      if (original) {
        const dir = 'out/verification/native-eri/kag'
        const report = JSON.parse(await readFile(dir + '/comparison.json', 'utf8'))
        const data = await readFile(dir + '/game/tag-data-native.tjs')
        const digest = createHash('sha256').update(data).digest('hex')
        expect(report.commit).toBe(process.env.GITHUB_SHA)
        expect(report.run).toBe(process.env.GITHUB_RUN_ID)
        expect(report.routeHashes['tag-data-native']).toBe(digest)
        expect(report.results.find((row: { id: string }) => row.id === 'tag-data-native')?.found).toEqual([lanternRoute])
        files['windows-lantern.tjs'] = data
        await info.attach('windows-lantern-sha256', { body: digest, contentType: 'text/plain' })
      }
      const game = { name: 'lantern.xp3', mimeType: 'application/octet-stream',
        buffer: xp3Fixture(files, { compressed: true }).bytes }
      const canvas = page.locator('#stage canvas[data-window-id]')
      let initial: Buffer | undefined
      try {
        for (const east of original ? [true] : [false, true]) {
          if (east && !original) await page.reload()
          await page.locator('#files').setInputFiles(game)
          await expect(page.getByText('lantern-ready', { exact: true })).toBeVisible({ timeout: 25000 })
          await expect(canvas).toHaveJSProperty('width', 240)
          const point = await pointerPixel(canvas, east ? 178 : 62, 50)
          await page.mouse.click(point.x, point.y)
          const result = east ? lanternRoute : lanternRoute.replaceAll('EAST', 'WEST')
          await expect(page.getByText('lantern-1-' + result, { exact: true })).toBeVisible()
          await evaluate(page, 'lanternChoice', result)
          await expect.poll(async () => {
            const frame = await canvasPixels(canvas)
            return [62, 178].flatMap(x => {
              const offset = (frame.width * 50 + x) * 4
              return frame.rgba.slice(offset, offset + 4)
            })
          }).toEqual(east ? [100, 63, 70, 255, 255, 216, 122, 255] : [255, 151, 93, 255, 48, 88, 102, 255])
          await info.attach(east ? 'east' : 'west', { body: await canvas.screenshot(), contentType: 'image/png' })
          if (!original) {
            await page.locator('#save-format').selectOption('backup')
            const backup = await exportSystemSaves(page)
            const bytes = Buffer.from(backup.files.find(file => file.path === 'savedata/lantern.kdt')!.base64, 'base64')
            if (!east) {
              expect(bytes.length).toBeGreaterThan(0)
              initial = bytes
              await info.attach('saved-lantern', { body: bytes, contentType: 'application/octet-stream' })
            } else expect(bytes).toEqual(initial)
          }
          await expect(page.locator('#logs .error')).toHaveCount(0)
          await stopSystemPage(page, errors)
        }
      } finally {
        if (await page.locator('#stop').isEnabled()) await stopSystemPage(page, errors)
      }
    })
