/** Shared source definitions for Node and both browser VM backends. */
export const windowLifetimeScript = (extra = '') => `
var finalized=0,managedFinalized=0,calls=0,trace="",caught="",failWindow=false,failConstruct=false;
try{throw new Exception("warm window exception");}catch(e){}
// Window.add/remove allocate their varargs through the shared native Array
// factory. Debug.getLastLog is now a native zero-argument method and no
// longer initializes that factory before the per-window ownership snapshot.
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
function makeWindow(){global.win=new LifetimeWindow();}
function dropWindow(args*){calls++;delete global.win;}
${extra}
`
