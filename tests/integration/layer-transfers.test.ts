import assert from 'node:assert/strict'
import test from 'node:test'
import type { HostHandler } from '../../src/engine/script/runtime.ts'
import { headless, loadHeadlessRuntime } from '../helpers/headless.ts'
import { layerTransferCases, layerTransferSource, oldAlphaPositions } from '../helpers/layer-transfers.ts'
import { layerOrderCases, layerOrderSource } from '../helpers/layer-order.ts'
import { layerJournal, layerJournalIds, layerObservation } from '../helpers/layer-journal.ts'

const variant = process.env.KRKR_TEXT_VARIANT ?? 'asyncify'
if (variant !== 'asyncify' && variant !== 'jspi') throw new Error('Unexpected drawing VM')
const create = await loadHeadlessRuntime(variant)
const legacy = await loadHeadlessRuntime(variant, module => {
  assert(Reflect.deleteProperty(module, '_krkr_layer_transfers_version'))
})
const adversarial = String.raw`
function transferSwapped(){
 var dst=global.transferOutput,src=global.transferInput;
 var saveD=dst.__id,saveS=src.__id;
 dst.face=dfAlpha;dst.fillRect(0,0,8,4,0xff112233);
 src.fillRect(0,0,8,4,0xff123434);
 dst.__id=saveS;src.__id=saveD;
 dst.copyRect(0,0,src,0,0,1,1);
 dst.stretchCopy(1,0,1,1,src,0,0,1,1);
 dst.affineCopy(src,0,0,1,1,true,1,0,0,1,2,0);
 dst.operateRect(3,0,src incontextof dst,0,0,1,1,omOpaque);
 dst.__id=saveD;src.__id=saveS;
 var forged=%[__id:saveS],bad="accepted";
 try{dst.copyRect(4,0,forged,0,0,1,1);}catch(e){bad=e.message;}
 return [transferPixel(0),transferPixel(1),transferPixel(2),transferPixel(3),transferPixel(4),
   src.getMainPixel(0,0)&255,bad].join("|");
}
var transferHandlerMode=0,transferHandlerCalls=0,transferVictim;
function transferRewrite(line){
 if(line.indexOf("HDA Layer.")<0)return;
 global.transferHandlerCalls++;
 if(global.transferHandlerMode==1)throw new Exception("cancel drawing");
 if(global.transferHandlerMode==2){invalidate global.transferInput;return;}
 if(global.transferHandlerMode==3){invalidate global.transferVictim;return;}
 global.transferOutput.holdAlpha=true;
 global.transferInput.setMainPixel(0,0,0xcc6633);
}
function transferReentry(which){
 var src=global.transferInput,dst=global.transferOutput;
 System.assignMessage("TVPHoldDestinationAlphaParameterIsNowDeprecated","HDA %1 %2");
 global.transferHandlerMode=which;global.transferHandlerCalls=0;
 dst.face=dfAlpha;dst.fillRect(0,0,8,4,0x49000000);
 dst.face=dfOpaque;dst.holdAlpha=false;dst.imageModified=false;
 var result="ok";
 Debug.addLoggingHandler(transferRewrite);
 try{dst.blendRect(0,0,src,0,0,1,1,255,false);}
 catch(e){result=e.message;}
 Debug.removeLoggingHandler(transferRewrite);
 return [global.transferHandlerCalls,result,transferPixel(0),int(dst.imageModified),int(isvalid src)].join("|");
}
function transferReleaseDestination(method){
 var src=global.transferInput,dst=new TransferImage(global.transferWindow,global.transferRoot);
 global.transferVictim=dst;global.transferHandlerMode=3;global.transferHandlerCalls=0;
 var result="accepted";
 Debug.addLoggingHandler(transferRewrite);
 try{
  if(method=="stretch")dst.stretchPile(0,0,1,1,src,0,0,1,1,255,0,false);
  else dst.affineBlend(src,0,0,1,1,true,1,0,0,1,0,0,255,0,false);
 }catch(e){result=e.message;}
 Debug.removeLoggingHandler(transferRewrite);
 global.transferVictim=void;
 return [global.transferHandlerCalls,result,int(isvalid dst),int(isvalid src)].join("|");
}
function transferRepeat(){
 var dst=global.transferOutput,src=global.transferInput;
 for(var i=0;i<32;i++)dst.copyRect(i&7,i>>3,src,i&7,i>>3,1,1);
 return transferPixel(7);
}
function transferWarningOrder(){
 var dst=global.transferOutput,src=global.transferInput,rows=[];
 global.transferWarnings=[];global.transferReads=0;
 dst.imageModified=false;
 Debug.addLoggingHandler(transferNotice);
 try{
  // Source bounds and explicit rectangle mode precede the warning.
  try{dst.pileRect(0,0,src,&global.transferOperand,0,1,1,255,0);}catch(e){rows.add(e.message);}
  try{dst.operateRect(0,0,src,0,0,1,1,&global.transferOperand,255,0);}catch(e){rows.add(e.message);}
  // Destination and rectangular opacity follow it.
  try{dst.blendRect(&global.transferOperand,0,src,0,0,1,1,255,&global.transferOperand);}catch(e){rows.add(e.message);}
  try{dst.operateRect(0,0,src,0,0,1,1,1,&global.transferOperand,0);}catch(e){rows.add(e.message);}
  // Stretch has already converted opacity and filter when logging.
  try{dst.stretchPile(0,0,1,1,src,0,0,1,1,&global.transferOperand,0,0);}catch(e){rows.add(e.message);}
  try{dst.stretchBlend(0,0,1,1,src,0,0,1,1,255,&global.transferOperand,0);}catch(e){rows.add(e.message);}
  // Affine opacity and filter precede it, explicit mode and transform follow it.
  try{dst.affinePile(src,0,0,1,1,true,1,0,0,1,0,0,&global.transferOperand,0,0);}catch(e){rows.add(e.message);}
  try{dst.affineBlend(src,0,0,1,1,true,1,0,0,1,0,0,255,&global.transferOperand,0);}catch(e){rows.add(e.message);}
  try{dst.operateAffine(src,0,0,1,1,true,1,0,0,1,0,0,&global.transferOperand,255,0,0);}catch(e){rows.add(e.message);}
  try{dst.affineBlend(src,0,0,1,1,false,0,0,1,0,0,&global.transferOperand,255,0,&global.transferOperand);}catch(e){rows.add(e.message);}
 }catch(e){Debug.removeLoggingHandler(transferNotice);throw e;}
 Debug.removeLoggingHandler(transferNotice);
 return [rows.join(","),global.transferWarnings.join(","),global.transferReads,int(dst.imageModified)].join("|");
}
`

for (const binary of [false, true]) {
  test(variant + (binary ? '/bytecode' : '/source') + ': file-logged Layer trees and warnings agree with live handlers',
    { timeout: 60000 }, async t => {
      const { session } = await headless({
        'startup.tjs': binary
          ? 'Scripts.compileStorage("journal.tjs","savedata/journal.cjs",false,true,false);Scripts.execStorage("savedata/journal.cjs");'
          : 'Scripts.execStorage("journal.tjs");',
        'journal.tjs': 'Debug.startLogToFile(true);\n' + layerOrderSource + layerTransferSource,
      }, { createRuntime: create })
      try {
        await session.start()
        for (const id of layerJournalIds) {
          const row = [...layerOrderCases, ...layerTransferCases].find(row => row.id === id)!
          const status = await session.evaluate(layerObservation(id))
          const log = session.exportSaves().find(item => item.path === 'savedata/krkr.console.log')
          assert(log)
          const evidence = layerJournal(log.bytes, id, status)
          t.diagnostic(JSON.stringify({ id, ...evidence }))
          assert.equal(evidence.observed, row.expected)
          const method = id.startsWith('order-') ? 'layerOrderRun' : 'layerTransferRun'
          assert.equal(await session.evaluate(`${method}("${id}")`), row.expected)
          assert.equal(layerJournal(log.bytes, id, 'error').observed, undefined)
          assert.equal(layerJournal(new Uint8Array(), id, status).observed, undefined)
          assert.equal(layerJournal(Buffer.concat([log.bytes, log.bytes]), id, status).observed, undefined)
        }
        await session.evaluate('(layerTransferClose(),layerOrderClose())')
      } finally {
        await session.stop()
        assert.equal(session.snapshot().handles, 0)
        assert(Object.values(session.inspectOwnership()).every(n => n === 0))
      }
    })
}

for (const binary of [false, true]) for (const direct of [false, true]) for (const native of [true, false]) {
  const label = [variant, binary ? 'bytecode' : 'source', direct ? 'direct' : 'suspendable',
    native ? 'native' : 'legacy'].join('/')
  test(label + ': Layer transfers use registered objects, native error order and live logging handlers', { timeout: 60000 }, async t => {
    const calls = { lookup: 0, direct: 0, copy: 0 }
    const { session, logs } = await headless({
      'startup.tjs': binary
        ? 'Scripts.compileStorage("transfer.tjs","savedata/transfer.cjs",false,true,false);Scripts.execStorage("savedata/transfer.cjs");'
        : 'Scripts.execStorage("transfer.tjs");',
      'transfer.tjs': layerTransferSource + adversarial,
    }, {
      async createRuntime(handler, control, options) {
        const observe: HostHandler = (operation, args, context) => {
          if (operation === 'Layer.identity' || operation === 'Layer.source') calls.lookup++
          if (operation === 'Layer.copy') calls.copy++
          return handler(operation, args, context)
        }
        if (direct) observe.immediateState = (operation, id) => {
          const state = handler.immediateState!(operation, id)
          if (state && operation === 'Layer.state') calls.direct++
          return state
        }
        const runtime = await (native ? create : legacy)(observe, control, options)
        assert.equal(runtime.nativeLayerTransfers, native)
        assert.equal(runtime.nativeLayerDrawing, true)
        return runtime
      },
    })
    try {
      await session.start()
      const observed: Record<string, string> = {}
      const cases = layerTransferCases.filter(({ id }) => native || !id.startsWith('transfer-raw-'))
      for (const { id } of cases) {
        try { observed[id] = await session.evaluate(`layerTransferRun("${id}")`) }
        catch (error) { observed[id] = String(error) }
      }
      t.diagnostic(JSON.stringify({ label, observed }))
      assert.deepEqual(logs.filter(row => row.startsWith('old:Layer.')), oldAlphaPositions.map(row => 'old:Layer.' + row))
      if (native) {
        const order = await session.evaluate('transferWarningOrder()')
        assert.equal(order, Array(10).fill('convert').join(',') +
          '|blendRect:9,operateRect:10,operateAffine:16,affineBlend:15|0|0')
      }
      assert.equal(await session.evaluate('transferCatch(function(){global.transferOutput.assignImages(null);})'), 'layer')
      assert.equal(await session.evaluate('transferSwapped()'), '52/255|52/255|52/255|52/255|51/255|52|layer')
      calls.lookup = calls.direct = calls.copy = 0
      assert.equal(await session.evaluate('transferRepeat()'), '52/255')
      t.diagnostic(JSON.stringify({ label, ...calls }))
      assert.equal(calls.copy, 32)
      // The native receiver supplies its own slot. Only the source needs a
      // state lookup. Old kernels must still look up both ends of each copy.
      assert.equal(calls.direct + calls.lookup, native ? 32 : 64)
      if (direct) assert(calls.direct > 0)
      else assert.equal(calls.direct, 0)
      assert.equal(await session.evaluate('transferReentry(0)'), '1|ok|51/73|1|1')
      assert.equal(await session.evaluate('transferReentry(1)'), '1|cancel drawing|0/73|0|1')
      assert.equal(await session.evaluate('transferReleaseDestination("stretch")'), '1|context|0|1')
      assert.equal(await session.evaluate('transferReleaseDestination("affine")'), '1|context|0|1')
      assert.equal(await session.evaluate('transferReentry(2)'), '1|layer|0/73|0|0')
      await session.evaluate('layerTransferClose()')
      assert.deepEqual(observed, Object.fromEntries(cases.map(({ id, expected }) => [id, expected])))
    } finally {
      await session.stop()
      assert.equal(session.snapshot().handles, 0)
      assert(Object.values(session.inspectOwnership()).every(n => n === 0))
    }
  })
}
