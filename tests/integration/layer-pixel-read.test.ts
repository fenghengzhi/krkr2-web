import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { jpegFixture, precisionSource } from '../helpers/jpeg-contract.ts'
import { layerPixelCases, layerPixelSource } from '../helpers/layer-pixels.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown layer runtime')
const create = await loadHeadlessRuntime(variant)

const source = precisionSource + String.raw`
function samplePlanes(l,x,y){return [l.getMainPixel(x,y),l.getMaskPixel(x,y),l.getProvincePixel(x,y)].join(",");}
function copyAndEdit(){
 System.assignMessage("TVPOutOfRectangle","pixel-range");
 var original=new Layer(jpegPrecisionWindow,jpegPrecisionImage),clone=new Layer(jpegPrecisionWindow,jpegPrecisionImage);
 original.setSize(2,2);original.setImageSize(2,2);clone.setSize(2,2);
 original.setMainPixel(1,1,0xffffff);original.setMaskPixel(1,1,255);
 var absent=original.getProvincePixel(1,1);
 original.setProvincePixel(1,1,255);
 clone.assignImages(original);
 original.setClip(0,0,1,1);
 clone.setMainPixel(1,1,0x010203);clone.setMaskPixel(1,1,32);clone.setProvincePixel(1,1,7);
 var values=[absent,samplePlanes(original,0x20000000000001,-0xffffffff),samplePlanes(clone,1,1),
  clone.getProvincePixel(-1,0),clone.getProvincePixel(2,2)];
 try{values.add(original.getMainPixel(-1,0));}catch(e){values.add(e.message);}
 try{values.add(original.getMaskPixel(0,2));}catch(e){values.add(e.message);}
 var retired=clone.__id;invalidate clone;
 try{values.add(__host("Layer.pixelGet",retired,1,1,"main"));}catch(e){values.add("retired");}
 invalidate original;
 return values.join("|");
}
`

for (const binary of [false, true]) test(`${variant}/${binary ? 'bytecode' : 'source'}: full JPEG and edited Layer planes agree across pixel dispatch paths`,
  { timeout: 90000 }, async t => {
    let first: string | undefined, edited: string | undefined
    for (const route of ['ordinary', 'direct', 'mixed'] as const) {
      const hits = { main: 0, mask: 0, province: 0 }, slow: string[] = []
      const { session } = await headless({
        'precision.jpg': jpegFixture('y420-normal'), 'read.tjs': source,
        'startup.tjs': binary
          ? 'Scripts.compileStorage("read.tjs","savedata/read.cjs",false,true,false);Scripts.execStorage("savedata/read.cjs");'
          : 'Scripts.execStorage("read.tjs");',
      }, {
        createRuntime(handler, control, options) {
          const observe: HostHandler = (op, args, context) => {
            if (op === 'Layer.pixelGet') slow.push(String(args[3]))
            return handler(op, args, context)
          }
          if (route !== 'ordinary') observe.immediatePixel = (id, x, y, plane) => {
            if (route === 'mixed' && plane === 'mask') return
            const value = handler.immediatePixel!(id, x, y, plane)
            if (value !== undefined) hits[plane]++
            return value
          }
          return create(observe, control, options)
        },
      })
      try {
        await session.start()
        assert.equal(await session.evaluate('(System.setArgument("-jpegdec","low"),System.getArgument("-jpegdec"))'), 'low')
        for (let scan = 0; scan < 2; scan++) {
          const pixels = await session.evaluate('jpegPrecisionLoad()')
          assert.equal(pixels.split(',').length, 17 * 19 * 4)
          first ??= pixels
          assert.equal(pixels, first)
          if (!scan) await session.evaluate('System.setArgument("-jpegdec","high")')
        }
        t.diagnostic(JSON.stringify({ variant, binary, route, hits, slow: slow.length,
          sha256: createHash('sha256').update(first!).digest('hex') }))
        const perPlane = 2 * 17 * 19
        assert.equal(hits.main + hits.mask + slow.length, 2 * perPlane)
        if (route === 'ordinary') assert.equal(slow.length, 2 * perPlane)
        else {
          assert(hits.main >= perPlane - 2)
          if (route === 'direct') assert(hits.mask >= perPlane - 2)
          else assert.equal(hits.mask, 0)
        }
        const planes = await session.evaluate('copyAndEdit()')
        assert.equal(planes, '0|16777215,255,255|66051,32,7|0|0|pixel-range|pixel-range|retired')
        edited ??= planes
        assert.equal(planes, edited)
        if (route !== 'ordinary') assert(hits.province > 0)
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(value => value === 0))
      }
    }
  })

const bindingSource = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
function pixelSwapped(){
 var w=new Window(),root=new Layer(w,null),a=new Layer(w,root),b=new Layer(w,root);
 a.setImageSize(2,2);b.setImageSize(2,2);
 a.face=dfAlpha;b.face=dfAlpha;
 a.fillRect(0,0,2,2,0);b.fillRect(0,0,2,2,0);
 var original=a.__id,peer=b.__id;
 a.__id=peer;
 a.setClip(1,0,1,1);
 a.fillRect(0,0,2,2,0xff010203);
 a.colorRect(0,0,2,2,0xff0000,0);
 pixelAssign(a,1,0,0x112233,73,41);
 var read=pixelTriple(a,1,0);
 a.__id=original;
 var result=[read,pixelTriple(a,1,0),pixelTriple(a,0,0),pixelTriple(b,1,0),a.clipWidth,b.clipWidth];
 var saved=a.getMainPixel,write=a.setMaskPixel,bad=0;
 invalidate a;
 try{saved(0,0);}catch(e){bad++;}
 try{write(1,0,12);}catch(e){bad++;}
 result.add(bad);
 invalidate b;invalidate root;invalidate w;
 return result.join("|");
}
`

for (const binary of [false, true]) for (const direct of [false, true]) {
  const mode = [variant, binary ? 'bytecode' : 'source', direct ? 'direct' : 'suspendable'].join('/')
  test(mode + ' pixel entry checks the receiver and result before touching a plane', { timeout: 60000 }, async t => {
    let quick = 0, ordinary = 0
    const { session } = await headless({
      'pixels.tjs': layerPixelSource + bindingSource,
      'startup.tjs': binary
        ? 'Scripts.compileStorage("pixels.tjs","savedata/pixels.cjs",false,true,false);Scripts.execStorage("savedata/pixels.cjs");'
        : 'Scripts.execStorage("pixels.tjs");',
    }, {
      async createRuntime(handler, control, options) {
        const observe: HostHandler = (operation, args, context) => {
          if (operation === 'Layer.pixelGet') ordinary++
          return handler(operation, args, context)
        }
        if (direct) observe.immediatePixel = (...args) => {
          quick++
          return handler.immediatePixel!(...args)
        }
        const runtime = await create(observe, control, options)
        assert.equal(runtime.nativeLayerPixels, true)
        return runtime
      },
    })
    try {
      await session.start()
      const observed: Record<string, string> = {}
      for (const { id } of layerPixelCases) {
        const before = [quick, ordinary]
        observed[id] = await session.evaluate(`pixelObserve("${id}")`)
        if (id === 'pixels-discard' || id === 'pixels-arity' || id === 'pixels-owner' || id === 'pixels-conversion')
          assert.deepEqual([quick, ordinary], before, id)
      }
      t.diagnostic(JSON.stringify({ mode, quick, ordinary, observed }))
      assert.deepEqual(observed, Object.fromEntries(layerPixelCases.map(({ id, expected }) => [id, expected])))
      assert.equal(quick > 0, direct)
      assert(ordinary > 0, 'A refused read must still reach the ordinary path')
      assert.equal(await session.evaluate('pixelSwapped()'), '1122867,73,41|1122867,73,41|0,0,0|0,0,0|1|2|2')
    } finally {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    }
  })
}

test(variant + ' loading a kernel without native Layer pixels retains script access to all three planes', async () => {
  const legacy = await loadHeadlessRuntime(variant, module => {
    assert(Reflect.deleteProperty(module, '_krkr_layer_pixels_version'))
  })
  const { session } = await headless({ 'startup.tjs': layerPixelSource + bindingSource }, {
    async createRuntime(...args) {
      const runtime = await legacy(...args)
      assert.equal(runtime.nativeLayerPixels, false)
      return runtime
    },
  })
  try {
    await session.start()
    for (const { id, expected } of layerPixelCases)
      if (id === 'pixels-bound' || id === 'pixels-clip' || id === 'pixels-errors')
        assert.equal(await session.evaluate(`pixelObserve("${id}")`), expected)
  } finally { await session.stop() }
})
