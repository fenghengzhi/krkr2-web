// The SDK's SkipCommentOrLabel can run several game callbacks after a
// single DicClear. These scripts keep the previously returned Dictionary.
export const scanRouteFiles = {
  'scan-main.ks': '@seed\n*depart|CALL\n[iscript]\nchoose\n[endscript]\n@call\n@home route=HARBOR\n',
  // The successful elsif writes a destination to the retained Dictionary.
  // It belongs to the expression only. The next label and script supply
  // the real destination, which the saved return frame must remember.
  'scan-express.ks': '@seed\n@if exp=false\n@wrong\n@elsif target=*night exp=scanAdmit()\n' +
    '*depart|TRANSFER\n@iscript\nchoose\n@endscript\n@call\n@home route=EXPRESS\n@else\n@wrong\n@endif\n@end\n',
  'scan-platform.ks': '@wrong\n*gate|TICKET\n@iscript\nstamp\n@endscript\n@ticket\n@return\n' +
    '*night|NIGHT\n@iscript\nstamp\n@endscript\n@ticket\n@return\n',
}

export const scanFiles = {
  ...scanRouteFiles,
  'scan-fields.ks': '@seed\n*board|BLUE\n; between labels\n*|NORTH\n[iscript]\npost\n[endscript]\n' +
    '@choice price=24 echo=&scanCaption()\n@done\n',
  'scan-text.ks': '@seed\n*letter|LETTER\nXZ\n*blank|BLANK\n\n@done\n',
  'scan-clear.ks': '@seed\n*skip|SKIP\n@skip cond=false\n@first\n*empty|EMPTY\n\n@second\n*last|LAST\n',
  'scan-macro.ks': '[macro name=coach][show *][endmacro]\n@seed\n*move|MOVE\n@coach part=engine\n@done\n',
  'scan-write.ks': '@seed\n*write|WRITE\n@fare seat=C\n@done\n',
  'scan-switch.ks': '@seed\n*switch|SWITCH\n@fare old=LATE\n@wrong\n',
  'scan-new.ks': ' chosen=RIGHT\n@finish\n',
  'scan-letter.ks': '@seed\n*replace|REPLACE\nZ\n@wrong\n',
  'scan-replacement.ks': 'AB\n@finish\n',
  'scan-bad.ks': "@seed\n*bad|BROKEN\n[choice price=24 late='\n",
  'scan-stop.ks': '@seed\n*error|STOP\n@iscript\nfail\n@endscript\n@unread\n',
  'scan-branch.ks': '@seed\n@ignore exp=true\n@wrong\n@elsif exp=false\n@wrong\n' +
    '@elsif target=*night exp=scanAdmit()\n@iscript\ncheck\n@endscript\n@fare\n@endif\n@end\n',
  'scan-branch-eof.ks': '@seed\n@if exp=false\n@elsif target=*night exp=scanAdmit()\n',
  'scan-branch-stop.ks': '@seed\n@if exp=false\n@elsif target=*night exp=scanAbort()\n@endif\n@end\n',
}
export const scanRoute = 'ticket|TICKET:7|1|home|HARBOR|0|1'
export const scanExpressRoute = 'ticket|TICKET:7|1|home|EXPRESS|0|1|end|1'
export const scanExpected: Readonly<Record<string, string>> = {
  'live-scan-fields': 'choice|BLUE/NORTH:5|24|BLUE/NORTH:5:24|1|1|1|1|0|done|1',
  'live-scan-text': 'ch|ch:X|LETTER|ch|Z|1|r|r|true|BLANK|done|1',
  'live-scan-clear': 'first|1|second|1|1|LAST|1|LAST',
  'live-scan-macro': 'show|MOVE|engine|1|done|1|1',
  'live-scan-write': 'fare:5,C:12|fare|seat-C|fare/C|done|1',
  'live-scan-switch': 'fare:5|fare|RIGHT|1|scan-new.ks|finish',
  'live-scan-letter': 'ch:0|ch|A|scan-replacement.ks|B|finish',
  'live-scan-errors': 'bad-scan|choice|BROKEN|24|1|script-stop|STOP|fail',
  'live-scan-save': scanRoute,
  'live-scan-express': scanExpressRoute,
  'live-scan-branch': 'fare|CLEAN|1|1|end|1',
  'live-scan-branch-eof': '1|1|1|1',
  'live-scan-branch-stop': 'scan-abort|elsif|*night|EXPRESS|end|1',
}

export const scanSource = String.raw`
var scanHeld,scanReader,scanWrites="",scanName="",scanSeat="",scanReads=0;
property scanPassive {getter(){global.scanReads++;throw new Exception("Unexpected property read");}}
property scanLetter {
 getter(){return global.scanWrites;}
 setter(value){global.scanWrites=global.scanHeld.tagname+":"+value;}
}
property scanHeader {
 getter(){return global.scanName;}
 setter(value){
  global.scanName=value;
  global.scanWrites=value+":"+global.scanReader.curPos;
  if(global.scanHeld.page=="SWITCH")global.scanReader.loadScenario("scan-new.ks");
  if(global.scanHeld.page=="REPLACE")global.scanReader.loadScenario("scan-replacement.ks");
 }
}
property scanPlace {
 getter(){return "seat-"+global.scanSeat;}
 setter(value){
  global.scanSeat=value;
  global.scanWrites+=","+value+":"+global.scanReader.curPos;
  global.scanHeld.receipt=global.scanHeld.tagname+"/"+value;
 }
}
function scanCaption(){return global.scanHeld.route+":"+global.scanHeld.price;}
function scanAdmit(){
 var d=global.scanHeld;
 if(d.tagname!="elsif" || d.target!="*night")throw new Exception("Missing branch input");
 global.scanReads++;
 d.storage="rejected.ks";d.passenger=%[name:"EXPRESS"];
 return true;
}
function scanAbort(){scanAdmit();throw new Exception("scan-abort");}
function scanClean(d){
 return d.tagname===void && d.target===void && d.exp===void && d.storage===void && d.passenger===void;
}
class LineCallbackParser extends KAGParser {
 function LineCallbackParser(){super.KAGParser();ignoreCR=true;debugLevel=tkdlNone;}
 function onLabel(label,page){
  var d=global.scanHeld;
  if(d===void)return;
  d.page=page;
  if(page=="BLUE"){
   d.route=page;d.obsolete="old";d.owner=%[value:42,read:function(){return this.value;}];
   d.read=d.owner.read incontextof d.owner;
   &d.passive=&global.scanPassive;
   &d.count=&global.scanPassive;
  }else if(page=="NORTH"){
   if(label!="*board:2" || d.obsolete!="old")throw new Exception("Lost first label");
   delete d.obsolete;d.route+="/"+page;
  }else if(page=="LETTER"){
   &d.text=&global.scanLetter;
  }else if(page=="WRITE" || page=="SWITCH" || page=="REPLACE"){
   &d.tagname=&global.scanHeader;
   if(page=="WRITE")&d.seat=&global.scanPlace;
  }else if(page=="TRANSFER"){
   if(!scanClean(d) || global.scanReads!=1)throw new Exception("Stale branch fields at transfer");
   d.storage="scan-platform.ks";
  }else if(page=="CALL")d.storage="scan-platform.ks";
  else if(page=="TICKET")d.amount=7;
  else if(page=="NIGHT")d.amount=99;
 }
 function onScript(script,storage,line){
  var d=global.scanHeld;
  if(script=="post\r\n" && storage=="scan-fields.ks")d.route+=":"+line;
  if(script=="choose\r\n" && (d.page=="CALL" || d.page=="TRANSFER"))d.target="*gate";
  if(script=="check\r\n")d.receipt=scanClean(d)?"CLEAN":"STALE";
  if(script=="stamp\r\n" && d.amount!==void)d.receipt=d.page+":"+d.amount;
  if(script=="fail\r\n"){d.note="fail";throw new Exception("script-stop");}
 }
 function onCall(tag){
  if(tag!==global.scanHeld || tag.storage!="scan-platform.ks" || tag.target!="*gate")
   throw new Exception("Missing call destination");
  return true;
 }
}
function scanStart(p,name){
 global.scanReader=p;global.scanHeld=void;
 global.scanWrites=global.scanName=global.scanSeat="";global.scanReads=0;
 p.loadScenario(name);global.scanHeld=p.getNextTag();
 if(global.scanHeld.tagname!="seed")throw new Exception("Missing scan seed");
}
function scanTicket(p,express=false){
 scanStart(p,express?"scan-express.ks":"scan-main.ks");
 var row=p.getNextTag();
 if(row.tagname!="ticket" || row.receipt!="TICKET:7" || p.callStackDepth!=1)
  throw new Exception("Ticket was not issued");
 return p.store();
}
function scanReturn(p,saved){
 scanStart(p,"scan-main.ks");p.restore(saved);
 var row=p.getNextTag(),out=[row.tagname,row.receipt,p.callStackDepth];
 row=p.getNextTag();out.add(row.tagname);out.add(row.route);out.add(p.callStackDepth);
 out.add(int(row===global.scanHeld && row.receipt===void));
 if(saved.callStack[0].storage=="scan-express.ks"){
  out.add(p.getNextTag().tagname);out.add(int(p.getNextTag()===void));
 }
 return out.join("|");
}
function scanRun(id,p,path){
 if(id=="live-scan-import")return scanReturn(p,Scripts.evalStorage(path));
 if(id=="live-scan-depart")return scanTicket(p,path);
 if(id=="live-scan-arrive")return scanReturn(p,path);
 if(id=="live-scan-save" || id=="live-scan-express"){
  var data=scanTicket(p,id=="live-scan-express"),file=id+".tjs";
  (Dictionary.saveStruct incontextof data)(file);
  return scanReturn(p,Scripts.evalStorage(file));
 }
 var row,out=[];
 if(id=="live-scan-errors"){
  System.assignMessage("TVPKAGSyntaxError","bad-scan");
  scanStart(p,"scan-bad.ks");
  try{p.getNextTag();out.add("miss");}catch(e){out.add(e.message);}
  row=global.scanHeld;out.add(row.tagname);out.add(row.page);out.add(row.price);out.add(int(row.late===void));
  scanStart(p,"scan-stop.ks");
  try{p.getNextTag();out.add("miss");}catch(e){out.add(e.message);}
  out.add(global.scanHeld.page);out.add(global.scanHeld.note);return out.join("|");
 }
 scanStart(p,id.substr(5)+".ks");
 if(id=="live-scan-branch-eof"){
  out.add(int(p.getNextTag()===void));out.add(int(scanClean(global.scanHeld)));
  out.add(int(p.getNextTag()===void));out.add(global.scanReads);return out.join("|");
 }
 if(id=="live-scan-branch-stop"){
  try{p.getNextTag();out.add("miss");}catch(e){out.add(e.message);}
  row=global.scanHeld;out.add(row.tagname);out.add(row.target);out.add(row.passenger.name);
  out.add(p.getNextTag().tagname);out.add(int(row.passenger===void));return out.join("|");
 }
 if(id=="live-scan-text")p.ignoreCR=false;
 row=p.getNextTag();
 if(id=="live-scan-branch"){
  out=[row.tagname,row.receipt,global.scanReads,int(row===global.scanHeld && row.target===void)];
  row=p.getNextTag();out.add(row.tagname);out.add(int(row.receipt===void));
 }else if(id=="live-scan-fields"){
  out=[row.tagname,row.route,row.price,row.echo,int(row===global.scanHeld),int(row.obsolete===void),
   int(row.read()==42),int((&row.passive)===(&global.scanPassive) && (&row.count)===(&global.scanPassive)),global.scanReads];
  row=p.getNextTag();out.add(row.tagname);out.add(int(row.route===void && row.owner===void));
 }else if(id=="live-scan-text"){
  out=[row.tagname,row.text,row.page];row=p.getNextTag();
  out.add(row.tagname);out.add(row.text);out.add(int(row.page===void));out.add(p.getNextTag().tagname);
  row=p.getNextTag();out.add(row.tagname);out.add(row.eol);out.add(row.page);
  row=p.getNextTag();out.add(row.tagname);out.add(int(row.page===void));
 }else if(id=="live-scan-clear"){
  out=[row.tagname,int(row.page===void)];row=p.getNextTag();
  out.add(row.tagname);out.add(int(row.page===void));
  out.add(int(p.getNextTag()===void));out.add(row.page);out.add(int(p.getNextTag()===void));out.add(row.page);
 }else if(id=="live-scan-macro"){
  out=[row.tagname,row.page,row.part,int(p.macroParams.page=="MOVE")];row=p.getNextTag();
  out.add(row.tagname);out.add(int(row.page===void));out.add(int(p.macroParams===null));
 }else if(id=="live-scan-write"){
  out=[global.scanWrites,row.tagname,row.seat,row.receipt];row=p.getNextTag();
  out.add(row.tagname);out.add(int(row.seat===void));
 }else if(id=="live-scan-switch"){
  out=[global.scanWrites,row.tagname,row.chosen,int(row.old===void),p.curStorage,p.getNextTag().tagname];
 }else if(id=="live-scan-letter"){
  out=[global.scanWrites,row.tagname,row.text,p.curStorage,p.getNextTag().text,p.getNextTag().tagname];
 }
 return out.join("|");
}
function scanObserve(id,path=void){
 var p=new LineCallbackParser(),result,failed=false,problem;
 try{result=scanRun(id,p,path);}catch(e){failed=true;problem=e;}
 global.scanReader=global.scanHeld=void;invalidate p;
 if(failed)throw problem;return result;
}
function scanImport(path){return scanObserve("live-scan-import",path);}
`
