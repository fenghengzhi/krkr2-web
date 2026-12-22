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
// Keep this independent of the exact exception text in menu-construction.
// A failed allocation in the next chapter must not steal an existing route.
function menuChapterRecovery(){
 var savedExit=System.exitOnWindowClose;System.exitOnWindowClose=false;
 var w=new Window(),movie=new VideoOverlay(w),rows=[];
 w.action=function(e){if(e.type=="onCallbackCommand")return e;};
 var bridge=%[film:movie,action:function(e){return this.film.onCallbackCommand("chapter",e.target);}];
 var chapters=new MenuItem(null,"Chapters"),next=new MenuItem(bridge,"Continue");
 chapters.add(next);
 var children=chapters.children;
 try{new MenuItem(void);rows.add(0);}catch(e){rows.add(1);}
 try{new VideoOverlay(null);rows.add(0);}catch(e){rows.add(1);}
 var event=next.onClick();
 rows.add(int(event.target===movie));rows.add(event.command);rows.add(int(event.arg===next));
 rows.add(int(chapters.children===children && children[0]===next && next.parent===chapters));
 movie.setPeriodEvent(17);rows.add(movie.periodEventFrame);
 invalidate chapters;rows.add(int(!(isvalid next) && isvalid movie));
 invalidate movie;invalidate w;System.exitOnWindowClose=savedExit;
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
function menuWindowClasses(){
 var savedWindow=global.Window,savedMenu=global.MenuItem,oldExit=System.exitOnWindowClose;
 var w=null,root=null,first=null,second=null,rows=[],failed=false,problem;
 var windowTable=%[chapter:"West"],menuTable=%[page:1];
 System.exitOnWindowClose=false;
 try{
  global.Window=windowTable;global.MenuItem=menuTable;
  w=new savedWindow();first=w.drawDevice;root=w.menu;
  rows.add(int(first!==null && isvalid first));rows.add(int(w.drawDevice===first));
  rows.add(int(root instanceof "MenuItem"));rows.add(int(w.menu===root));rows.add(int(root.window===w));
  var row=new savedMenu(null,"Load");root.add(row);
  rows.add(int(row.parent===root && row.root===root));rows.add(int(root.children[0]===row));
  rows.add(int(global.Window===windowTable && global.MenuItem===menuTable));
  global.Window=savedWindow;global.MenuItem=savedMenu;
  second=new Window.PassThroughDrawDevice();w.drawDevice=second;
  rows.add(int(!(isvalid first)));rows.add(int(w.drawDevice===second));
  invalidate w;
  rows.add(int(!(isvalid row)));rows.add(int(!(isvalid root)));rows.add(int(!(isvalid second)));
 }catch(e){failed=true;problem=e;}
 global.Window=savedWindow;global.MenuItem=savedMenu;
 if(w!==null && isvalid w)invalidate w;
 System.exitOnWindowClose=oldExit;
 if(failed)throw problem;
 return rows.join("|");
}
function menuSharedBar(){
 var oldExit=System.exitOnWindowClose;System.exitOnWindowClose=false;
 var w=new Window(),a=w.menu,b=new MenuItem(null,w),rows=[],left=new MenuItem(null,"Load"),right=new MenuItem(null,"Save");
 a.caption="Chapters";b.caption="Bookmarks";
 a.add(left);b.add(right);
 rows.add(a.caption);rows.add(b.caption);rows.add(int(a!==b && a.window===w && b.window===w));
 rows.add(int(left.parent===a && right.parent===b));rows.add(int(left.root===a && right.root===b));
 rows.add(int(a.children[0]===left && a.children.count==1));rows.add(int(b.children[0]===right && b.children.count==1));
 rows.add(left.index);rows.add(right.index);
 b.enabled=false;rows.add(int(a.enabled));a.enabled=true;rows.add(int(b.enabled));
 invalidate b;
 rows.add(int(!(isvalid right) && isvalid left));rows.add(int(w.menu===a && a.caption=="Chapters"));
 invalidate w;System.exitOnWindowClose=oldExit;
 return rows.join("|");
}
function menuOwnerless(){
 var group=new MenuItem(null,"Routes"),spacer=new MenuItem(),regular=new MenuItem(null,"Resume"),rows=[];
 spacer.caption="Extra";group.add(spacer);group.add(regular);
 var list=group.children;
 rows.add(list.count);rows.add(int(list[0]===null));rows.add(int(list[1]===regular));
 rows.add(int(spacer.parent===group));rows.add(int(spacer.root===group));rows.add(spacer.index);
 group.remove(spacer);rows.add(int(group.children===list));rows.add(list.count);rows.add(regular.index);
 rows.add(int(spacer.root===null && spacer.parent===null));
 invalidate group;invalidate spacer;
 return rows.join("|");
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
  { id: 'menu-window-classes', expression: 'menuWindowClasses()', expected: Array(13).fill(1).join('|') },
  { id: 'menu-shared-bar', expression: 'menuSharedBar()', expected: 'Chapters|Bookmarks|1|1|1|1|1|0|1|0|1|1|1' },
  { id: 'menu-ownerless', expression: 'menuOwnerless()', expected: '2|1|1|1|1|0|1|1|0|1' },
  { id: 'menu-route', expression: 'menuRouteObserve()',
    expected: '0|1|1|1|1|0|1|1|0|east/onClick/Lake|west/onClick/Hill|1|1|Hill|1|1|1|0|0|1' },
  { id: 'menu-chapter-recovery', expression: 'menuChapterRecovery()', expected: '1|1|1|chapter|1|1|17|1' },
]
