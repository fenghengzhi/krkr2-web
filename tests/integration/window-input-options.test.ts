import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'

const source = String.raw`
System.exitOnWindowClose=false;
var report=[],entered="";
var a=new Window();a.visible=true;a.setInnerSize(100,80);a.setZoom(2,1);a.setLayerPos(3,4);
var root=new Layer(a,null);a.add(root);root.setSize(100,80);root.focusable=true;
root.imeMode=imOpen;root.setAttentionPos(12,5);root.useAttention=true;root.focus();
a.onMouseWheel=function(shift,delta,x,y){global.report.add(["W",shift,delta,x,y].join(","));};
root.onMouseWheel=function(shift,delta,x,y){global.report.add(["L",shift,delta,x,y].join(","));};
root.onKeyPress=function(key,process){global.entered+=key;};
System.setArgument("-wheel","none");System.setArgument("-controlime","yes");
var b=new Window();b.setInnerSize(32,32);b.visible=true;
b.onMouseWheel=function(shift,delta,x,y){global.report.add(["B",shift,delta,x,y].join(","));};
`

for (const binary of [false, true]) for (const [argument, mode, ime] of [
  [undefined, 'dinput', true], ['dinput', 'dinput', false], ['message', 'message', false],
  ['DINPUT', 'none', false], ['', 'none', true], ['none', 'none', true],
] as const) {
  test(`${binary ? 'bytecode' : 'source'}: first Window freezes wheel=${JSON.stringify(argument)} and controlime across later Windows`, async (t) => {
    const change = argument === undefined ? '' : `System.setArgument("-wheel",${JSON.stringify(argument)});`,
      files = {
        'startup.tjs': binary
          ? 'Scripts.compileStorage("options.tjs","savedata/options.cjs",false,true,false);Scripts.execStorage("savedata/options.cjs");'
          : 'Scripts.execStorage("options.tjs");',
        'options.tjs': change + `System.setArgument("-controlime","${ime ? 'NO' : 'no'}");` + source,
      },
      { session, events } = await headless(files)
    t.after(async () => {
      await session.stop()
      assert(Object.values(session.inspectOwnership()).every(count => count === 0))
    })
    await session.start()
    await session.idle()
    const a = Number(await session.evaluate('a.__windowId')), b = Number(await session.evaluate('b.__windowId'))
    for (const id of [a, b]) {
      const view = events.flatMap(e => e.type === 'window-input' && e.windowId === id ? [e.input] : []).at(-1)
      assert(view)
      assert.equal(view.wheelMode, mode)
      assert.equal(view.controlIme, ime)
      if (id === a) {
        assert.equal(view.imeMode, 2)
        assert.deepEqual([view.attentionX, view.attentionY], [30, 18])
      }
    }
    assert.equal(await session.evaluate('System.getArgument("-wheel")+"|"+System.getArgument("-controlime")'), 'none|yes')
    const packet = { type: 'wheel' as const, windowId: a, x: 18, y: 24, delta: -120, shift: 1,
      pointerSequence: 1, physicalScreen: { sequence: 1, x: -321.75, y: 239.5 } }
    const admission = session.acceptInput(packet)
    assert.equal(admission.status, mode === 'none' ? 'ignored' : 'accepted')
    packet.physicalScreen.x = 999
    await admission.completion
    if (mode !== 'none')
      assert.equal(await session.evaluate('root.cursorX+","+root.cursorY'), '6,8')
    // A host without a physical screen observation can pass its captured point.
    await session.input({ type: 'wheel', windowId: b, x: 10, y: 12, shift: 0, delta: 60, paintBoxPoint: { x: 11, y: 13 } })
    assert.equal(await session.evaluate('report.join("|")'), mode === 'none' ? '' :
      (mode === 'message' ? 'W,1,-120,-321,239|L,1,-120,-160,119' : 'W,1,-120,12,16|L,1,-120,6,8') + '|B,0,60,11,13')
    await session.input({ type: 'text', windowId: a, text: '雪の庭' })
    assert.equal(await session.evaluate('entered'), '雪の庭')
    assert.equal(await session.evaluate('root.imeMode==imOpen'), '1')
  })
}
