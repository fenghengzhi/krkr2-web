/** The batch-206 stock SDK observed the first three exact rows. Public
 * System.eventDisabled only discards the immediate completion notification;
 * it is not LayerIntf's internal TVPEventDisabled gate. Restoring it before
 * the terminal update is the ordinary positive control, derived from the
 * same public entry points and included in the existing SDK comparison. */
export const transitionEventCases = [
  { id: 'transition-events-window', expected: '0|0|0|1|1/0|1|0|1|1|0' },
  { id: 'transition-events-snapshot', expected: '0|0|0|1|1/0|1|0|1|1|0' },
  { id: 'transition-events-manual', expected: '0|0|0|1|1/0|1|0|1|1|0' },
  { id: 'transition-events-resume-before-end', expected: '0|1|1|0|0/1|1|0|1|1|1' },
] as const

export const transitionEventsSource = String.raw`
var transitionEventTick=0,transitionEventDone=0,transitionEventIdentities=true;
var transitionEventFore,transitionEventBack;
function transitionEventClock(){return global.transitionEventTick;}
function transitionEventObserve(id){
 var w=void,failed=false,primary,result;
 try{
  w=new Window();w.setInnerSize(2,1);
  var root=new Layer(w,null),fore=new Layer(w,root),back=new Layer(w,root),shot=new Layer(w,root);
  w.add(root);w.add(fore);w.add(back);w.add(shot);
  root.setSize(2,1);root.type=ltOpaque;
  fore.setSize(2,1);fore.type=ltOpaque;fore.holdAlpha=false;fore.fillRect(0,0,2,1,0xffa04020);fore.visible=true;
  back.setSize(2,1);back.type=ltOpaque;back.holdAlpha=false;back.fillRect(0,0,2,1,0xff2070b0);back.visible=false;
  shot.setSize(2,1);shot.type=ltOpaque;
  global.transitionEventFore=fore;global.transitionEventBack=back;
  global.transitionEventTick=0;global.transitionEventDone=0;global.transitionEventIdentities=true;
  fore.onTransitionCompleted=function(dest,src){
   global.transitionEventDone++;
   global.transitionEventIdentities=global.transitionEventIdentities && dest===global.transitionEventFore && src===global.transitionEventBack;
  };
  w.visible=true;
  var clock=%[tick:0,read:function(){return this.tick;}];
  fore.beginTransition("crossfade",true,back,%[time:100,selfupdate:true,
   callback:id=="transition-events-snapshot"?(clock.read incontextof clock):global.transitionEventClock]);
  System.eventDisabled=true;
  global.transitionEventTick=id=="transition-events-resume-before-end"?0:100;clock.tick=global.transitionEventTick;
  if(id=="transition-events-snapshot")shot.piledCopy(0,0,root,0,0,2,1);else w.update();
  shot.piledCopy(0,0,root,0,0,2,1);
  var blocked=[global.transitionEventDone,int(root.children[0]===fore),int(fore.visible),int(back.visible),int(shot.getMainPixel(0,0)==0x2070b0)].join("|");
  if(id=="transition-events-manual")fore.stopTransition();
  System.eventDisabled=false;global.transitionEventTick=100;clock.tick=100;
  if(id=="transition-events-snapshot")shot.piledCopy(0,0,root,0,0,2,1);else w.update();
  var after=[global.transitionEventDone,int(root.children[0]===back),int(fore.visible),int(back.visible),int(global.transitionEventIdentities)].join("|");
  w.update();fore.stopTransition();result=blocked+"/"+after+"|"+global.transitionEventDone;
 }catch(error){failed=true;primary=error;}
 try{System.eventDisabled=false;if(w!==void && isvalid w)invalidate w;}catch(error){if(failed)Debug.message("transition-events-cleanup:"+error.message);else throw error;}
 global.transitionEventFore=void;global.transitionEventBack=void;
 if(failed)throw primary;return result;
}
`

/** Author-controlled transition clock and ordinary Timer, used by the stock
 * KAG trans/wt tags. No replacement of KAG completion or conductor handlers. */
export const transitionEventsGameSource = String.raw`
var transitionStoryTick=0,transitionStoryPhase=0,transitionStoryBlocked=[],transitionStoryRestored=[],transitionStoryVisits=0;
var transitionStoryTimer,transitionStoryShot,transitionStoryClocks=[];
var transitionStoryClockOwner=%[value:0,read:function(){
 global.transitionStoryClocks.add("bound:"+int(global.System.eventDisabled)+":"+this.value);
 return this.value;
}];
function transitionStoryClock(){
 global.transitionStoryClocks.add("global:"+int(global.System.eventDisabled)+":"+global.transitionStoryTick);
 return global.transitionStoryTick;
}
function transitionStoryPrepare(){
 // KAGParser.cpp:2188 stringifies & expressions. A % macro parameter
 // keeps the original TJS variant, including a clock's bound receiver.
 var mp=global.kag.conductor.macroParams,owner=global.transitionStoryClockOwner;
 global.transitionStoryTick=0;owner.value=0;
 mp.clock=global.transitionStoryPhase==0?global.transitionStoryClock:(owner.read incontextof owner);
}
function transitionStoryArm(){
 global.transitionStoryTimer.interval=40;global.transitionStoryTimer.enabled=true;
}
function transitionStoryAdvance(){
 if(kag.conductor.status!=2 || kag.conductor.lastTagName!="wt")return;
 global.transitionStoryTimer.enabled=false;
 var fore=kag.fore.base,back=kag.back.base,terminalSuppressed=global.transitionStoryPhase==1;
 System.eventDisabled=true;
 global.transitionStoryTick=terminalSuppressed?100:0;global.transitionStoryClockOwner.value=global.transitionStoryTick;kag.update();
 global.transitionStoryShot.piledCopy(0,0,kag.primaryLayer,0,0,640,480);
 global.transitionStoryBlocked.add([kag.conductor.status,kag.transCount,int(fore.inTransition),int(kag.fore.base===fore),
  int(fore.visible),int(back.visible),global.transitionStoryShot.getMainPixel(8,8)].join("|"));
 System.eventDisabled=false;global.transitionStoryTick=100;global.transitionStoryClockOwner.value=100;kag.update();
 if(terminalSuppressed)global.transitionStoryRestored.add([kag.conductor.status,kag.transCount,
  int(fore.inTransition),int(fore.visible),int(back.visible),kag.primaryLayer.getMainPixel(8,8)].join("|"));
}
function transitionStoryState(){return [global.transitionStoryPhase,global.transitionStoryVisits,
 kag.currentLabel,kag.current.numLinks,kag.transCount,int(kag.fore.base.inTransition),
 kag.primaryLayer.getMainPixel(8,8)].join("|");}
transitionStoryTimer=new Timer(transitionStoryAdvance,"");transitionStoryTimer.enabled=false;
transitionStoryShot=new Layer(kag,kag.fore.base);kag.add(transitionStoryShot);
transitionStoryShot.setSize(640,480);transitionStoryShot.type=ltOpaque;
Debug.message("transition-events-ready");
`

export const transitionEventsStory = String.raw`[macro name=storyfade][eval exp="transitionStoryPrepare()"][trans method=crossfade time=100 children=%children|true selfupdate=1 callback=%clock][endmacro]
[image layer=base page=fore storage=transition-red]
; Reserve the top strip for the background and the later primary-layer click.
[position layer=message0 page=fore left=16 top=64 width=608 height=384 visible=true]
*menu|Scene transition
[cm][hr][nowait]BEFORE TRANSITION[endnowait][r]
[link target=*blue]Show blue scene[endlink]
[s]
*blue
[backlay]
[image layer=base page=back storage=transition-blue]
[storyfade]
[eval exp="transitionStoryArm()"]
[wt canskip=false]
*blue-ready|Blue scene
[cm][hr][nowait]BLUE SCENE READY[endnowait]
[eval exp="global.transitionStoryPhase=1,global.transitionStoryVisits++"]
[r][link target=*green]Show green scene[endlink]
[s]
*green
[backlay]
[image layer=base page=back storage=transition-green]
; Background-only exchange retains the displayed message children. The
; author allows a normal click to continue wt if its notification is disabled.
[storyfade children=false]
[eval exp="transitionStoryArm()"]
[wt canskip=true]
*green-ready|Green scene
[cm][hr][nowait]GREEN SCENE READY[endnowait]
[eval exp="global.transitionStoryPhase=2,global.transitionStoryVisits++"]
[r][link target=*finish]Finish[endlink]
[s]
*finish
[cm][hr][nowait]TRANSITIONS COMPLETE[endnowait]
[eval exp="global.transitionStoryPhase=3"]
[s]
`

/** Independent full-size 24-bit backgrounds retain the original KAG root. */
export function transitionEventsImages(): Record<string, Uint8Array> {
  const result: Record<string, Uint8Array> = {}
  for (const [name, color] of [['red', 0xa04020], ['blue', 0x2070b0], ['green', 0x308050]] as const) {
    const bytes = new Uint8Array(54 + 640 * 480 * 3), view = new DataView(bytes.buffer)
    bytes.set([0x42, 0x4d]); view.setUint32(2, bytes.length, true); view.setUint32(10, 54, true)
    view.setUint32(14, 40, true); view.setInt32(18, 640, true); view.setInt32(22, 480, true)
    view.setUint16(26, 1, true); view.setUint16(28, 24, true); view.setUint32(34, 640 * 480 * 3, true)
    for (let at = 54; at < bytes.length; at += 3) bytes.set([color & 255, (color >>> 8) & 255, color >>> 16], at)
    result[`transition-${name}.bmp`] = bytes
  }
  return result
}
