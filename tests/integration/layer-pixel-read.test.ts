import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { jpegFixture, precisionSource } from '../helpers/jpeg-contract.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown layer runtime')
const create = await loadHeadlessRuntime(variant)

const source = precisionSource + String.raw`
function samplePlanes(l,x,y){return [l.getMainPixel(x,y),l.getMaskPixel(x,y),l.getProvincePixel(x,y)].join(",");}
function copyAndEdit(){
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
        assert.match(planes, /^0\|16777215,255,255\|66051,32,7\|0\|0\|[^|]+\|[^|]+\|retired$/)
        assert(planes.includes('Pixel is outside the image'))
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
