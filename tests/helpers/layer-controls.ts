const stockInputMethods = [
  'getLayerAt', 'onHitTest', 'focus', 'focusNext', 'focusPrev', 'setCursorPos', 'setAttentionPos',
  'setMode', 'removeMode', 'releaseCapture', 'onClick', 'onDoubleClick', 'onMouseDown', 'onMouseUp',
  'onMouseMove', 'onMouseEnter', 'onMouseLeave', 'onMouseWheel', 'onFocus', 'onBlur', 'onNodeEnabled',
  'onNodeDisabled', 'onPaint', 'onTransitionCompleted', 'onBeforeFocus', 'onSearchNextFocusable',
  'onSearchPrevFocusable', 'onKeyDown', 'onKeyUp', 'onKeyPress',
]

/** The fixed Windows player and the two Web kernels run the same public
 * calls. These cases do not use the Web implementation's private fields. */
export const layerControlCases = [
  { id: 'control-arity', expected: 'count,count,count,count,count,count,count,count,count,direction' },
  { id: 'control-instance', expected: 'receiver,receiver,receiver,receiver,receiver,receiver,receiver,receiver,layer,layer,window' },
  { id: 'control-bounds', expected: '5,7,13,6,18,10,-2,-3,127,1,8,5' },
  { id: 'control-paint-receiver', expected: Array(23).fill('receiver').join(',') },
  { id: 'control-paint-property', expected: [...Array(10).fill('convert'), 0, 0, 8, 5, 1122867].join(',') },
  { id: 'control-paint-bounds', expected: '1,6,7,4,2,-2,-1,0,1122867,255,1122867,0,9,6,0,0' },
  { id: 'control-paint-file', expected: '1,1,8,5,1122867,4478310,1122867,4478310' },
  { id: 'control-focus', expected: '1,1,1,1,1,1,1,1' },
  { id: 'control-window-events', expected: [...Array(10).fill('count'), 'receiver', '0', '0'].join(',') },
  { id: 'control-layer-events', expected: [...Array(15).fill('count'), 'receiver', '0', '0'].join(',') },
  { id: 'control-event-fields', expected: 'onClick,1,1,1,onMouseWheel,1,1,-120,3,4,onTransitionCompleted,1,1,1' },
  { id: 'control-key-process', expected: 'onKeyDown,1,1,1,1,1,1,1,1,0,3' },
  { id: 'control-input-receiver', expected: [...stockInputMethods.map(() => 'receiver'), 0, 0].join(',') },
  { id: 'control-input-values', expected: 'convert,convert,convert,1,1,1,0' },
  { id: 'control-input-fields', expected: 'onClick,1,1,1,1,1,1,1,1,1,1,1,4,4,0' },
  { id: 'control-input-after-action', expected: 'onKeyDown,1,1,convert,layer,1,3,3,0' },
] as const

const shortPointerCalls = ['onClick(1)', 'onDoubleClick(1)', 'onMouseDown(1,2,3)', 'onMouseUp(1,2,3)',
  'onMouseMove(1,2)', 'onMouseWheel(0,-120,3)']
function shortCalls(receiver: string, calls: string[]) {
  return [...shortPointerCalls, ...calls].map(call =>
    `try{${receiver}.${call};out.add("miss");}catch(e){out.add(e.message);}`).join('\n')
}

export const layerControlSource = String.raw`
var chapterParentKeys=0;
var chapterBrushReads=0;
property chapterBrush {getter(){
 global.chapterBrushReads++;
 throw new Exception("unexpected-brush-read");
}}
class ChapterNoticeWindow extends Window {
 var reads=0,calls=0;
 function ChapterNoticeWindow(){super.Window();}
 function deliver(e){calls++;return e;}
 property action { getter(){reads++;return deliver incontextof this;} }
}
function chapterControlRun(id,w,r,a,b){
 r.setSize(64,32);a.setSize(8,5);b.setSize(9,6);
 a.visible=b.visible=true;
 var out=[],wrong=%[];
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSNativeClassCrash","receiver");
 System.assignMessage("TVPSpecifyLayer","layer");
 System.assignMessage("TVPSpecifyWindow","window");
 System.assignMessage("TVPCannotConvertLayerTypeUsingGivenDirection","direction");
 if(id=="control-arity"){
  try{new Layer(w);out.add("miss");}catch(e){out.add(e.message);}
  try{a.update(0,0,1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setSize(1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setImageSize(1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setImagePos(1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setCursorPos(1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setAttentionPos(1);out.add("miss");}catch(e){out.add(e.message);}
  try{a.saveLayerImage();out.add("miss");}catch(e){out.add(e.message);}
  try{a.convertType();out.add("miss");}catch(e){out.add(e.message);}
  try{a.convertType(dfAuto);out.add("miss");}catch(e){out.add(e.message);}
 }else if(id=="control-instance"){
  var methods=["focus","update","setSize","saveLayerImage","adjustGamma","convertType","flipUD","doBoxBlur"];
  for(var i=0;i<methods.count;i++){
   try{(a[methods[i]] incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
  try{a.parent=wrong;out.add("miss");}catch(e){out.add(e.message);}
  try{w.focusedLayer=wrong;out.add("miss");}catch(e){out.add(e.message);}
  try{new Layer(wrong,null);out.add("miss");}catch(e){out.add(e.message);}
 }else if(id=="control-bounds"){
  b.left=0x20000000000005;b.top=0x20000000000007;
  (a.setSize incontextof b)(12,6);b.width=0x2000000000000d;
  (a.setImageSize incontextof b)(18,10);
  (a.setImagePos incontextof b)(-2,-3);
  b.opacity=0x2000000000007f;
  (a.update incontextof b)(0x20000000000001,0,1,1);
  out=[b.left,b.top,b.width,b.height,b.imageWidth,b.imageHeight,b.imageLeft,b.imageTop,b.opacity,int(b.callOnPaint),a.width,a.height];
 }else if(id=="control-paint-receiver"){
  var names=["setSize","setImageSize","setSizeToImageSize","setPos","setImagePos","setClip","fillRect",
   "colorRect","drawText","saveLayerImage","loadImages","loadProvinceImage","independMainImage",
   "independProvinceImage","adjustGamma","bringToFront","bringToBack","flipLR","flipUD","convertType",
   "doGrayScale","doBoxBlur","update"];
  for(var i=0;i<names.count;i++){
   try{(a[names[i]] incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
 }else if(id=="control-paint-property"){
  System.assignMessage("TJSVariantConvertError","convert");
  global.chapterBrushReads=0;
  a.setImageSize(8,5);a.face=dfAlpha;a.setClip();a.fillRect(0,0,8,5,0xff112233);a.imageModified=false;
  // & passes the property object. Native numeric conversion rejects that
  // variant without evaluating the getter or touching a partially drawn row.
  try{a.setSize(2,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setImageSize(&global.chapterBrush,3);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setPos(1,2,3,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setClip(0,0,1,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.fillRect(0,0,2,1,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.colorRect(0,0,2,1,0,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.drawText(0,0,"A",0xffffff,255,true,0,0,0,0,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.adjustGamma(1,0,255,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.doBoxBlur(1,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.update(0,0,2,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  out.add(global.chapterBrushReads);out.add(int(a.imageModified));out.add(a.width);out.add(a.height);
  out.add(a.getMainPixel(0,0));
 }else if(id=="control-paint-bounds"){
  global.chapterBrushReads=0;
  b.setImageSize(9,6);b.face=dfAlpha;b.holdAlpha=false;b.setClip();b.fillRect(0,0,9,6,0);
  var move=a.setPos incontextof b,clip=a.setClip incontextof b,paint=a.fillRect incontextof b;
  move(2,3,4,2);
  move(4,5,&global.chapterBrush,void);
  move(6,7,&global.chapterBrush,&global.chapterBrush,1);
  (a.setImagePos incontextof b)(-2,-1);
  clip(0x20000000000001,0,2,1);
  out.add(int(paint(0,0,9,6,0x200000ff112233,&global.chapterBrush)===void));
  out.add(b.left);out.add(b.top);out.add(b.width);out.add(b.height);out.add(b.imageLeft);out.add(b.imageTop);
  out.add(b.getMainPixel(0,0));out.add(b.getMainPixel(1,0));out.add(b.getMaskPixel(1,0));
  out.add(b.getMainPixel(2,0));out.add(b.getMainPixel(3,0));clip();
  out.add(b.clipWidth);out.add(b.clipHeight);out.add(a.left);out.add(global.chapterBrushReads);
 }else if(id=="control-paint-file"){
  var path="savedata/chapter-drawing.bmp";
  a.setImageSize(8,5);a.face=dfAlpha;a.setClip();a.fillRect(0,0,8,5,0xff112233);a.fillRect(7,4,1,1,0xff445566);
  out.add(int((b.saveLayerImage incontextof a)(path,"bmp24")===void));
  var load=a.loadImages incontextof b;
  out.add(int(load(path,void)===null));b.setSizeToImageSize();
  out.add(b.width);out.add(b.height);out.add(b.getMainPixel(0,0));out.add(b.getMainPixel(7,4));
  b.fillRect(0,0,8,5,0);load(path);
  out.add(b.getMainPixel(0,0));out.add(b.getMainPixel(7,4));
 }else if(id=="control-focus"){
  a.focusable=b.focusable=true;a.joinFocusChain=b.joinFocusChain=true;
  w.focusedLayer=b;
  out.add(int(w.focusedLayer===b));out.add(int(b.focused));out.add(int(!a.focused));
  out.add(int(b.prevFocusable===a));out.add(int(a.nextFocusable===b));
  w.focusedLayer=void;out.add(int(w.focusedLayer===null));
  out.add(int((a.focus incontextof b)()));out.add(int(w.focusedLayer===b));
 }else if(id=="control-window-events" || id=="control-layer-events"){
  w.reads=w.calls=0;
  if(id=="control-window-events"){
   ${shortCalls('w', ['onKeyDown(13)', 'onKeyUp(13)', 'onKeyPress()', 'onFileDrop()'])}
   try{(w.onClick incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }else{
   ${shortCalls('a', ['onKeyDown(13,0)', 'onKeyUp(13,0)', 'onKeyPress("x")', 'onBlur()', 'onFocus()',
     'onBeforeFocus(b,null)', 'onSearchNextFocusable()', 'onSearchPrevFocusable()', 'onTransitionCompleted(b)'])}
   try{(a.onKeyDown incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
  out.add(w.reads);out.add(w.calls);
 }else if(id=="control-input-receiver"){
  w.reads=w.calls=0;
  var calls=${JSON.stringify(stockInputMethods)};
  for(var i=0;i<calls.count;i++){
   try{(a[calls[i]] incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
  out.add(w.reads);out.add(w.calls);
 }else if(id=="control-input-values"){
  System.assignMessage("TJSVariantConvertError","convert");
  global.chapterBrushReads=0;
  a.hitThreshold=b.hitThreshold=0;
  try{r.getLayerAt(&global.chapterBrush,0);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setAttentionPos(2,&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  try{a.setCursorPos(&global.chapterBrush,2);out.add("miss");}catch(e){out.add(e.message);}
  out.add(int(b.getLayerAt(1,1,&global.chapterBrush)===a));
  b.enabled=false;
  out.add(int(r.getLayerAt(1,1,false,&global.chapterBrush)===b));
  out.add(int(a.onHitTest(&global.chapterBrush,&global.chapterBrush,&global.chapterBrush)===void));
  out.add(global.chapterBrushReads);
 }else if(id=="control-input-fields"){
  global.chapterBrushReads=0;w.reads=w.calls=0;
  var tapped=(a.onClick incontextof b)(&global.chapterBrush,void,&global.chapterBrush);
  var moved=a.onMouseWheel(<% 01 ff %>,0x20000000000001,&global.chapterBrush,-2);
  var key=a.onKeyDown(&global.chapterBrush,&global.chapterBrush,false);
  var changed=a.onTransitionCompleted(&global.chapterBrush,b);
  out=[tapped.type,int(tapped.target===b),int((&tapped.x)===(&global.chapterBrush)),int(tapped.y===void),
       int(moved.shift===<% 01 ff %>),int(moved.delta===0x20000000000001),
       int((&moved.x)===(&global.chapterBrush)),int(moved.y==-2),
       int((&key.key)===(&global.chapterBrush)),int((&key.shift)===(&global.chapterBrush)),
       int((&changed.dest)===(&global.chapterBrush)),int(changed.src===b),
       w.reads,w.calls,global.chapterBrushReads];
 }else if(id=="control-input-after-action"){
  System.assignMessage("TJSVariantConvertError","convert");
  r.onKeyDown=function(k,s,p){if(k==13 && !s)global.chapterParentKeys++;};
  global.chapterBrushReads=0;global.chapterParentKeys=0;w.reads=w.calls=0;
  var sent=a.onKeyDown(13,0,&global.chapterBrush);
  out=[sent.type,int(sent.target===a),int((&sent.process)===(&global.chapterBrush))];
  try{a.onKeyDown(&global.chapterBrush,0,true);out.add("miss");}catch(e){out.add(e.message);}
  try{a.onSearchNextFocusable(&global.chapterBrush);out.add("miss");}catch(e){out.add(e.message);}
  out.add(global.chapterParentKeys);out.add(w.reads);out.add(w.calls);out.add(global.chapterBrushReads);
 }else if(id=="control-event-fields"){
  w.action=function(e){return e;};
  var click=w.onClick(0x20000000000001,void,99),wheel=(a.onMouseWheel incontextof b)(1,-120,3,4);
  var transition=a.onTransitionCompleted(b,r);
  out=[click.type,int(click.target===w),int(click.x===0x20000000000001),int(click.y===void),
       wheel.type,int(wheel.target===b),wheel.shift,wheel.delta,wheel.x,wheel.y,
       transition.type,int(transition.target===a),int(transition.dest===b),int(transition.src===r)];
 }else if(id=="control-key-process"){
  w.action=function(e){return e;};
  r.onKeyDown=function(k,s,p){global.chapterParentKeys++;};
  r.onKeyPress=function(k,p){global.chapterParentKeys++;};
  r.onKeyUp=function(k,s,p){global.chapterParentKeys++;};
  global.chapterParentKeys=0;
  var down=a.onKeyDown(0x2000000000000d,0x20000000000000,void);
  var press=a.onKeyPress("\r",void),up=a.onKeyUp(13,0,void),blocked=a.onKeyDown(<%00%>,0,false);
  out=[down.type,int(down.target===a),int(down.key===0x2000000000000d),int(down.shift===0x20000000000000),
       int(down.process===void),int(press.process===void),int(up.process===void),
       int(blocked.process===false),int(blocked.key===<%00%>),global.chapterParentKeys];
  a.onKeyDown(13,0,true);a.onKeyPress("\r",true);a.onKeyUp(13,0,true);
  out.add(global.chapterParentKeys);
 }else throw new Exception("Unknown layer control case");
 return out.join(",");
}
function chapterControlObserve(id){
 var counted=id=="control-window-events" || id=="control-layer-events" || id.indexOf("control-input-")==0;
 var w=counted?new ChapterNoticeWindow():new Window(),r=new Layer(w,null),a=new Layer(w,r),b=new Layer(w,r),failed=false,primary,result;
 try{result=global.chapterControlRun(id,w,r,a,b);}catch(e){failed=true;primary=e;}
 invalidate b;invalidate a;invalidate r;invalidate w;
 if(failed)throw primary;
 return result;
}
`

/** Web-only. Point the script's numeric member into an unrelated window
 * before the game touches any of the real settings, images or input state. */
export const chapterWindows = String.raw`
var storyWindow=new Window(),notesWindow=new Window();
var storyRoot=new Layer(storyWindow,null),notesRoot=new Layer(notesWindow,null);
var storyCard=new Layer(storyWindow,storyRoot),notesCard=new Layer(notesWindow,notesRoot);
var storyBadge=new Layer(storyWindow,storyCard),notesBadge=new Layer(notesWindow,notesCard);
var storyPaints=0,notesPaints=0,actions=[];
function setupChapters(){
 storyWindow.setInnerSize(96,48);notesWindow.setInnerSize(96,48);
 storyRoot.setSize(96,48);notesRoot.setSize(96,48);
 storyCard.__id=notesCard.__id;
 storyCard.__host=function(){throw new global.Exception("game member intercepted an operation");};
 storyCard.__inputAction=function(){throw new global.Exception("game member intercepted an event");};
 storyCard.name="story";notesCard.name="notes";
 notesCard.type=ltOpaque;notesCard.setSize(70,36);notesCard.holdAlpha=false;
 notesCard.fillRect(0,0,70,36,0xffa0b0c0);
 storyCard.type=ltOpaque;storyCard.setSize(64,32);storyCard.setImageSize(70,36);
 storyCard.setImagePos(-3,-2);storyCard.setClip();storyCard.holdAlpha=false;
 storyCard.fillRect(0,0,70,36,0xff204080);
 storyCard.fillRect(0,0,1,1,0xffc83c14);storyCard.flipLR();
 storyCard.setAttentionPos(13,16);
 notesCard.visible=true;storyCard.visible=true;
 storyCard.focusable=true;notesCard.focusable=true;
 notesWindow.focusedLayer=notesCard;storyWindow.focusedLayer=storyCard;
 storyWindow.visible=true;notesWindow.visible=true;
 storyCard.onPaint=function(){global.storyPaints++;};
 notesCard.onPaint=function(){global.notesPaints++;};
 storyWindow.action=function(e){if(e.type=="onClick" && e.target instanceof "Layer")global.actions.add("story:"+e.target.name);return e;};
 notesWindow.action=function(e){if(e.type=="onClick" && e.target instanceof "Layer")global.actions.add("notes:"+e.target.name);};
}
function chapterKeys(){
 global.actions.clear();
 storyRoot.onKeyDown=function(k,s){global.actions.add("down:"+k+":"+s);};
 storyRoot.onKeyUp=function(k,s){global.actions.add("up:"+k+":"+s);};
 storyRoot.onKeyPress=function(k){global.actions.add(k=="\r"?"return":"other");};
 storyCard.onKeyDown(0x2000000000000d,0x20000000000000,true);
 storyCard.onKeyPress("\rmore",true);
 storyCard.onKeyUp(0x2000000000000d,0x20000000000000,true);
 storyCard.onKeyDown(13,0,false);
 storyCard.onKeyDown(13,0,void);storyCard.onKeyPress("\r",void);storyCard.onKeyUp(13,0,void);
 return actions.join(",");
}
function chapterChanges(){
 var a=storyCard,b=notesCard,cache=a.children;
 var out=[a.width,a.height,a.imageLeft,a.imageTop,a.attentionLeft,a.attentionTop,b.width,b.height,
 int(a.getMainPixel(69,0)==0xc83c14),int(b.getMainPixel(0,0)==0xa0b0c0),
 int(a.window===storyWindow),int(a.parent===storyRoot),int(cache[0]===storyBadge),int(b.children[0]===notesBadge),
 int(a.focused),int(b.focused)];
 a.enabled=false;out.add(int(!a.nodeEnabled));out.add(int(b.nodeEnabled));out.add(int(!a.focused));out.add(int(b.focused));
 a.enabled=true;a.visible=false;out.add(int(!a.nodeVisible));out.add(int(b.nodeVisible));
 a.visible=true;storyWindow.focusedLayer=a;
 a.setMode();out.add(int(storyWindow.currentModalLayer===a));out.add(int(notesWindow.currentModalLayer===null));
 a.removeMode();out.add(int(storyWindow.currentModalLayer===null));
 global.storyPaints=global.notesPaints=0;
 a.update(0x20000000000001,0,1,1);
 out.add(int(a.callOnPaint));out.add(int(b.callOnPaint));storyWindow.update();
 out.add(storyPaints);out.add(notesPaints);
 storyBadge.parent=storyRoot;out.add(int(a.children===cache));out.add(a.children.count);
 a.parent=storyBadge;out.add(int(a.parent===storyBadge));out.add(int(b.parent===notesRoot));
 return out.join(",");
}
`
