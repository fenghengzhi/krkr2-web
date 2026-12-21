// Keep host-independent observations in the same Windows executable as
// registration order, action lifetime and detached popup controls.
export const menuReceiverSource = String.raw`
class RouteMenu extends MenuItem {
 function RouteMenu(owner,label){super.MenuItem(owner,label);}
 function __host(args*){throw new Exception("intercepted host call");}
 function __krkrMenuInsert(args*){throw new Exception("intercepted menu insertion");}
}
function menuConstructorObserve(){
 var empty=new MenuItem(),quiet=new MenuItem(null),rows=[];
 empty.caption="Empty";quiet.caption="Quiet";
 rows.add(empty.caption);rows.add(int(empty.root===null));rows.add(int(empty.parent===null));
 rows.add(int(empty.onClick()===void));rows.add(empty.children.count);
 rows.add(int(quiet.root===quiet));rows.add(int(quiet.onClick()===void));rows.add(quiet.children.count);
 invalidate empty;invalidate quiet;
 System.assignMessage("TJSVariantConvertErrorToObject","owner");
 System.assignMessage("TVPSpecifyWindow","window");
 try{new MenuItem(7,"bad");rows.add("miss");}catch(e){rows.add(e.message);}
 try{new MenuItem(void);rows.add("miss");}catch(e){rows.add(e.message);}
 try{new MenuItem(null,null);rows.add("miss");}catch(e){rows.add(e.message);}
 try{new MenuItem(null,%[]);rows.add("miss");}catch(e){rows.add(e.message);}
 return rows.join("|");
}
function menuErrorObserve(prefix){
 var menu=new MenuItem(null,"Paths"),leaf=new MenuItem(null,"Lake"),fake=%[__menuId:1],rows=[];
 System.assignMessage("TJSBadParamCount",prefix+"-count");
 System.assignMessage("TJSNativeClassCrash",prefix+"-receiver");
 System.assignMessage("TJSVariantConvertError",prefix+"-value");
 System.assignMessage("TVPSpecifyMenuItem",prefix+"-item");
 System.assignMessage("TVPNotChildMenuItem",prefix+"-child");
 var methods=["add","insert","remove","popup","onClick"];
 for(var i=0;i<methods.count;i++){
  try{(menu[methods[i]] incontextof fake)();rows.add("miss");}catch(e){rows.add(e.message);}
 }
 try{menu.add();rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.insert(fake);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.remove();rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.popup(0,1);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.insert(fake,<%00%>);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.remove(null);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.add(42);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.insert(leaf,<%00%>);rows.add("miss");}catch(e){rows.add(e.message);}
 try{menu.remove(leaf);rows.add("miss");}catch(e){rows.add(e.message);}
 rows.add(menu.children.count);rows.add(int(leaf.parent===null));
 invalidate menu;invalidate leaf;
 return rows.join("|");
}
function menuShortcutObserve(){
 var item=new MenuItem(null,"Route"),keys=["shift+f8","CTRL+s","f10","Alt+F2","NoSuchKey",""],rows=[];
 for(var i=0;i<keys.count;i++){item.shortcut=keys[i];rows.add("["+item.shortcut+"]");}
 rows.add(item.caption);invalidate item;return rows.join("|");
}
function menuRouteObserve(){
 var a=%[desk:"west",action:function(event){return [this.desk,event.type,event.target.caption].join("/");}];
 var b=%[desk:"east"];
 var first=new RouteMenu(a,"Sun"),second=new RouteMenu(b,"Moon");
 var lake=new RouteMenu(a incontextof b,"Lake"),hill=new RouteMenu(a,"Hill"),rows=[];
 (first.add incontextof second)(lake incontextof hill);
 (first.insert incontextof second)(hill,0x20000000000000);
 var cache=second.children;
 rows.add(first.children.count);rows.add(int(cache[0]===lake));rows.add(int(cache[1]===hill));
 rows.add(int(hill.root===second));rows.add(int(lake.parent===second));
 rows.add(hill.index);rows.add(lake.index);
 lake.index=0x100000000;rows.add(hill.index);rows.add(lake.index);
 rows.add((hill.onClick incontextof lake)(42));rows.add(hill.onClick());
 cache.clear=function(){throw new Exception("intercepted clear");};
 (first.remove incontextof second)(lake);first.add(lake);
 rows.add(int(second.children===cache));rows.add(cache.count);rows.add(cache[0].caption);
 rows.add(int(lake.parent===first));rows.add(int(lake.root===first));
 invalidate second;rows.add(int(isvalid lake));rows.add(int(isvalid hill));
 invalidate first;rows.add(int(isvalid lake));rows.add(int(isvalid cache));
 return rows.join("|");
}
`

const errorCases = ['initial', 'changed'].map(prefix => ({
  id: 'menu-errors-' + prefix,
  expression: `menuErrorObserve("${prefix}")`,
  expected: [...Array(5).fill('receiver'), ...Array(4).fill('count'), 'item', 'item', 'item', 'value', 'child']
    .map(error => prefix + '-' + error).join('|') + '|0|1',
}))
export const menuReceiverCases = [
  { id: 'menu-construction', expression: 'menuConstructorObserve()', expected: 'Empty|1|1|1|0|1|1|0|owner|owner|window|window' },
  ...errorCases,
  { id: 'menu-shortcut', expression: 'menuShortcutObserve()', expected: '[Shift+F8]|[Ctrl+S]|[F10]|[Alt+F2]|[]|[]|Route' },
  { id: 'menu-route', expression: 'menuRouteObserve()',
    expected: '0|1|1|1|1|0|1|1|0|east/onClick/Lake|west/onClick/Hill|1|1|Hill|1|1|1|0|0|1' },
]
