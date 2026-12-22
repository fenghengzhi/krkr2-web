/** In KRKR2 the published tag contains game data only. The ferry ticket
 * uses a real attribute named "taglist" as the name of a lantern route. */
export const tagDataFiles = {
  'lantern-pier.ks': '*pier\n[macro name=sail][call storage=lantern-island.ks target=*gate taglist=%taglist][home *][endmacro]\n' +
    '[sail taglist=WEST gate=7 taglist=EAST][done]\n',
  'lantern-island.ks': '*gate\n[light *][return]\n',
  'lantern-fields.ks': '@ticket gate=1 gate=7 name=STAR\nA\n@ticket name=SUN taglist=GOLD\n',
  'lantern-edit.ks': '@seed\n@ticket gate=7 sign=&lanternSign() check=&lanternHeld.taglist\n',
  'lantern-star.ks': '[macro name=spark][seed][light *][endmacro][spark][done]\n',
}
export const lanternRoute = 'EAST|7|1|EAST|7|0|done|1|tagname'
export const tagDataExpected: Readonly<Record<string, string>> = {
  'tag-data-copy': 'gate,name,tagname|gate,name,tagname|7|tagname,text|A|GOLD|name,taglist,tagname',
  'tag-data-live': 'STAMP|7|signed|STAMP|check,gate,sign,taglist,tagname',
  'tag-data-member': '1|0|FIRE|1|1|1',
  'tag-data-void': '1|1|1|1',
  'tag-data-native': lanternRoute,
}

export const tagDataSource = String.raw`
var lanternHeld=void,lanternReads=0;
property lanternMark {getter(){global.lanternReads++;return "FIRE";}}
function lanternSign(){global.lanternHeld.taglist="STAMP";return "signed";}
class LanternReader extends KAGParser {
 var called="";
 function LanternReader(){super.KAGParser();debugLevel=tkdlNone;ignoreCR=true;}
 function onCall(row){called=row.taglist;return true;}
}
function lanternNames(row){
 var pairs=[],names=[];pairs.assign(row);
 for(var i=0;i<pairs.count;i+=2)names.add(pairs[i]);
 names.sort();return names.join(",");
}
function lanternCopy(row){
 var saved=%[];(Dictionary.assign incontextof saved)(row);return saved;
}
function lanternSeed(p){
 p.loadScenario("lantern-pier.ks");
 var row=p.getNextTag(),saved=p.store();
 if(p.called!="EAST" || p.callStackDepth!=1 || row.tagname!="light" || row.taglist!="EAST" ||
    saved.macroArgs[0].taglist!="EAST")throw new Exception("Missing island ticket");
 return saved;
}
function lanternResume(p,saved){
 p.restore(saved);
 var row=p.getNextTag();
 if(row.tagname!="light")throw new Exception("Missing lantern");
 var parts=[row.taglist,row.gate,p.callStackDepth];
 row=p.getNextTag();
 if(row.tagname!="home")throw new Exception("Missing home port");
 parts.add(row.taglist);parts.add(row.gate);parts.add(p.callStackDepth);
 row=p.getNextTag();parts.add(row.tagname);parts.add(int(p.macroParams===null));parts.add(lanternNames(row));
 return parts.join("|");
}
function tagDataRun(id,p,path){
 var row,parts,copy,fields,saved;
 if(id=="tag-data-copy"){
  p.loadScenario("lantern-fields.ks");row=p.getNextTag();copy=lanternCopy(row);
  parts=[lanternNames(row),lanternNames(copy),copy.gate];
  row=p.getNextTag();parts.add(lanternNames(row));parts.add(row.text);
  row=p.getNextTag();parts.add(row.taglist);parts.add(lanternNames(row));
  return parts.join("|");
 }
 if(id=="tag-data-live"){
  p.loadScenario("lantern-edit.ks");global.lanternHeld=p.getNextTag();
  row=p.getNextTag();
  return [row.taglist,row.gate,row.sign,row.check,lanternNames(row)].join("|");
 }
 if(id=="tag-data-member" || id=="tag-data-void"){
  p.loadScenario("lantern-star.ks");row=p.getNextTag();
  if(row.tagname!="seed")throw new Exception("Missing seed");
  var mp=p.macroParams;
  global.lanternReads=0;
  if(id=="tag-data-member")&mp.taglist=&global.lanternMark;
  else mp.taglist=void;
  row=p.getNextTag();copy=lanternCopy(row);saved=p.store();
  if(id=="tag-data-member"){
   parts=[int((&row.taglist)===(&global.lanternMark)),global.lanternReads,row.taglist,global.lanternReads];
   parts.add(int((&copy.taglist)===(&global.lanternMark)));
   parts.add(int((&saved.macroArgs[0].taglist)===(&global.lanternMark)));
   return parts.join("|");
  }
  fields=[];fields.assign(row);
  return [int(row.taglist===void),int(fields.find("taglist")>=0),int(copy.taglist===void),
    int(lanternNames(saved.macroArgs[0]).indexOf("taglist")>=0)].join("|");
 }
 if(id=="tag-data-native"){
  saved=lanternSeed(p);(Dictionary.saveStruct incontextof saved)("tag-data-native.tjs");
  path="tag-data-native.tjs";
 }else if(id!="tag-data-import")throw new Exception("Unknown lantern observation");
 return lanternResume(p,Scripts.evalStorage(path));
}
function tagDataObserve(id,path=void){
 var p=new LanternReader(),result,failed=false,problem;
 try{result=tagDataRun(id,p,path);}catch(e){failed=true;problem=e;}
 global.lanternHeld=void;
 try{invalidate p;}catch(e){if(!failed)throw e;}
 if(failed)throw problem;return result;
}
function tagDataImport(path){return tagDataObserve("tag-data-import",path);}
`

/** Save an eastward journey, then show the alternate route in memory.
 * The player can recover the first journey at the right-hand lantern. */
export const lanternGame = tagDataSource + String.raw`
var port=new Window(),chart=new Layer(port,null),ferry=new LanternReader();
var lanternSlot=System.dataPath+"lantern.kdt",lanternChoice="",lanternCount=0;
port.caption="Lantern crossing";port.setInnerSize(240,100);chart.setSize(240,100);
chart.fillRect(0,0,240,100,0xff102239);
chart.fillRect(12,12,100,76,0xff643f46);chart.fillRect(128,12,100,76,0xff305866);
port.visible=true;
function lanternButton(west){
 var result;
 if(west){
  if(global.fromWindows)return;
  var saved=lanternSeed(global.ferry);
  (Dictionary.saveStruct incontextof saved)(global.lanternSlot,global.lanternFormat);
  global.ferry.macroParams.taglist="WEST";
  result=lanternResume(global.ferry,global.ferry.store());
 }else{
  var slot=global.fromWindows?"windows-lantern.tjs":global.lanternSlot;
  if(!Storages.isExistentStorage(slot))return;
  result=lanternResume(global.ferry,Scripts.evalStorage(slot));
 }
 global.lanternChoice=result;global.lanternCount++;
 var east=result.indexOf("EAST|")==0;
 global.chart.fillRect(44,36,36,28,east?0xff643f46:0xffff975d);
 global.chart.fillRect(160,36,36,28,east?0xffffd87a:0xff305866);
 global.port.update();Debug.message("lantern-"+global.lanternCount+"-"+result);
}
port.onMouseDown=function(x,y,button,shift){
 if(button!=0 || y<12 || y>=88)return;
 if(x>=12 && x<112)global.lanternButton(true);
 if(x>=128 && x<228)global.lanternButton(false);
};
Debug.message("lantern-ready");
`
