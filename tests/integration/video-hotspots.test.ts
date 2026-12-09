import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'
import { LifetimeVideoBackend } from '../helpers/video-lifetime-backend.ts'
import { videoHotspotPlanes, videoHotspotSource } from '../helpers/video-hotspots.ts'

for (const binary of [false, true])
  test(`${binary ? 'bytecode' : 'source'}: movie frames retain independent province choices and drawing clips through assignment and resizing`, async () => {
    const video = new LifetimeVideoBackend(), { session } = await headless({
      'colors.mp4': new Uint8Array([1]), 'movie-choices.tjs': videoHotspotSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("movie-choices.tjs","savedata/choices.cjs",false,true,false);Scripts.execStorage("savedata/choices.cjs");'
        : 'Scripts.execStorage("movie-choices.tjs");',
    }, { video, graphics: {
      async decode() { throw new Error('This frame fixture supplies decoded movie pixels') },
      text() { throw new Error('This frame fixture does not rasterize text') },
      measure(text, font) { return { width: text.length * 7, height: Math.abs(font.height), ascent: 9 } },
    } }), failures: unknown[] = []
    const execute = (source: string) => session.evaluate(`Scripts.exec(${JSON.stringify(source)})`)
    try {
      await session.start()
      const id = video.onlyId(), windowId = Number(await session.evaluate('hpWindow.__windowId'))
      const frame = async (width: number, height: number, color: readonly number[]) => {
        const data = new Uint8Array(width * height * 4)
        for (let i = 0; i < data.length; i += 4) data.set(color, i)
        const snapshot = { ...video.movies.get(id)!, originalWidth: width, originalHeight: height, frame: 2 }
        video.movies.set(id, snapshot)
        await Promise.all([...video.listeners].map((listener) => listener({ type: 'frame', id,
          epoch: snapshot.epoch, snapshot, pixels: { width, height, data } })))
        assert.deepEqual([...data.subarray(0, 4)], color, 'the incoming decoded frame remains independent')
      }
      const click = async (x: number, y: number) => {
        await session.input({ type: 'down', windowId, x, y, button: 0, shift: 8, clicks: 0 })
        await session.input({ type: 'up', windowId, x, y, button: 0, shift: 0, clicks: 1 })
      }
      await frame(64, 48, [17, 34, 51, 255])
      assert.equal(await session.evaluate('hpPlanes()'), videoHotspotPlanes)
      await click(8, 8); await click(120, 8); await click(32, 24)
      assert.equal(await session.evaluate('hpChoices()'), '1|1|1')
      // A movie thumbnail retains the prior frame while both live panels
      // continue. Author drawing is clipped; frame assignment is not.
      await execute('var savedFrame=new Layer(hpWindow,hpRoot);hpWindow.add(savedFrame);savedFrame.assignImages(hpLeft);hpLeft.colorRect(0,0,64,48,0xabcdef,255);')
      assert.equal(await session.evaluate('[hpLeft.getMainPixel(1,2),hpLeft.getMainPixel(0,0),hpRight.getMainPixel(1,2),savedFrame.getMainPixel(1,2)].join("|")'),
        '11259375|1122867|1122867|1122867')
      await execute('hpLeft.font.face="monospace";')
      assert.equal(await session.evaluate('[hpLeft.font.getTextHeight("A"),hpLeft.font.getTextHeight("")].join("|")'), '12|12')
      await frame(64, 48, [68, 85, 102, 255])
      assert.equal(await session.evaluate('hpLeft.font.getTextHeight("")'), '0',
        'MainImage assignment invalidates the prior text measurement without allocating another frame bitmap')
      assert.equal(await session.evaluate('hpPlanes()'), videoHotspotPlanes)
      assert.equal(await session.evaluate('[hpLeft.getMainPixel(1,2),hpLeft.getMainPixel(63,47),hpRight.getMainPixel(1,2),savedFrame.getMainPixel(1,2)].join("|")'),
        '4478310|4478310|4478310|1122867')
      await click(8, 8); await click(120, 8); await click(32, 24)
      assert.equal(await session.evaluate('hpChoices()'), '2|2|2')
      // A true video size change follows SetImageSize: preserve intersecting
      // province pixels, zero-fill the extension and reset the drawing clip.
      await frame(80, 50, [119, 136, 153, 255])
      assert.equal(await session.evaluate('[hpLeft.width,hpLeft.height,hpLeft.imageWidth,hpLeft.imageHeight,hpLeft.getProvincePixel(8,8),hpLeft.getProvincePixel(70,8),hpRight.getProvincePixel(40,8),hpLeft.clipLeft,hpLeft.clipTop,hpLeft.clipWidth,hpLeft.clipHeight].join("|")'),
        '80|50|80|50|7|0|9|0|0|80|50')
      await frame(40, 24, [34, 51, 68, 255])
      assert.equal(await session.evaluate('[hpLeft.width,hpLeft.height,hpLeft.getProvincePixel(8,8),hpRight.getProvincePixel(39,8),hpRight.clipWidth,hpRight.clipHeight,savedFrame.imageWidth,savedFrame.getProvincePixel(8,8)].join("|")'),
        '40|24|7|0|40|24|64|7')
    } catch (error) { failures.push(error) }
    try {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every((count) => count === 0))
      assert.equal(video.movies.size, 0); assert.equal(video.listeners.size, 0)
    } catch (error) { failures.push(error) }
    if (failures.length === 1) throw failures[0]
    if (failures.length) throw new AggregateError(failures, 'Movie choices or cleanup failed', { cause: failures[0] })
  })
