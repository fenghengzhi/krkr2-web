/** Fixed TimerIntf::onTimer / EventIntf::onFire use TVP_ACTION_INVOKE_END_NAME.
 * TVPCreateEventObject creates a fresh Dictionary containing type and target.
 * It does not add a currentTarget field. No scheduler timing is inferred here. */
export const eventActionExpected: Readonly<Record<string, string>> = {
  'event-action-timer': '10|20|30|40|1:onTimer:1:1,1:onTimer:1:1,1:onTimer:1:1,1:onTimer:1:1|1|1|4|1|1|1',
  'event-action-trigger': '10|20|30|40|1:onFire:1:1,1:onFire:1:1,1:onFire:1:1,1:onFire:1:1|1|1|4|1|1|1',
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
function eventActionObserve(id){
 var timer=id=="event-action-timer",sources=[],result,failed=false,primary,cleanup=[];
 if(!timer && id!="event-action-trigger")throw new Exception("Unknown event action control");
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
class EventRouteAction {
 var timer,trigger,ticks=0,fires=0,types,targets,records,completed;
 function EventRouteAction(callback){
  types=[];targets=[];records=[];completed=callback;
  timer=new Timer(this);trigger=new AsyncTrigger(this,"action");timer.interval=400;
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
var eventRoute,eventRouteStage="menu",eventRouteRendered="",eventRouteVisits=0;
function eventRouteComplete(){
 f.eventChoice=7;global.eventRouteStage="confirmed";kag.process("","*chapter");
}
function eventRouteStart(){
 if(global.eventRoute!==void)throw new Exception("The route countdown was already started");
 global.eventRoute=new EventRouteAction(global.eventRouteComplete);
 kag.add(eventRoute.timer);kag.add(eventRoute.trigger);
 global.eventRouteStage="waiting";eventRoute.start();
}
function eventRouteState(){return [global.eventRouteStage,f.eventChoice,global.eventRouteRendered,
 global.eventRouteVisits,kag.currentLabel,kag.current.numLinks,kag.conductor.status].join("|");}
function eventRouteEvents(){return global.eventRoute===void?"none":eventRoute.state();}
function eventRouteStored(){var saved=Scripts.evalStorage(kag.getBookMarkFileNameAtNum(0));
 return saved.user.eventChoice+"|"+saved.core.mainConductor.curLabel;}
Debug.message("event-route-ready");
`
export const eventActionStory = String.raw`*menu|Delivery choice
[cm][hr][eval exp="f.eventChoice=0"][eval exp="global.eventRouteStage='menu'"]
[nowait]A LETTER IS SEALED[endnowait]
[r][link target=*wait]Wait for the courier[endlink] / [link target=*load]Load route[endlink]
[s]
*wait
[cm][hr][nowait]WAITING FOR THE COURIER[endnowait]
[iscript]
eventRouteStart();
[endscript]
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
