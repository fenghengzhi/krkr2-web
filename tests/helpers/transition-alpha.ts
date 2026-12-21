// Independent literal pixels derived from pinned TransIntf.cpp and tvpgl.c,
// not from the product transition kernels. Native live Layer observations are
// collected separately by transition-alpha-sdk.ts before any equivalence claim.
export const alphaTransitionBefore = [240,16,32,0, 0,0,0,0, 255,255,255,255, 0,0,0,255] as const
export const alphaTransitionAfter = [8,224,64,0, 255,255,255,255, 0,0,0,0, 255,255,255,255] as const

const alpha1 = [8,223,63,0, 254,254,254,0, 255,255,255,254, 0,0,0,255] as const
const alpha127 = [8,223,63,0, 254,254,254,126, 255,255,255,128, 167,167,167,255] as const
const alpha128 = [8,223,63,0, 254,254,254,128, 255,255,255,126, 170,170,170,255] as const
const alpha255 = [8,223,63,0, 254,254,254,254, 0,0,0,0, 254,254,254,255] as const
// The <512 universal switch path uses NegativeMulTable for alpha. At >=512
// its unconditional path instead interpolates alpha, even at opacity255.
const alphaUniversal128 = [8,223,63,0, 254,254,254,127, 255,255,255,127, 168,168,168,191] as const
const alphaUniversal255 = [8,223,63,0, 254,254,254,254, 0,0,0,0, 254,254,254,254] as const
const alphaWide128 = [8,223,63,0, 254,254,254,127, 255,255,255,127, 168,168,168,255] as const
const add1 = [239,16,32,0, 0,0,0,0, 254,254,254,254, 0,0,0,255] as const
const add127 = [124,119,47,0, 126,126,126,126, 128,128,128,128, 126,126,126,255] as const
const add128 = [124,120,48,0, 127,127,127,127, 127,127,127,127, 127,127,127,255] as const
const add254 = [9,222,63,0, 253,253,253,253, 1,1,1,1, 253,253,253,255] as const
const add255 = [8,223,63,0, 254,254,254,254, 0,0,0,0, 254,254,254,255] as const

// Store wide ticks in decimal text so the fixture, JSON evidence and TJS
// call site all distinguish adjacent integers beyond JavaScript's 2^53.
type Tick = number | string
export const tickExpression = (value: Tick) => typeof value === 'number' ? String(value) : `int("${value}")`
export interface AlphaTransitionCase {
  id: string
  type: 'ltAlpha' | 'ltAddAlpha' | 'ltPsNormal' | 'ltPsScreen'
  kind: 'crossfade' | 'universal' | 'scroll'
  time: Tick
  vague: number
  frames: readonly { tick: Tick; rgba: readonly number[] }[]
}
const normalCases: readonly AlphaTransitionCase[] =
  (['ltAlpha', 'ltAddAlpha', 'ltPsNormal', 'ltPsScreen'] as const).flatMap((type) => {
    const add = type === 'ltAddAlpha'
    return [
      { id: type + '-crossfade', type, kind: 'crossfade' as const, time: 255, vague: 0, frames: [
        { tick: 0, rgba: alphaTransitionBefore }, { tick: 1, rgba: add ? add1 : alpha1 },
        { tick: 127, rgba: add ? add127 : alpha127 }, { tick: 128, rgba: add ? add128 : alpha128 },
        { tick: 254, rgba: add ? add254 : alpha255 }, { tick: 255, rgba: alphaTransitionAfter },
      ] },
      { id: type + '-universal-64', type, kind: 'universal' as const, time: 319, vague: 64, frames: [
        { tick: 0, rgba: alphaTransitionBefore }, { tick: 32, rgba: add ? add128 : alphaUniversal128 },
        { tick: 64, rgba: add ? add255 : alphaUniversal255 }, { tick: 65, rgba: alphaTransitionAfter },
        { tick: 319, rgba: alphaTransitionAfter },
      ] },
      { id: type + '-universal-512', type, kind: 'universal' as const, time: 767, vague: 512, frames: [
        { tick: 0, rgba: alphaTransitionBefore }, { tick: 255, rgba: add ? add128 : alphaWide128 },
        { tick: 512, rgba: add ? add255 : alpha255 }, { tick: 513, rgba: add ? add255 : alpha255 },
        { tick: 767, rgba: alphaTransitionAfter },
      ] },
    ]
  })

const step = 1n << 47n
const columns = 1n << 53n
export const alphaTransitionCases: readonly AlphaTransitionCase[] = [
  ...normalCases,
  { id: 'large-crossfade', type: 'ltAddAlpha', kind: 'crossfade', time: String(255n * step), vague: 0, frames: [
    { tick: String(128n * step - 1n), rgba: add127 },
    { tick: String(128n * step), rgba: add128 },
    { tick: String(255n * step - 1n), rgba: add254 },
    { tick: String(255n * step), rgba: alphaTransitionAfter },
  ] },
  { id: 'large-universal', type: 'ltAlpha', kind: 'universal', time: String(319n * step), vague: 4294967360, frames: [
    { tick: String(32n * step), rgba: alphaUniversal128 },
    { tick: String(64n * step), rgba: alphaUniversal255 },
    { tick: String(65n * step), rgba: alphaTransitionAfter },
    { tick: String(319n * step), rgba: alphaTransitionAfter },
  ] },
  { id: 'large-scroll', type: 'ltAddAlpha', kind: 'scroll', time: String(4n * columns), vague: 0, frames: [
    { tick: String(columns - 1n), rgba: alphaTransitionBefore },
    { tick: String(columns), rgba: [255,255,255,255, 240,16,32,0, 0,0,0,0, 255,255,255,255] },
    { tick: String(3n * columns - 1n), rgba: [0,0,0,0, 255,255,255,255, 240,16,32,0, 0,0,0,0] },
    { tick: String(4n * columns), rgba: alphaTransitionAfter },
  ] },
  // (-1 * 255) modulo 2^64 divided by 2^57 gives phase 127.
  // The next start explicitly retires this still-running transition.
  { id: 'unsigned-clock', type: 'ltAddAlpha', kind: 'crossfade', time: String(1n << 57n), vague: 0, frames: [
    { tick: -1, rgba: add127 }, { tick: 0, rgba: alphaTransitionBefore },
  ] },
]

export function alphaTransitionFiles(): Record<string, Uint8Array> {
  // 4x1 opaque-black uncompressed24-bit BMP; rule sample is literally0.
  const bytes = new Uint8Array(66), view = new DataView(bytes.buffer)
  bytes.set([66,77]); view.setUint32(2,66,true); view.setUint32(10,54,true)
  view.setUint32(14,40,true); view.setInt32(18,4,true); view.setInt32(22,1,true)
  view.setUint16(26,1,true); view.setUint16(28,24,true); view.setUint32(34,12,true)
  return { 'alpha-rule.bmp': bytes }
}
export function alphaTransitionExpected(rgba: readonly number[], completed: boolean) {
  return rgba.join(',') + '|done:' + Number(completed) + '|clock:1|visible:' + (completed ? '0,1' : '1,0')
}
// Display the actual sampled RGB and actual sampled alpha on separate opaque
// rows, avoiding canvas premultiplication hiding zero-alpha nonzero RGB.
export function alphaTransitionCanvas(rgba: readonly number[]) {
  return { width: 4, height: 2, rgba: [
    ...rgba.map((value, index) => index % 4 === 3 ? 255 : value),
    ...rgba.filter((_value, index) => index % 4 === 3).flatMap((a) => [a,a,a,255]),
  ] }
}
export const alphaTransitionLeafExpected = alphaTransitionBefore.join(',') + '|clock:0|paint:0'
export const alphaTransitionOrderExpected = 'left-paint|left-clock|label-paint|right-paint|right-clock'

export const alphaTransitionSource = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=false;
var alphaWindow=new Window();alphaWindow.caption="Alpha transition reference";
alphaWindow.setInnerSize(4,2);alphaWindow.visible=true;
var alphaRoot=new Layer(alphaWindow,null);alphaWindow.add(alphaRoot);alphaRoot.type=ltOpaque;
alphaRoot.setImageSize(4,2);alphaRoot.setSize(4,2);alphaRoot.fillRect(0,0,4,2,0xff000000);
var alphaFore,alphaBack,alphaSaved,alphaView,alphaGuard;
var alphaTick=0,alphaTime=0,alphaClockCalls=0,alphaPaintCalls=0,alphaDone=0;
var alphaLeafClockCalls=0,alphaLeafPaintCalls=0;
// Optional native-reference journal only. Normal Session/browser consumers
// leave this void; no frame, option or callback result is replaced.
var alphaTransitionTrace=void;
function alphaTransitionMark(phase){
 if(global.alphaTransitionTrace!==void)global.alphaTransitionTrace(phase);
}
var alphaBeforeRGB=[0xf01020,0,0xffffff,0],alphaBeforeA=[0,0,255,255];
var alphaAfterRGB=[0x08e040,0xffffff,0,0xffffff],alphaAfterA=[0,255,0,255];
function alphaTransitionRetire(){
 alphaTransitionMark("retire:before");
 if(global.alphaFore!==void && isvalid global.alphaFore)global.alphaFore.stopTransition();
 if(global.alphaBack!==void && isvalid global.alphaBack)global.alphaBack.stopTransition();
 if(global.alphaFore!==void && isvalid global.alphaFore)invalidate global.alphaFore;
 if(global.alphaBack!==void && isvalid global.alphaBack)invalidate global.alphaBack;
 if(global.alphaSaved!==void && isvalid global.alphaSaved)invalidate global.alphaSaved;
 if(global.alphaView!==void && isvalid global.alphaView)invalidate global.alphaView;
 global.alphaGuard=void;
 alphaTransitionMark("retire:after");
}
function alphaReadPixels(target){
 var bytes=[];
 for(var x=0;x<4;x++){
  var rgb=target.getMainPixel(x,0),a=target.getMaskPixel(x,0);
  bytes.add((rgb>>16)&255);bytes.add((rgb>>8)&255);bytes.add(rgb&255);bytes.add(a);
 }
 return bytes.join(",");
}
function alphaTransitionStart(type,kind,time,vague,guard=true){
 alphaTransitionMark("start:before-retire");
 alphaTransitionRetire();
 alphaTransitionMark("start:before-layers");
 global.alphaFore=new Layer(global.alphaWindow,global.alphaRoot);
 global.alphaBack=new Layer(global.alphaWindow,global.alphaRoot);
 global.alphaSaved=new Layer(global.alphaWindow,global.alphaRoot);
 alphaTransitionMark("start:layers-created");
 global.alphaFore.setImageSize(4,1);global.alphaFore.setSize(4,1);global.alphaFore.type=type;
 global.alphaBack.setImageSize(4,1);global.alphaBack.setSize(4,1);global.alphaBack.type=type;
 global.alphaSaved.setImageSize(4,1);global.alphaSaved.setSize(4,1);global.alphaSaved.visible=false;
 alphaTransitionMark("start:images-sized");
 for(var x=0;x<4;x++){
  global.alphaFore.setMainPixel(x,0,global.alphaBeforeRGB[x]);global.alphaFore.setMaskPixel(x,0,global.alphaBeforeA[x]);
  global.alphaBack.setMainPixel(x,0,global.alphaAfterRGB[x]);global.alphaBack.setMaskPixel(x,0,global.alphaAfterA[x]);
 }
 global.alphaFore.visible=true;global.alphaBack.visible=false;
 alphaTransitionMark("start:images-filled");
 if(guard){
  // Fixed Complete(rect) returns MainImage for a childless matching viewport.
  // This ordinary visible child lies wholly outside the4x1 requested region.
  // GetVisibleChildrenCount counts it, but clipping gives it no pixel influence.
  global.alphaGuard=new Layer(global.alphaWindow,global.alphaFore);
  global.alphaGuard.setImageSize(1,1);global.alphaGuard.setSize(1,1);
  global.alphaGuard.type=ltAlpha;global.alphaGuard.setPos(4,0);
  global.alphaGuard.fillRect(0,0,1,1,0);global.alphaGuard.visible=true;
 }
 alphaTransitionMark("start:guard-ready");
 global.alphaView=new Layer(global.alphaWindow,global.alphaRoot);
 global.alphaView.setImageSize(4,2);global.alphaView.setSize(4,2);global.alphaView.type=ltOpaque;
 global.alphaView.fillRect(0,0,4,2,0xff000000);global.alphaView.visible=true;
 alphaTransitionMark("start:view-ready");
 global.alphaTick=0;global.alphaTime=time;global.alphaClockCalls=0;global.alphaPaintCalls=0;global.alphaDone=0;
 global.alphaFore.onPaint=function(){global.alphaPaintCalls++;};
 global.alphaFore.onTransitionCompleted=function(dest,src){
  if(dest!==global.alphaFore||src!==global.alphaBack)throw new Exception("Wrong alpha transition owners");
  global.alphaDone++;
 };
 alphaTransitionMark("start:before-transition");
 global.alphaFore.beginTransition(kind,false,global.alphaBack,%[time:time,vague:vague,rule:"alpha-rule.bmp",
  from:4294967296,stay:4294967296,selfupdate:true,
  callback:function(){global.alphaClockCalls++;return global.alphaTick;}]);
 alphaTransitionMark("start:after-transition");
 return "started";
}
function alphaTransitionLeaf(type){
 // A separate never-shown owned Window keeps this negative control outside
 // any asynchronous initial paint of the visible inspection Window.
 var w=new Window();w.setInnerSize(4,1);w.visible=false;
 var root=new Layer(w,null),f=new Layer(w,root),b=new Layer(w,root),saved=new Layer(w,root);
 // The manager detaches from a live window during Layer invalidation.
 // Register children before the root so all four retire inside Window.
 w.add(saved);w.add(f);w.add(b);w.add(root);
 root.setImageSize(4,1);root.setSize(4,1);
 f.setImageSize(4,1);f.setSize(4,1);f.type=type;f.visible=true;
 b.setImageSize(4,1);b.setSize(4,1);b.type=type;b.visible=false;
 saved.setImageSize(4,1);saved.setSize(4,1);saved.visible=false;
 for(var x=0;x<4;x++){
  f.setMainPixel(x,0,global.alphaBeforeRGB[x]);f.setMaskPixel(x,0,global.alphaBeforeA[x]);
  b.setMainPixel(x,0,global.alphaAfterRGB[x]);b.setMaskPixel(x,0,global.alphaAfterA[x]);
 }
 global.alphaLeafClockCalls=0;global.alphaLeafPaintCalls=0;
 f.onPaint=function(){global.alphaLeafPaintCalls++;};
 f.beginTransition("crossfade",false,b,%[time:255,selfupdate:true,
  callback:function(){global.alphaLeafClockCalls++;return 127;}]);
 f.update();var calls=global.alphaLeafClockCalls,paints=global.alphaLeafPaintCalls;
 saved.piledCopy(0,0,f,0,0,4,1);
 var clockChanged=int(global.alphaLeafClockCalls>calls),paintChanged=int(global.alphaLeafPaintCalls>paints);
 var result=alphaReadPixels(saved)+"|clock:"+clockChanged+"|paint:"+paintChanged;
 f.stopTransition();b.stopTransition();alphaTransitionMark("leaf:before-close");invalidate w;
 if(isvalid root || isvalid f || isvalid b || isvalid saved)throw new Exception("Leaf layer survived its window");
 alphaTransitionMark("leaf:closed");
 return result;
}
function alphaTransitionSample(tick){
 var calls=global.alphaClockCalls;
 global.alphaTick=tick;global.alphaFore.update();
 var target=global.alphaSaved;
 if(tick==global.alphaTime){
  // Completion exchanges the visible owners. Finish through the real Window
  // update, then read the now-visible source's own original image rather than
  // asking the retired destination to represent the final transition frame.
  alphaTransitionMark("sample:before-window-update");
  global.alphaWindow.update();target=global.alphaBack;
  alphaTransitionMark("sample:after-window-update");
 }else{
  alphaTransitionMark("sample:before-piled-copy");
  global.alphaSaved.piledCopy(0,0,global.alphaFore,0,0,4,1);
  alphaTransitionMark("sample:after-piled-copy");
 }
 var clockChanged=int(global.alphaClockCalls>calls),completed=global.alphaDone;
 var result=alphaReadPixels(target)+"|done:"+completed+"|clock:"+clockChanged+
  "|visible:"+int(global.alphaFore.visible)+","+int(global.alphaBack.visible);
 for(var x=0;x<4;x++){
  var rgb=target.getMainPixel(x,0),a=target.getMaskPixel(x,0);
  global.alphaView.setMainPixel(x,0,rgb);global.alphaView.setMaskPixel(x,0,255);
  global.alphaView.setMainPixel(x,1,a*0x010101);global.alphaView.setMaskPixel(x,1,255);
 }
 return result;
}
var alphaOrderRows=[],alphaOrderLabel=null;
function alphaOrderLayer(parent,left,shown){
 var layer=new Layer(global.alphaWindow,parent);
 layer.setImageSize(2,2);layer.setSize(2,2);layer.setPos(left,0);layer.visible=shown;
 return layer;
}
function alphaTransitionOrder(){
 alphaTransitionRetire();
 var root=global.alphaRoot,left=alphaOrderLayer(root,0,true),right=alphaOrderLayer(root,2,true);
 var first=alphaOrderLayer(root,0,false),second=alphaOrderLayer(root,2,false);
 var label=alphaOrderLayer(left,0,true),target=alphaOrderLayer(root,0,false);
 target.setImageSize(4,2);target.setSize(4,2);
 global.alphaOrderLabel=label;
 left.onPaint=function(){global.alphaOrderRows.add("left-paint");};
 right.onPaint=function(){global.alphaOrderRows.add("right-paint");};
 label.onPaint=function(){global.alphaOrderRows.add("label-paint");};
 // Start in reverse order. The left clock requests a label paint during
 // the same snapshot, before traversal reaches that label.
 right.beginTransition("crossfade",false,second,%[time:255,selfupdate:true,callback:function(){
  global.alphaOrderRows.add("right-clock");return 1;
 }]);
 left.beginTransition("crossfade",false,first,%[time:255,selfupdate:true,callback:function(){
  global.alphaOrderRows.add("left-clock");global.alphaOrderLabel.callOnPaint=true;return 1;
 }]);
 label.callOnPaint=false;left.callOnPaint=true;right.callOnPaint=true;
 global.alphaOrderRows.clear();target.piledCopy(0,0,root,0,0,4,2);
 var result=global.alphaOrderRows.join("|");
 left.stopTransition();right.stopTransition();global.alphaOrderLabel=null;
 invalidate label;invalidate left;invalidate right;invalidate first;invalidate second;invalidate target;
 return result;
}
function alphaTransitionClose(){
 alphaTransitionRetire();invalidate global.alphaWindow;
 if(isvalid global.alphaRoot)throw new Exception("Primary layer survived its window");
 return "closed";
}
Debug.message("alpha-transition-ready");
`

export function alphaTransitionSessionFiles(binary: boolean): Record<string, string | Uint8Array> {
  return { ...alphaTransitionFiles(), 'alpha-transition.tjs': alphaTransitionSource,
    'startup.tjs': binary
      ? 'Scripts.compileStorage("alpha-transition.tjs","savedata/alpha-transition.cjs",false,true,false);Scripts.execStorage("savedata/alpha-transition.cjs");'
      : 'Scripts.execStorage("alpha-transition.tjs");' }
}

export const alphaTransitionChecks = [
  ...alphaTransitionCases.flatMap((c) => [
    ...(c.kind === 'crossfade' ? [{ id: c.id + ':leaf', call: `alphaTransitionLeaf(${c.type})`, expected: alphaTransitionLeafExpected }] : []),
    { id: c.id + ':start', call: `alphaTransitionStart(${c.type},"${c.kind}",${tickExpression(c.time)},${c.vague})`, expected: 'started' },
    ...c.frames.map(({ tick, rgba }) => ({ id: c.id + ':' + tick, call: `alphaTransitionSample(${tickExpression(tick)})`,
      expected: alphaTransitionExpected(rgba, tick === c.time) })),
  ]),
  { id: 'clock-paint-order', call: 'alphaTransitionOrder()', expected: alphaTransitionOrderExpected },
  { id: 'close', call: 'alphaTransitionClose()', expected: 'closed' },
] as const
