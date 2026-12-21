import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameLayer, FrameProjection } from '../../src/engine/ports/graphics.ts'
import { headless } from '../helpers/headless.ts'
import { drawOptionsSource, drawOptionsExpected, drawOwnerSource, drawOwnerExpected, zoomScene } from '../helpers/draw-options.ts'

const run = (binary: boolean) => binary
  ? 'Scripts.compileStorage("draw.tjs",System.dataPath+"draw.cjs",false,true,false);Scripts.execStorage(System.dataPath+"draw.cjs");'
  : 'Scripts.execStorage("draw.tjs");'
const project = { directory: 'game/', executableDirectory: '' }

for (const binary of [false, true]) {
  const mode = binary ? 'bytecode' : 'source'
  test(mode + ': launcher and user drawing defaults belong to the device created in that argument generation', async (t) => {
    const { session } = await headless({
      'krkr.exe': 'launcher', 'krkr.cf': 'dbstyle=gdi\r\n', 'savedata/krkr.cfu': 'dbstyle=d3d\r\n',
      'game/draw.tjs': drawOptionsSource + drawOwnerSource,
      'game/startup.tjs': 'System.exitOnNoWindowStartup=false;' + run(binary) + 'var observed=drawOptionsReport();',
    }, { project })
    t.after(() => session.stop())
    await session.start()
    assert.equal(await session.evaluate('observed'), drawOptionsExpected)
    assert.equal(await session.evaluate('drawOwnerReport()'), drawOwnerExpected)
  })

  for (const [style, preferred, drawer] of [['gdi', 2, 2], ['ddraw', 3, 3], ['d3d', 4, 4], ['auto', 0, 1]] as const)
    test(`${mode}: ${style} keeps native layer coordinates through window clipping, filter changes and button selection`, async (t) => {
      const frames: { layers: FrameLayer[]; size: number[]; projection?: FrameProjection }[] = []
      const { session } = await headless({
        'krkr.exe': 'launcher', 'krkr.cf': `dbstyle=${style}\r\nsmoothzoom=no\r\n`,
        'game/startup.tjs': run(binary), 'game/draw.tjs': zoomScene,
      }, { project, renderer: {
        present(layers, width, height, _id, projection) {
          if (layers.length) frames.push({ layers, size: [width, height], projection })
        },
        dispose() {},
      } })
      t.after(async () => {
        await session.stop()
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      })
      await session.start()
      await session.idle()
      assert.equal(await session.evaluate('zoomDevice()'), [preferred, drawer, 192, 120, 96, 60].join(','))
      assert.equal(!!frames.at(-1)?.projection, style === 'ddraw' || style === 'd3d')
      assert.equal(await session.evaluate('zoomRoute(3,2,-4,2)'), '3/2')
      await session.idle()
      assert.equal(await session.evaluate('skyWindow.drawDevice.drawer'), String(style === 'auto' ? 4 : drawer))
      const first = frames.at(-1)!, expected = { x: -6, y: 3, width: 144, height: 90, sourceWidth: 96, sourceHeight: 60, smooth: false }
      assert.deepEqual(first.projection, expected)
      assert.deepEqual(first.size, [192, 120])
      assert.deepEqual(first.layers.map(layer => [layer.x, layer.y, layer.width, layer.height]),
        style === 'gdi' ? [[0, 0, 96, 60]] : [[0, 0, 96, 60], [27, 32, 42, 18]])
      if (style !== 'gdi') assert.deepEqual(first.layers[1]!.source, { x: 2, y: 2, width: 42, height: 18 })
      const versions = first.layers.map(layer => layer.revision)
      await session.evaluate('System.setArgument("-smoothzoom","yes")')
      await session.idle()
      assert.deepEqual(frames.at(-1)?.projection, { ...expected, smooth: true })
      assert.deepEqual(first.projection, expected)
      assert.deepEqual(frames.at(-1)?.layers.map(layer => layer.revision), versions)
      // Client (66,63) maps to (48,40) in the primary and (21,8) in the button.
      await session.click(66, 63)
      await session.idle()
      assert.equal(await session.evaluate('routeHit'), '21,8')
      assert.notEqual(frames.at(-1)?.layers[0]?.revision, versions[0])
      assert.equal(await session.evaluate('zoomRoute(1,2,20,16)'), '1/2')
      await session.idle()
      assert.deepEqual(frames.at(-1)?.projection,
        { ...expected, x: 10, y: 8, width: 48, height: 30, smooth: true })
    })
}
