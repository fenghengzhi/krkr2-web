// Run the same menu script in the fixed Windows player and both Web VMs.
// The Web-only mutation of __id lives separately below.
export const layerHitCases = [
  { id: 'hit-mask-threshold', expected: 'card,81,base,card,-1,card,base' },
  { id: 'hit-province-offset', expected: 'base,card,base,card,base,0' },
  { id: 'hit-other-mode', expected: '2,base,card,root,5:5:1/6:5:1' },
  { id: 'hit-override-order', expected: '1,0,base,card,base,card,0,92,1' },
  { id: 'hit-receiver', expected: 'receiver,receiver,receiver,receiver,count,count,primary,primary' },
  { id: 'hit-convert', expected: '0,1,0,1,1,0,1,0,1,0' },
] as const

export const layerHitSource = String.raw`
class ChoiceHitCard extends Layer {
 var orderWrites=0;
 function ChoiceHitCard(w,p){super.Layer(w,p);}
 property order { getter(){return 92;} setter(value){orderWrites++;} }
}
var choiceHitTrace=[];
function choiceHitRun(id,r,b,c){
 r.name="root";r.setSize(80,40);
 b.name="base";b.setPos(8,4,32,20);b.hitThreshold=0;b.visible=true;
 c.name="card";c.type=ltAlpha;c.face=dfAlpha;c.setPos(8,4,32,20);
 c.setImageSize(40,24);c.setImagePos(-3,-2);c.setClip();c.fillRect(0,0,40,24,0);
 c.setMaskPixel(8,7,80);c.setProvincePixel(9,7,6);c.visible=true;
 var out=[];
 if(id=="hit-mask-threshold"){
  c.hitThreshold=80;out.add(r.getLayerAt(13,9).name);
  c.hitThreshold=0x20000000000051;out.add(c.hitThreshold);out.add(r.getLayerAt(13,9).name);
  c.hitThreshold=0x20000000000050;out.add(r.getLayerAt(0x2000000000000d,9).name);
  c.hitThreshold=0xffffffff;out.add(c.hitThreshold);out.add(r.getLayerAt(14,9).name);
  c.hitThreshold=256;out.add(r.getLayerAt(13,9).name);
 }else if(id=="hit-province-offset"){
  c.hitType=htProvince;c.hitThreshold=256;
  out.add(r.getLayerAt(13,9).name);out.add(r.getLayerAt(14,9).name);
  out.add(c.getLayerAt(6,5,true).name);out.add(c.getLayerAt(6,5).name);
  c.setProvincePixel(9,7,0);out.add(r.getLayerAt(14,9).name);out.add(c.getProvincePixel(9,7));
 }else if(id=="hit-other-mode"){
  c.hitType=2;c.hitThreshold=256;
  c.onHitTest=function(x,y,hit){
   global.choiceHitTrace.add([x,y,int(hit)].join(":"));
   (global.Layer.onHitTest incontextof this)(x,y,x==6);
  };
  global.choiceHitTrace=[];
  out.add(c.hitType);out.add(r.getLayerAt(13,9).name);out.add(r.getLayerAt(14,9).name);
  out.add(r.getLayerAt(40,9).name);out.add(global.choiceHitTrace.join("/"));
 }else if(id=="hit-override-order"){
  b.absolute=10;c.absolute=20;out.add(int(r.absoluteOrderMode));
  c.bringToBack();out.add(int(r.absoluteOrderMode));out.add(r.getLayerAt(13,9).name);
  c.bringToFront();out.add(r.getLayerAt(13,9).name);
  (c.bringToFront incontextof b)();out.add(r.getLayerAt(13,9).name);
  (c.bringToBack incontextof b)();out.add(r.getLayerAt(13,9).name);
  out.add(c.orderWrites);out.add(c.order);out.add(c.absolute);
 }else if(id=="hit-receiver"){
  System.assignMessage("TJSNativeClassCrash","receiver");
  System.assignMessage("TJSBadParamCount","count");
  System.assignMessage("TVPCannotMovePrimaryOrSiblingless","primary");
  var methods=["getLayerAt","onHitTest","bringToFront","bringToBack"],wrong=%[];
  for(var i=0;i<methods.count;i++){
   try{(c[methods[i]] incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
  try{c.getLayerAt(1);}catch(e){out.add(e.message);}
  try{c.onHitTest(1,2);}catch(e){out.add(e.message);}
  try{r.bringToBack();}catch(e){out.add(e.message);}
  try{r.bringToFront();}catch(e){out.add(e.message);}
 }else if(id=="hit-convert"){
  var values=[0.5,-1,4294967296,4294967297,"1"];
  for(var i=0;i<values.count;i++){c.holdAlpha=values[i];out.add(int(c.holdAlpha));}
  var flags=[0,0.5,"0.5",4294967296,void];
  for(var i=0;i<flags.count;i++){r.absoluteOrderMode=flags[i];out.add(int(r.absoluteOrderMode));}
 }else throw new Exception("Unknown menu hit case");
 return out.join(",");
}
function choiceHitObserve(id){
 var w=new Window(),r=new Layer(w,null),b=new Layer(w,r),c=new ChoiceHitCard(w,r),result,failed=false,primary;
 try{result=global.choiceHitRun(id,r,b,c);}catch(e){failed=true;primary=e;}
 invalidate c;invalidate b;invalidate r;invalidate w;
 if(failed)throw primary;
 return result;
}
`

export const choiceMenuSource = String.raw`
var menuHits=0,menuMoves=[],menuClicks=[];
var menuBase=new Layer(win,root),menuCard=new ChoiceHitCard(win,root);
function setupMenuChoice(l,title,color){
 win.add(l);l.name=title;l.setPos(20,12,80,40);l.setImageSize(80,40);
 l.type=ltAlpha;l.face=dfAlpha;l.setClip();l.fillRect(0,0,80,40,color);l.visible=true;
 l.onMouseEnter=function(){global.menuMoves.add("+"+this.name);};
 l.onMouseLeave=function(){global.menuMoves.add("-"+this.name);};
 l.onClick=function(x,y){
  global.menuClicks.add(this.name);
  global.Debug.message("choice-click-"+global.menuClicks.count+":"+this.name);
 };
}
setupMenuChoice(menuBase,"base",0xff205090);
setupMenuChoice(menuCard,"card",0xffd06020);
menuCard.onHitTest=function(x,y,hit){
 global.menuHits++;(global.Layer.onHitTest incontextof this)(x,y,x<60);
};
function menuEdit(){
 var c=global.menuCard,b=global.menuBase,original=c.__id;
 global.menuHits=0;global.menuMoves=[];
 c.__id=b.__id;
 c.hitThreshold=0x20000000000100;c.hitType=htProvince;c.holdAlpha=0x100000000;
 c.joinFocusChain=false;c.showParentHint=false;c.imageModified=false;
 c.absolute=100;b.absolute=200;c.bringToFront();
 var row=[c.name,c.hitType,c.hitThreshold,c.holdAlpha,c.joinFocusChain,c.imageModified,
  c.absolute,c.orderWrites,b.hitType,b.hitThreshold,b.absolute,global.menuHits,global.menuMoves.count];
 c.__id=original;
 return row.join("|");
}
function menuReveal(){
 var c=global.menuCard,b=global.menuBase,original=c.__id;
 global.menuMoves=[];
 c.setProvincePixel(20,18,1);c.setProvincePixel(65,18,1);
 c.__id=b.__id;
 var result=global.root.getLayerAt(40,30).name+"|"+global.root.getLayerAt(85,30).name;
 c.__id=original;return result;
}
`
