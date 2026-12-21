/** KAGParser.cpp calls Owner->FuncCall directly. Declining a lookup and
 * returning void from a callable have different effects on a transfer. */
export const kagDispatchFiles = {
  'dispatch-quay.ks': '*quay|Quay\n[iscript]\nthrow new Exception("unexpected inline execution");\n[endscript]\n[call target=*boat]B[jump target=*town]X\n*boat\nS[return]Y\n*town\nG[done]\n',
  'dispatch-pass.ks': '*pass\n[call target=*wrong]C[jump target=*wrong]J[return]R[done]\n*wrong\nX[done]\n',
  'dispatch-market.ks': '*market\n[if exp=false]X[elsif exp=dispatchOpen][offer value=&dispatchCost cond=dispatchOpen][else]N[endif][ignore exp=dispatchOpen]C[endignore][emb exp="dispatchCost+1"][offer value=&"Scripts.eval(0)"][done]\n',
  'dispatch-harbour.ks': '*harbour\n[jump target=*boat]X[done]\n*boat\nB[done]\n',
}

export const kagDispatchExpected: Readonly<Record<string, string>> = {
  'dispatch-absent': '8|SBG|*town|0',
  'dispatch-noncallable': 'SBG|*town|0',
  'dispatch-veto': 'CJR|call,jump,return|0',
  'dispatch-provider': 'SAT|load,loaded,*map:Map,script2,call,*boat:-,return,loaded,after0,jump,*town:-|0',
  'dispatch-exception': 'blocked|*harbour|0|B|0',
  'dispatch-expression': '<17>18<shop>|NC31<shop>|2',
}

export const kagDispatchSource = String.raw`
var dispatchOpen,dispatchCost,dispatchChecks;
function dispatchDrain(p){
 var text="";
 for(var i=0;i<30;i++){
  var row=p.getNextTag();
  if(row===void)throw new Exception("missing dispatch terminator");
  if(row.tagname=="done")return text;
  if(row.tagname=="ch")text+=row.text;
  else if(row.tagname=="offer")text+="<"+row.value+">";
  else text+="?"+row.tagname;
 }
 throw new Exception("unexpected dispatch loop");
}
class DispatchGuard {
 var events=[];
 function decline(row){events.add(row.tagname);}
}
class DispatchBook extends KAGParser {
 var notes=[];
 function DispatchBook(){super.KAGParser();debugLevel=tkdlNone;Scripts.setCallMissing(this);}
 function missing(setting,name,slot){
  if(setting)return false;
  switch(name){
   case "onScenarioLoad":*slot=chapter;return true;
   case "onScenarioLoaded":*slot=opened;return true;
   case "onLabel":*slot=pageHeading;return true;
   case "onScript":*slot=inlineNote;return true;
   case "onAfterReturn":*slot=back;return true;
   case "onCall":case "onJump":case "onReturn":
    notes.add(name.substr(2).toLowerCase());return false;
  }
  return false;
 }
 function chapter(name){
  notes.add("load");
  return "*map|Map\n@iscript\nmap()\n@endscript\n[call target=*boat]A[jump target=*town]X\n*boat\nS[return]\n*town\nT[done]\n";
 }
 function opened(name){notes.add("loaded");}
 function pageHeading(label,title){notes.add(label+":"+(title===void?"-":title));}
 function inlineNote(body,name,line){notes.add(body=="map()\r\n" && name=="dispatch-map.ks"?"script"+line:"bad script");}
 function back(){notes.add("after"+callStackDepth);}
}
function dispatchRead(id,p,q){
 var value,guard;
 switch(id){
  case "dispatch-absent":
   var names=["onScenarioLoad","onScenarioLoaded","onLabel","onScript","onCall","onReturn","onAfterReturn","onJump"],absent=0;
   for(var i=0;i<names.count;i++)if(typeof p[names[i]]=="undefined")absent++;
   p.loadScenario("dispatch-quay.ks");
   return absent+"|"+dispatchDrain(p)+"|"+p.curLabel+"|"+p.callStackDepth;
  case "dispatch-noncallable":
   p.onScenarioLoad=1;p.onScenarioLoaded=void;p.onScript=null;p.onLabel="off";
   p.onCall=void;p.onJump=null;p.onReturn=false;p.onAfterReturn=void;
   p.loadScenario("dispatch-quay.ks");
   return dispatchDrain(p)+"|"+p.curLabel+"|"+p.callStackDepth;
  case "dispatch-veto":
   guard=new DispatchGuard();
   var decline=guard.decline incontextof guard;
   p.onCall=decline;p.onJump=decline;p.onReturn=decline;
   p.loadScenario("dispatch-pass.ks");
   return dispatchDrain(p)+"|"+guard.events.join(",")+"|"+p.callStackDepth;
  case "dispatch-provider":
   p.loadScenario("dispatch-map.ks");
   return dispatchDrain(p)+"|"+p.notes.join(",")+"|"+p.callStackDepth;
  case "dispatch-exception":
   p.onJump=function(row){throw new Exception("blocked");};
   p.loadScenario("dispatch-harbour.ks");value="missing failure";
   try{p.getNextTag();}catch(e){value=e.message;}
   value+="|"+p.curLabel+"|"+p.callStackDepth;
   delete p.onJump;p.loadScenario("dispatch-harbour.ks");
   return value+"|"+dispatchDrain(p)+"|"+p.callStackDepth;
  case "dispatch-expression":
   var original=global.Scripts;
   global.dispatchOpen=true;global.dispatchCost=17;global.dispatchChecks=0;
   global.Scripts=%[eval:function(x){global.dispatchChecks++;return "shop";}];
   try{
    p.loadScenario("dispatch-market.ks");value=dispatchDrain(p);
    var saved=p.store();
    global.dispatchOpen=false;global.dispatchCost=30;
    q.restore(saved);
    value+="|"+dispatchDrain(q)+"|"+global.dispatchChecks;
   }catch(e){global.Scripts=original;throw e;}
   global.Scripts=original;return value;
 }
 throw new Exception("unknown dispatch scene");
}
function kagDispatchObserve(id){
 var p=id=="dispatch-provider"?new DispatchBook():new KAGParser(),q=new KAGParser(),result;
 try{
  p.debugLevel=tkdlNone;q.debugLevel=tkdlNone;
  result=dispatchRead(id,p,q);
 }catch(e){invalidate q;invalidate p;throw e;}
 invalidate q;invalidate p;return result;
}
`
