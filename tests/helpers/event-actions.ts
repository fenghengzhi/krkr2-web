/** Fixed TimerIntf::onTimer / EventIntf::onFire use TVP_ACTION_INVOKE_END_NAME.
 * TVPCreateEventObject creates a fresh Dictionary containing type and target.
 * It does not add a currentTarget field. No scheduler timing is inferred here. */
export const eventActionExpected: Readonly<Record<string, string>> = {
  'event-action-timer': '10|20|30|40|1:onTimer:1:1,1:onTimer:1:1,1:onTimer:1:1,1:onTimer:1:1|1|1|4|1|1|1',
  'event-action-trigger': '10|20|30|40|1:onFire:1:1,1:onFire:1:1,1:onFire:1:1,1:onFire:1:1|1|1|4|1|1|1',
  'event-property-timer': '25|2|2|0|1|0|0|0|0',
  'event-property-timer-wide': '6|-1|65536|7|1|17',
  'event-property-interval': '0|1|2|4294967321|1',
  'event-property-trigger': '0|1|2|0|0',
  'event-action-arguments': '1|0|6|1000|count|object|object|object|object',
  'event-action-receivers': 'receiver|receiver|receiver|receiver|receiver|receiver',
  'event-action-routes': 'east/onTimer/dawn|west/onFire/dusk|west/onTimer/dusk|east/onFire/dawn',
  'event-action-missing': '1|1|raised-onTimer|raised-onFire',
}
export const eventActionSource = String.raw`
var eventActionOwner;
class EventActionOwner {
 var expected,calls=0,events,rows;
 function EventActionOwner(){events=[];rows=[];}
 function action(args*){
  var event=args[0];
  rows.add([args.count,event.type,int(event.target===expected),int(this===global.eventActionOwner)].join(":"));
  events.add(event);calls++;return calls*10;
 }
 function named(args*){return action(args*);}
}
class EventStation {
 var side;
 function EventStation(s){side=s;}
 function action(event){return side+"/"+event.type+"/"+event.target.destination;}
 function fail(event){throw new Exception("raised-"+event.type);}
}
function eventActionBindings(id,sources){
 var rows=[],w=new EventStation("west"),e=new EventStation("east");
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSVariantConvertErrorToObject","object");
 System.assignMessage("TJSNativeClassCrash","receiver");
 if(id=="event-action-arguments"){
  var dormant=new Timer();sources.add(dormant);
  rows=[int(dormant.onTimer()===void),dormant.enabled,dormant.capacity,int(dormant.interval*65536)];
  try{sources.add(new AsyncTrigger());rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{sources.add(new Timer(void));rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{sources.add(new AsyncTrigger(42));rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{sources.add(new Timer("owner"));rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{sources.add(new AsyncTrigger(void));rows.add("miss");}catch(ex){rows.add(ex.message);}
 }else if(id=="event-action-receivers"){
  var t=new Timer(null),a=new AsyncTrigger(null),fake=%[__eventId:1,__action:null];
  sources.add(t);sources.add(a);
  try{(t.onTimer incontextof fake)();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{(a.onFire incontextof fake)();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{(t.onTimer incontextof a)();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{(a.onFire incontextof t)();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{(a.trigger incontextof t)();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{(a.cancel incontextof t)();rows.add("miss");}catch(ex){rows.add(ex.message);}
 }else if(id=="event-action-routes"){
  var t1=new Timer(w,void),t2=new Timer(w.action incontextof e,"");
  var a1=new AsyncTrigger(e,"action",7),a2=new AsyncTrigger(e.action incontextof w,"");
  sources.add(t1);sources.add(t2);sources.add(a1);sources.add(a2);
  t1.destination="dusk";t2.destination="dawn";a1.destination="dawn";a2.destination="dusk";
  for(var i=0;i<sources.count;i++){
   sources[i].__eventId=1;sources[i].__action=null;sources[i].__actionName="fail";
  }
  rows.add((t1.onTimer incontextof t2)("ignored"));rows.add((a1.onFire incontextof a2)());
  rows.add(t1.onTimer());rows.add(a1.onFire());
 }else if(id=="event-action-missing"){
  var noTimer=new Timer(w,"absent"),noTrigger=new AsyncTrigger(e,"absent");
  var badTimer=new Timer(e,"fail"),badTrigger=new AsyncTrigger(w,"fail");
  sources.add(noTimer);sources.add(noTrigger);sources.add(badTimer);sources.add(badTrigger);
  rows.add(int(noTimer.onTimer()===void));rows.add(int(noTrigger.onFire()===void));
  try{badTimer.onTimer();rows.add("miss");}catch(ex){rows.add(ex.message);}
  try{badTrigger.onFire();rows.add("miss");}catch(ex){rows.add(ex.message);}
 }else throw new Exception("Unknown event binding");
 return rows.join("|");
}
function eventActionObserve(id){
 var timer=id=="event-action-timer",sources=[],result,failed=false,primary,cleanup=[];
 if(!timer && id!="event-action-trigger"){
  try{result=eventActionBindings(id,sources);}catch(error){failed=true;primary=error;}
  for(var i=0;i<sources.count;i++)invalidate sources[i];
  if(failed)throw primary;return result;
 }
 global.eventActionOwner=new EventActionOwner();
 try{
  var owner=global.eventActionOwner,first=timer?new Timer(owner):new AsyncTrigger(owner);sources.add(first);owner.expected=first;
  var a=timer?first.onTimer():first.onFire();owner.events[0].note="first";
  var b=timer?first.onTimer():first.onFire();
  var named=timer?new Timer(owner,"named"):new AsyncTrigger(owner,"named");sources.add(named);owner.expected=named;
  var c=timer?named.onTimer():named.onFire();
  var direct=timer?new Timer(owner.action,""):new AsyncTrigger(owner.action,"");sources.add(direct);owner.expected=direct;
  var d=timer?direct.onTimer():direct.onFire(),fields=[];fields.assign(owner.events[1]);
  result=[a,b,c,d,owner.rows.join(","),int(owner.events[0]!==owner.events[1]),int(owner.events[1].note===void),fields.count].join("|");
  var empty=timer?new Timer(null):new AsyncTrigger(null);sources.add(empty);
  result+="|"+int((timer?empty.onTimer():empty.onFire())===void);
  var emptyNamed=timer?new Timer(null,"named"):new AsyncTrigger(null,"named");sources.add(emptyNamed);
  result+="|"+int((timer?emptyNamed.onTimer():emptyNamed.onFire())===void);
  var emptyDirect=timer?new Timer(null,""):new AsyncTrigger(null,"");sources.add(emptyDirect);
  result+="|"+int((timer?emptyDirect.onTimer():emptyDirect.onFire())===void);
 }catch(error){failed=true;primary=error;}
 for(var i=0;i<sources.count;i++){try{invalidate sources[i];}catch(error){cleanup.add(error.message);}}
 global.eventActionOwner=void;
 if(failed){if(cleanup.count)Debug.message("event-action-cleanup:"+cleanup.join("|"));throw primary;}
 if(cleanup.count)throw new Exception(cleanup.join("|"));return result;
}
function eventPropertyObserve(id){
 var source,result,failed=false,primary;
 try{
  if(id=="event-property-timer"){
   source=new Timer(null);source.interval="12.5";source.capacity="2.9";source.mode="2";
   result=[int(source.interval*2),source.capacity,source.mode].join("|");
   source.enabled="0.5";result+="|"+source.enabled;
   source.enabled=0.5;result+="|"+source.enabled;
   source.enabled=void;result+="|"+source.enabled;
   source.interval=void;source.capacity=void;source.mode=void;
   result+="|"+[int(source.interval),source.capacity,source.mode].join("|");
  }else if(id=="event-property-timer-wide"){
   source=new Timer(null);result=string(source.capacity);
   source.capacity=-1;result+="|"+source.capacity;
   source.capacity=65536;result+="|"+source.capacity;
   source.capacity=4294967303;source.mode=4294967297;
   result+="|"+source.capacity+"|"+source.mode;
   source.mode=17;result+="|"+source.mode;
  }else if(id=="event-property-interval"){
   source=new Timer(null);
   var values=[],times=[0.25,0.5,1.5];
   for(var i=0;i<times.count;i++){
    source.interval=times[i]/65536;values.add(int(source.interval*65536));
   }
   source.interval=4294967321.5;
   values.add(int(source.interval));values.add(int(source.interval==4294967321.5));
   result=values.join("|");
  }else if(id=="event-property-trigger"){
   source=new AsyncTrigger(null);source.cached="0.5";result=string(source.cached);
   source.cached=0.5;result+="|"+source.cached;
   source.mode="2";result+="|"+source.mode;
   source.cached=void;source.mode=void;result+="|"+[source.cached,source.mode].join("|");
  }else throw new Exception("Unknown event property control");
 }catch(error){failed=true;primary=error;}
 if(source!==void){try{invalidate source;}catch(error){if(failed)Debug.message("event-property-cleanup:"+error.message);else throw error;}}
 if(failed)throw primary;return result;
}
class EventRouteTimer extends Timer {
 var __eventId=313,__action=null,__actionName="game";
 function EventRouteTimer(target){super.Timer(target);}
 function __host(){throw new Exception("Countdown read script-owned state");}
}
class EventRouteTrigger extends AsyncTrigger {
 var __eventId=313,__action=null,__actionName="game";
 function EventRouteTrigger(target){super.AsyncTrigger(target,"action");}
 function __host(){throw new Exception("Trigger read script-owned state");}
}
class EventRouteAction {
 var timer,trigger,ticks=0,fires=0,types,targets,records,completed;
 function EventRouteAction(callback,delay=400,cached=true,mode=atmNormal,custom=false){
  types=[];targets=[];records=[];completed=callback;
  timer=custom?new EventRouteTimer(this):new Timer(this);
  trigger=custom?new EventRouteTrigger(this):new AsyncTrigger(this,"action");
  timer.interval=delay;trigger.cached=cached;trigger.mode=mode;
 }
 function start(){timer.enabled=true;}
 function action(event){
  types.add(event.type);records.add(event);
  if(event.type=="onTimer"){
   targets.add(int(event.target===timer));ticks++;
   // Stop this countdown using the source delivered by the ordinary event.
   event.target.enabled=false;trigger.trigger();
  }else if(event.type=="onFire"){
   targets.add(int(event.target===trigger));fires++;completed();
  }else throw new Exception("Unexpected route event");
 }
 function state(){return [ticks,fires,types.join(","),targets.join(","),int(!timer.enabled),
  int(records.count==2 && records[0]!==records[1])].join("|");}
}
`

export const eventActionGameSource = eventActionSource + String.raw`
kag.saveThumbnail=false;kag.saveDataMode="";kag.dataName="eventroute";kag.saveDataLocation=System.dataPath;
var eventRoute,eventRouteStage="menu",eventRouteRendered="",eventRouteVisits=0,eventRouteKinds="";
function eventRouteComplete(){
 f.eventChoice=7;global.eventRouteStage="confirmed";kag.process("","*chapter");
}
function eventRouteStart(delay,cached,mode){
 if(global.eventRoute!==void)throw new Exception("The route countdown was already started");
 global.eventRouteKinds=[typeof delay,typeof cached,typeof mode].join("|");
 global.eventRoute=new EventRouteAction(global.eventRouteComplete,delay,cached,mode,global.customRouteEvents);
 kag.add(eventRoute.timer);kag.add(eventRoute.trigger);
 global.eventRouteStage="waiting";eventRoute.start();
}
function eventRouteState(){return [global.eventRouteStage,f.eventChoice,global.eventRouteRendered,
 global.eventRouteVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");}
function eventRouteEvents(){return global.eventRoute===void?"none":eventRoute.state();}
function eventRouteOptions(){return global.eventRoute===void?"none":global.eventRouteKinds+"|"+
 [int(eventRoute.timer.interval),eventRoute.trigger.cached,eventRoute.trigger.mode].join("|");}
function eventRouteStored(){var saved=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return saved.user.eventChoice+"|"+saved.core.mainConductor.curLabel;}
Debug.message("event-route-ready");
`
export const eventActionStory = String.raw`[macro name=courierwait]
[eval exp="eventRouteStart(mp.delay,mp.cached,mp.mode)"]
[endmacro]
*menu|Delivery choice
[cm][hr][eval exp="f.eventChoice=0"][eval exp="global.eventRouteStage='menu'"]
[nowait]A LETTER IS SEALED[endnowait]
[r][link target=*wait]Wait for the courier[endlink] / [link target=*load]Load route[endlink]
[s]
*wait
[cm][hr][nowait]WAITING FOR THE COURIER[endnowait]
[courierwait delay=400 cached=0.5 mode=1]
[s]
*chapter|Courier route
[cm][hr][eval exp="global.eventRouteStage='chapter'"][nowait]COURIER ROUTE [emb exp=f.eventChoice][endnowait]
[iscript]
global.eventRouteRendered=kag.historyLayer.currentLine;global.eventRouteVisits++;
[endscript]
[r][link target=*save]Save route[endlink] / [link target=*change]Change route[endlink] / [link target=*load]Load route[endlink]
[s]
*save
[save place=0 ask=false]
[jump target=*chapter]
*change
[eval exp="f.eventChoice=99"]
[jump target=*chapter]
*load
[load place=0 ask=false]
`

// These controls run in the ordinary game loop on both the original SDK
// and Web. A later inspection timer needs no knowledge of the OS tick phase.
export const timedEventSource = eventActionSource + String.raw`
System.exitOnNoWindowStartup=false;
var quietCount=0,activeCount=0,routeCount=0,cancelCount=0,confirmed=0;
var unboundClock,overrideClock,choiceClock,discardChoice,keepChoice;
function timedEventStart(){
 global.unboundClock=new Timer();
 global.overrideClock=new Timer(null);
 unboundClock.onTimer=function(){global.quietCount++;global.unboundClock.enabled=false;};
 overrideClock.onTimer=function(){global.activeCount++;global.overrideClock.enabled=false;};
 unboundClock.interval=20;overrideClock.interval=20;
 global.choiceClock=new EventRouteAction(function(){global.routeCount++;},80,false,atmExclusive,true);
 global.discardChoice=new AsyncTrigger(function(){global.cancelCount++;},"");
 global.keepChoice=new AsyncTrigger(function(){global.confirmed++;},"");
 discardChoice.__eventId=313;keepChoice.__eventId=313;
 discardChoice.trigger();
 (discardChoice.trigger incontextof keepChoice)();
 (keepChoice.cancel incontextof discardChoice)();
 unboundClock.enabled=true;overrideClock.enabled=true;choiceClock.start();
}
function timedEventResult(){
 return [quietCount,activeCount,unboundClock.enabled,overrideClock.enabled,routeCount,
  cancelCount,confirmed,choiceClock.state()].join("|");
}
function timedEventClose(){
 invalidate choiceClock.timer;invalidate choiceClock.trigger;
 invalidate overrideClock;invalidate unboundClock;
 invalidate discardChoice;invalidate keepChoice;
}
`
export const timedEventExpected = '0|1|1|0|1|0|1|1|1|onTimer,onFire|1,1|1|1'
