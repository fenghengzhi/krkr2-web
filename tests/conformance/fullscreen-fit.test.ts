import assert from 'node:assert/strict'
import test from 'node:test'
import { FullscreenOptions, fullscreenLayout, fullscreenReport } from '../../src/engine/scene/fullscreen.ts'
import { SystemDisplay, copySystemDisplayMetrics } from '../../src/engine/system/display.ts'
import { HeadlessWindowGeometry } from '../../src/engine/scene/window-geometry.ts'
import { WindowState } from '../../src/engine/scene/window.ts'
import { drawDeviceGeometry, fromPrimary, paintBoxPoint, toPrimary } from '../../src/engine/scene/draw-device.ts'
import { videoOutputRectangle } from '../../src/engine/media/video-mixing.ts'

test('the fullscreen query uses a separate validated viewport and ignores older display revisions', () => {
  const stage = { desktopLeft: 0, desktopTop: 0, desktopWidth: 460, desktopHeight: 220,
    screenWidth: 460, screenHeight: 220 }
  const display = new SystemDisplay(stage)
  assert.deepEqual(display.fullscreenSize(), { width: 460, height: 220 })
  const metrics = { ...stage, fullscreenWidth: 960, fullscreenHeight: 540 }
  assert(display.update({ revision: 3, metrics }))
  metrics.fullscreenWidth = 800
  assert.equal(display.update({ revision: 1, metrics }), false)
  assert.equal(display.get('screenWidth'), 460n)
  assert.deepEqual(display.fullscreenSize(), { width: 960, height: 540 })
  for (const invalid of [{ fullscreenWidth: 1 }, { fullscreenHeight: 1 },
    { fullscreenWidth: -1, fullscreenHeight: 1 }, { fullscreenWidth: 800, fullscreenHeight: 2.5 },
    { fullscreenWidth: 0x80000000, fullscreenHeight: 200 }])
    assert.throws(() => copySystemDisplayMetrics({ ...stage, ...invalid }), /fullscreen dimensions/)
  assert.equal(fullscreenReport(new SystemDisplay().fullscreenSize(), { width: 320, height: 240 }, 0, 0, 1).lines.at(-1),
    '(info) result: candidates:')
})

test('fullscreen ranking matches the real viewport fit, native zoom threshold and no-change exception', () => {
  const screen = { width: 960, height: 540 }, game = { width: 320, height: 240 }
  const line = '(info)  Width=960, Height=540, BitsPerPixel=32, '
  const auto = fullscreenReport(screen, game, 0, 0, 0)
  assert.equal(auto.lines[3], '(info) condition: zoom mode: inner')
  assert.equal(auto.lines.at(-1), line +
    'ZoomNumer=9, ZoomDenom=4, RankZoomIn=0, RankBPP=0, RankZoomBeauty=2, RankSize=441600')
  assert.equal(fullscreenReport(screen, game, 16, 2, 2).lines.at(-1), line +
    'ZoomNumer=3, ZoomDenom=1, RankZoomIn=0, RankBPP=16, RankZoomBeauty=0, RankSize=441600')
  const small = fullscreenReport(game, screen, 48, 1, 1)
  assert.equal(small.lines.at(-1), '(info)  Width=320, Height=240, BitsPerPixel=32, ' +
    'ZoomNumer=1, ZoomDenom=3, RankZoomIn=1, RankBPP=1016, RankZoomBeauty=0, RankSize=441600')
  const fallback = fullscreenReport(game, screen, 0, 2, 0)
  assert.match(fallback.lines[fallback.important]!, /Panic!/)
  assert.equal(fullscreenReport(game, screen, 0, 3, 0).important, -1)
  const options = new FullscreenOptions()
  options.select(new Map([['-fsres', 'prop'], ['-fszoom', 'no'], ['-fsbpp', '24']]))
  assert.match(options.applied(screen, game).lines.at(-2)!, /ZoomNumer=1, ZoomDenom=1, RankZoomIn=0, RankBPP=8,/)
  assert.equal(options.select(new Map([['-fsbpp', 'unknown']])), 'none')
  assert.match(options.applied(screen, game).lines.at(-2)!, /RankBPP=0,/)
  for (const width of [999, 1000, 1033, 1034]) {
    const display = { width, height: 1024 }, preferred = { width: 1000, height: 800 }
    const { zoom } = fullscreenLayout({ x: 0, y: 0, ...display }, preferred, 'inner')
    const row = fullscreenReport(display, preferred, 32, 0, 1).lines.at(-1)!
    const values = /ZoomNumer=(\d+), ZoomDenom=(\d+)/.exec(row)!
    assert.equal(Number(values[1]) / Number(values[2]), zoom.numer / zoom.denom)
  }
})

test('fullscreen options retain their last native selection, including the automatic-resolution override', () => {
  const options = new FullscreenOptions()
  const select = (resolution: string, zoom: string) => options.select(new Map([['-fsres', resolution], ['-fszoom', zoom]]))
  assert.equal(select('auto', 'no'), 'inner')
  assert.equal(select('nochange', 'no'), 'none')
  assert.equal(select('unknown', 'unknown'), 'none')
  assert.equal(select('nearest', 'outer'), 'outer')
  assert.equal(select('proportional', 'yes'), 'inner')
  const zoom = (width: number) => fullscreenLayout({ x: 0, y: 0, width, height: 1024 },
    { width: 1000, height: 800 }, 'inner').zoom
  assert.deepEqual(zoom(1033), { numer: 1, denom: 1 })
  assert.equal(zoom(1034).numer / zoom(1034).denom, 1.034)
  assert.equal(zoom(999).numer / zoom(999).denom, .999)
})

test('outer and unscaled fullscreen crop the picture symmetrically and preserve input, overlay and no-scroll coordinates', async () => {
  const host = new HeadlessWindowGeometry(), view = new WindowState().view()
  Object.assign(view, { fullScreen: true, width: 160, height: 91, zoomNumer: 5, zoomDenom: 4 })
  const request = { requestId: 1, revision: 1, windowId: 1, view, menus: {}, primary: { width: 80, height: 60 },
    innerRequest: { width: 80, height: 60 }, operation: 'chrome' as const, resetScroll: false }
  try {
    const g = await host.measure({ ...request, fullscreenZoom: 'outer' })
    assert.deepEqual(g.viewport, { x: 0, y: 0, width: 160, height: 91 })
    assert.deepEqual(g.paintBox, { x: 0, y: -14, width: 160, height: 120 })
    assert.equal(g.scroll.maxY, 0)
    const screen = { ...view, geometry: g }, device = drawDeviceGeometry(screen, 80, 60)
    assert.deepEqual(fromPrimary({ x: 30, y: 20 }, device, 80, 60), { x: 60, y: 26 })
    assert.deepEqual(toPrimary(paintBoxPoint(screen, 60, 26), device, 80, 60), { x: 30, y: 20 })
    assert.deepEqual(videoOutputRectangle({ left: 10, top: 12, width: 6, height: 7 }, screen),
      { left: 20, top: 10, width: 12, height: 14 })
    const other = await host.measure({ ...request, fullscreenZoom: 'none',
      innerRequest: { width: 201, height: 75 }, primary: { width: 201, height: 75 } })
    assert.deepEqual(other.viewport, { x: 0, y: 8, width: 160, height: 75 })
    assert.deepEqual(other.paintBox, { x: -20, y: 8, width: 201, height: 75 })
    assert.equal(other.scroll.maxX, 0)
    assert.deepEqual([view.zoomNumer, view.zoomDenom], [5, 4])
  } finally { host.dispose() }
})
