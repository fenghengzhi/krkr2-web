// Clicking a route in the ticket office queues a key in the schedule Window.
export const ticketFiles = {
  'trains.ks': '*coast\n@call storage=platform.ks target=*entry\n@scene place=COAST\n' +
    '*hill\n@call storage=platform.ks target=*entry\n@scene place=HILL\n',
  'platform.ks': '*entry\n@scene place=PLATFORM\n@return\n',
  'read-pass.tjs': 'global.ticketLog+="R";',
}

export const ticketOffice = String.raw`
System.exitOnWindowClose=false;System.exitOnNoWindowStartup=false;
var ticketLog="",ticketStage=0,ticketReads=0,railway=new KAGParser(),railSlot=System.dataPath+"rail.ksd";
railway.ignoreCR=true;railway.debugLevel=tkdlNone;
property ticketToken {getter(){global.ticketReads++;throw new Exception("Ticket was opened");}}
property ticketKey {getter(){
 // WindowImpl queries the object itself, even if a different context
 // with a different number is supplied to postInputEvent.
 global.Scripts.execStorage("read-pass.tjs");
 return this.number;
}}
property ticketShift {getter(){
 global.ticketLog+="S";return 0;
}}
class StationWindow extends Window {
 function StationWindow(title,x){
  super.Window();caption=title;innerSunken=false;setInnerSize(160,80);setPos(x,24);
 }
 function onClick(x,y){
  if(this===global.office && global.ticketStage==0){
   global.ticketStage=1;
   var result=super.onClick(&global.ticketToken,x<80?65:66);
   if(result!=="posted")throw new Exception("Missing action result");
   global.ticketLog+="C";
  }else if(this===global.schedule && global.ticketStage==2){
   var row=global.railway.getNextTag();
   global.ticketStage=3;
   global.panel.fillRect(0,0,160,80,row.place=="COAST"?0xff266fa5:0xff26764e);
   update(&global.ticketToken,void);
   global.Debug.message("ticket-return:"+row.place+":"+global.railway.callStackDepth);
  }
 }
 property action {getter(){return deliver incontextof this;}}
 function deliver(e){
  if(e.target!==this)return;
  if(e.type=="onClick"){
   if((&e.x)!==(&global.ticketToken))throw new Exception("Missing ticket");
   global.ticketLog+="P";
   var args=%[number:e.y],decoy=%[number:99];
   &args.key=(&global.ticketKey) incontextof null;
   &args.shift=(&global.ticketShift) incontextof null;
   (postInputEvent incontextof global.schedule)("onKeyDown",(args incontextof decoy),&global.ticketToken);
   return "posted";
  }
  if(e.type=="onKeyDown"){
   if(this!==global.schedule || global.ticketStage!=1 || (e.key!=65 && e.key!=66) || e.shift)
    throw new Exception("Misrouted key");
   global.ticketLog+="K";
   var reader=global.railway;
   reader.loadScenario("trains.ks");reader.goToLabel(e.key==65?"*coast":"*hill");
   if(reader.getNextTag().place!="PLATFORM" || reader.callStackDepth!=1)throw new Exception("Wrong stop");
   var mark=reader.store();
   (global.Dictionary.saveStruct incontextof mark)(global.railSlot,"b");
   global.panel.fillRect(0,0,160,80,0xffd39230);global.ticketStage=2;
   (global.office.update incontextof this)(0,&global.ticketToken);
   global.Debug.message("ticket-saved:"+e.key+":"+global.ticketLog+":"+global.ticketReads);
  }
 }
}
var office=new StationWindow("Tickets",18),schedule=new StationWindow("Departures",226);
var officeId=office.__windowId,scheduleId=schedule.__windowId;
var choices=new Layer(office,null),panel=new Layer(schedule,null);
office.add(choices);schedule.add(panel);
choices.setSize(160,80);panel.setSize(160,80);
choices.face=panel.face=dfAlpha;
choices.fillRect(0,0,80,80,0xff266fa5);choices.fillRect(80,0,80,80,0xff26764e);
office.__windowId=schedule.__windowId;
if(Storages.isExistentStorage(railSlot)){
 railway.restore(Dictionary.loadStruct(railSlot));
 var platform=railway.getNextTag();
 if(platform.tagname!="scene" || platform.place!="PLATFORM" || railway.callStackDepth!=1)
  throw new Exception("Lost platform checkpoint");
 ticketStage=2;
 panel.fillRect(0,0,160,80,0xffd39230);
 Debug.message("ticket-resume:"+railway.callStackDepth+":"+platform.place);
}else panel.fillRect(0,0,160,80,0xff182031);
schedule.visible=true;office.visible=true;office.update();schedule.update();
`
