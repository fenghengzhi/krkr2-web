// These cases run in the fixed KRKR2 player as well as the Web kernels.
// Never open an interactive font picker in the Windows reference job.
export const fontMethodCases = [
  { id: 'font-method-arity', expected: 'count,count,count,count,count' },
  { id: 'font-method-owner', expected: 'receiver,receiver,receiver,receiver,receiver' },
  { id: 'font-method-mapping', expected: '106,74,1,106,1,2' },
] as const

export const fontMethodSource = String.raw`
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
 if(id=="font-method-mapping"){a.font.unmapPrerenderedFont();b.font.unmapPrerenderedFont();}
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
