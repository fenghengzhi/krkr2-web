// Stock WindowIntf.cpp 848-1061. Window callbacks have fewer keyboard
// arguments than their Layer counterparts. onCloseQuery bypasses action.
const windowFields = [
  ['onResize'], ['onActivate'], ['onDeactivate'], ['onPopupHide'], ['onMouseEnter'], ['onMouseLeave'],
  ['onClick', 'x', 'y'], ['onDoubleClick', 'x', 'y'], ['onMouseMove', 'x', 'y', 'shift'],
  ['onMouseDown', 'x', 'y', 'button', 'shift'], ['onMouseUp', 'x', 'y', 'button', 'shift'],
  ['onMouseWheel', 'shift', 'delta', 'x', 'y'], ['onKeyDown', 'key', 'shift'],
  ['onKeyUp', 'key', 'shift'], ['onKeyPress', 'key'], ['onFileDrop', 'files'],
] as const
const pairedMethods = ['setSize', 'setInnerSize', 'setPos', 'setLayerPos', 'setZoom', 'setMinSize', 'setMaxSize']

/** Fixed 2.32stable WindowIntf.cpp 1080/1342/1462/1482 and
 * WindowImpl.cpp 1677: these four setters take variant bool. Focusable and
 * fullscreen explicitly convert through tjs_int at 1282/1597 instead.
 * MenuItemIntf.cpp 350–470 likewise takes variant bool for checked/enabled/
 * radio/visible, while group explicitly takes tjs_int. */
export const windowOptionCases = [
  { id: 'window-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1' },
  { id: 'window-options-integer-controls', expected: '4|1,1,1,1|0,0' },
  { id: 'window-options-popup-visibility', expected: '0,1,0,1,0,0,0,1,1' },
  { id: 'window-options-application-top', expected: '0,1,1,1,0,0,0,1,0' },
  { id: 'window-options-count', expected: Array(10).fill('count').join(',') },
  { id: 'window-options-receiver', expected: Array(15).fill('receiver').join(',') },
  { id: 'window-options-bound', expected: '320,180,385,193,1,1,0,1' },
  { id: 'window-options-action-fields', expected: [...windowFields.map(() => 1), windowFields.length, windowFields.length, 0].join(',') },
  { id: 'window-options-action-receiver', expected: [...windowFields.map(() => 'receiver'), 0, 0, 0].join(',') },
  { id: 'window-options-action-values', expected: '1,1,1,1,1,1,1,1,1,3,3,0' },
  { id: 'window-options-raw-geometry', expected: [...Array(15).fill('convert'), 0].join(',') },
  { id: 'window-options-raw-update', expected: '1,1,1,convert,0' },
  { id: 'window-options-raw-post', expected: 'unknown,key,object,0' },
  { id: 'window-options-raw-screen', expected: 'count,convert,convert,convert,convert,convert,0' },
  { id: 'window-options-screen-mode', expected: '1,1,1,0,0' },
  { id: 'menu-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1|0,0,0,0|4|1,1,1,1|0' },
  { id: 'menu-options-radio', expected: '3,3|1,0|0,1|0,1|1,0' },
] as const

export const windowOptionSource = String.raw`
var windowOptionReads=0;
class WindowOptionItem {function WindowOptionItem(){}}
property windowOptionToken {getter(){
 global.windowOptionReads++;
 throw new Exception("unexpected event parameter read");
}}
class WindowFieldReceiver extends Window {
 var lookups=0,delivered=0;
 function WindowFieldReceiver(){super.Window();}
 property action {getter(){lookups++;return receive incontextof this;}}
 function receive(e){delivered++;return e;}
}
function windowFieldObserve(id,w){
 var target=new WindowFieldReceiver(),rows=[],wrong=%[],ev,failed=false,primary;
 System.assignMessage("TJSNativeClassCrash","receiver");
 global.windowOptionReads=target.lookups=target.delivered=0;
 try{
  if(id=="window-options-action-fields"){
   ${windowFields.map(([name, ...keys]) => {
     const values = [...keys.map(() => '&global.windowOptionToken'), '&global.windowOptionToken']
     const same = keys.map(key => ` && (&ev.${key})===(&global.windowOptionToken)`).join('')
     return `ev=(w.${name} incontextof target)(${values.join(',')});
      rows.add(int(ev.type=="${name}" && ev.target===target${same}));`
   }).join('\n')}
  }else if(id=="window-options-action-receiver"){
   var names=${JSON.stringify(windowFields.map(([name]) => name))};
   for(var i=0;i<names.count;i++){
    try{(target[names[i]] incontextof wrong)();rows.add("miss");}catch(e){rows.add(e.message);}
   }
  }else{
   var wheel=target.onMouseWheel(9,-120,void,&global.windowOptionToken),
       press=target.onKeyPress(&global.windowOptionToken,42),list=["scene.ks"],
       drop=target.onFileDrop(list);
   rows=[int(wheel.shift==9),int(wheel.delta==-120),int(wheel.x===void),
    int((&wheel.y)===(&global.windowOptionToken)),int((&press.key)===(&global.windowOptionToken)),
    int(press.type=="onKeyPress"),int(drop.files===list),int(drop.target===target),int(drop.files[0]=="scene.ks")];
  }
  rows.add(target.lookups);rows.add(target.delivered);rows.add(global.windowOptionReads);
 }catch(e){failed=true;primary=e;}
 invalidate target;
 if(failed)throw primary;
 return rows.join(",");
}
function windowRawObserve(id,w){
 var rows=[];
 global.windowOptionReads=0;
 System.assignMessage("TJSVariantConvertError","convert");
 System.assignMessage("TJSVariantConvertErrorToObject","object");
 System.assignMessage("TVPSpecifiedEventNameIsUnknown","unknown");
 System.assignMessage("TVPSpecifiedEventNeedsParameter2","key");
 if(id=="window-options-raw-screen"){
  System.assignMessage("TJSBadParamCount","count");
  try{Window.findFullScreenCandidates(&global.windowOptionToken,2,3,4);rows.add("miss");}catch(e){rows.add(e.message);}
  ${[0,1,2,3,4].map(i => `try{w.findFullScreenCandidates(${[320,240,32,3,1].map((n,k) =>
    k===i?'&global.windowOptionToken':n).join(',')});rows.add("miss");}catch(e){rows.add(e.message);}`).join('\n')}
 }else if(id=="window-options-raw-geometry"){
  ${pairedMethods.flatMap(name => ['&global.windowOptionToken,2', '2,&global.windowOptionToken'].map(args =>
    `try{w.${name}(${args});rows.add("miss");}catch(e){rows.add(e.message);}`)).join('\n')}
  try{w.setMaskRegion(&global.windowOptionToken);rows.add("miss");}catch(e){rows.add(e.message);}
 }else if(id=="window-options-raw-update"){
  rows.add(int(w.update(&global.windowOptionToken)===void));
  rows.add(int(w.update(&global.windowOptionToken,void)===void));
  rows.add(int(w.update(0,&global.windowOptionToken)===void));
  try{w.update(&global.windowOptionToken,0);rows.add("miss");}catch(e){rows.add(e.message);}
 }else{
  try{w.postInputEvent(&global.windowOptionToken,%[]);rows.add("miss");}catch(e){rows.add(e.message);}
  try{w.postInputEvent("onKeyDown",&global.windowOptionToken);rows.add("miss");}catch(e){rows.add(e.message);}
  try{w.postInputEvent("invalid",42);rows.add("miss");}catch(e){rows.add(e.message);}
 }
 rows.add(global.windowOptionReads);return rows.join(",");
}
function windowOptionOnce(){global.windowOptionReads++;return 0.5;}
function windowOptionAssign(w,value){
 w.visible=value;w.innerSunken=value;w.showScrollBars=value;w.stayOnTop=value;
}
function windowOptionState(w){return [w.visible,w.innerSunken,w.showScrollBars,w.stayOnTop].join(",");}
function menuOptionAssign(m,value){m.checked=value;m.enabled=value;m.radio=value;m.visible=value;}
function menuOptionState(m){return [m.checked,m.enabled,m.radio,m.visible].join(",");}
function windowOptionObserve(id){
 var w=new Window(),rows=[],result,failed=false,primary;
 try{
  if(id.indexOf("window-options-action-")==0)result=windowFieldObserve(id,w);
  else if(id.indexOf("window-options-raw-")==0)result=windowRawObserve(id,w);
  else if(id=="window-options-screen-mode"){
   global.windowOptionReads=0;
   Debug.message("begin-screen:query");
   rows.add(int(Window.findFullScreenCandidates(0x20000000000140,240,0,3,1,&global.windowOptionToken)===void));
   Debug.message("end-screen:query");
   rows.add(int(w.findFullScreenCandidates(320,240,16,0,0)===void));
   rows.add(int((w.findFullScreenCandidates incontextof %[])(320,240,32,2,2)===void));
   rows.add(w.fullScreen);rows.add(global.windowOptionReads);result=rows.join(",");
  }
  else if(id=="window-options-values"){
   var values=[0.5,"0.5",%[]];
   for(var i=0;i<values.count;i++){windowOptionAssign(w,values[i]);rows.add(windowOptionState(w));}
   result=rows.join("|");
  }else if(id=="window-options-popup-visibility"){
   w.focusable=false;rows.add(w.visible);
   var values=[false,true,true,false,false,false,true,true];
   for(var i=0;i<values.count;i++){
    if(i==4)w.focusable=true;
    w.visible=values[i];rows.add(w.visible);
   }
   result=rows.join(",");
  }else if(id=="window-options-application-top"){
   var savedTop=System.stayOnTop;
   w.stayOnTop=true;rows.add(System.stayOnTop);rows.add(w.stayOnTop);
   System.stayOnTop=0.5;rows.add(System.stayOnTop);
   w.stayOnTop=false;rows.add(System.stayOnTop);rows.add(w.stayOnTop);
   System.stayOnTop="0.5";rows.add(System.stayOnTop);rows.add(w.stayOnTop);
   System.stayOnTop=%[];rows.add(System.stayOnTop);
   System.stayOnTop=savedTop;rows.add(System.stayOnTop);result=rows.join(",");
  }else if(id=="window-options-integer-controls"){
   global.windowOptionReads=0;
   w.visible=windowOptionOnce();w.innerSunken=windowOptionOnce();
   w.showScrollBars=windowOptionOnce();w.stayOnTop=windowOptionOnce();
   result=global.windowOptionReads+"|"+windowOptionState(w);
   w.focusable=0.5;w.fullScreen=0.5;
   result+="|"+[w.focusable,w.fullScreen].join(",");
  }else if(id=="window-options-count" || id=="window-options-receiver"){
   System.assignMessage("TJSBadParamCount","count");
   System.assignMessage("TJSNativeClassCrash","receiver");
   var methods=["setInnerSize","setSize","setPos","setLayerPos","setZoom","setMinSize","setMaxSize","add","remove","postInputEvent"];
   var receiver=w;
   if(id=="window-options-receiver"){
    receiver=%[];
    methods.add("bringToFront");methods.add("update");methods.add("hideMouseCursor");
    methods.add("removeMaskRegion");methods.add("onResize");
   }
   for(var i=0;i<methods.count;i++){
    try{(w[methods[i]] incontextof receiver)();rows.add("missing");}catch(e){rows.add(e.message);}
   }
   result=rows.join(",");
  }else if(id=="window-options-bound"){
   var other=new Window(),first=new WindowOptionItem(),second=new WindowOptionItem();
   try{
    w.setInnerSize(320,180);
    (w.setInnerSize incontextof other)(0x20000000000181,0x200000000000c1,42);
    (w.add incontextof other)(first);(w.add incontextof other)(second);
    w.remove(first);(w.remove incontextof other)(second);
    rows=[w.innerWidth,w.innerHeight,other.innerWidth,other.innerHeight,int(isvalid first),int(isvalid second)];
    invalidate other;
    rows.add(int(isvalid first));rows.add(int(isvalid second));result=rows.join(",");
   }catch(e){failed=true;primary=e;}
   if(isvalid other)invalidate other;
   if(isvalid first)invalidate first;
   if(isvalid second)invalidate second;
  }else if(id=="menu-options-values"){
   var m=new MenuItem(w,"Chapter");w.menu.add(m);
   var values=[0.5,"0.5",%[],void];
   for(var i=0;i<values.count;i++){menuOptionAssign(m,values[i]);rows.add(menuOptionState(m));}
   global.windowOptionReads=0;
   m.checked=windowOptionOnce();m.enabled=windowOptionOnce();
   m.radio=windowOptionOnce();m.visible=windowOptionOnce();m.group=0.5;
   result=rows.join("|")+"|"+global.windowOptionReads+"|"+menuOptionState(m)+"|"+m.group;
  }else if(id=="menu-options-radio"){
   var a=new MenuItem(w,"Route A"),b=new MenuItem(w,"Route B");w.menu.add(a);w.menu.add(b);
   a.group=3.5;b.group=3.5;a.radio=0.5;b.radio=-0.5;
   rows.add([a.group,b.group].join(","));
   a.checked=0.5;rows.add([a.checked,b.checked].join(","));
   b.checked=%[];rows.add([a.checked,b.checked].join(","));
   a.checked="0.5";rows.add([a.checked,b.checked].join(","));
   a.checked="1";rows.add([a.checked,b.checked].join(","));
   result=rows.join("|");
  }else throw new Exception("Unknown Window or MenuItem option case");
 }catch(e){failed=true;primary=e;}
 try{if(isvalid w)invalidate w;}catch(e){if(!failed)throw e;Debug.message("window-options-cleanup:"+e.message);}
 if(failed)throw primary;return result;
}
`

/** A no-change query can list several bit depths on Windows. Check the
 * actual desktop and all ranked rows without assuming the runner's size. */
export function fullscreenJournal(bytes: Uint8Array, status: string) {
  const log = new TextDecoder('utf-16le').decode(bytes).split(/\r?\n/)
    .map(line => line.replace(/^\d\d:\d\d:\d\d /, ''))
  const begin = 'begin-screen:query', end = 'end-screen:query'
  const start = log.indexOf(begin), stop = log.indexOf(end)
  const messages = start >= 0 && stop > start ? log.slice(start + 1, stop) : []
  const invalid = { status, messages, observed: undefined }
  if (!messages.length || start !== log.lastIndexOf(begin) || stop !== log.lastIndexOf(end)) return invalid
  const header = [
    '(info) Searching best fullscreen resolution ...',
    '(info) condition: preferred screen mode: Width=320, Height=240, BitsPerPixel=unspecified',
    '(info) condition: mode: fsrNoChange',
    '(info) condition: zoom mode: inner',
  ]
  if (!header.every((line, index) => messages[index] === line)) return invalid
  const current = /^\(info\) environment: default screen mode: Width=(\d+), Height=(\d+), BitsPerPixel=(\d+)$/.exec(messages[4] ?? '')
  if (!current) return invalid
  const [, width, height, bpp] = current.map(Number)
  const results = messages.indexOf('(info) result: candidates:')
  if (!width || !height || !bpp || results < 8 || results === messages.length - 1 ||
      !messages.includes('(info) environment: available display modes:')) return invalid
  const scale = Math.min(width / 320, height / 240)
  const desired = scale > 1 && scale < 1.034 ? 1 : scale
  let previous = -1
  const candidates = []
  for (const line of messages.slice(results + 1)) {
    const match = /^\(info\)  Width=(\d+), Height=(\d+), BitsPerPixel=(\d+), ZoomNumer=(\d+), ZoomDenom=(\d+), RankZoomIn=(\d+), RankBPP=(\d+), RankZoomBeauty=(\d+), RankSize=(\d+)$/.exec(line)
    if (!match) return invalid
    const [, w, h, depth, n, d, smaller, rank, beauty, size] = match.map(Number)
    if (w !== width || h !== height || !d || n / d !== desired || smaller !== Number(desired < 1) ||
        rank !== Math.abs(depth - bpp) + (depth < bpp ? 1000 : 0) || rank < previous ||
        beauty !== 0 || size !== Math.abs(width * height - 320 * 240)) return invalid
    previous = rank
    candidates.push({ width, height, depth, n, d, smaller, rank, beauty, size })
  }
  return { status, messages, candidates, observed: status }
}
