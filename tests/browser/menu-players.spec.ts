import { expect, test } from '@playwright/test'
import type { MenuSnapshot } from '../../src/engine/scene/menus.ts'
import { buildSystemColorsEmbedding, openSystemColorsEmbedding } from '../helpers/web-system-colors.ts'

let bundle: Awaited<ReturnType<typeof buildSystemColorsEmbedding>>
test.beforeAll(async () => { bundle = await buildSystemColorsEmbedding() })

interface EmbeddedMenu {
  open(): void
  ask(): void
  active(): boolean
  replies: string[]
  names: string[]
  choices: string[]
  saved(): Promise<string>
  errors: string[]
  stop(): Promise<void>
}
declare global {
  interface Window { chapterPlayers: EmbeddedMenu[] }
}

const story = String.raw`
var book=new Window();book.caption=edition;book.setInnerSize(220,120);book.visible=true;
var artwork=new Layer(book,null);artwork.type=ltOpaque;artwork.setSize(220,120);
artwork.fillRect(0,0,220,120,0xff234567);
var chapters=new MenuItem(book,edition),intro=new MenuItem(book,"Prologue"),resumeEntry=new MenuItem(book,"Resume");
book.menu.add(chapters);chapters.add(intro);chapters.add(resumeEntry);resumeEntry.shortcut="Shift+F6";
var count=0,path="savedata/route.txt";
function selectChapter(){
 var command=chapters.popup(tpmReturnCmd,5,5);
 if(command>0){count++;[edition+":"+count].save(path,"utf-8");}
 return int(command>0);
}
function savedChapter(){return count?[].load(path,"utf-8")[0]:"empty";}
`

for (const backend of ['asyncify', 'jspi'] as const)
  test(backend + ': independent players with matching Window and popup IDs keep shortcuts, focus and chapter saves separate', async ({ page }, info) => {
    test.setTimeout(90000)
    const setup = await openSystemColorsEmbedding(page, backend, bundle)
    await page.addStyleTag({ path: 'src/app/styles.css' })
    const overlay = page.locator('.game-menu-overlay'),
      panel = (name: string) => page.locator('.game-menu-popup[aria-label="' + name + '"]'),
      open = (index: number) => page.evaluate(index => window.chapterPlayers[index]!.open(), index),
      replies = () => page.evaluate(() => window.chapterPlayers.map(book => book.replies)),
      focused = page.locator('#edition-0 .game-text-input')
    try {
      await page.evaluate(async ({ entry, backend, story }) => {
        const { createPlayer, createGameWindows, createGameMenus, createGameDialogs } = await import(entry) as {
          createPlayer: typeof import('../../src/player/create-player.ts').createPlayer
          createGameWindows: typeof import('../../src/app/game-windows.ts').createGameWindows
          createGameMenus: typeof import('../../src/app/game-menus.ts').createGameMenus
          createGameDialogs: typeof import('../../src/app/game-dialogs.ts').createGameDialogs
        }
        window.chapterPlayers = []
        for (const [index, edition] of ['Harbor', 'Summit'].entries()) {
          const stage = document.createElement('div'), canvas = document.createElement('canvas')
          stage.id = 'edition-' + index
          stage.className = 'stage'
          stage.style.cssText = 'position:relative;width:440px;height:245px;min-height:0'
          stage.append(canvas)
          document.body.append(stage)
          const errors: string[] = [], replies: string[] = [], choices: string[] = [], names: string[] = []
          const fail = (error: unknown) => { errors.push(String(error)) }
          let menu: ReturnType<typeof createGameMenus> | undefined, snapshot: MenuSnapshot = {}, id = 0
          const dialogs = createGameDialogs({
            choose: (request, value) => player.session.selectSystemDialog(request, value),
            stop: async () => { await player.stop() },
          })
          const player: ReturnType<typeof createPlayer> = createPlayer(canvas, event => {
            if (event.type === 'system-dialog') dialogs.update(event.request, event.pendingIds)
            if (event.type !== 'window-menus') return
            snapshot = event.windows[0]?.menus ?? {}
            menu?.update(snapshot)
          }, () => {}, false, {
            windows: createGameWindows(stage, canvas, () => {}),
            onSurfaceAttach(surface) {
              id = surface.windowId
              menu = createGameMenus(surface.menu, () => surface.canvas,
                (item, popup, key) => {
                  const group = snapshot.root?.children.find(entry => entry.id === snapshot.popup?.id)
                  choices.push(group?.children.find(entry => entry.id === item)?.caption ?? 'unknown')
                  void player.menuClick(item, popup, key).catch(fail)
                },
                popup => { if (!player.session.isDisposed) void player.session.menuDismiss(popup).catch(fail) },
                { active: () => player.isWindowActive(id),
                  opened: value => player.setWindowMenuActive(id, surface.surfaceEpoch, value) })
              menu.state(true, 220, 120)
              menu.update(snapshot)
            },
            onSurfaceDetach() { menu?.dispose(); menu = undefined },
            onError: fail,
          })
          window.chapterPlayers.push({
            open() { void player.session.evaluate('selectChapter()').then(value => replies.push(value), fail) },
            ask() {
              void player.session.evaluate('typeof System.inputString("Name",edition,"Rin")')
                .then(value => names.push(value), fail)
            },
            active: () => player.isWindowActive(id), replies, choices, names, errors,
            saved: () => player.session.evaluate('savedChapter()'),
            async stop() { dialogs.dispose(); await player.stop(); stage.remove() },
          })
          const source = 'var edition="' + edition + '";\n' + story
          const loaded = await player.load([
            { path: 'startup.tjs', blob: new Blob([index === 0 ? source :
              'Scripts.compileStorage("story.tjs","savedata/story.cjs",false,true,false);Scripts.execStorage("savedata/story.cjs");']) },
            { path: 'story.tjs', blob: new Blob([source]) },
          ], 'startup.tjs', backend)
          if (loaded.backend !== backend) throw new Error('Unexpected menu runtime')
        }
      }, { entry: bundle.entry, backend, story })
      await page.locator('#edition-0 canvas').focus()
      await expect(focused).toBeFocused()
      await open(0)
      await expect(panel('Harbor').getByRole('button', { name: 'Prologue' })).toBeFocused()
      await page.keyboard.press('ArrowDown')
      const selected = panel('Harbor').getByRole('button', { name: /Resume/ })
      await expect(selected).toBeFocused()
      expect(await page.evaluate(() => window.chapterPlayers[0]!.active())).toBe(true)
      await page.evaluate(() => window.chapterPlayers[1]!.ask())
      const name = page.getByRole('dialog', { name: 'Name', exact: true })
      await expect(name.getByRole('textbox')).toBeFocused()
      await expect(name).toContainText('Summit')
      await page.keyboard.press('Escape')
      await expect.poll(() => page.evaluate(() => window.chapterPlayers.map(book => book.names))).toEqual([[], ['void']])
      await expect(name).toHaveCount(0)
      await expect(selected).toBeFocused()
      expect(await replies()).toEqual([[], []])
      await open(1)
      await expect(panel('Summit').getByRole('button', { name: 'Prologue' })).toBeFocused()
      const owners = await overlay.evaluateAll(nodes => nodes.map(node => [
        node.getAttribute('data-window-id'), node.getAttribute('data-request-id')]))
      expect(owners).toHaveLength(2)
      for (const value of owners[0]!) expect(value).toMatch(/^[1-9]\d*$/)
      expect(owners[0]).toEqual(owners[1])
      expect(await page.evaluate(() => window.chapterPlayers[0]!.active())).toBe(false)
      await page.keyboard.press('Shift+F6')
      await expect.poll(replies).toEqual([[], ['1']])
      await expect(selected).toBeFocused()
      await open(1)
      await expect(panel('Summit')).toBeVisible()
      // Auto-repeat after the upper popup closes must not cancel the
      // chapter underneath. Both events are delivered by the browser.
      await page.keyboard.down('Escape')
      try {
        await expect.poll(replies).toEqual([[], ['1', '0']])
        await expect(selected).toBeFocused()
        await page.keyboard.down('Escape')
      } finally { await page.keyboard.up('Escape') }
      await expect(selected).toBeFocused()
      await page.keyboard.press('Enter')
      await expect.poll(replies).toEqual([['1'], ['1', '0']])
      await expect(overlay).toHaveCount(0)
      await expect(focused).toBeFocused()
      expect(await page.evaluate(() => window.chapterPlayers.map(book => book.choices)))
        .toEqual([['Resume'], ['Resume']])
      expect(await page.evaluate(() => Promise.all(window.chapterPlayers.map(book => book.saved()))))
        .toEqual(['Harbor:1', 'Summit:1'])

      // With focus outside both games, Escape follows the visual stack
      // without taking the user's insertion point away from the page.
      await open(0)
      await expect(panel('Harbor')).toBeVisible()
      await open(1)
      await expect(panel('Summit')).toBeVisible()
      await page.evaluate(() => {
        const editor = document.createElement('input')
        editor.id = 'host-notes'
        document.body.append(editor)
        editor.focus()
      })
      await page.keyboard.press('Escape')
      await expect.poll(replies).toEqual([['1'], ['1', '0', '0']])
      await expect(panel('Harbor')).toBeVisible()
      await expect(page.locator('#host-notes')).toBeFocused()
      await page.keyboard.press('Escape')
      await expect.poll(replies).toEqual([['1', '0'], ['1', '0', '0']])
      await expect(overlay).toHaveCount(0)
      await expect(page.locator('#host-notes')).toBeFocused()
      // Enter selects a single story even if the key remains down while
      // focus returns to another player's previously selected chapter.
      await page.locator('#edition-0 canvas').focus()
      await open(0)
      await expect(panel('Harbor').getByRole('button', { name: 'Prologue' })).toBeFocused()
      await page.keyboard.press('ArrowDown')
      await expect(selected).toBeFocused()
      await open(1)
      await expect(panel('Summit').getByRole('button', { name: 'Prologue' })).toBeFocused()
      await page.keyboard.down('Enter')
      try {
        await expect.poll(replies).toEqual([['1', '0'], ['1', '0', '0', '1']])
        await expect(selected).toBeFocused()
        await page.keyboard.down('Enter')
      } finally { await page.keyboard.up('Enter') }
      await expect(selected).toBeFocused()
      await page.keyboard.press('Escape')
      await expect.poll(replies).toEqual([['1', '0', '0'], ['1', '0', '0', '1']])
      expect(await page.evaluate(() => Promise.all(window.chapterPlayers.map(book => book.saved()))))
        .toEqual(['Harbor:1', 'Summit:2'])
      expect(setup.workers).toHaveLength(2)
    } finally {
      const result = await page.evaluate(async () => Promise.all((window.chapterPlayers ?? []).map(async book => {
        await book.stop()
        return { replies: book.replies, choices: book.choices, names: book.names, errors: book.errors }
      })))
      await info.attach('independent-chapter-menus', { contentType: 'application/json', body: JSON.stringify(result) })
      expect(result.flatMap(item => item.errors)).toEqual([])
      await expect(overlay).toHaveCount(0)
      await expect.poll(() => setup.workers.every(worker => worker.closed)).toBe(true)
      expect(setup.errors).toEqual([])
    }
  })
