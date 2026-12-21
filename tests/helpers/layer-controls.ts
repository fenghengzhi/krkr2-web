/** The fixed Windows player and the two Web kernels run the same public
 * calls. These cases do not use the Web implementation's private fields. */
export const layerControlCases = [
  { id: 'control-arity', expected: 'count,count,count,count,count,count,count,count,count,direction' },
  { id: 'control-instance', expected: 'receiver,receiver,receiver,receiver,receiver,receiver,receiver,receiver,layer,layer,window' },
  { id: 'control-bounds', expected: '5,7,13,6,18,10,-2,-3,127,1,8,5' },
  { id: 'control-focus', expected: '1,1,1,1,1,1,1,1' },
] as const

export const layerControlSource = String.raw`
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
 }else if(id=="control-focus"){
  a.focusable=b.focusable=true;a.joinFocusChain=b.joinFocusChain=true;
  w.focusedLayer=b;
  out.add(int(w.focusedLayer===b));out.add(int(b.focused));out.add(int(!a.focused));
  out.add(int(b.prevFocusable===a));out.add(int(a.nextFocusable===b));
  w.focusedLayer=void;out.add(int(w.focusedLayer===null));
  out.add(int((a.focus incontextof b)()));out.add(int(w.focusedLayer===b));
 }else throw new Exception("Unknown layer control case");
 return out.join(",");
}
function chapterControlObserve(id){
 var w=new Window(),r=new Layer(w,null),a=new Layer(w,r),b=new Layer(w,r),failed=false,primary,result;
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
 storyWindow.action=function(e){if(e.type=="onClick" && e.target instanceof "Layer")global.actions.add("story:"+e.target.name);};
 notesWindow.action=function(e){if(e.type=="onClick" && e.target instanceof "Layer")global.actions.add("notes:"+e.target.name);};
}
function chapterKeys(){
 global.actions.clear();
 storyRoot.onKeyDown=function(k,s){global.actions.add("down:"+k+":"+s);};
 storyRoot.onKeyUp=function(k,s){global.actions.add("up:"+k+":"+s);};
 storyRoot.onKeyPress=function(k){global.actions.add(k=="\r"?"return":"other");};
 storyCard.onKeyDown(0x2000000000000d,0x20000000000000);
 storyCard.onKeyPress("\rmore");
 storyCard.onKeyUp(0x2000000000000d,0x20000000000000);
 storyCard.onKeyDown(13,0,false);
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
