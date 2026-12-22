import { returnFiles, returnSource, tripResult } from './kag-return-frames.ts'

export const savedTrip = 'Mio 雪|' + tripResult.replace('WEST', 'EAST')
export const initialRoutes = 'opening=WEST|WEST|EAST|1|0'
export const resumedRoutes = 'continue=EAST|WEST|EAST|1|0'
export const ticketFormat = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export const lockTicket = (serial: string) => `System.createAppLock(${JSON.stringify('ticket-' + serial)})`

// Each configuration row names a route. The user's resume option takes
// precedence on restart, while qualified reads can still see the shipped
// opening and bonus destinations. Only the owning instance may write.
export function launchTripFiles(binary: boolean) {
  const boot = String.raw`
System.exitOnNoWindowStartup=false;System.exitOnWindowClose=0.5;
var tripLock="krkr2-web-itinerary",tripOwner=System.createAppLock(tripLock);
if(tripOwner){
 ${binary ? 'Scripts.compileStorage("trip.tjs",System.dataPath+"trip.cjs",false,true,false);Scripts.execStorage(System.dataPath+"trip.cjs");' :
    'Scripts.execStorage("trip.tjs");'}
}else Debug.message("trip-in-use");
`
  const script = returnSource + String.raw`
var tripWindow=new Window();tripWindow.caption="Bonus route";tripWindow.setInnerSize(200,100);
var tripPanel=new Layer(tripWindow,null);tripWindow.add(tripPanel);tripPanel.setSize(200,100);
tripPanel.fillRect(0,0,200,100,0xff142439);tripPanel.fillRect(12,12,176,76,0xff38645b);
tripPanel.fillRect(20,20,160,60,0xff173635);
tripWindow.visible=true;
var tripDestination=System.getArgument("-route=bonus"),tripPath=System.dataPath+"journey.kdt";
var tripOptions=[System.getArgument("-route"),System.getArgument("-route=opening"),tripDestination,
 tripOwner,System.createAppLock(tripLock)].join("|");
var tripBooking=false,tripSaves=0,tripTicket="";
function claimTicket(serial){
 var name="ticket-"+serial;
 System.createAppLock(name);
 if(!System.createAppLock(name) || System.createAppLock(name))throw new Exception("Ticket lock failed");
 global.tripTicket=serial;
 Debug.message("ticket-serial:"+serial);
}
function readJourney(){
 var record=Scripts.evalStorage(tripPath),reader=new TripReader();
 reader.restore(record.branch);
 var answer=record.passenger+"|"+tripRead(reader);
 invalidate reader;return answer;
}
function bookJourney(){
 if(tripBooking)return;
 tripBooking=true;
 var reader=new TripReader(),state=tripStart(reader),seen=[];
 state.macroArgs[0].destination=tripDestination;
 tripRestore(reader,state,seen,true);
 if(seen.join("|")!="s0|p0|s1|p1")throw new Exception("Lost caller");
 var passenger=System.inputString("Boarding pass","Passenger for "+tripDestination,"Mio");
 if(passenger!==void){
  claimTicket(System.createUUID());
  var item=%[passenger:passenger,branch:reader.store(),serial:tripTicket];
  (Dictionary.saveStruct incontextof item)(tripPath,"b");
  ["route=continue="+tripDestination].save(System.dataPath+"krkr.cfu","utf-8");
  tripSaves++;
  Debug.message("ticket-saved:"+tripSaves+"|"+readJourney());
 }else Debug.message("ticket-cancelled:"+tripSaves);
 invalidate reader;tripBooking=false;
}
tripWindow.onMouseDown=function(x,y,button,shift){if(button==0)global.bookJourney();};
Debug.message("ticket-routes:"+tripOptions);
if(System.getArgument("-route=continue")!==void){
 claimTicket(Scripts.evalStorage(tripPath).serial);
 tripPanel.fillRect(20,20,160,60,0xff64924c);
 Debug.message("ticket-resumed:"+readJourney());
}
tripWindow.update();
`
  return { ...returnFiles, 'startup.tjs': boot, 'trip.tjs': script,
    'krkr.exe': 'MZ launcher', 'krkr.cf': 'route=opening=WEST\r\nroute=bonus=EAST\r\npaddelay=57\r\n' }
}
