import { test, expect, type Page } from '@playwright/test'
import { observeClientStopBoundary } from '../helpers/client-stop-embedding.ts'

const interrupted = '上次 JSPI 启动未完成'
const scene = String.raw`
System.inform("Enter the saved chapter?","Chapter shelf");
var visits=0;
if(Storages.isExistentStorage("savedata/visits.txt"))visits=int([].load("savedata/visits.txt","utf-8")[0]);
[string(++visits)].save("savedata/visits.txt","utf-8");
var story=new Window();story.caption="Visit "+visits;story.setInnerSize(240,128);
var chapter=new Layer(story,null);chapter.setSize(240,128);
chapter.fillRect(0,0,240,128,visits==1?0xff286040:0xff304080);story.visible=true;
Debug.message("chapter-visit-"+visits);
`
function files(binary: boolean) {
  const startup = binary
    ? 'Scripts.compileStorage("chapter.tjs","savedata/chapter.cjs",false,true,false);Scripts.execStorage("savedata/chapter.cjs");'
    : 'Scripts.execStorage("chapter.tjs");'
  return [startup, scene].map((source, index) => ({
    name: index ? 'chapter.tjs' : 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(source),
  }))
}
async function prepare(page: Page) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  test.skip(!await page.evaluate(() => 'Suspending' in WebAssembly && 'promising' in WebAssembly), 'JSPI unavailable')
  const dialog = page.getByRole('dialog', { name: 'Chapter shelf', exact: true })
  const prompt = async (runtime: 'JSPI' | 'ASYNCIFY') => {
    await expect(dialog).toBeVisible()
    await expect(page.locator('#runtime-info')).toContainText(runtime)
  }
  const enter = async (count: number) => {
    await dialog.getByRole('button', { name: '确定', exact: true }).click()
    await expect(page.getByText(`chapter-visit-${count}`, { exact: true })).toBeVisible()
    await expect(page.locator('#evaluate')).toBeEnabled()
    await expect(page.locator('#save-status')).toContainText('已保存')
    await expect(page.locator('.game-window-title')).toHaveText('Visit ' + count)
  }
  const stop = async () => {
    if (await dialog.isVisible()) await dialog.getByRole('button', { name: '停止游戏', exact: true }).click()
    else if (await page.locator('#stop').isEnabled()) await page.locator('#stop').click()
    await expect(page.locator('#status')).toHaveText('待机')
    await expect(page.locator('.game-window,.game-text-input,dialog[open]')).toHaveCount(0)
    expect(errors).toEqual([])
  }
  return { dialog, prompt, enter, stop }
}

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: an interrupted script only changes the next automatic launch, Stop never does`, async ({ page }, info) => {
    test.setTimeout(90000)
    await observeClientStopBoundary(page)
    const game = await prepare(page), failures: unknown[] = []
    try {
      await page.locator('#files').setInputFiles(files(binary))
      await game.prompt('JSPI')
      await game.stop()
      await page.locator('#restart').click()
      await game.prompt('JSPI')
      const lost = await page.evaluate(binary => {
        const control = window.clientStopBoundary, workers = control.read().workers
        const index = workers.findIndex(worker => worker.name.startsWith('krkr2-session-') && !worker.terminated)
        return control.disconnect(index, binary ? 'error' : 'messageerror')
      }, binary)
      expect(lost).toBe(binary)
      await expect(page.locator('#logs .error')).toContainText([
        binary ? 'Fixture Worker disconnected' : 'Failed to deserialize a message from the RPC worker.',
      ])
      await expect(game.dialog).toHaveCount(0)
      await expect(page.locator('#restart')).toBeEnabled()
      await expect(page.locator('#stop')).toBeDisabled()
      await expect(page.locator('#logs')).not.toContainText('chapter-visit-')
      await expect(page.locator('#logs')).not.toContainText(interrupted)

      await page.locator('#restart').click()
      await game.prompt('ASYNCIFY')
      await expect(page.locator('#backend')).toHaveValue('auto')
      await expect(page.locator('#logs')).toContainText(interrupted)
      await game.enter(1)
      await game.stop()
      await page.locator('#clear-log').click()
      await page.locator('#restart').click()
      await game.prompt('JSPI')
      await game.enter(2)
      await expect(page.locator('#logs')).not.toContainText(interrupted)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } catch (error) { failures.push(error) }
    try { await game.stop() } catch (error) { failures.push(error) }
    try {
      const state = await page.evaluate(() => window.clientStopBoundary.read())
      await info.attach('startup-workers', { contentType: 'application/json', body: JSON.stringify(state) })
      const sessions = state.workers.filter(worker => worker.name.startsWith('krkr2-session-'))
      expect(sessions.map(worker => worker.terminated)).toEqual([1, 1, 1, 1])
      expect(sessions.map(worker => worker.sent.filter(call => call.operation === 'start').length)).toEqual([1, 1, 1, 1])
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Startup recovery or cleanup failed', { cause: failures[0] })
  })

test('an exception from a running startup script is reported once and leaves automatic selection unchanged', async ({ page }) => {
  test.setTimeout(60000)
  const game = await prepare(page)
  const source = 'System.inform("Try to load a chapter","Chapter shelf");' +
    'Debug.message("chapter-entry-ran");throw new Exception("chapter-script-fault");'
  await page.locator('#files').setInputFiles({ name: 'startup.tjs', mimeType: 'text/plain', buffer: Buffer.from(source) })
  await game.prompt('JSPI')
  await game.dialog.getByRole('button', { name: '确定', exact: true }).click()
  await expect(page.locator('#logs')).toContainText('chapter-script-fault')
  await expect(page.locator('#restart')).toBeEnabled()
  await expect(page.locator('#stop')).toBeDisabled()
  await expect(page.getByText('chapter-entry-ran', { exact: true })).toHaveCount(1)
  await page.locator('#restart').click()
  try {
    await game.prompt('JSPI')
    await expect(page.locator('#logs')).not.toContainText(interrupted)
  } finally { await game.stop() }
})

test('a failed JSPI module allows automatic launch before game code runs, while explicit JSPI still fails', async ({ page }) => {
  test.setTimeout(60000)
  let attempts = 0
  await page.context().route('**/wasm/tjs-jspi-*.mjs*', async route => {
    attempts++
    await route.fulfill({ contentType: 'text/javascript', headers: { 'cache-control': 'no-store' },
      body: 'export default async function(){return WebAssembly.compile(new Uint8Array([0]));}' })
  })
  const game = await prepare(page)
  await page.locator('#backend').selectOption('jspi')
  await page.locator('#files').setInputFiles(files(false))
  await expect(page.locator('#logs .error')).not.toHaveCount(0)
  await expect(page.locator('#restart')).toBeEnabled()
  await expect(page.locator('#stop')).toBeDisabled()
  await expect(game.dialog).toHaveCount(0)
  expect(attempts).toBe(1)
  await page.locator('#clear-log').click()
  await page.locator('#backend').selectOption('auto')
  await page.locator('#restart').click()
  try {
    await game.prompt('ASYNCIFY')
    await expect(page.locator('#logs')).toContainText('JSPI 模块载入失败（CompileError）')
    await expect(page.locator('#logs')).not.toContainText(interrupted)
    await game.enter(1)
    await expect(page.locator('#logs .error')).toHaveCount(0)
    expect(attempts).toBe(2)
  } finally { await game.stop() }
})
