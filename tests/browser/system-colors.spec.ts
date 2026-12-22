import { expect, test } from '@playwright/test'
import { losePaletteCanvas, restorePaletteCanvas } from '../helpers/palette-loss.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { readScreenshotPng } from '../helpers/screenshot-png.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import {
  systemColorExpectedRows,
  systemColorPalette,
  systemColorsScript,
} from '../helpers/system-colors-script.ts'
import {
  observeSystemEmbeddingAcquisitions,
  prepareSystemPage,
  stopSystemPage,
  systemFiles,
} from '../helpers/web-system-core.ts'
import {
  buildSystemColorsEmbedding,
  exerciseCssColorAlphaSamples,
  openSystemColorsEmbedding,
  readPageSystemColors,
  rejectInvalidSystemColorPlayers,
  renderedTextSamples,
  startSystemColorPlayers,
  stopSystemColorPlayers,
  systemColorTextScript,
} from '../helpers/web-system-colors.ts'

const defaultSource = `
function browserSystemPalette(){var colors=[];for(var i=0;i<31;i++)colors.add(System.toActualColor(0x80000000+i));return colors.join(",");}
var browserInitialPalette=browserSystemPalette();
var browserColorWindow=new Window();browserColorWindow.visible=false;
var browserColorLayer=new Layer(browserColorWindow,null);browserColorLayer.type=ltAlpha;
browserColorLayer.setSize(2,2);browserColorLayer.fillRect(0,0,2,2,0x57112233);
browserColorLayer.setMainPixel(0,0,clWindow);
browserColorLayer.colorRect(1,0,1,1,clHighlight,255);
Debug.message("system-colors:default:"+browserInitialPalette);
`

for (const backend of ['asyncify', 'jspi'] as const) {
  for (const binary of [false, true]) {
    const variant = `${backend}/${binary ? 'bytecode' : 'source'}`
    test(`${variant}: App samples the page CSS color scheme once and keeps its real Worker palette stable`, async ({
      page,
    }, info) => {
      const setup = await prepareSystemPage(page, backend)
      // Embedders can apply transitions to every span. Sampling must observe
      // the resolved system color instead of a temporary interpolated color.
      await page.addStyleTag({ content: 'span { transition: color 60s linear !important; }' })
      // The app creates its canvas inside this stage immediately before
      // createPlayer. A conflicting root scheme detects the wrong CSS ancestor.
      await page.locator('html').evaluate((element) => {
        element.style.colorScheme = 'dark'
      })
      await page.locator('#stage').evaluate((element) => {
        element.style.colorScheme = 'light'
      })
      const initial = await readPageSystemColors(page, '#stage')
      try {
        await info.attach('actual-css-system-colors-before-player-start', {
          contentType: 'application/json',
          body: JSON.stringify({ variant, initial }, null, 2),
        })
        await page.locator('#files').setInputFiles(systemFiles(binary, defaultSource))
        await expect(
          page.getByText(`system-colors:default:${initial.palette.join(',')}`, { exact: true }),
        ).toBeVisible()
        await expect(page.locator('#runtime-info')).toContainText(backend.toUpperCase())
        expect(setup.workers).toHaveLength(1)
        expect(initial.scheme).toBe('light')
        await evaluate(
          page,
          '[browserColorLayer.getMainPixel(0,0),browserColorLayer.getMaskPixel(0,0),browserColorLayer.getMainPixel(1,0),browserColorLayer.getMaskPixel(1,0)].join(",")',
          `${initial.palette[5]},87,${initial.palette[13]},255`,
        )
        if (binary)
          await evaluate(page, 'Storages.isExistentStorage("savedata/system-core.cjs")', '1')
        await page.locator('#stage').evaluate((element) => {
          element.style.colorScheme = 'dark'
        })
        const changed = await readPageSystemColors(page, '#stage'),
          changedIndices = changed.palette.flatMap((color, index) =>
            color === initial.palette[index] ? [] : [index],
          )
        expect(changed.scheme).toBe('dark')
        // CSS system colors may be fixed on this host even after color-scheme
        // changes. Record that distinction instead of requiring a theme policy.
        await evaluate(page, 'browserSystemPalette()', initial.palette.join(','))
        await evaluate(
          page,
          '(function(){browserColorLayer.setMainPixel(0,1,clWindow);return browserColorLayer.getMainPixel(0,1);})()',
          String(initial.palette[5]),
        )
        await evaluate(page, '6*7', '42')
        await info.attach('css-colors-and-real-app-worker-snapshot', {
          contentType: 'application/json',
          body: JSON.stringify(
            {
              variant,
              initial,
              changed,
              paletteActuallyChanged: changedIndices.length > 0,
              changedIndices,
              observationScope:
                changedIndices.length > 0
                  ? 'The page CSS palette changed while the Worker retained its startup snapshot.'
                  : 'The page color-scheme changed but this host returned the same CSS palette; this case does not demonstrate retention against different theme colors.',
            },
            null,
            2,
          ),
        })
      } finally {
        await info.attach('system-colors-app-logs', {
          contentType: 'text/plain',
          body: await page.locator('#logs').innerText(),
        })
        await stopSystemPage(page, setup.errors)
        await expect.poll(() => setup.workers.every((worker) => worker.closed)).toBe(true)
      }
    })
  }
}

const menuSource = String.raw`
var paletteWindow=new Window();paletteWindow.caption="Chapter colors";paletteWindow.setInnerSize(144,48);
var paletteMenu=new Layer(paletteWindow,null);paletteWindow.add(paletteMenu);
paletteMenu.setSize(144,48);paletteMenu.type=ltOpaque;paletteMenu.holdAlpha=false;paletteMenu.visible=true;
function paintPalette(selected){
 var layer=global.paletteMenu;
 layer.fillRect(0,0,144,48,0xff000000);
 layer.colorRect(0,0,48,48,selected?clHighlight:clMenu,255);
 layer.colorRect(48,0,48,48,clMenuText,255);
 layer.colorRect(96,0,48,48,selected?clWindow:clHighlight,255);
 global.paletteWindow.update();
 Debug.message("palette-menu:"+[layer.getMainPixel(16,16),layer.getMainPixel(72,16),layer.getMainPixel(120,16)].join(","));
}
paletteMenu.onClick=function(x,y){if(x<48)global.paintPalette(true);};
paletteWindow.visible=true;paintPalette(false);
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true])
  test(`${backend}/${binary ? 'bytecode' : 'source'}: a menu retains P3 and linear system colors after losing its startup sampler`,
    async ({ page }, info) => {
      const setup = await prepareSystemPage(page, backend)
      const roles = { Canvas: 'color(srgb-linear .5 .25 1)', CanvasText: 'color(display-p3 1 .5 0)',
        Highlight: 'color(display-p3 0 1 0 / 0.5)' }
      const background = 0xbc89ff, text = 0xff7600, highlight = 0x5ec480
      const canvas = page.locator('#stage canvas[data-window-id]')
      const capture = async (label: string, colors: number[]) => {
        await expect(page.getByText('palette-menu:' + colors.join(','), { exact: true })).toBeVisible()
        await expect(canvas).toBeVisible()
        // The TJS readback can reach the log before the canvas update
        // has made it through the page compositor.
        await page.evaluate(() => new Promise<void>(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
        const screenshot = await canvas.screenshot()
        await info.attach(label, { body: screenshot, contentType: 'image/png' })
        const { width, height, rgba } = readScreenshotPng(screenshot)
        for (const [index, color] of colors.entries()) {
          const offset = (Math.floor(height / 2) * width + Math.floor((index + .5) * width / 3)) * 4
          expect([...rgba.subarray(offset, offset + 4)]).toEqual([color >>> 16, color >>> 8 & 255, color & 255, 255])
        }
      }
      try {
        const at = binary ? 3 : 1
        await losePaletteCanvas(page, binary ? 'InvalidStateError' : 'missing', at, roles)
        try {
          await page.locator('#files').setInputFiles(systemFiles(binary, menuSource))
          await capture('initial-menu', [background, text, highlight])
        } finally {
          const sample = await restorePaletteCanvas(page)
          await info.attach('css-inputs-and-sampler', {
            body: JSON.stringify({ roles, sample }), contentType: 'application/json',
          })
          expect(sample).toEqual({ attempts: at, injected: true, requestedSize: [1, 1],
            releasedSize: [0, 0], probesConnected: [false] })
        }
        await evaluate(page, '[System.toActualColor(clWindow),System.toActualColor(clMenu),' +
          'System.toActualColor(clMenuText),System.toActualColor(clHighlight)].join(",")',
          [background, background, text, highlight].join(','))
        const point = await pointerPixel(canvas, 20, 24)
        await page.mouse.click(point.x, point.y)
        await capture('selected-menu', [highlight, text, background])
        expect(setup.workers).toHaveLength(1)
        await expect(page.locator('#logs .error')).toHaveCount(0)
      } finally {
        await stopSystemPage(page, setup.errors)
        await expect.poll(() => setup.workers.every(worker => worker.closed)).toBe(true)
      }
    })

test.describe('public createPlayer system color palettes', () => {
  let bundle: Awaited<ReturnType<typeof buildSystemColorsEmbedding>>
  test.beforeAll(async () => {
    bundle = await buildSystemColorsEmbedding()
  })

  for (const backend of ['asyncify', 'jspi'] as const) {
    for (const binary of [false, true]) {
      const variant = `${backend}/${binary ? 'bytecode' : 'source'}`
      test(`${variant}: copied palettes reach separate real Workers, exact System and Layer entries, and visible file-font text`, async ({
        page,
      }, info) => {
        const setup = await openSystemColorsEmbedding(page, backend, bundle),
          otherPalette = systemColorPalette.map((value, index) =>
            index === 25 ? 0 : value ^ 0xffffff,
          ),
          palettes = [systemColorPalette, otherPalette]
        let proof: Awaited<ReturnType<typeof startSystemColorPlayers>> | undefined
        try {
          proof = await startSystemColorPlayers(
            page,
            bundle.entry,
            backend,
            binary,
            palettes,
            systemColorsScript + systemColorTextScript,
          )
          expect(proof.firstAfterSecond).toBe(systemColorPalette.join(','))
          expect(proof.paletteReads).toEqual([1, 1])
          expect(setup.workers).toHaveLength(2)
          expect(setup.workers.every((worker) => !worker.closed)).toBe(true)
          for (const [index, result] of proof.results.entries()) {
            const palette = palettes[index]!,
              textColors = [palette[8]!, 0x123456, 0x563412, 0x000008]
            expect(result.backend).toBe(backend)
            expect(result.rows).toBe(systemColorExpectedRows(palette).join('\n'))
            expect(result.pixels).toBe(textColors.join(','))
            expect(result.errors).toEqual([])
            expect(result.logs).toContain('system-colors:text-ready')
            expect(result.saved).toEqual(
              binary ? [{ path: 'savedata/system-colors.cjs', header: [84, 74, 83, 50] }] : [],
            )
            const rendered = await renderedTextSamples(page, index)
            await info.attach(`system-color-player-${index}-real-file-font`, {
              body: rendered.png,
              contentType: 'image/png',
            })
            expect(rendered.pixels).toEqual(
              textColors.map((color) => [color >>> 16, (color >>> 8) & 255, color & 255, 255]),
            )
          }
        } finally {
          const cleanup = await stopSystemColorPlayers(page)
          await info.attach('public-color-palettes-real-worker-proof', {
            contentType: 'application/json',
            body: JSON.stringify(
              {
                variant,
                palettes,
                proof,
                cleanup,
                scope:
                  'Public createPlayer and createGameWindows, actual Session Worker, hosted native WASM and file-font kernel; no runtime or glyph doubles',
                wasmManifestHash: bundle.wasmManifestHash,
                fontManifestHash: bundle.fontManifestHash,
                hashes: bundle.hashes,
                workers: setup.workers.map(({ url, closed }) => ({ url, closed })),
              },
              null,
              2,
            ),
          })
          expect(cleanup).toEqual(
            palettes.map(() => ({ disposed: true, liveWindows: 0, errors: [] })),
          )
          await expect.poll(() => setup.workers.every((worker) => worker.closed)).toBe(true)
          expect(setup.errors).toEqual([])
        }
      })
    }
  }

  test('lost, unavailable and transparent samplers composite the same CSS snapshot over its own Canvas', async ({
    page,
  }, info) => {
    const setup = await openSystemColorsEmbedding(page, 'asyncify', bundle)
    for (const [fault, at] of [['missing', 1], ['UnknownError', 3], ['transparent', 2]] as const) {
      await losePaletteCanvas(page, fault, at)
      try {
        const result = await page.evaluate(async (entry) => {
          const { sampleCssColorPalette } = await import(entry) as typeof import('../../src/player/system-colors.ts')
          const canvas = document.createElement('canvas')
          const background = 'rgba(63, 127, 191, 0.25)'
          const colors: (string | null)[] = new Array<string>(31).fill('transparent')
          colors[5] = background
          colors[8] = 'rgb(11, 22, 33)'
          colors[13] = colors[29] = 'rgba(1, 33, 65, 0.5)'
          colors[25] = null
          colors[26] = 'color(srgb 0 1 0)'
          const palette = sampleCssColorPalette(canvas, colors, background)
          return { palette, frozen: Object.isFrozen(palette) }
        }, bundle.entry)
        const expected = new Array<number>(31).fill(0xcfdfef)
        expected[8] = 0x0b1621
        expected[13] = expected[29] = 0x688098
        expected[25] = 0
        expected[26] = 0x00ff00
        expect(result.frozen).toBe(true)
        expect(result.palette).toEqual(expected)
      } finally {
        const observed = await restorePaletteCanvas(page)
        await info.attach('color-sampler-' + fault, {
          body: JSON.stringify(observed), contentType: 'application/json',
        })
        expect(observed).toEqual({
          attempts: at, injected: true, requestedSize: [1, 1], releasedSize: [0, 0], probesConnected: [false],
        })
      }
    }
    expect(setup.workers).toHaveLength(0)
    expect(setup.errors).toEqual([])
  })

  test('a denied readback keeps the original permission error and releases the sampler', async ({ page }) => {
    const setup = await openSystemColorsEmbedding(page, 'asyncify', bundle)
    await losePaletteCanvas(page, 'SecurityError')
    try {
      const failure = await page.evaluate(async entry => {
        const { sampleCssColorPalette } = await import(entry) as typeof import('../../src/player/system-colors.ts')
        try {
          const colors = new Array<string | null>(31).fill('color(display-p3 1 .5 0)')
          colors[25] = null
          sampleCssColorPalette(document.createElement('canvas'), colors, 'white')
          return null
        } catch (error) {
          if (!(error instanceof DOMException)) throw error
          return { name: error.name, message: error.message }
        }
      }, bundle.entry)
      expect(failure).toEqual({ name: 'SecurityError', message: 'palette-startup-readback-failure' })
    } finally {
      expect(await restorePaletteCanvas(page)).toEqual({ attempts: 1, injected: true, requestedSize: [1, 1],
        releasedSize: [0, 0], probesConnected: [false] })
      expect(setup.workers).toHaveLength(0)
      expect(setup.errors).toEqual([])
    }
  })

  test('invalid palettes reject before host acquisition and a fresh valid public Player still runs', async ({
    page,
  }, info) => {
    await observeSystemEmbeddingAcquisitions(page)
    const setup = await openSystemColorsEmbedding(page, 'asyncify', bundle),
      rejected = await rejectInvalidSystemColorPlayers(page, bundle.entry)
    await info.attach('invalid-system-color-palette-acquisitions', {
      contentType: 'application/json',
      body: JSON.stringify(rejected, null, 2),
    })
    expect(setup.workers).toEqual([])
    const alphaSamples = await exerciseCssColorAlphaSamples(page, bundle.entry)
    await info.attach('explicit-css-alpha-samples-real-canvas-compositing', {
      contentType: 'application/json',
      body: JSON.stringify(
        {
          scope:
            'Explicit CSS fixture colors through the production CSS adapter, real computed styles and native Canvas2D; these are not observations of native Highlight or Canvas values.',
          alphaSamples,
        },
        null,
        2,
      ),
    })
    for (const { fixture, expected, sampled } of alphaSamples) {
      expect(sampled.error, fixture.name).toBeNull()
      expect(sampled.palette, fixture.name).toEqual(expected.palette)
      expect(expected.backdrop.rgba[3], fixture.name).toBe(255)
      const alpha = expected.rawRgba[fixture.highlight]![3]!
      if (fixture.name.startsWith('translucent')) {
        expect(alpha, fixture.name).toBeGreaterThan(0)
        expect(alpha, fixture.name).toBeLessThan(255)
      } else {
        expect(alpha, fixture.name).toBe(0)
        expect(sampled.palette?.[13], fixture.name).toBe(expected.backdrop.rgb)
      }
      if (fixture.name === 'transparent-canvas-and-role') {
        expect(expected.rawRgba[fixture.canvas]![3]).toBe(0)
        expect(sampled.palette?.[5]).toBe(0xffffff)
        expect(sampled.palette?.[13]).toBe(0xffffff)
      }
    }
    expect(rejected).toHaveLength(13)
    for (const result of rejected) {
      expect(result.constructed).toBe(false)
      expect(result.error).toMatch(/^Error: System color/)
      expect(result.events).toBe(0)
      expect(result.audio).toBe(0)
      expect(result.before.installed).toContain('MessageChannel')
      expect(result.before.installed).toContain('Worker')
      expect(result.before.installed.some((name) => /AudioContext$/.test(name))).toBe(true)
      expect(result.before.errors).toEqual([])
      expect(result.after).toEqual(result.before)
    }
    try {
      const recovered = await startSystemColorPlayers(
        page,
        bundle.entry,
        'asyncify',
        false,
        [systemColorPalette],
        systemColorsScript + systemColorTextScript,
      )
      expect(recovered.results[0]!.rows).toBe(systemColorExpectedRows().join('\n'))
      expect(recovered.results[0]!.errors).toEqual([])
    } finally {
      expect(await stopSystemColorPlayers(page)).toEqual([
        { disposed: true, liveWindows: 0, errors: [] },
      ])
      await expect.poll(() => setup.workers.map((worker) => worker.closed)).toEqual([true])
      expect(setup.errors).toEqual([])
    }
  })
})
