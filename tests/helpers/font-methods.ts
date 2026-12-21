// These cases run in the fixed KRKR2 player as well as the Web kernels.
// Never open an interactive font picker in the Windows reference job.
export const fontMethodCases = [
  { id: 'font-method-arity', expected: 'count,count,count,count,count' },
  { id: 'font-method-owner', expected: 'receiver,receiver,receiver,receiver,receiver' },
  { id: 'font-method-mapping', expected: '106,74,1,106,1,2' },
  { id: 'font-method-projection', expected: 'Real,0,-106,18,0,74,-23,0' },
  { id: 'font-method-properties', expected: '31,19,19,3300,receiver,receiver' },
] as const

export const fontMethodSource = String.raw`
var captionProperty;
function chapterFontRun(id,a,b) {
 var f=a.font,g=b.font,out=[];
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSNativeClassCrash","receiver");
 if(id=="font-method-arity"){
  try{f.getList();out.add("miss");}catch(e){out.add(e.message);}
  try{f.doUserSelect();out.add("miss");}catch(e){out.add(e.message);}
  try{f.doUserSelect(0,"a","b");out.add("miss");}catch(e){out.add(e.message);}
  try{f.mapPrerenderedFont();out.add("miss");}catch(e){out.add(e.message);}
  try{f.getTextHeight();out.add("miss");}catch(e){out.add(e.message);}
 }else if(id=="font-method-owner"){
  var methods=["getList","doUserSelect","mapPrerenderedFont","unmapPrerenderedFont","getTextWidth"];
  var wrong=%[];
  for(var i=0;i<methods.count;i++){
   try{(f[methods[i]] incontextof wrong)();out.add("miss");}catch(e){out.add(e.message);}
  }
 }else if(id=="font-method-properties"){
  f.height=31;g.height=20;
  &global.captionProperty=(&f.height) incontextof g;
  *(&global.captionProperty)=-19;
  out.add(f.height);out.add(g.height);out.add(*(&global.captionProperty));
  &global.captionProperty=(&f.angle) incontextof g;
  *(&global.captionProperty)=-300;
  out.add(g.angle);
  var fake=%[__data:%[angle:1]];
  &global.captionProperty=(&f.angle) incontextof fake;
  try{var read=*(&global.captionProperty);out.add("miss");}catch(e){out.add(e.message);}
  try{*(&global.captionProperty)=<%01%>;out.add("miss");}catch(e){out.add(e.message);}
  &global.captionProperty=void;
 }else if(id=="font-method-projection"){
  f.face="Caption East";g.face="Caption West";
  f.angle=900;g.angle=-900;f.height=18;g.height=23;
  f.mapPrerenderedFont("mapping-positive.tft");
  g.mapPrerenderedFont("mapping-negative.tft");
  var original=global.Math;
  // Layout belongs to the selected bitmap even if the game installs
  // custom trig functions or borrows a query from a different layer.
  global.Math=%[PI:0,sin:function(x){return 9;},cos:function(x){return 9;}];
  try{
   var wx=f.getEscWidthX("AA");
   out.add(typeof wx);out.add(int(wx));out.add(int(f.getEscWidthY("AA")));
   out.add(int(f.getEscHeightX("AA")));out.add(int(f.getEscHeightY("AA")));
   out.add(int((f.getEscWidthY incontextof g)("AA")));
   out.add(int((f.getEscHeightX incontextof g)("AA")));
   out.add(int(g.getEscHeightY("AA")));
  }catch(e){global.Math=original;throw e;}
  global.Math=original;
 }else if(id=="font-method-mapping"){
  f.face="Chapter dialogue";g.face="Chapter caption";
  f.height=18;g.height=23;
  var before=g.getTextWidth("AA"),extras=0;
  (f.mapPrerenderedFont incontextof g)("mapping-negative.tft",++extras);
  f.mapPrerenderedFont("mapping-positive.tft");
  out.add(f.getTextWidth("AA"));out.add(g.getTextWidth("AA"));
  (f.unmapPrerenderedFont incontextof g)(++extras);
  out.add(int(g.getTextWidth("AA")==before));out.add(f.getTextWidth("AA"));
  out.add(int(b.font===g));out.add(extras);
 }else throw new Exception("Unknown chapter font check");
 return out.join(",");
}
function chapterFontObserve(id){
 var w=new Window(),a=new Layer(w,null),b=new Layer(w,a),result,failed=false,primary;
 try{result=global.chapterFontRun(id,a,b);}catch(e){failed=true;primary=e;}
 if(id=="font-method-mapping" || id=="font-method-projection"){
  a.font.unmapPrerenderedFont();b.font.unmapPrerenderedFont();
 }
 invalidate b;invalidate a;invalidate w;
 if(failed)throw primary;
 return result;
}
`

// A game can define Font before its first use of a text layer. Changing
// script members must not redirect the cached object into a sibling Layer.
export const shadowedFontSource = String.raw`
var fontWindow=new Window(),speechLayer=new Layer(fontWindow,null),otherLayer=new Layer(fontWindow,speechLayer);
function checkPrivateFont(){
 var a=global.speechLayer,b=global.otherLayer,oldId=a.__id,original=global.Font;
 var result="",failed=false,primary,f=void;
 try{
  var mirror=new original(a);
  global.Font=null;
  a.__id=b.__id;
  a.__host=function(){throw new global.Exception("Layer member intercepted the font");};
  f=a.font;var g=b.font;
  f.__host=function(){throw new global.Exception("Font member intercepted the operation");};
  f.height=19;g.height=25;
  f.face="Story dialogue";g.face="Other dialogue";
  f.mapPrerenderedFont("mapping-negative.tft");
  g.mapPrerenderedFont("mapping-positive.tft");
  result=[int(f===a.font),int(f!==g),int(a.__fontData===f.__data),int(b.__fontData===g.__data),
   mirror.height,g.height,f.getTextWidth("AA"),g.getTextWidth("AA"),mirror.getTextWidth("AA")].join(",");
  f.unmapPrerenderedFont();g.unmapPrerenderedFont();
  invalidate mirror;
 }catch(e){failed=true;primary=e;}
 global.Font=original;a.__id=oldId;delete a.__host;
 if(f!==void)delete f.__host;
 if(failed)throw primary;
 return result;
}
`
