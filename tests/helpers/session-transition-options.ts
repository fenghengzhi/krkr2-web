import { transitionOptionCases, transitionOptionFiles, transitionOptionsSource } from './transition-options.ts'

// Exercise changes to a running Session independently of the Windows SDK trace.
const sessionCases = String.raw`
function transitionFailure(call){
 try{call();return "ok";}catch(e){return e.message;}
}
function transitionArguments(){
 System.assignMessage("TJSBadParamCount","count:%s:%1:%%");
 System.assignMessage("TVPSpecifyLayer","layer");
 System.assignMessage("TJSNullAccess","null-options");
 return [
  transitionFailure(function(){global.transitionFore.beginTransition();}),
  transitionFailure(function(){global.transitionFore.beginTransition("crossfade");}),
  transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,%[__id:global.transitionBack.__id]);}),
  transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,7);}),
  transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,global.transitionBack,7);}),
  transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,global.transitionBack);})
 ].join("|");
}
var transitionCompletions=0;
class NestedTransitionOptions {
 property time {getter(){
  global.transitionFore.beginTransition("crossfade",false,global.transitionBack,%[time:1000000,selfupdate:true]);
  return 100;
 }}
}
function transitionNested(){
 var f=global.transitionFore,b=global.transitionBack;
 f.visible=true;b.visible=false;
 f.onTransitionCompleted=function(dest,src){
  if(dest!==global.transitionFore||src!==global.transitionBack)throw new Exception("wrong completion layers");
  global.transitionCompletions++;
 };
 var result=transitionFailure(function(){global.transitionFore.beginTransition("scroll",false,global.transitionBack,new NestedTransitionOptions());});
 var stillActive=transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,global.transitionBack,%[time:100]);});
 f.stopTransition();f.stopTransition();
 var first=global.transitionCompletions;
 f.visible=true;b.visible=false;
 f.beginTransition("scroll",false,b,%[time:100,selfupdate:true]);
 f.stopTransition();
 return result+"|"+stillActive+"|"+first+"|"+global.transitionCompletions;
}
function transitionClockControl(){
 var f=global.transitionFore,b=global.transitionBack;
 var owner=%[calls:0,read:function(){this.calls++;return "29";}];
 f.visible=true;b.visible=false;
 f.beginTransition("crossfade",false,b,%[time:100,selfupdate:true,callback:owner.read incontextof owner]);
 f.update();global.transitionWindow.update();
 var bound=int(owner.calls>0);
 f.stopTransition();f.visible=true;b.visible=false;
 f.beginTransition("crossfade",false,b,%[time:100,selfupdate:true,callback:%[]]);
 f.update();global.transitionWindow.update();
 var active=transitionFailure(function(){global.transitionFore.beginTransition("crossfade",false,global.transitionBack,%[time:100]);});
 f.stopTransition();return bound+"|"+active;
}
// Only exercise destructive getters in the Web player. The original
// Windows provider borrows raw pointers across these calls.
var retiringSource,retiringDestination,retiringTrace="";
class RetiringTransitionOptions {
 var early;
 function RetiringTransitionOptions(first){early=first;}
 property selfupdate {getter(){return true;}}
 property callback {getter(){
  global.retiringTrace+="C";
  if(early)invalidate global.retiringSource;
  return global.transitionClock.read;
 }}
 property time {getter(){
  global.retiringTrace+="T";
  invalidate global.retiringDestination;
  return 100;
 }}
}
function transitionRetire(early){
 var w=global.transitionWindow,r=global.transitionRoot;
 var f=global.retiringDestination=new Layer(w,r),b=global.retiringSource=new Layer(w,r);
 f.setSize(2,2);b.setSize(2,2);f.visible=true;b.visible=false;
 global.retiringTrace="";
 f.onTransitionCompleted=function(dest,src){global.retiringTrace+="!";};
 var caught=false;
 try{f.beginTransition("crossfade",true,b,new RetiringTransitionOptions(early));}
 catch(e){caught=e.message.indexOf("shutting down")>=0;}
 var state=[int(caught),int(isvalid f),int(isvalid b)];
 if(isvalid f){f.stopTransition();invalidate f;}
 if(isvalid b){b.stopTransition();invalidate b;}
 global.retiringDestination=global.retiringSource=void;
 state.add(global.retiringTrace);return state.join("|");
}
Debug.message("transition-options-ready");
`

export function sessionTransitionFiles(binary: boolean): Record<string, string | Uint8Array> {
  return {
    ...transitionOptionFiles(),
    'startup.tjs': binary
      ? 'Scripts.compileStorage("options.tjs","savedata/options.cjs",false,true,false);Scripts.execStorage("savedata/options.cjs");'
      : 'Scripts.execStorage("options.tjs");',
    'options.tjs': transitionOptionsSource + sessionCases,
  }
}

export const sessionTransitionChecks = [
  ...transitionOptionCases.map(({ id, expected }) => ({ call: `transitionOptionRun("${id}")`, expected })),
  { call: 'transitionArguments()', expected: 'count:%s:%1:%%|layer|layer|callback-object|callback-object|null-options' },
  { call: 'transitionNested()', expected: 'active|active|1|2' },
  { call: 'transitionClockControl()', expected: '1|active' },
  { call: 'transitionRetire(true)', expected: '1|1|0|C' },
  { call: 'transitionRetire(false)', expected: '1|0|1|CT' },
]
