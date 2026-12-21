import { returnFiles, returnSource } from './kag-return-frames.ts'

export const bookmarkFiles = Object.entries(returnFiles).map(([name, text]) => ({
  name, buffer: Buffer.from(text), mimeType: 'text/plain',
}))

// Keep two KAG call frames live throughout two nested modal loops. The
// first selects a save slot, the second confirms writing that exact slot.
export const fullscreenBookmark = returnSource + String.raw`
System.exitOnWindowClose=false;
var booking=false,bookingTrace=[],bookingPath=System.dataPath+"journey.kdt";
var bookingReader=new TripReader(),bookingResult="",bookingReturn=0;
class JourneyWindow extends Window {
 var step;
 function JourneyWindow(n,title,x,y,tint){
  super.Window();step=n;caption=title;innerSunken=false;showScrollBars=false;
  setInnerSize(240,132);setPos(x,y);
  var sheet=new Layer(this,null);add(sheet);sheet.setSize(240,132);
  sheet.fillRect(0,0,240,132,tint);sheet.fillRect(8,8,224,116,0xff162439);
  sheet.fillRect(24,68,192,38,tint);sheet.font.height=-16;
  sheet.drawText(24,24,title,0xffffff);sheet.drawText(36,76,["Select slot","B   Save here","C   Confirm"][step],0xffffff);
 }
 function onMouseDown(x,y,button,shift){
  if(button==0 && !step && !global.booking)global.beginBooking(true);
 }
 function onKeyDown(key,shift){
  if(step==1 && key==66){
   global.bookingTrace.add("slot");
   global.confirmTicket.showModal();
   global.bookingTrace.add("confirmed");
   super.onCloseQuery(true);
  }else if(step==2 && key==67){
   var saved=global.bookingReader.store();
   (global.Dictionary.saveStruct incontextof saved)(global.bookingPath,"b");
   global.bookingTrace.add("saved");
   super.onCloseQuery(true);
  }
 }
}
var stationWindow=new JourneyWindow(0,"Station",0,0,0xff395872);
var selectTicket=new JourneyWindow(1,"Select ticket",30,45,0xff536442);
var confirmTicket=new JourneyWindow(2,"Confirm ticket",100,108,0xff803c31);
stationWindow.visible=true;
function bookingVisibility(phase){
 if(!global.booking)return;
 var state=[phase,global.stationWindow.fullScreen,global.selectTicket.visible,global.confirmTicket.visible,
   global.System.stayOnTop,global.bookingReader.callStackDepth].join(",");
 global.bookingTrace.add(state);global.Debug.message("booking:"+state);
}
System.onDeactivate=function(){global.bookingVisibility("away");};
System.onActivate=function(){global.bookingVisibility("back");};
function beginBooking(full){
 booking=true;bookingTrace.clear();
 var kept="same-call",seen=[];
 tripRestore(bookingReader,tripStart(bookingReader),seen,true);
 if(seen.join(",")!="s0,p0,s1,p1")throw new Exception("Missing KAG return frames");
 System.stayOnTop=true;
 if(full)stationWindow.fullScreen=true;
 selectTicket.showModal();
 bookingReturn++;bookingTrace.add(kept);booking=false;
 if(stationWindow.fullScreen)stationWindow.fullScreen=false;
 System.stayOnTop=false;
 bookingReader.clear();bookingResult=tripLoad(bookingReader,bookingPath);
 Debug.message("booking-finished:"+bookingReturn+":"+bookingResult);
 return bookingTrace.join("|");
}
function reopenBooking(){
 var reader=new TripReader(),result=tripLoad(reader,bookingPath);
 invalidate reader;return result;
}
stationWindow.update();
`

/** The two tool windows deliberately overlap so that hit testing can
 * distinguish registration order from a script-initiated raise. */
export const floatingTickets = String.raw`
System.exitOnWindowClose=false;
var ticketKeys=[];
class TicketWindow extends Window {
 var tag,paint;
 function TicketWindow(name,x,color,canFocus){
  super.Window();tag=name;caption=name;showScrollBars=false;
  setInnerSize(120,84);setPos(x,4);focusable=canFocus;
  paint=new Layer(this,null);add(paint);paint.setSize(120,84);paint.fillRect(0,0,120,84,color);
  visible=true;
 }
 function onKeyDown(key,shift){
  global.ticketKeys.add(tag+":"+key);
  if(tag=="Desk" && key==70){
   focusable=false;global.ticketFirst.bringToFront();
  }
  global.Debug.message("ticket-key:"+tag+":"+key);
 }
 function onMouseDown(x,y,button,shift){global.Debug.message("ticket-down:"+tag);}
}
var ticketDesk=new TicketWindow("Desk",0,0xff234359,true);
var ticketFirst=new TicketWindow("First",142,0xff775431,false);
var ticketLast=new TicketWindow("Last",142,0xff3c634a,false);
ticketDesk.bringToFront();
`
