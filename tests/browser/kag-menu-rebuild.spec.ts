import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { kagGameControls } from '../helpers/kag-game-controls.ts'
import { menuAccessConfigSource, menuAccessStory } from '../helpers/kag-menu-access.ts'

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
    const text = (name: string, script: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('\ufeff' + script, 'utf16le') })
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    try {
      await page.locator('#files').setInputFiles([
        { name: 'kag3_template.xp3', mimeType: 'application/octet-stream',
          buffer: await readFile(new URL('../fixtures/compatibility/kag3_template.xp3', import.meta.url)) },
        text('first.ks', menuAccessStory), text('Override2.tjs', menuAccessConfigSource),
        text('chapters.tjs', chapters), text('AfterInit2.tjs', binary
          ? 'Scripts.compileStorage("chapters.tjs","savedata/chapters.cjs",false,true,false);Scripts.execStorage("savedata/chapters.cjs");'
          : 'Scripts.execStorage("chapters.tjs");'),
      ])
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
