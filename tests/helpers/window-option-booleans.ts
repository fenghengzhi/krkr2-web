/** Fixed 2.32stable WindowIntf.cpp 1080/1342/1462/1482 and
 * WindowImpl.cpp 1677: these four setters take variant bool. Focusable and
 * fullscreen explicitly convert through tjs_int at 1282/1597 instead. */
export const windowOptionCases = [
  { id: 'window-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1' },
  { id: 'window-options-integer-controls', expected: '4|1,1,1,1|0,0' },
] as const

export const windowOptionSource = String.raw`
var windowOptionReads=0;
function windowOptionOnce(){global.windowOptionReads++;return 0.5;}
function windowOptionAssign(w,value){
 w.visible=value;w.innerSunken=value;w.showScrollBars=value;w.stayOnTop=value;
}
function windowOptionState(w){return [w.visible,w.innerSunken,w.showScrollBars,w.stayOnTop].join(",");}
function windowOptionObserve(id){
 var w=new Window(),rows=[],result,failed=false,primary;
 try{
  if(id=="window-options-values"){
   var values=[0.5,"0.5",%[]];
   for(var i=0;i<values.count;i++){windowOptionAssign(w,values[i]);rows.add(windowOptionState(w));}
   result=rows.join("|");
  }else if(id=="window-options-integer-controls"){
   global.windowOptionReads=0;
   w.visible=windowOptionOnce();w.innerSunken=windowOptionOnce();
   w.showScrollBars=windowOptionOnce();w.stayOnTop=windowOptionOnce();
   result=global.windowOptionReads+"|"+windowOptionState(w);
   w.focusable=0.5;w.fullScreen=0.5;
   result+="|"+[w.focusable,w.fullScreen].join(",");
  }else throw new Exception("Unknown Window option case");
 }catch(e){failed=true;primary=e;}
 try{if(isvalid w)invalidate w;}catch(e){if(!failed)throw e;Debug.message("window-options-cleanup:"+e.message);}
 if(failed)throw primary;return result;
}
`
