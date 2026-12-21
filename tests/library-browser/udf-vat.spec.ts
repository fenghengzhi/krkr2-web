import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { test, expect } from '../helpers/library-browser.ts'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { vatImage } from '../helpers/udf-fixture.ts'
import { openRecording } from '../helpers/udf-open-recording.ts'

// Chapter lookup is relative to Data/. The sibling file must be found
// independently via the program directory at the root of the same drive.
const controls = String.raw`
var vatSibling=[].load(System.exePath+"Physical.txt").join(""),vatProgress=0;
var vatWindow=new Window();vatWindow.setInnerSize(320,80);
var vatLayer=new Layer(vatWindow,null);vatWindow.add(vatLayer);vatLayer.setSize(320,80);vatLayer.holdAlpha=false;
for(var i=0;i<4;i++)vatLayer.fillRect(i*80,0,80,80,[0xff305090,0xff307045,0xffb06030,0xff5b4680][i]);
vatLayer.onClick=function(x,y){
 var action=int(x/80);
 if(action==0)global.vatProgress=7;
 if(action==1)global.vatSave(global.vatProgress);
 if(action==2)global.vatProgress=99;
 if(action==3){
  var slot=Scripts.evalStorage(System.dataPath+"vat-slot.tjs");
  if(slot.chapter!=global.vatChapter)throw new Exception("Wrong chapter");
  global.vatProgress=slot.route;
 }
 global.Debug.message("vat-button:"+action+":"+global.vatProgress);
};
vatWindow.visible=true;vatWindow.update();Debug.message("vat-ready:"+vatChapter+":"+vatSibling);
`

for (const backend of ['asyncify', 'jspi']) for (const revision of [0x150, 0x201] as const) for (const open of [false, true])
  test(`${backend}/UDF ${revision.toString(16)}${open ? '/open 512 and padded' : ''}: reopening the disc keeps its drive root, latest chapter and bookmark`, async ({ page }, info) => {
    test.setTimeout(120000)
    const binary = revision === 0x201
    const { latest, bytes: buffer } = open ? openRecording(revision, { binary, controls, padding: 321 }) : (() => {
      const disc = vatImage(revision, binary, controls), latest = disc.versions[1]!, bytes = Buffer.alloc(latest.source.size)
      for (const [offset, value] of disc.regions) bytes.set(value, offset)
      return { latest, bytes }
    })()
    const title = 'Recorded ' + revision.toString(16) + ' ' + backend,
      item = page.locator('.library-game').filter({ has: page.getByRole('heading', { name: title, exact: true }) }),
      canvas = page.locator('#stage canvas[data-window-id]'), observations: unknown[] = [], errors: string[] = [],
      { read } = kagGameControls(page, observations)
    page.on('pageerror', error => errors.push(error.message))
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const ready = async () => {
      await expect(page.getByText('vat-ready:chapter-two:physical-two', { exact: true })).toBeVisible({ timeout: 45000 })
      const leave = page.locator('.leave-fullscreen')
      if (await leave.isVisible()) await leave.click()
      await expect(canvas).toBeVisible()
      expect(await read('[System.exePath,Storages.getFullPath("chapter.tjs"),System.dataPath,vatProgress].join("|")'))
        .toBe('file://./g/|file://./g/data/chapter.tjs|game://./savedata/|0')
      expect(await read(`Storages.searchCD("${latest.label}")`)).toBe('G')
    }, click = async (button: number, progress: number) => {
      await canvas.scrollIntoViewIfNeeded()
      const rect = await canvas.boundingBox()
      if (!rect) throw new Error('Disc game window disappeared')
      await canvas.click({ position: { x: (button + .5) * rect.width / 4, y: rect.height / 2 } })
      await expect(page.getByText(`vat-button:${button}:${progress}`, { exact: true })).toBeVisible()
      expect(await read('vatProgress')).toBe(String(progress))
    }, backup = async () => {
      await page.locator('#save-format').selectOption('backup')
      const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export-saves').click()])
      const path = await download.path()
      if (!path) throw new Error('Disc backup unavailable')
      const save = JSON.parse(await readFile(path, 'utf8')) as { gameId: string; files: { path: string; base64: string }[] }
      const slot = save.files.find(file => file.path === 'savedata/vat-slot.tjs')
      expect(slot?.base64).toBeTruthy()
      expect(save.gameId).toBeTruthy()
      if (binary) expect(Buffer.from(save.files.find(file => file.path === 'savedata/vat.cjs')!.base64, 'base64').toString('ascii', 0, 4)).toBe('TJS2')
      return { gameId: save.gameId, slot: slot!.base64 }
    }
    try {
      await page.locator('#project-mode').selectOption('auto')
      await page.locator('#cdda-discs').fill('G=Chapter.iso')
      await page.locator('#files').setInputFiles([{ name: 'Chapter.iso', mimeType: 'application/octet-stream', buffer }])
      await ready()
      await click(0, 7); await click(1, 7)
      const before = await backup()
      await click(2, 99)
      await page.locator('#library-title').fill(title)
      await page.locator('#save-library').click()
      await expect(item).toBeVisible()
      await expect(page.locator('#cancel-library')).toBeHidden()
      await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await page.reload()
      await page.locator('#cdda-discs').fill('D=Next.iso')
      await item.getByRole('button', { name: '启动', exact: true }).click()
      await ready()
      expect(await backup()).toEqual(before)
      await click(3, 7)
      expect(await read('vatLoad()')).toBe('chapter-two|7')
      expect(errors).toEqual([])
    } finally {
      await info.attach('vat-game', { body: JSON.stringify({ revision, binary, label: latest.label, observations, errors,
        anchor: open ? 512 : 256, lastVat: latest.last, padding: open ? 321 : 0,
        image: createHash('sha256').update(buffer).digest('hex') }, null, 2), contentType: 'application/json' })
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
    }
  })
