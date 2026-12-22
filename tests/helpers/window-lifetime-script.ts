/** Run the same original TJS controls on Windows and on both Web engines. */
export const windowRegistrationSource = String.raw`
var windowReleaseOrder="";
class RegisteredItem {function finalize(){global.windowReleaseOrder+="item,";}}
class BoundChapter {function finalize(){global.windowReleaseOrder+="context,";}}
class NextChapter {function finalize(){global.windowReleaseOrder+="next";}}
function registerChapter(w){
  global.windowReleaseOrder="";
  var item=new RegisteredItem(),chapter=new BoundChapter();
  var entry=item incontextof chapter;
  w.add(entry);w.add(entry);w.add(new NextChapter());
}
function observeWindowRegistration(){
  var savedExit=System.exitOnWindowClose;
  System.exitOnWindowClose=false;
  var w=new Window();
  registerChapter(w);
  System.doCompact(clIdle);
  var before=global.windowReleaseOrder;
  invalidate w;
  System.exitOnWindowClose=savedExit;
  return before+"|"+global.windowReleaseOrder;
}
class RetiringShelf {
  function finalize(){
    global.retiringWindow.remove(global.lastPage);
    global.retiringWindow.add(global.extraPage);
    global.shelfOrder+="first";
  }
}
class ShelfPage {
  var title;
  function ShelfPage(name){title=name;}
  function finalize(){global.shelfOrder+=","+title;}
}
var retiringWindow=null,lastPage=null,extraPage=null,shelfOrder="";
function observeLockedWindow(){
  var savedExit=System.exitOnWindowClose;
  System.exitOnWindowClose=false;
  retiringWindow=new Window();lastPage=new ShelfPage("last");extraPage=new ShelfPage("extra");
  var first=new RetiringShelf(),removed=new ShelfPage("removed");
  retiringWindow.add(first);retiringWindow.add(removed);retiringWindow.add(lastPage);
  retiringWindow.remove(removed);retiringWindow.remove(removed);
  shelfOrder="";
  invalidate retiringWindow;
  var row=[shelfOrder,int(isvalid first),int(isvalid lastPage),int(isvalid removed),int(isvalid extraPage)].join("|");
  invalidate removed;invalidate extraPage;
  retiringWindow=null;lastPage=null;extraPage=null;
  System.exitOnWindowClose=savedExit;
  return row;
}
var formQueries=0,formAtFinalize="";
class CloseObservation extends Window {
  var allow=false;
  function CloseObservation(){
    super.Window();caption="Chapter index";setInnerSize(240,160);setZoom(3,2);visible=true;
  }
  function answer(value){super.onCloseQuery(value);}
  function onCloseQuery(value){global.formQueries++;super.onCloseQuery(allow);}
  function finalize(){
    global.formAtFinalize=[int(caption==""),visible,width,height,innerWidth,innerHeight,
      zoomNumer,zoomDenom,innerSunken,showScrollBars,focusable].join(",");
  }
}
function observeWindowAnswer(){
  var saved=System.exitOnWindowClose;
  System.exitOnWindowClose=false;
  var book=new Window(),index=new CloseObservation();
  global.formQueries=0;global.formAtFinalize="";
  index.close();
  var fields=[index.visible];
  index.answer(false);fields.add(index.visible);
  index.answer(true);fields.add(index.visible);fields.add(int(isvalid index));
  index.visible=true;index.answer(true);fields.add(index.visible);
  index.allow=true;index.visible=true;index.close();
  fields.add(int(isvalid index));fields.add(global.formQueries);fields.add(global.formAtFinalize);
  invalidate book;
  System.exitOnWindowClose=saved;
  return fields.join("|");
}
var releaseFields=[];
class ReleaseReader {
  var owner;
  function ReleaseReader(w){owner=w;}
  function finalize(){
    global.releaseFields.add([owner.caption,owner.innerWidth,owner.innerHeight].join(":"));
  }
}
function observeRegisteredWindowFields(){
  var saved=System.exitOnWindowClose;
  System.exitOnWindowClose=false;
  var book=new Window(),index=new Window(),first=new ReleaseReader(book),last=new ReleaseReader(index);
  global.releaseFields=[];
  book.caption="Book";book.setInnerSize(321,181);book.add(first);
  index.caption="Index";index.setInnerSize(240,120);index.add(last);
  index.close();
  invalidate book;
  System.exitOnWindowClose=saved;
  return [int(isvalid first),int(isvalid last),global.releaseFields.join("|")].join("|");
}
function observeDisabledWindowClose(){
  var saved=System.exitOnWindowClose,disabled=System.eventDisabled;
  System.exitOnWindowClose=false;
  var book=new Window(),index=new CloseObservation();
  global.formQueries=0;global.formAtFinalize="";
  System.eventDisabled=true;
  try{index.close();}catch(e){System.eventDisabled=disabled;throw e;}
  System.eventDisabled=disabled;
  var fields=[int(isvalid index),global.formQueries,global.formAtFinalize];
  if(isvalid index)invalidate index;
  invalidate book;
  System.exitOnWindowClose=saved;
  return fields.join("|");
}
`
export const windowRegistrationCases = [
  { id: 'window-bound-release', expression: 'observeWindowRegistration()', expected: '|item,context,next' },
  { id: 'window-locked-registrations', expression: 'observeLockedWindow()', expected: 'first,last|0|0|1|1' },
  { id: 'window-close-answer', expression: 'observeWindowAnswer()', expected: '1|1|0|1|0|0|2|1,0,0,0,0,0,1,1,1,1,1' },
  { id: 'window-close-disabled', expression: 'observeDisabledWindowClose()', expected: '0|0|1,0,0,0,0,0,1,1,1,1,1' },
  { id: 'window-registered-fields', expression: 'observeRegisteredWindowFields()', expected: '0|0|:0:0|Book:321:181' },
] as const

/** Shared source definitions for Node and both browser VM backends. */
export const windowLifetimeScript = (extra = '') => `
var finalized=0,managedFinalized=0,calls=0,trace="",caught="",failWindow=false,failConstruct=false;
try{throw new Exception("warm window exception");}catch(e){}
// Variadic script callbacks and the diagnostic __windowObjects snapshot
// share the native Array factory. Warm it before the ownership snapshot.
function warmWindowArgs(args*){return args.count;}
if(warmWindowArgs(0)!=1)throw new Exception("Missing Window argument list");
class LifetimeWindow extends Window {
  var marker=42;
  function LifetimeWindow(){super.Window();caption="original";if(failConstruct)throw new Exception("window-constructor");}
  function finalize(){finalized++;if(failWindow)throw new Exception("window-finalizer");}
  function onResize(){calls++;}
  function onKeyDown(key,shift){calls++;}
}
class ManagedWindowObject {function finalize(){managedFinalized++;}}
${windowRegistrationSource}
function makeWindow(){global.win=new LifetimeWindow();}
function dropWindow(args*){calls++;delete global.win;}
${extra}
`
