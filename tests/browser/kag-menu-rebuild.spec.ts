import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { menuAccessConfigSource, menuAccessStory } from '../helpers/kag-menu-access.ts'

async function chapterFiles(name: string, script: string, binary: boolean) {
  const text = (file: string, content: string) =>
    ({ name: file, mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + content, 'utf16le') })
  const source = name + '.tjs', compiled = 'savedata/' + name + '.cjs'
  return [
    { name: 'kag3_template.xp3', mimeType: 'application/octet-stream',
      buffer: await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)) },
    text('first.ks', menuAccessStory), text('Override2.tjs', menuAccessConfigSource),
    text(source, script), text('AfterInit2.tjs', binary
      ? `Scripts.compileStorage("${source}","${compiled}",false,true,false);Scripts.execStorage("${compiled}");`
      : `Scripts.execStorage("${source}");`),
  ]
}

// The stock template owns the scenario, choices and save system. The author
// replaces a selected chapter entry in its own onClick handler.
const chapters = String.raw`
class ChapterBar extends MenuItem {
 function ChapterBar(owner,label){super.MenuItem(owner,label);}
 function __host(args*){throw new Exception("chapter host shadow");}
 function __krkrMenuInsert(args*){throw new Exception("chapter insert shadow");}
}
var chapterBar=new ChapterBar(kag,"Chapters(&Z)"),chapterActions="",chapterChecks="",missingWindow=-1;
var homeItem=new MenuItem(kag,"Home"),hillItem=new MenuItem(kag,"Hill");
var musicItem=new MenuItem(kag,"Music"),valleyItem=new MenuItem(kag,"Valley");
homeItem.group=1;hillItem.group=257;valleyItem.group=0x20000000000001;musicItem.group=2;
homeItem.radio=hillItem.radio=musicItem.radio=valleyItem.radio=true;
chapterBar.add(homeItem);chapterBar.add(hillItem);chapterBar.add(musicItem);
homeItem.checked=true;musicItem.checked=true;
var chapterCache=chapterBar.children;
kag.menu.add(chapterBar);
hillItem.onClick=function(){
 global.hillItem.checked=true;
 global.chapterChecks=[global.homeItem.checked,global.hillItem.checked,global.musicItem.checked].join("");
 global.kag.menu.remove(global.chapterBar);
 global.missingWindow=global.chapterBar.popup(0,20,30);
 global.chapterBar.remove(global.hillItem);
 (global.kag.menu.insert incontextof global.chapterBar)(global.valleyItem,0x20000000000000);
 global.kag.menu.add(global.chapterBar);
 global.chapterActions+="H";
 global.kag.process("","*chapter");
};
valleyItem.onClick=function(){
 global.valleyItem.checked=true;
 (global.kag.menu.remove incontextof global.chapterBar)(global.homeItem);
 global.chapterBar.insert(global.homeItem,0);
 global.chapterActions+="V";
 global.kag.process("","*change");
};
homeItem.onClick=function(){
 global.homeItem.checked=true;
 global.chapterActions+="T";
 global.kag.process("","*title");
};
function chapterState(){
 var entries=chapterBar.children;
 return [f.keyboardProgress,kag.currentLabel,kag.current.numLinks,kag.conductor.status,
  chapterActions,chapterChecks,missingWindow,int(entries===chapterCache),entries.count,
  entries[0].caption,entries[1].caption,entries[2].caption,homeItem.checked,valleyItem.checked,
  musicItem.checked,hillItem.group,valleyItem.group,int(hillItem.parent===null)].join("|");
}
Debug.message("chapter-menu-ready");
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a rebuilt KAG chapter menu keeps the new route and radio groups`, async ({ page }, info) => {
    test.setTimeout(120000)
    const errors: string[] = [], observations: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    const { read } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
    const canvas = page.locator('#stage canvas[data-window-id]')
    const section = page.locator('#game-menus details').filter({ has: page.locator('summary', { hasText: /^Chapters$/ }) })
    const state = async (expected: string) => {
      await expect.poll(() => read('chapterState()'), { timeout: 30000 }).toBe(expected)
      await expect(page.locator('.game-menu-popup')).toHaveCount(0)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    }
    const show = async (captions: string[], pressed: string[], keyboard = false) => {
      if (keyboard) {
        await canvas.focus()
        await expect(page.locator('#stage textarea.game-text-input')).toBeFocused()
        await page.keyboard.press('Alt+z')
      } else if (await section.getAttribute('open') === null) await section.locator(':scope > summary').click()
      await expect(section).toHaveAttribute('open', '')
      const choices = section.getByRole('button')
      await expect(choices).toHaveCount(3)
      const rows = await choices.evaluateAll(items => items.map(item => ({
        label: item.querySelector('span')!.textContent!.replace(/^● /, ''), pressed: item.getAttribute('aria-pressed'),
      })))
      observations.push({ rows })
      expect(rows).toEqual(captions.map((label, i) => ({ label, pressed: pressed[i] })))
      return choices
    }
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      await page.locator('#files').setInputFiles(await chapterFiles('chapters', chapters, binary))
      await expect(page.getByText('chapter-menu-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const fullscreen = page.locator('.leave-fullscreen')
      if (await fullscreen.isVisible()) await fullscreen.click()
      await state('0|*title|1|0|||-1|1|3|Home|Hill|Music|1|0|1|1|1|0')
      const first = await show(['Home', 'Hill', 'Music'], ['true', 'false', 'true'])
      await first.nth(1).click()
      await state('7|*checkpoint|2|0|H|011|0|1|3|Home|Music|Valley|0|0|1|1|1|1')
      const next = await show(['Valley', 'Home', 'Music'], ['false', 'false', 'true'], true)
      await expect(next.first()).toBeFocused()
      await page.keyboard.press('Enter')
      await state('99|*checkpoint|2|0|HV|011|0|1|3|Music|Valley|Home|0|1|1|1|1|1')
      const last = await show(['Home', 'Valley', 'Music'], ['false', 'true', 'true'])
      await last.first().click()
      await state('0|*title|1|0|HVT|011|0|1|3|Music|Valley|Home|1|0|1|1|1|1')
      await show(['Home', 'Valley', 'Music'], ['true', 'false', 'true'])
      await page.locator('#stop').click()
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(section).toHaveCount(0)
      await expect(canvas).toHaveCount(0)
      expect(errors).toEqual([])
    } finally {
      try {
        await info.attach('chapter-menu-rebuild', { contentType: 'application/json',
          body: JSON.stringify({ backend, binary, observations, errors, logs: await page.locator('#logs').innerText() }) })
      } finally { if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter') }
    }
  })
}

const chapterCommands = String.raw`
function shelfWrong(){throw new Exception("Unrequested chapter");}
function shelfSelected(){
 global.shelfChoices.add(32);
 Debug.message("route-list-picked");
 global.kag.process("","*chapter");
}
for(var shelfIndex=1;shelfIndex<=32;shelfIndex++){
 var shelfRow=new MenuItem(kag,"Route "+shelfIndex);
 shelf.add(shelfRow);
 shelfRow.onClick=shelfIndex==32?shelfSelected:shelfWrong;
}
function shelfState(){return [f.keyboardProgress,kag.currentLabel,kag.current.numLinks,
 kag.conductor.status,shelfChoices.join(",")].join("|");}
function saveShelf(){return kag.saveBookMarkToFile(System.dataPath+"route.kdt",false);}
function loadShelf(){return kag.loadBookMarkFromFile(System.dataPath+"route.kdt");}
Debug.message("route-list-ready");
`

const chapterListSource = String.raw`
var shelf=new MenuItem(kag,"Route list"),shelfOpen=new MenuItem(kag,"Routes"),shelfChoices=[];
kag.menu.add(shelf);shelf.visible=false;
kag.menu.add(shelfOpen);shelfOpen.shortcut="Shift+F8";
shelfOpen.onClick=function(){
 global.shelf.popup(tpmLeftAlign,20,-9999);
 Debug.message("route-list-closed");
};
` + chapterCommands

const chapterBarSource = String.raw`
var shelf=new MenuItem(kag,"Route list"),shelfOpen=new MenuItem(kag,"Routes(&Z)"),shelfChoices=[];
var shelfSave=new MenuItem(kag,"Keep route"),shelfLoad=new MenuItem(kag,"Resume route");
kag.menu.add(shelfOpen);shelfOpen.add(shelf);shelfOpen.add(shelfSave);shelfOpen.add(shelfLoad);
shelfSave.onClick=function(){Debug.message("kept-route="+global.saveShelf());};
shelfLoad.onClick=function(){Debug.message("resumed-route="+global.loadShelf());};
` + chapterCommands

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: browse the long KAG menu, save a chapter and restore it after changing routes`, async ({ page }, info) => {
    test.setTimeout(120000)
    const errors: string[] = [], observations: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.setViewportSize({ width: 860, height: 478 })
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const { read, clickLink } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
    const canvas = page.locator('#stage canvas[data-window-id]')
    const menu = page.locator('#game-menus'), list = menu.getByText('Route list', { exact: true })
    const route = (id: number) => menu.getByRole('button', { name: 'Route ' + id, exact: true })
    const state = async (expected: string) => {
      await expect(menu.locator('details[open]')).toHaveCount(0)
      await expect.poll(() => read('shelfState()'), { timeout: 30000 }).toBe(expected)
    }
    const open = async () => {
      await canvas.focus()
      await expect(page.locator('#stage textarea.game-text-input')).toBeFocused()
      await page.keyboard.press('Alt+z')
      await expect(list).toBeFocused()
      await expect(menu.locator('details[open]')).toHaveCount(1)
      await expect(page.locator('.game-menu-popup')).toHaveCount(0)
    }
    try {
      await page.locator('#files').setInputFiles(await chapterFiles('route-bar', chapterBarSource, binary))
      await expect(page.getByText('route-list-ready', { exact: true })).toBeVisible({ timeout: 45000 })
      const fullscreen = page.locator('.leave-fullscreen')
      if (await fullscreen.isVisible()) await fullscreen.click()
      await state('0|*title|1|0|')
      await open()
      await page.keyboard.press('ArrowRight')
      await expect(route(1)).toBeFocused()
      await expect(route(32)).not.toBeInViewport()
      await page.keyboard.press('PageDown')
      await expect(menu.locator('button:focus span')).toHaveText(/^Route ([2-9]|1[0-9])$/)
      await page.keyboard.press('End')
      await expect(route(32)).toBeFocused()
      await expect(route(32)).toBeInViewport({ ratio: .95 })
      await info.attach('route-bar-choice', { contentType: 'image/png', body: await page.screenshot() })
      await page.keyboard.press('Enter')
      await state('7|*checkpoint|2|0|32')
      await open()
      await page.keyboard.press('ArrowDown')
      await expect(menu.getByRole('button', { name: 'Keep route', exact: true })).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(page.getByText('kept-route=1', { exact: true })).toBeVisible()
      await expect(page.locator('#save-status')).toContainText('已保存')
      await clickLink(0, '*change')
      await state('99|*checkpoint|2|0|32')
      await open()
      await menu.getByRole('button', { name: 'Resume route', exact: true }).click()
      await expect(page.getByText('resumed-route=1', { exact: true })).toBeVisible()
      await state('7|*checkpoint|2|0|32')
      await expect(page.getByText('route-list-picked', { exact: true })).toHaveCount(1)
      await expect(page.locator('#logs .error')).toHaveCount(0)
      expect(errors).toEqual([])
    } finally {
      try {
        await info.attach('route-bar-state', { contentType: 'application/json',
          body: JSON.stringify({ backend, binary, observations, errors, logs: await page.locator('#logs').innerText() }) })
      } finally { if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter') }
    }
  })

  test(`${backend}/${binary ? 'bytecode' : 'source'}: dragging to a distant KAG chapter chooses one route and its bookmark survives reload`, async ({ page }, info) => {
    test.setTimeout(120000)
    const errors: string[] = [], observations: unknown[] = []
    page.on('pageerror', error => errors.push(error.message))
    const files = await chapterFiles('shelf', chapterListSource, binary)
    await page.setViewportSize({ width: 1024, height: 600 })
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const panel = page.locator('.game-menu-popup'), canvas = page.locator('#stage canvas[data-window-id]')
    const stop = async () => {
      if (await page.locator('#stop').isEnabled()) await page.locator('#stop').press('Enter')
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(panel).toHaveCount(0)
      await expect(canvas).toHaveCount(0)
    }
    for (const reload of [false, true]) {
      if (reload) await page.reload()
      const { read } = kagGameControls(page, observations, { firstReadTimeout: 30000 })
      const state = (expected: string) => expect.poll(() => read('shelfState()'), { timeout: 30000 }).toBe(expected)
      try {
        await page.locator('#files').setInputFiles(files)
        await expect(page.getByText('route-list-ready', { exact: true })).toBeVisible({ timeout: 45000 })
        const fullscreen = page.locator('.leave-fullscreen')
        if (await fullscreen.isVisible()) await fullscreen.click()
        await state('0|*title|1|0|')
        if (reload) {
          expect(await read('loadShelf()')).toBe('1')
          await state('7|*checkpoint|2|0|')
          await expect(page.getByText('route-list-picked', { exact: true })).toHaveCount(0)
        } else {
          await canvas.focus()
          await expect(page.locator('#stage textarea.game-text-input')).toBeFocused()
          await page.keyboard.press('Shift+F8')
          const first = panel.getByRole('button', { name: 'Route 1', exact: true })
          const last = panel.getByRole('button', { name: 'Route 32', exact: true })
          await expect(first).toBeFocused()
          await expect(last).not.toBeInViewport()
          await first.hover()
          await page.mouse.down()
          try {
            const box = await panel.boundingBox()
            await page.mouse.move(box!.x + 24, box!.y + box!.height - 10)
            await expect.poll(() => panel.evaluate(node =>
              node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(1)
            await expect(panel).toHaveAttribute('data-drag-scrolled', '')
            await expect(panel.locator('[data-drag-target]')).toHaveCount(0)
            await expect(last).toBeInViewport({ ratio: .95 })
            const route = await last.boundingBox()
            await page.mouse.move(route!.x + 32, route!.y + route!.height / 2)
            await expect(last).toHaveAttribute('data-drag-target', '')
            await expect(panel).not.toHaveAttribute('data-drag-scrolled', '')
            await info.attach('route-list-before-release', { contentType: 'image/png', body: await page.screenshot() })
          } finally { await page.mouse.up() }
          await expect(panel).toHaveCount(0)
          await expect(page.getByText('route-list-closed', { exact: true })).toHaveCount(1)
          await expect(page.getByText('route-list-picked', { exact: true })).toHaveCount(1)
          await state('7|*checkpoint|2|0|32')
          expect(await read('saveShelf()')).toBe('1')
          await expect(page.locator('#save-status')).toContainText('已保存')
        }
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        try {
          await info.attach(reload ? 'route-list-reopened' : 'route-list', { contentType: 'application/json',
            body: JSON.stringify({ backend, binary, observations, errors, logs: await page.locator('#logs').innerText() }) })
        } finally { await stop() }
      }
    }
    expect(errors).toEqual([])
  })
}
