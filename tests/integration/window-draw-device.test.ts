import test from 'node:test'
import assert from 'node:assert/strict'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import type { FrameLayer } from '../../src/engine/ports/graphics.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unknown draw device runtime')
const createRuntime = await loadHeadlessRuntime(variant)

const source = String.raw`
System.exitOnWindowClose=false;
var a=new Window(),b=new Window();
a.borderStyle=bsNone;a.innerSunken=false;a.setInnerSize(2,1);
b.borderStyle=bsNone;b.innerSunken=false;b.setInnerSize(2,1);
a.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;
var pa=new Layer(a,null),pb=new Layer(b,null),ca=new Layer(a,pa);
a.add(pa);a.add(ca);b.add(pb);
pa.setSize(2,1);pa.fillRect(0,0,2,1,0xffff0000);
pb.setSize(2,1);pb.fillRect(0,0,2,1,0xff00ff00);
ca.type=ltOpaque;ca.setSize(1,1);ca.fillRect(0,0,1,1,0xff0000ff);ca.left=1;ca.visible=true;
a.visible=true;b.visible=true;a.update();b.update();
function tryDuplicate(){
 var rejected=0;
 for(var i=0;i<8;i++){
  try{var duplicate=new Layer(a,null);throw new Exception("Second primary was accepted");}
  catch(e){
   if(e.message!='"passthrough" device does not support layer manager more than 1')throw e;
   rejected++;
  }
 }
 return [rejected,int(a.primaryLayer===pa),int(b.primaryLayer===pb),int(a.focusedLayer===ca),
         int(pa.getLayerAt(1,0)===ca),int(ca.window===a)].join("|");
}
function removePage(){
 invalidate ca;invalidate pa;
 System.assignMessage("TVPWindowHasNoLayer","missing page");
 try{return a.primaryLayer;}catch(e){return e.message;}
}
function replacePage(){
 var freshPage=new Layer(a,null);a.add(freshPage);
 return int(a.primaryLayer===freshPage && b.primaryLayer===pb);
}
function changeHint(){a.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDBD3D;return a.drawDevice.drawer;}
function rebuild(){a.drawDevice.recreate();var before=a.drawDevice.drawer;a.update();return before+","+a.drawDevice.drawer;}
function resizeAndChoose(){a.drawDevice.preferredDrawer=2;a.setInnerSize(4,1);a.update();return a.drawDevice.drawer;}
function retarget(){
 var left=a.drawDevice,right=b.drawDevice,original=left.interface,rows=[];
 left.__drawDeviceId=right.interface;left.__host=function(){throw new Exception("shadow");};
 left.preferredDrawer=3;right.preferredDrawer=2;
 rows.add(int(original==left.interface));rows.add(left.preferredDrawer);rows.add(right.preferredDrawer);
 (left.recreate incontextof right)();rows.add(left.drawer);rows.add(right.drawer);
 try{(left.recreate incontextof %["__drawDeviceId"=>right.interface])();rows.add(0);}catch(e){rows.add(1);}
 try{global.__host("DrawDevice.prefer",right.interface,left,4);rows.add(0);}catch(e){rows.add(1);}
 rows.add(right.preferredDrawer);return rows.join(",");
}
function redrawAtZoom(){
 var device=a.drawDevice,rows=[];
 a.setZoom(2,1);device.recreate();rows.add(device.drawer);
 device.preferredDrawer=3;a.setZoom(3,1);a.update();rows.add(device.drawer);
 a.setZoom(1,1);a.update();rows.add(device.drawer);
 return rows.join(",");
}
function detach(){var old=a.drawDevice;a.drawDevice=void;a.update();return int(isvalid old)+","+int(a.drawDevice===void)+","+int(a.primaryLayer===null);}
function restore(){a.drawDevice=new Window.PassThroughDrawDevice();a.update();return a.drawDevice.drawer;}
function readonlyDevice(which){try{if(which==0)a.drawDevice.drawer=3;else if(which==1)a.drawDevice.interface=0;else a.drawDevice.dtDrawDib=9;}catch(e){return 1;}return 0;}
function forge(){var old=a.drawDevice,d=new Window.PassThroughDrawDevice(),fake=%["interface"=>d.interface],message="";
 try{a.drawDevice=fake;}catch(e){message=e.message;}
 return int(isvalid old)+","+int(isvalid d)+","+message;}
function replaceFake(){a.drawDevice=new Window.PassThroughDrawDevice();a.update();return a.drawDevice.drawer;}
function retire(){var old=a.drawDevice;invalidate a;return int(isvalid old)+","+int(isvalid b)+","+b.drawDevice.drawer;}
class CustomDevice extends Window.PassThroughDrawDevice {
 function CustomDevice(){preferredDrawer=3;super.PassThroughDrawDevice();if(preferredDrawer!=3)throw new Exception("reset");}
 function finalize(){global.customFinalized++;}
}
var customFinalized=0;
function finalizeOnly(){a.drawDevice.finalize();return int(isvalid a.drawDevice)+","+a.drawDevice.drawer;}
function customDevice(){var d=new CustomDevice();d.preferredDrawer=2;invalidate d;return customFinalized+","+int(isvalid d);}
`

async function fixture(binary: boolean) {
  const frames = new Map<number, FrameLayer[]>(), recreated: number[] = [], closed: number[] = []
  const f = await headless({ 'device.tjs': source, 'startup.tjs': binary
    ? 'Scripts.compileStorage("device.tjs","savedata/device.cjs",false,true,false);Scripts.execStorage("savedata/device.cjs");'
    : 'Scripts.execStorage("device.tjs");' }, { createRuntime, renderer: {
      present(layers, _width, _height, windowId) { frames.set(windowId!, layers.map((layer) => ({ ...layer,
        pixels: { ...layer.pixels, data: layer.pixels.data.slice() } }))) },
      recreateWindow(id) { recreated.push(id) }, closeWindow(id) { closed.push(id) }, dispose() {},
    } })
  try {
    await f.session.start(); await f.session.idle()
    return { ...f, frames, recreated, closed, a: Number(await f.session.evaluate('a.__windowId')),
      b: Number(await f.session.evaluate('b.__windowId')) }
  } catch (error) {
    try { await f.session.stop() } catch (cleanup) { throw new AggregateError([error, cleanup], 'Draw device startup and cleanup failed', { cause: error }) }
    throw error
  }
}

for (const binary of [false, true]) {
  const mode = variant + '/' + (binary ? 'bytecode' : 'source')
  test(`${mode}: failed passthrough registrations preserve the live tree, focus and bitmap ownership`, async () => {
    const f = await fixture(binary)
    try {
      assert.equal(await f.session.evaluate('(ca.hitThreshold=0,ca.focusable=true,ca.focus())'), '1')
      const count = f.session.inspectOwnership().layerSources, bytes = f.session.snapshot().bitmapBytes
      assert.equal(count, 3)
      assert.equal(await f.session.evaluate('tryDuplicate()'), '8|1|1|1|1|1')
      assert.equal(f.session.inspectOwnership().layerSources, count)
      assert.equal(f.session.snapshot().bitmapBytes, bytes)
      assert.equal(await f.session.evaluate('removePage()'), 'missing page')
      assert.equal(await f.session.evaluate('replacePage()'), '1')
      assert.equal(f.session.inspectOwnership().layerSources, 2)
    } finally {
      await f.session.stop()
      assert(Object.values(f.session.inspectOwnership()).every(value => value === 0))
    }
  })
  test(`${mode}: public draw-device hints select actual CPU composition and recreate only their Window`, { timeout: 60000 }, async () => {
    const f = await fixture(binary)
    try {
      assert.equal(await f.session.evaluate('[Window.PassThroughDrawDevice.dtNone,Window.PassThroughDrawDevice.dtDrawDib,Window.PassThroughDrawDevice.dtDBGDI,Window.PassThroughDrawDevice.dtDBDD,Window.PassThroughDrawDevice.dtDBD3D].join(",")'), '0,1,2,3,4')
      assert.equal(await f.session.evaluate('a.drawDevice.preferredDrawer+","+a.drawDevice.drawer+","+b.drawDevice.drawer'), '1,1,1')
      const cpu = f.frames.get(f.a)!
      assert.equal(cpu.length, 1)
      assert.equal(cpu[0]!.type, 12)
      assert.deepEqual([...cpu[0]!.pixels.data], [255, 0, 0, 255, 0, 0, 255, 255])
      const other = f.frames.get(f.b)!
      assert.equal(await f.session.evaluate('changeHint()'), '1')
      f.recreated.length = 0
      assert.equal(await f.session.evaluate('rebuild()'), '4,4')
      assert.deepEqual(f.recreated, [f.a])
      assert.equal(f.frames.get(f.a)!.length, 2, 'Accelerated route submits the two original layer bitmaps')
      assert.deepEqual(f.frames.get(f.b), other)
      assert.equal(await f.session.evaluate('resizeAndChoose()'), '4')
      assert.equal(f.frames.get(f.a)!.length, 2)
      assert.equal(await f.session.evaluate('rebuild()'), '2,2')
      assert.equal(f.frames.get(f.a)!.length, 1)
      assert.equal(await f.session.evaluate('[readonlyDevice(0),readonlyDevice(1),readonlyDevice(2)].join(",")'), '1,1,1')
    } finally { await f.session.stop() }
    assert.equal(f.session.snapshot().handles, 0)
  })
  test(`${mode}: a borrowed recreate follows its receiver and ignores script fields`, async () => {
    const f = await fixture(binary)
    try {
      f.recreated.length = 0
      assert.equal(await f.session.evaluate('retarget()'), '1,3,2,1,2,1,1,2')
      assert.deepEqual(f.recreated, [f.b])
      assert.equal(f.frames.get(f.a)!.length, 1)
      assert.equal(await f.session.evaluate('rebuild()'), '3,3')
      assert.equal(f.frames.get(f.a)!.length, 2)
    } finally { await f.session.stop() }
    assert.ok(Object.values(f.session.inspectOwnership()).every(value => value === 0))
  })
  test(`${mode}: scaled DrawDib switches to GDI and reevaluates preference on return to actual size`, async () => {
    const f = await fixture(binary)
    try {
      assert.equal(await f.session.evaluate('redrawAtZoom()'), '2,2,3')
      assert.equal(f.frames.get(f.a)!.length, 2)
    } finally { await f.session.stop() }
  })
  test(`${mode}: replacing a draw device invalidates its old identity before interface validation and Window retirement`, { timeout: 60000 }, async () => {
    const f = await fixture(binary)
    try {
      assert.equal(await f.session.evaluate('finalizeOnly()'), '1,1')
      const owners = f.session.inspectOwnership().weakOwners
      assert.equal(await f.session.evaluate('customDevice()'), '1,0')
      await f.session.idle()
      assert.equal(f.session.inspectOwnership().weakOwners, owners)
      assert.equal(await f.session.evaluate('detach()'), '0,1,1')
      assert.deepEqual(f.frames.get(f.a), [])
      assert.equal(await f.session.evaluate('restore()'), '1')
      assert.equal(await f.session.evaluate('forge()'), '0,1,Draw device interface is not owned by this object')
      assert.deepEqual(f.frames.get(f.a), [])
      assert.equal(await f.session.evaluate('replaceFake()'), '1')
      assert.equal(await f.session.evaluate('retire()'), '0,1,1')
      assert.deepEqual(f.closed, [f.a])
    } finally { await f.session.stop() }
    assert.equal(f.session.snapshot().handles, 0)
    assert.ok(Object.values(f.session.inspectOwnership()).every((count) => count === 0))
  })
}
