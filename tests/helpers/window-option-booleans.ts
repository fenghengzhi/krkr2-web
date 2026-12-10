/** Fixed 2.32stable WindowIntf.cpp 1080/1342/1462/1482 and
 * WindowImpl.cpp 1677: these four setters take variant bool. Focusable and
 * fullscreen explicitly convert through tjs_int at 1282/1597 instead.
 * MenuItemIntf.cpp 350–470 likewise takes variant bool for checked/enabled/
 * radio/visible, while group explicitly takes tjs_int. */
export const windowOptionCases = [
  { id: 'window-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1' },
  { id: 'window-options-integer-controls', expected: '4|1,1,1,1|0,0' },
  { id: 'menu-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1|0,0,0,0|4|1,1,1,1|0' },
  { id: 'menu-options-radio', expected: '3,3|1,0|0,1|0,1|1,0' },
] as const

export const windowOptionSource = String.raw`
var windowOptionReads=0;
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
