// The public API is a native static class. Keep the delivery loop on
// the suspendable TJS stack so each handler can run scripts and read files.
export const debugBridge = String.raw`
var Debug=__host("Debug.class");
function __krkrDebugPump(token){
  try {
    while(__host("Debug.next",token)) {
      try { if(__host("Debug.call",token)<0)__host("Debug.failed",token); }
      catch(error){__host("Debug.failed",token);throw error;}
    }
  } catch(error){__host("Debug.end",token,0);throw error;}
  __host("Debug.end",token,1);
}
__host("Debug.bind",__krkrDebugPump);
delete global.__krkrDebugPump;
`
