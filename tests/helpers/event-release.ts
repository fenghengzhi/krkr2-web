// Both the native message loop and Web use these exact action bodies. The
// game discards the action owners, invalidates each source from its action
// and suspends to load the next line before returning a value.
export const eventReleaseNext = '"continued"'
export const eventReleaseSource = String.raw`
var releaseRows=[];
class ReleasingAction {
 function action(event){
  global.releaseRows.add(event.type);
  invalidate event.target;
  if(isvalid event.target)throw new Exception("Source survived invalidation");
  global.releaseRows.add(Scripts.evalStorage("next-line.tjs"));
  return "read";
 }
 function finalize(){global.releaseRows.add("released");}
}
function releasingTimer(){return new Timer(new ReleasingAction());}
function releasingTrigger(){return new AsyncTrigger(new ReleasingAction());}
function releaseInAction(){
 var t=releasingTimer(),a=releasingTrigger();
 var result=t.onTimer();global.releaseRows.add(result);
 a.cached=false;a.trigger();a.trigger();
 return int(isvalid t);
}
`
// A returned script action can remain in the nested VM register block until
// the caller unwinds. The SDK recording checks this ordering independently.
export const eventReleaseOrder = 'onTimer,continued,read,released,onFire,continued,released'
