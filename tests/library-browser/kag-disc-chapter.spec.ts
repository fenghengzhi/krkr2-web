import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { test, expect } from '../helpers/library-browser.ts'
import { chapterDisc, chapterResults, chapterSource, chapterStartup } from '../helpers/kag-disc-chapter.ts'
import { distributionZip, member } from '../helpers/deflated-distribution.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { readScreenshotPng } from '../helpers/screenshot-png.ts'

const screen = String.raw`
var desk=new Window();desk.caption="Chapter discs";desk.setInnerSize(192,80);
var pageRoot=new Layer(desk,null);desk.add(pageRoot);pageRoot.setSize(192,80);pageRoot.holdAlpha=false;
var jacket=new Layer(desk,pageRoot);desk.add(jacket);jacket.visible=false;
function paintEdition(label){
 jacket.loadImages("D:/Art.bmp");
 var color=jacket.getMainPixel(0,0);
 pageRoot.fillRect(0,0,192,80,0xff000000|color);
 pageRoot.drawText(8,10,label,0xffffff);desk.update();
}
var reopening=Storages.isExistentStorage(System.dataPath+"chapter.kdt"),turned=false;
function turnPage(){
 if(turned)return;
 if(compiledEdition){
  var pick=%[title:"Story disc",initialDir:"D:/Archive.zip>",filter:["All|*.*","Chapters|*.ks"],filterIndex:1];
  if(!Storages.selectFile(pick))return;
  var chosen=new DiscReader();
  Debug.message("chapter-picked:"+pick.filterIndex+":"+pick.name+":"+chapterSign(chosen,pick.name));
  invalidate chosen;
 }else System.inform("Insert the next chapter disc.","Story disc");
 var back=resumeChapter(),next=changeChapter();
 var slot=reopening?"reopened":saveChapter(compiledEdition);
 var restored=restoreChapter();
 global.turned=true;
 paintEdition("Chapter "+restored.charAt(0));
 Debug.message("chapter-return:"+back);
 Debug.message("chapter-change:"+next);
 Debug.message("chapter-slot:"+slot+":"+restored);
}
pageRoot.onClick=function(){global.turnPage();};
var initialChapter=enterChapter();
paintEdition("Continue from "+initialChapter.charAt(0));desk.visible=true;
Debug.message("chapter-start:"+int(reopening)+":"+initialChapter);
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: replace Story.iso while reading a called label and reopen the chapter from the library`,
    async ({ page }, info) => {
      test.setTimeout(120000)
      const first = chapterDisc('A'), second = chapterDisc('B'), failures: unknown[] = [], errors: string[] = []
      const title = 'Chapters ' + backend + ' ' + binary, observations: unknown[] = []
      const files = [
        { name: 'Game.zip', mimeType: 'application/zip', buffer: distributionZip([
          member('startup.tjs', chapterStartup(binary)), member('Fallback/priority.ks', '[sign disc=local]'),
          member('reading.tjs', chapterSource + '\nvar compiledEdition=' + Number(binary) + ';\n' + screen),
        ]) },
        { name: 'Story.iso', mimeType: 'application/octet-stream', buffer: first.buffer },
      ]
      page.on('pageerror', error => errors.push(error.message))
      await page.goto(`/?backend=${backend}`)
      test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
      const game = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
        canvas = page.locator('canvas[data-window-id]'), dialog = page.getByRole('dialog', { name: 'Story disc', exact: true })
      const message = (line: string) => page.getByText(line, { exact: true })
      const picture = async (label: string, pixel: number[]) => {
        await expect(async () => {
          const bytes = await canvas.screenshot({ timeout: 5000 }), image = readScreenshotPng(bytes)
          const index = 4 * (Math.floor(image.height * .75) * image.width + Math.floor(image.width / 2))
          expect([...image.rgba.subarray(index, index + 4)]).toEqual(pixel)
          await info.attach(label, { body: bytes, contentType: 'image/png' })
        }).toPass({ timeout: 10000 })
      }
      const slot = async () => {
        await page.locator('#save-format').selectOption('backup')
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('#export-saves').click()])
        expect(await download.failure()).toBeNull()
        const backup = JSON.parse(await readFile((await download.path())!, 'utf8')) as {
          gameId: string; files: { path: string; base64: string }[]
        }
        const file = backup.files.find(row => row.path === 'savedata/chapter.kdt')
        expect(file).toBeDefined()
        const data = Buffer.from(file!.base64, 'base64')
        if (binary) expect(data.toString('ascii', 0, 8)).toBe('KBAD100\0')
        else expect(data.toString('utf16le')).toContain('*gate')
        observations.push({ game: backup.gameId, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
        return { gameId: backup.gameId, data }
      }
      const stop = async () => {
        if (await dialog.isVisible()) await dialog.getByRole('button', { name: '停止游戏', exact: true }).click()
        else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter', { timeout: 5000 })
        await expect(page.locator('#status')).toHaveText('待机')
        await expect(canvas).toHaveCount(0)
        await expect.poll(() => page.workers().filter(worker => worker.url().includes('session.worker')).length).toBe(0)
      }
      try {
        await page.locator('#project-mode').selectOption('auto')
        await page.locator('#project-executable').fill('Game.zip')
        await page.locator('#cdda-discs').fill('D=Story.iso')
        await page.locator('#files').setInputFiles(files)
        let original: Awaited<ReturnType<typeof slot>> | undefined
        for (const revisit of [false, true]) {
          if (revisit) {
            await page.reload()
            await game.getByRole('button', { name: '启动', exact: true }).click()
          }
          await expect(message('chapter-start:' + Number(revisit) + ':' + chapterResults.enter)).toBeVisible({ timeout: 30000 })
          await picture('boot-disc-' + revisit, [51, 102, 153, 255])
          const point = await pointerPixel(canvas, 48, 40)
          await page.mouse.click(point.x, point.y)
          await expect(dialog).toBeVisible()
          const request = await dialog.getAttribute('data-request-id')
          expect(request).toBeTruthy()
          const directory = dialog.getByLabel('目录', { exact: true }), filename = dialog.getByLabel('文件名', { exact: true }),
            types = dialog.getByLabel('文件类型', { exact: true }), selector = dialog.locator('.storage-selector'),
            packed = dialog.getByRole('button', { name: 'packed.ks', exact: true }),
            bonus = dialog.getByRole('button', { name: 'priority.ks', exact: true })
          if (binary) {
            await expect(directory).toHaveValue('file://./d/archive.zip>')
            await types.selectOption('2')
            await expect(dialog.getByRole('button', { name: 'bonus.tjs', exact: true })).toHaveCount(0)
            await expect(bonus).toHaveCount(0)
            await packed.click()
            await expect(filename).toHaveValue('packed.ks')
          }
          await dialog.locator('#live-disc summary').click()
          if (binary && revisit) {
            await dialog.locator('#eject-disc').click()
            await expect(dialog.locator('#live-disc-status')).toHaveText('D 盘已弹出。')
            await expect(directory).toHaveValue('game://./')
            await expect(filename).toHaveValue('')
            await expect(packed).toHaveCount(0)
            await dialog.locator('#reset-disc').click()
            await expect(dialog.locator('#live-disc-status')).toHaveText('D 盘已恢复启动时的设置。')
            await expect(selector).toHaveAttribute('aria-busy', 'false')
            await dialog.locator('[data-directory="file://./d/"]').click()
            await dialog.locator('[data-directory="file://./d/archive.zip>"]').click()
            await packed.click()
          } else if (binary) {
            await dialog.locator('#live-disc-path').fill('missing.iso')
            await dialog.locator('#insert-disc').click()
            await expect(dialog.locator('#live-disc-status')).toContainText('missing.iso')
            await expect(packed).toBeEnabled()
            await expect(filename).toHaveValue('packed.ks')
            await expect(directory).toHaveValue('file://./d/archive.zip>')
          }
          const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.locator('#choose-live-disc').click()])
          await chooser.setFiles({ ...files[1]!, buffer: second.buffer })
          await expect(dialog.locator('#live-disc-status')).toHaveText('D 盘已换入 Story.iso')
          await expect(dialog).toHaveAttribute('data-request-id', request!)
          await expect(message('chapter-return:' + chapterResults.resume)).toHaveCount(0)
          if (binary) {
            await expect(bonus).toBeEnabled()
            await expect(directory).toHaveValue('file://./d/archive.zip>')
            await expect(types).toHaveValue('2')
            await expect(filename).toHaveValue('')
            await expect(dialog.getByRole('button', { name: 'bonus.tjs', exact: true })).toHaveCount(0)
            await info.attach('replacement-disc-choices-' + revisit, { body: await dialog.screenshot(), contentType: 'image/png' })
            await bonus.click()
            await dialog.getByRole('button', { name: '打开', exact: true }).click()
            await expect(message('chapter-picked:2:file://./d/archive.zip>priority.ks:bonus')).toBeVisible()
          } else await dialog.getByRole('button', { name: '确定', exact: true }).click()
          await expect(dialog).toBeHidden()
          await expect(message('chapter-return:' + chapterResults.resume)).toBeVisible()
          await expect(message('chapter-change:' + chapterResults.change)).toBeVisible()
          await expect(message('chapter-slot:' + (revisit ? 'reopened' : chapterResults.saved) + ':B|act.ks|*gate|0')).toBeVisible()
          await picture('inserted-disc-' + revisit, [153, 102, 51, 255])
          await expect(page.locator('#logs .error')).toHaveCount(0)
          const saved = await slot()
          if (revisit) {
            expect(saved.gameId).toBe(original!.gameId)
            expect(saved.data.equals(original!.data)).toBe(true)
          } else {
            original = saved
            await page.locator('#library-title').fill(title)
            await page.locator('#save-library').click()
            await expect(game).toBeVisible()
            await expect(page.locator('#cancel-library')).toBeHidden()
          }
          await expect(game.getByText(/· 2 个源文件 ·/)).toBeVisible()
          observations.push({ revisit, request, logs: await page.locator('#logs').innerText() })
          await stop()
        }
        expect(errors).toEqual([])
      } catch (error) { failures.push(error) }
      try {
        await info.attach('chapter-disc-results', { body: JSON.stringify({ discs: [first.item, second.item], observations,
          logs: await page.locator('#logs').innerText(), errors }), contentType: 'application/json' })
      } catch (error) { failures.push(error) }
      try { if (failures.length) await stop() } catch (error) { failures.push(error) }
      if (failures.length === 1) throw failures[0]
      if (failures.length) throw new AggregateError(failures, 'Chapter disc reading or cleanup failed', { cause: failures[0] })
    })
