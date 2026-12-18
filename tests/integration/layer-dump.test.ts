import assert from 'node:assert/strict'
import test from 'node:test'
import { headless } from '../helpers/headless.ts'

const addresses = / \(object 0x([0-9A-F]{8})\) \(native 0x([0-9A-F]{8})\)/
const describe = (text: string) => text.replace(addresses, '')
const source = `
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var win=new Window(),root=new Layer(win,null),page=new Layer(win,root),old=new Layer(win,root),later;
win.add(root);win.add(page);win.add(old);
root.name="Root";page.name="Page";old.name="Previous";
root.setSize(80,60);page.setPos(-3,5,21,9);page.setProvincePixel(0,0,4);
old.setSize(8,8);
var observed=[],caught="";
function observeLayer(line){
 observed.add(line);
 if(line.indexOf("Root (object")>=0){
  Scripts.execStorage("edit.tjs");
  Debug.message("added later");
 }
 if(line.indexOf("Page (object")>=0)invalidate old;
}
function brokenLayerObserver(line){throw new Exception("stop-tree");}
function liveDump(){
 Debug.addLoggingHandler(observeLayer);
 var result=root.dump();
 Debug.removeLoggingHandler(observeLayer);
 return int(result===void);
}
function brokenDump(){
 Debug.addLoggingHandler(brokenLayerObserver);
 try{root.dump();}catch(e){caught=e.message;}
 return caught;
}
`

for (const binary of [false, true]) test((binary ? 'bytecode' : 'source') + ': Layer.dump observes a live subtree after each logging handler and unwinds thrown handlers', async () => {
  const { session, logs } = await headless({
    'startup.tjs': binary ? 'Scripts.compileStorage("dump.tjs","savedata/dump.cjs",false,true,false);Scripts.execStorage("savedata/dump.cjs");'
      : 'Scripts.execStorage("dump.tjs");',
    'dump.tjs': source,
    'edit.tjs': `page.visible=true;later=new Layer(win,root);win.add(later);
      later.name="Later";later.type=ltPsColorDodge5;later.setPos(4,1,13,12);`,
  })
  try {
    await session.start()
    const start = logs.length
    assert.equal(await session.evaluate('liveDump()'), '1')
    const actual = logs.slice(start)
    assert.deepEqual(actual.map(describe), [
      'added later', 'Root (0,0)-(80,60) (80x60) visible index=0 ltOpaque',
      '  Page (-3,5)-(18,14) (21x9) visible index=0 p ltAlpha',
      '  Later (4,1)-(17,13) (13x12) invisible index=1 PsColorDodge5',
    ])
    const lines = actual.slice(1)
    const tokens = lines.flatMap(line => {
      const match = addresses.exec(line)
      assert(match)
      return match.slice(1)
    })
    assert.equal(new Set(tokens).size, 6)
    const observed = (await session.evaluate('observed.join("|")')).split('|')
    assert.deepEqual(observed.map(row => row.slice(9)), lines)
    const history = (await session.evaluate('Debug.getLastLog(4)')).split('\r\n').filter(Boolean)
    assert.deepEqual(history.map(row => row.slice(9)), [lines[0], 'added later', ...lines.slice(1)])
    assert.equal(await session.evaluate('brokenDump()'), 'stop-tree')
    const next = logs.length
    await session.evaluate('root.dump()')
    assert.deepEqual(logs.slice(next), lines)
    assert.equal(await session.evaluate('(function(){page.left=6;page.dump();return page.getProvincePixel(0,0);})()'), '4')
    assert.equal(logs.at(-1), lines[1]!.trimStart().replace('(-3,5)-(18,14)', '(6,5)-(27,14)'))
    await session.evaluate('invalidate win')
  } finally {
    await session.stop()
    assert.equal(session.snapshot().handles, 0)
    assert(Object.values(session.inspectOwnership()).every(n => n === 0))
  }
})

test('Layer.dump uses the native names of every built-in layer mode including the Photoshop operators', async () => {
  const { session, logs } = await headless({ 'startup.tjs': `
    var win=new Window(),root=new Layer(win,null),panel=new Layer(win,root);
    for(var n=0;n<29;n++){panel.type=n;panel.dump();}
  ` })
  try {
    await session.start()
    assert.deepEqual(logs.filter(line => addresses.test(line)).map(line => line.split(' ').at(-1)), [
      'ltBinder', 'ltOpaque', 'ltAlpha', 'ltAdditive', 'ltSubtractive', 'ltMultiplicative', 'ltEffect', 'ltFilter',
      'ltDodge', 'ltDarken', 'ltLighten', 'ltScreen', 'ltAddAlpha', 'PsNormal', 'PsAdditive', 'PsSubtractive',
      'PsMultiplicative', 'PsScreen', 'PsOverlay', 'PsHardLight', 'PsSoftLight', 'PsColorDodge', 'PsColorDodge5',
      'PsColorBurn', 'PsLighten', 'PsDarken', 'PsDifference', 'PsDifference5', 'PsExclusion',
    ])
  } finally { await session.stop() }
})
