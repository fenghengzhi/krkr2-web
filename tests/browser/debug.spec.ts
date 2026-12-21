import { test, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { evaluate } from '../helpers/browser-expression.ts'
import { nativeDebugCases, webNativeDebugSource as nativeDebugSource } from '../helpers/native-debug.ts'
async function backup(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#export-saves').click(),
  ])
  return JSON.parse(await readFile((await download.path())!, 'utf8')) as {
    files: { path: string; base64: string }[]
  }
}
for (const backend of ['asyncify', 'jspi']) {
  test(backend + ': a compiled chapter uses the native Debug class and records caught errors at the game instruction', async ({ page }, info) => {
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    const startup = 'System.exitOnNoWindowStartup=false;Debug.startLogToFile(true);' +
      'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);' +
      'Scripts.execStorage("savedata/chapter.cjs");'
    const source = nativeDebugSource + nativeDebugCases.map(({ id }) =>
      `Debug.message("${id}:"+debugNativeObserve("${id}"));`).join('\n') + '\nDebug.message("chapter-resumed");'
    await page.locator('#files').setInputFiles([
      { name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(startup) },
      { name: 'chapter.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) },
    ])
    await expect(page.getByText('chapter-resumed', { exact: true })).toBeVisible({ timeout: 30000 })
    for (const { id, expected } of nativeDebugCases)
      await expect(page.getByText(id + ':' + expected, { exact: true })).toBeVisible()
    const save = await backup(page), entry = save.files.find(file => file.path === 'savedata/krkr.console.log')
    expect(entry).toBeDefined()
    const bytes = Buffer.from(entry!.base64, 'base64'), log = bytes.toString('utf16le')
    await info.attach('native-debug-chapter.log', { body: bytes, contentType: 'application/octet-stream' })
    expect(log.match(/==== An exception occured at /g)).toHaveLength(5)
    expect(log.match(/chapter\.cjs\(1\)\[\(function\) debugNativeObserve\], VM ip = /g)).toHaveLength(5)
    expect(log).not.toContain('krkr2-web/debug.tjs')
    expect(log).toContain('chapter-resumed')
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  })

  test(backend + ': the console retains the result after more game messages than the visible history', async ({ page }, info) => {
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    await page.locator('#files').setInputFiles({
      name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(`
        System.exitOnNoWindowStartup=false;Debug.startLogToFile();
        function burst(){
          for(var i=0;i<256;i++)Debug.message("burst-row-"+i);
          return "burst-result";
        }
        Debug.message("burst-ready");
      `),
    })
    await expect(page.getByText('burst-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'burst()', 'burst-result')
    const log = page.locator('#logs p span')
    await expect(log).toHaveCount(200)
    const rows = await log.allTextContents()
    expect(rows.slice(0, -1)).toEqual(Array.from({ length: 199 }, (_, i) => 'burst-row-' + (57 + i)))
    expect(rows.at(-1)).toMatch(/^test-result-\d+:burst-result$/)
    const file = (await backup(page)).files.find(f => f.path === 'savedata/krkr.console.log')
    const saved = Buffer.from(file!.base64, 'base64').toString('utf16le')
    expect(saved.match(/burst-row-\d+/g)).toEqual(Array.from({ length: 256 }, (_, i) => 'burst-row-' + i))
    expect(saved).not.toContain('burst-result')
    await info.attach('console-burst', { body: JSON.stringify({ rows, saved }), contentType: 'application/json' })
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  })

  test(`${backend}: diagnostic-only database failures leave the game running and stopping available`, async ({
    page,
  }) => {
    await page.goto('/?backend=' + backend)
    await page
      .locator('#files')
      .setInputFiles({
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('var counter=1;Debug.message("quota-alone-ready");'),
      })
    await expect(page.getByText('quota-alone-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'counter', '1')
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('krkr2-web', 2)
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            request.result.close()
            resolve()
          }
        }),
    )
    await evaluate(page, 'Debug.startLogToFile()', '')
    await expect(page.locator('#logs')).toContainText('日志提交失败')
    await expect(page.locator('#save-status')).toContainText('仅有 1 个日志文件待写入')
    await expect(page.locator('#status')).toHaveText('运行中')
    await evaluate(page, 'counter+=1', '2')
    const saved = await backup(page)
    expect(saved.files.map((file) => file.path)).toEqual(['savedata/krkr.console.log'])
    expect(Buffer.from(saved.files[0]!.base64, 'base64').toString('utf16le')).toContain(
      'quota-alone-ready',
    )
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  })

  test(`${backend}: Debug observers and UTF-16 log files survive browser export and reload`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const files = [
      {
        name: 'startup.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from(`
Debug.logLocation="diagnostics/";
var prior=Storages.isExistentStorage("diagnostics/krkr.console.log"),seen="";
Debug.notice("important 漢");Debug.startLogToFile();
function observer(line){Scripts.execStorage("observer.tjs");Debug.message("nested");}
Debug.addLoggingHandler(observer);Debug.addLoggingHandler(observer);
Debug.message("outer",42);Debug.removeLoggingHandler(observer);
Debug.message("debug-ready");
`),
      },
      {
        name: 'observer.tjs',
        mimeType: 'text/plain',
        buffer: Buffer.from('seen=Debug.getLastLog(1);'),
      },
    ]
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles(files)
    await expect(page.getByText('debug-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'prior', '0')
    await evaluate(page, 'seen.substr(9)', 'outer, 42\r\n')
    const first = await backup(page)
    expect(first.files.map((f) => f.path)).toEqual(['diagnostics/krkr.console.log'])
    const bytes = Buffer.from(first.files[0]!.base64, 'base64'),
      text = bytes.toString('utf16le')
    expect([...bytes.subarray(0, 2)]).toEqual([255, 254])
    expect(text).toContain('! important 漢\r\n')
    expect(text).toMatch(/\d{2}:\d{2}:\d{2} nested\r\n\d{2}:\d{2}:\d{2} outer, 42\r\n/)
    expect(text).toMatch(/debug-ready\r\n$/)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await page.reload()
    await page.locator('#files').setInputFiles(files)
    await expect(page.getByText('debug-ready', { exact: true })).toBeVisible()
    await evaluate(page, 'prior', '1')
    const second = Buffer.from((await backup(page)).files[0]!.base64, 'base64')
    expect(second.subarray(0, bytes.length)).toEqual(bytes)
    expect((second.toString('utf16le').match(/debug-ready/g) ?? []).length).toBe(2)
    expect(errors).toEqual([])
  })

  test(`${backend}: an in-game layer dump reaches the console and exported UTF-16 log in the same order`, async ({ page }, info) => {
    await page.goto('/?backend=' + backend)
    test.skip(backend === 'jspi' && !await page.evaluate(() => 'Suspending' in WebAssembly), 'JSPI unavailable')
    await page.locator('#files').setInputFiles({
      name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(`
        var win=new Window(),root=new Layer(win,null),panel=new Layer(win,root);
        win.add(root);win.add(panel);win.setInnerSize(240,120);
        root.name="Chapter";root.setSize(240,120);root.fillRect(0,0,240,120,0xff112233);
        panel.name="Choice";panel.setPos(12,16,100,50);panel.type=ltOpaque;
        panel.fillRect(0,0,100,50,0xff408060);panel.visible=true;
        Debug.startLogToFile(true);
        panel.onClick=function(){global.root.dump();global.Debug.message("dump-finished");};
        win.visible=true;Debug.message("dump-ready");
      `),
    })
    await expect(page.getByText('dump-ready', { exact: true })).toBeVisible()
    const canvas = page.locator('#stage canvas[data-window-id]')
    await canvas.scrollIntoViewIfNeeded()
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()
    await canvas.click({ position: { x: box!.width / 4, y: box!.height / 3 } })
    await expect(page.getByText('dump-finished', { exact: true })).toBeVisible()
    const rows = await page.locator('#logs p span').filter({ hasText: /\(object 0x/ }).allTextContents()
    expect(rows).toHaveLength(2)
    const addresses = / \(object 0x[0-9A-F]{8}\) \(native 0x[0-9A-F]{8}\)/
    expect(rows.map(row => row.replace(addresses, ''))).toEqual([
      'Chapter (0,0)-(240,120) (240x120) visible index=0 ltOpaque',
      '  Choice (12,16)-(112,66) (100x50) visible index=0 ltOpaque',
    ])
    const log = (await backup(page)).files.find(file => file.path === 'savedata/krkr.console.log')
    expect(log).toBeDefined()
    const stored = Buffer.from(log!.base64, 'base64').toString('utf16le')
    expect(stored.split('\r\n').filter(line => line.includes('(object 0x')).map(line => line.slice(9))).toEqual(rows)
    await info.attach('chapter-layer-log', { body: stored, contentType: 'text/plain' })
    await expect(page.locator('#logs .error')).toHaveCount(0)
    await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
  })

  test(`${backend}: a failed database commit retains the primary script error and exportable log`, async ({
    page,
  }) => {
    await page.goto('/?backend=' + backend)
    await page.locator('#files').setInputFiles({
      name: 'startup.tjs',
      mimeType: 'text/plain',
      buffer: Buffer.from(
        '["original-save"].save("savedata/keep.txt");Debug.addLoggingHandler(function(line){if(line.indexOf("primary-browser-error")>=0)[line].save("savedata/observed.txt");});Debug.message("failure-ready");',
      ),
    })
    await expect(page.getByText('failure-ready', { exact: true })).toBeVisible()
    await expect(page.locator('#save-status')).toContainText('1 个存档文件，已保存')
    await page.evaluate(
      () =>
        new Promise<void>((resolve, reject) => {
          const request = indexedDB.open('krkr2-web', 2)
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            request.result.close()
            resolve()
          }
        }),
    )
    await page
      .locator('#expression')
      .fill(
        'Scripts.exec("Debug.notice(\\\"context-before-error\\\");throw new Exception(\\\"primary-browser-error\\\");")',
      )
    await page.locator('#evaluate').click()
    await expect(page.locator('#logs .error')).toContainText(['primary-browser-error'])
    await expect(page.locator('#save-status')).toContainText('1 个等待保存，另有 1 个日志文件待写入')
    const saved = await backup(page)
    expect(saved.files.map((file) => file.path).sort()).toEqual([
      'savedata/keep.txt',
      'savedata/krkr.console.log',
      'savedata/observed.txt',
    ])
    const log = Buffer.from(
      saved.files.find((f) => f.path.endsWith('.log'))!.base64,
      'base64',
    ).toString('utf16le')
    expect(log).toContain('! context-before-error')
    expect(log).toContain('primary-browser-error')
    expect((log.match(/primary-browser-error/g) ?? []).length).toBe(1)
    const original = Buffer.from(
      saved.files.find((f) => f.path.endsWith('keep.txt'))!.base64,
      'base64',
    ).toString('utf16le')
    expect(original).toContain('original-save')
    const observed = Buffer.from(
      saved.files.find((f) => f.path.endsWith('observed.txt'))!.base64,
      'base64',
    ).toString('utf16le')
    expect(observed).toContain('primary-browser-error')
  })
}
