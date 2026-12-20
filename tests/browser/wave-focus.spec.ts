import { test } from '@playwright/test'
import { runWaveFocus } from '../helpers/wave-focus-browser.ts'
import { runNativeWaveTabs } from '../helpers/wave-tabs.ts'

for (const backend of ['asyncify', 'jspi', 'auto']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: shipped background volume keeps music audible after switching away and restores it on return`, async ({ browserName, baseURL }, info) => {
    // Keep the browser connections that force foreground state out of this
    // test. The fixture requires trusted top-level focus and visibility events.
    test.skip(browserName === 'chromium', 'Real Chromium tab focus is verified by the same scenario in the trusted-lifecycle job')
    await runNativeWaveTabs(info, browserName, backend, binary, baseURL!)
  })

// A visible game frame loses real window focus when the reader clicks into
// the surrounding page. Keep the top-level tab checks above independent.
for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: embedded game music follows trusted focus between the story and reading notes`, async ({ page, baseURL }, info) => {
    await runWaveFocus(page, info, backend, binary, baseURL!, 'embedded-game')
  })
