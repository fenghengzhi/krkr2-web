import { test, expect, type Page } from '@playwright/test'
import { evaluate } from '../helpers/browser-expression.ts'
import { exportSystemSaves } from '../helpers/web-system-core.ts'
import { windowBookmark } from '../helpers/window-bookmark.ts'
import { observeClientStopBoundary } from '../helpers/client-stop-embedding.ts'

async function launch(page: Page, backend: string, binary: boolean, source: string, reload = false) {
  const errors: string[] = []
  const record = (error: Error) => { errors.push(error.message) }
  page.on('pageerror', record)
  if (reload) await page.reload()
  else await page.goto(`/?backend=${backend}`)
  test.skip(
    backend === 'jspi' && !(await page.evaluate(() => 'Suspending' in WebAssembly)),
    'JSPI unavailable',
  )
  const startup = binary
    ? 'Scripts.compileStorage("browser-main-window.tjs","savedata/browser-main-window.cjs",false,true,false);Scripts.execStorage("savedata/browser-main-window.cjs");'
    : 'Scripts.execStorage("browser-main-window.tjs");'
  await page.locator('#files').setInputFiles([
    { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(startup) },
    {
      name: 'browser-main-window.tjs',
      mimeType: 'text/plain',
      // Lifetime queries intentionally continue after main-window destruction.
      buffer: Buffer.from(
        'System.exitOnWindowClose=false;\n' +
          source +
          '\nDebug.message("browser-main-window-ready");',
      ),
    },
  ])
  await expect(page.getByText('browser-main-window-ready', { exact: true })).toBeVisible()
  await expect(page.locator('#evaluate')).toBeEnabled()
  return async () => {
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('#logs')).not.toContainText('Worker did not stop in time')
    await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
    page.off('pageerror', record)
    expect(errors).toEqual([])
  }
}

for (const backend of ['asyncify', 'jspi']) {
  for (const binary of [false, true]) {
    const mode = `${backend}/${binary ? 'bytecode' : 'source'}`

    test(`${mode}: closing a chapter releases its ticket before the notebook saves the route`, async ({ page }, info) => {
      test.setTimeout(90000)
      const saved = '7|seal,ticket,save'
      const readSlot = async (name: string) => {
        const backup = await exportSystemSaves(page)
        const slot = backup.files.find(file => file.path === 'savedata/window-bookmark.txt')
        expect(slot).toBeDefined()
        expect(Buffer.from(slot!.base64, 'base64').toString('utf8')).toContain(saved)
        await info.attach(name, { contentType: 'application/json', body: JSON.stringify({ gameId: backup.gameId, slot }) })
        return { gameId: backup.gameId, slot }
      }
      const reading = page.locator('.game-window[data-window-id][aria-label="Reading"]')
      let stop = await launch(page, backend, binary, windowBookmark)
      let before: Awaited<ReturnType<typeof readSlot>>
      try {
        await expect(reading).toBeVisible()
        await evaluate(page, '[opened,route,writes,chapter.__windowObjects.count].join("|")', 'new|99|0|3')
        await evaluate(page, '(System.doCompact(clIdle),route)', '99')
        await reading.getByRole('button', { name: '关闭游戏窗口', exact: true }).click()
        await expect(reading).toHaveCount(0)
        await expect(page.locator('.game-window[aria-label="Saved 7"]')).toBeVisible()
        await evaluate(page, 'readBookmark()', '1|0|0|1|1|1|' + saved)
        before = await readSlot('window-bookmark-on-close')
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await stop() }
      stop = await launch(page, backend, binary, windowBookmark, true)
      try {
        await expect(page.locator(`.game-window[aria-label="Reopened ${saved}"]`)).toBeVisible()
        await evaluate(page, 'opened+"|"+writes', saved + '|0')
        expect(await readSlot('window-bookmark-after-reload')).toEqual(before)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally { await stop() }
    })

    test(`${mode}: a disconnected game releases both hosts and restarts at its committed chapter`, async ({ page }, info) => {
      test.setTimeout(90000)
      await observeClientStopBoundary(page)
      const stop = await launch(page, backend, binary, windowBookmark)
      const saved = '7|seal,ticket,save'
      const reading = page.locator('.game-window[aria-label="Reading"]')
      await reading.getByRole('button', { name: '关闭游戏窗口', exact: true }).click()
      await expect(reading).toHaveCount(0)
      await evaluate(page, 'readBookmark()', '1|0|0|1|1|1|' + saved)
      const bookmark = async () => {
        const { gameId, files } = await exportSystemSaves(page)
        const slot = files.find(file => file.path === 'savedata/window-bookmark.txt')
        expect(Buffer.from(slot!.base64, 'base64').toString('utf8').trim()).toBe(saved)
        return { gameId, slot }
      }
      const before = await bookmark()
      const lost = await page.evaluate((binary) => {
        const control = window.clientStopBoundary
        const index = control.read().workers.findIndex(worker => worker.name.startsWith('krkr2-session-'))
        const handled = control.disconnect(index, binary ? 'error' : 'messageerror')
        return { handled, index }
      }, binary)
      expect(lost.handled).toBe(binary)
      await expect(page.locator('#status')).toHaveText('待机')
      await expect(page.locator('#save-status')).toContainText('游戏意外中断')
      await expect(page.locator('.game-window[data-window-id]')).toHaveCount(0)
      await expect(page.locator('#stop')).toBeDisabled()
      await expect(page.locator('#logs .error')).toContainText([
        binary ? 'Fixture Worker disconnected' : 'Failed to deserialize a message from the RPC worker.',
      ])
      await expect(page.locator('#logs')).not.toContainText('RPC client has been disposed')
      await expect(page.locator('#logs')).not.toContainText('Session client is disposed')
      await page.locator('#restart').click()
      try {
        await expect(page.locator(`.game-window[aria-label="Reopened ${saved}"]`)).toBeVisible()
        expect(await page.evaluate(index => window.clientStopBoundary.disconnect(index, 'error'), lost.index)).toBe(false)
        await expect(page.locator('#save-status')).not.toContainText('游戏意外中断')
        await evaluate(page, 'opened+"|"+writes', saved + '|0')
        expect(await bookmark()).toEqual(before)
      } finally { await stop() }
      const state = await page.evaluate(() => window.clientStopBoundary.read())
      await info.attach('chapter-worker-recovery', { contentType: 'application/json', body: JSON.stringify({ before, state }) })
      const sessions = state.workers.filter(worker => worker.name.startsWith('krkr2-session-'))
      expect(sessions.map(worker => worker.terminated)).toEqual([1, 1])
      expect(sessions[0]!.sent.some(request => request.operation === 'stop')).toBe(false)
      expect(sessions[1]!.sent.filter(request => request.operation === 'stop')).toHaveLength(1)
    })

    test(`${mode}: global.Window.mainWindow is a read-only identity query that does not retain its result`, async ({
      page,
    }) => {
      const stop = await launch(
        page,
        backend,
        binary,
        String.raw`
var initiallyNull=(global.Window.mainWindow===null),deaths=0,readonlyRejected=false,second=null;
class BrowserMainWindow extends Window {
  function BrowserMainWindow(){super.Window();}
  function finalize(){deaths++;}
}
var win=new BrowserMainWindow();win.caption="main-identity";win.visible=true;
function checkGuards(){
  try{global.Window.mainWindow=null;}catch(error){readonlyRejected=true;}
  second=new global.Window();second.caption="secondary-identity";second.visible=true;
  return 0;
}
function hideMain(){win.visible=false;return 0;}
function dropMain(){delete global.win;return 0;}
function dropSecond(){delete global.second;return 0;}
`,
      )
      try {
        await evaluate(page, 'initiallyNull+","+(global.Window.mainWindow===win)', '1,1')
        await evaluate(page, 'checkGuards()', '0')
        await evaluate(
          page,
          'readonlyRejected+","+(second!==win)+","+(second.mainWindow===win)+","+global.Window.mainWindow.caption',
          '1,1,1,main-identity',
        )
        await evaluate(page, 'hideMain()', '0')
        await evaluate(page, '(global.Window.mainWindow===win)+","+win.visible', '1,0')
        await evaluate(page, 'dropMain()', '0')
        await evaluate(page, '(global.Window.mainWindow===null)+","+deaths', '1,1')
        await evaluate(page, '(isvalid second)+","+second.caption', '1,secondary-identity')
        await evaluate(page, 'dropSecond()', '0')
      } finally {
        await stop()
      }
    })

    test(`${mode}: mainWindow survives a script finalizer failure and unregisters before managed cleanup`, async ({
      page,
    }) => {
      const stop = await launch(
        page,
        backend,
        binary,
        String.raw`
var trace=[],failWindow=true,caught="";
class BrowserRetryWindow extends Window {
  function BrowserRetryWindow(){super.Window();}
  function finalize(){
    trace.add("script:"+int(global.Window.mainWindow===this));
    if(failWindow)throw new global.Exception("browser-main-finalizer");
  }
}
class BrowserMainObserver {
  var owner;
  function BrowserMainObserver(window){owner=window;}
  function finalize(){
    trace.add("managed:"+int(global.Window.mainWindow===null)+":"+owner.caption+":"+int(isvalid owner));
  }
}
var win=new BrowserRetryWindow();win.caption="retry-main";win.visible=true;
var item=new BrowserMainObserver(win);win.add(item);
function rejectInvalidation(){try{invalidate win;}catch(error){caught=error.message;}return 0;}
function retryInvalidation(){failWindow=false;invalidate win;invalidate win;return 0;}
`,
      )
      try {
        await evaluate(page, 'rejectInvalidation()', '0')
        await evaluate(page, 'caught', 'browser-main-finalizer')
        await evaluate(
          page,
          '(global.Window.mainWindow===win)+","+(isvalid win)+","+(isvalid item)+","+trace.join("|")',
          '1,1,1,script:1',
        )
        await evaluate(page, 'retryInvalidation()', '0')
        await evaluate(
          page,
          '(global.Window.mainWindow===null)+","+(isvalid win)+","+(isvalid item)+","+trace.join("|")',
          '1,0,0,script:1|script:1|managed:1:retry-main:1',
        )
      } finally {
        await stop()
      }
    })

    test(`${mode}: a replacement created during managed cleanup remains the mainWindow`, async ({
      page,
    }) => {
      const stop = await launch(
        page,
        backend,
        binary,
        String.raw`
var trace=[],replacement=null;
class BrowserReplacement {
  function finalize(){
    trace.add("before:"+int(global.Window.mainWindow===null));
    replacement=new global.Window();replacement.caption="replacement-main";replacement.visible=true;
    trace.add("created:"+int(global.Window.mainWindow===replacement));
  }
}
class BrowserFollowingCleanup {
  function finalize(){trace.add("following:"+int(global.Window.mainWindow===replacement));}
}
var win=new global.Window();win.visible=true;
win.add(new BrowserReplacement());win.add(new BrowserFollowingCleanup());
function replaceMain(){invalidate win;delete global.win;return 0;}
function retireReplacement(){invalidate replacement;return 0;}
`,
      )
      try {
        await evaluate(page, 'replaceMain()', '0')
        await evaluate(page, 'trace.join("|")', 'before:1|created:1|following:1')
        await evaluate(
          page,
          '(global.Window.mainWindow===replacement)+","+replacement.caption+","+replacement.visible',
          '1,replacement-main,1',
        )
        await evaluate(page, 'retireReplacement()', '0')
        await evaluate(page, '(global.Window.mainWindow===null)+","+(isvalid replacement)', '1,0')
      } finally {
        await stop()
      }
    })
  }
}
