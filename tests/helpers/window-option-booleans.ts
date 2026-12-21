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
  { id: 'menu-options-values', expected: '1,1,1,1|0,0,0,0|1,1,1,1|0,0,0,0|4|1,1,1,1|0' },
  { id: 'menu-options-radio', expected: '3,3|1,0|0,1|0,1|1,0' },
] as const

export const windowOptionSource = String.raw`
var windowOptionReads=0;
class WindowOptionItem {function WindowOptionItem(){}}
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
