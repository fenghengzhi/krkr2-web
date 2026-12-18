// Use the same helpers in a plain Web VM, a game session and the stock player.
// The arguments span the slot range of a returned constructor and its locals.
// Calling the next function with no arguments writes void into all 16 slots.
export const reuseFrameSource = `
function reuseReturnedFrame(a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p){return 1;}
`

export const returnedMenuSource = String.raw`
class OwnedMenu extends MenuItem {
  function OwnedMenu(owner=null,caption="item"){super.MenuItem(owner,caption);}
  function finalize(){menuItemDeaths++;}
}
function menuDropParent(){var parent=new MenuItem(null),child=new OwnedMenu();parent.add(child);return child;}
`

export const resurrectionSource = String.raw`
var resurrected;
class ResurrectFinal {
 function finalize(){
  lifetimeLog+="R";
  if(lifetimeLog==="R"){resurrected=this;throw new Exception("resurrect-first");}
 }
}
function makeResurrect(){var object=new ResurrectFinal();}
function observeResurrection(){
 var message="",atReturn="unreached";
 try{makeResurrect();atReturn=lifetimeLog;reuseReturnedFrame();}
 catch(e){message=e.message;}
 var valid=int(isvalid resurrected),caught=int(message.indexOf("resurrect-first")>=0),after=lifetimeLog;
 if(valid)invalidate resurrected;
 delete global.resurrected;
 return [atReturn,caught,valid,after,lifetimeLog].join("|");
}
`

export const rebuiltMenuSource = String.raw`
var menuReleaseTrace="";
class ChapterCommand extends MenuItem {
 var mark;
 function ChapterCommand(text){super.MenuItem(null,text);mark=text;}
 function finalize(){global.menuReleaseTrace+=mark;}
}
function observeChapterMenu(){
 global.menuReleaseTrace="";
 var menu=new MenuItem(null,"Chapters");
 var a=new ChapterCommand("A"),b=new ChapterCommand("B"),c=new ChapterCommand("C");
 menu.add(a);menu.add(b);menu.add(c);
 var cache=menu.children;
 menu.remove(a);menu.insert(a,0);
 var list=menu.children;
 var before=list[0].caption+list[1].caption+list[2].caption;
 for(var i=0;i<17;i++){menu.remove(b);menu.insert(b,0);}
 list=menu.children;
 var after=list[0].caption+list[1].caption+list[2].caption;
 a.index=0;
 var result=[int(cache===list),before,after,a.index,b.index,c.index,int(menu.children[0]===c)];
 invalidate menu;
 result.add(menuReleaseTrace);result.add(int(isvalid a));result.add(int(isvalid b));result.add(int(isvalid c));
 return result.join("|");
}
function observeMenuGroups(){
 var menu=new MenuItem(null,"Sound"),first=new MenuItem(null,"First");
 var next=new MenuItem(null,"Next"),other=new MenuItem(null,"Other");
 var result=[];
 first.group=-1;result.add(first.group);
 first.group=256;result.add(first.group);
 first.group=0x20000000000001;result.add(first.group);
 next.group=257;other.group=2;
 first.radio=true;next.radio=true;other.radio=true;
 menu.add(first);menu.add(next);menu.add(other);
 first.checked=true;other.checked=true;next.checked=true;
 result.add(next.group);result.add(first.checked);result.add(next.checked);result.add(other.checked);
 invalidate menu;
 return result.join("|");
}
function observeDetachedPopup(){
 var menu=new MenuItem(null,"Detached"),sub=new MenuItem(null,"Routes");
 menu.add(sub);sub.add(new MenuItem(null,"Choice"));
 var normal=menu.popup(0,2,3),command=sub.popup(0x100,-1,3);
 invalidate menu;
 return [typeof normal,normal,typeof command,command].join("|");
}
`

export const returnedCases = [
  { id: 'local-reuse', expression: 'observeReturnedLocal(false)', expected: '0|1|1' },
  { id: 'local-compact', expression: 'observeReturnedLocal(true)', expected: '0|1|1' },
  { id: 'menu-reuse', expression: 'observeReturnedMenu(false)', expected: '1|0|0|1' },
  { id: 'menu-compact', expression: 'observeReturnedMenu(true)', expected: '1|0|0|1' },
  { id: 'resurrection', expression: 'observeResurrection()', expected: '|1|1|R|RR' },
] as const

export const rebuiltMenuCases = [
  { id: 'chapter-menu', expression: 'observeChapterMenu()', expected: '1|BCA|CAB|0|1|2|1|CAB|0|0|0' },
  { id: 'menu-groups', expression: 'observeMenuGroups()', expected: '255|0|1|1|0|1|1' },
  { id: 'detached-popup', expression: 'observeDetachedPopup()', expected: 'Integer|0|Integer|0' },
] as const

export const returnedObjectSource = reuseFrameSource + returnedMenuSource + resurrectionSource + String.raw`
System.exitOnNoWindowStartup=false;
var menuItemDeaths=0,returnedDeaths=0,lifetimeLog="";
class ReturnedLocal {
 function finalize(){returnedDeaths++;}
}
function makeReturnedLocal(){var item=new ReturnedLocal();}
function observeReturnedLocal(compactFirst){
 System.doCompact(clIdle);returnedDeaths=0;
 makeReturnedLocal();
 var before=returnedDeaths;
 if(compactFirst)System.doCompact(clIdle);else reuseReturnedFrame();
 var after=returnedDeaths;
 System.doCompact(clIdle);
 return [before,after,returnedDeaths].join("|");
}
function observeReturnedMenu(compactFirst){
 System.doCompact(clIdle);menuItemDeaths=0;
 var child=menuDropParent(),before=int(isvalid child);
 if(compactFirst)System.doCompact(clIdle);else reuseReturnedFrame();
 var after=int(isvalid child);
 System.doCompact(clIdle);
 return [before,after,int(isvalid child),menuItemDeaths].join("|");
}
`
