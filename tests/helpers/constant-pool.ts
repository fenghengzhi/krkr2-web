import { tvpConstants } from '../../src/engine/tvp/constants.ts'
import { bytecodeOffsets } from './binary-scripts.ts'

// Use unmodified binding text too. A WebKit run failed before reaching
// the first line of game code, at the clMinimize assignment in this script.
export const startupConstants = '[clIdle,clDeactivate,clMinimize,clAll,vomOverlay,vomLayer,vomMixer,vomMFEVR,perPrepare,clBtnFace,crArrow,VK_F24,VK_PADANY,gcsAuto,imageTagLayerType.psdiff5.type,dtnAuto].join(",")'
export const startupValues = '5,10,15,100,0,1,2,3,2,2147483663,-2,135,479,-1,27,0'

// Decode the exported operands in addition to asking the runtime to
// execute them. Do not assume that the failing instruction stays at 1060
// as new platform constants are added.
export function compactOperands(bytes: Uint8Array) {
  const { objects, pools } = bytecodeOffsets(bytes)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const count = (offset: number) => view.getUint32(offset, true)
  const names: string[] = [], utf16 = new TextDecoder('utf-16le')
  let cursor = pools[5].count + 4
  for (let i = 0; i < count(pools[5].count); i++) {
    const size = count(cursor) * 2
    names.push(utf16.decode(bytes.subarray(cursor + 4, cursor + 4 + size)))
    cursor += 4 + Math.ceil(size / 4) * 4
  }
  const { codeWords: words, data, dataCount } = objects[0]
  const operand = (slot: number, type: number) => {
    if (slot < 0 || slot >= count(dataCount) || view.getUint16(data + slot * 4, true) !== type)
      throw new Error('Incorrect TJS constant type at slot ' + slot)
    return view.getUint16(data + slot * 4 + 2, true)
  }
  const rows = []
  for (let i = 0; i + 6 < words.length; i++) {
    // VM_CONST %1, *value followed by VM_SPDS %-1.*name, %1.
    if (words[i] !== 1 || words[i + 1] !== 1 || words[i + 3] !== 111 ||
        words[i + 4] !== -1 || words[i + 6] !== 1) continue
    const nameSlot = words[i + 5], valueSlot = words[i + 2]
    const name = names[operand(nameSlot, 3)]
    if (!['clIdle', 'clDeactivate', 'clMinimize', 'clAll'].includes(name)) continue
    const value = view.getInt8(pools[0].count + 4 + operand(valueSlot, 6))
    rows.push({ instruction: i + 3, nameSlot, valueSlot, name, value })
    if (name === 'clAll') break
  }
  return rows
}
export const compactPairs = [['clIdle', 5], ['clDeactivate', 10], ['clMinimize', 15], ['clAll', 100]]

// Distinct numeric constants and member names use consecutive pairs of
// pool slots, including 254/255, 256/257 and 258/259. The script checks
// through dynamic member names, independent of its compiled name operands.
export const chapterCount = 1537
export const chapterTable = 'const ' + Array.from({ length: chapterCount },
  (_, i) => 'chapterPrice' + i + '=' + (9007199254740993n + BigInt(i))).join(',\n') + ';\n' + String.raw`
class ChapterIndex {
 var prices,alias;
 function ChapterIndex(){
  prices=[chapterPrice0,chapterPrice127,chapterPrice128,chapterPrice129,chapterPrice1536];
  alias=prices;
 }
 function read(i){return alias[i];}
}
function checkChapterTable(){
 var names=[],total=0;
 for(var i=0;i<1537;i++){
  var amount=global["chapterPrice"+i];
  if(amount!==0x20000000000001+i)throw new Exception("chapterPrice"+i+"="+amount);
  total+=amount-0x20000000000001;
 }
 var index=new ChapterIndex(),read=index.read;
 for(var j=0;j<index.prices.count;j++)names.add(read(j));
 return total+"|"+names.join(",")+"|"+int(index.prices===index.alias);
}
`
export const chapterResult = String(chapterCount * (chapterCount - 1) / 2) + '|' +
  [0, 127, 128, 129, 1536].map(i => String(9007199254740993n + BigInt(i))).join(',') + '|1'

export const poolFiles = {
  'platform.tjs': tvpConstants,
  'chapters.tjs': chapterTable,
  'startup.tjs': String.raw`
System.exitOnNoWindowStartup=false;
function reportPool(stage){
 var values=${startupConstants};
 if(values!="${startupValues}")throw new Exception("Bad constants in "+stage+": "+values);
 Debug.message("pool:"+stage+":"+values);
}
reportPool("initial");
Scripts.execStorage("chapters.tjs");
var chapterSource=checkChapterTable();
Scripts.compileStorage("platform.tjs","savedata/platform.cjs",false,true,false);
Scripts.compileStorage("chapters.tjs","savedata/chapters.cjs",false,true,false);
// The second pass must populate the globals itself. No skipped store
// can inherit a correct price or class from the source run.
for(var slot=0;slot<1537;slot++)global["chapterPrice"+slot]=-1;
delete global.ChapterIndex;delete global.checkChapterTable;
clIdle=-1;clDeactivate=-1;clMinimize=-1;clAll=-1;
Scripts.execStorage("savedata/platform.cjs");
reportPool("compiled");
Scripts.execStorage("savedata/chapters.cjs");
var chapterBinary=checkChapterTable();
Debug.message("pool:ready");
`,
}
