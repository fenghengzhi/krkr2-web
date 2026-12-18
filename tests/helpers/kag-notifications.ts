/** KAGParser.cpp 955–1374 and 1652. The same scripts run in the original
 * Windows player and both Web kernels. Only the clock prefix is discarded. */
export const kagNoticeFiles = {
  'trace-home.ks': '*gate\n@call storage=trace-port.ks target=*dock\n@scene place=HOME\n',
  'trace-port.ks': '*dock\n@scene place=PORT\n@return\n',
  'trace-start.ks': '@scene place=HOME\n*sub\n@return\n',
  'trace-direct.ks': '*sub\n@return target=*out\n*out\n@scene place=PIER\n',
  'trace-macro.ks': ';comment\n*gate|Ticket\n@seed\n@macro name=Badge\n@scene place=%place\n@endmacro\n' +
    '@iscript\nignored()\n@endscript\n@if exp=false\n@hidden\n@endif\n@badge place=FERRY\n',
  'trace-bad.ks': '@wrong\n*|Missing first label\n@wrong\n',
}

export const kagNoticeExpected: Readonly<Record<string, string>> = {
  'trace-cross-file': [
    '=', 'Scenario loaded : trace-home.ks', 'loaded:trace-home.ks', 'label:*gate',
    'trace-home.ks : @call storage=trace-port.ks target=*dock', 'call:*dock',
    'trace-home.ks : call stack depth before calling : 0', 'before:2:0:0',
    '=', 'Scenario loaded : trace-port.ks', 'loaded:trace-port.ks',
    '-', 'trace-port.ks : jumped to : *dock', 'label:*dock', 'trace-port.ks : @scene place=PORT',
    'PORT', 'trace-port.ks : @return', 'return:1',
    '=', 'Scenario loaded : trace-home.ks', 'loaded:trace-home.ks',
    '-', 'trace-home.ks : jumped to : *gate', 'trace-home.ks : returned to : *gate line offset 2',
    'restored:2:0:1', 'after:0', 'trace-home.ks : call stack depth after returning : 0',
    'trace-home.ks : @scene place=HOME', 'HOME',
  ].join('|'),
  'trace-start': [
    '=', 'Scenario loaded : trace-start.ks', 'loaded:trace-start.ks',
    '-', 'trace-start.ks : jumped to : *sub', 'label:*sub', 'return:1',
    'loaded:trace-start.ks', 'trace-start.ks : returned to : (start) line offset 0',
    'restored:0:0:1', 'after:0', 'trace-start.ks : call stack depth after returning : 0',
    'trace-start.ks : @scene place=HOME', 'HOME',
  ].join('|'),
  'trace-direct': [
    '=', 'Scenario loaded : trace-direct.ks', 'loaded:trace-direct.ks',
    '-', 'trace-direct.ks : jumped to : *sub', 'label:*sub', 'return:1',
    '-', 'trace-direct.ks : jumped to : *out', 'after:0', 'label:*out', 'PIER',
  ].join('|'),
  'trace-macro': [
    '=', 'Scenario loaded : trace-macro.ks', 'loaded:trace-macro.ks', 'label:*gate', 'trace-macro.ks : @seed',
    'trace-macro.ks : @macro name=Badge', 'trace-macro.ks : @scene place=%place', 'trace-macro.ks : @endmacro',
    'macro : badge : [scene place=%place]', 'register:endmacro:1', 'script:trace-macro.ks:7',
    'trace-macro.ks : @if exp=false', 'trace-macro.ks : @hidden', 'trace-macro.ks : @endif',
    'trace-macro.ks : @badge place=FERRY', 'FERRY', '[scene place=%place][macropop]',
  ].join('|'),
  'trace-level': '1|=|Scenario loaded : trace-start.ks|loaded:trace-start.ks|loaded:trace-start.ks|0|HOME|-1',
  'trace-reload': '=|loaded:trace-start.ks|Scenario loaded : trace-direct.ks|loaded:trace-start.ks|HOME',
  'trace-label-cache': 'loaded:trace-bad.ks|missing-first|0|0|missing-first|0',
  'trace-arguments': 'count|count|count|count|count|object|object|parser|parser|0|0|0',
  'trace-assignment': 'PORT|trace-port.ks|*dock|1|0|return:1|loaded:trace-home.ks|after:0|HOME|1|0',
}

export const kagNoticeSource = String.raw`
class TraceReader extends KAGParser {
 var rows=[],mode,held;
 function TraceReader(id){super.KAGParser();mode=id;ignoreCR=true;}
 function onScenarioLoaded(name){rows.add("loaded:"+name);}
 function onLabel(name,page){rows.add("label:"+name);}
 function onScript(body,name,line){rows.add("script:"+name+":"+line);}
 function onCall(t){rows.add("call:"+t.target);return true;}
 function onReturn(t){rows.add("return:"+callStackDepth);return true;}
 function onAfterReturn(){rows.add("after:"+callStackDepth);if(mode=="trace-start")debugLevel=tkdlVerbose;}
 function observe(line){
  var message=line.substr(9);
  if(message=="================================================================================"){
   rows.add("=");
   if(mode=="trace-level" || mode=="trace-reload")debugLevel=tkdlNone;
   if(mode=="trace-reload")loadScenario("trace-start.ks");
   return;
  }
  if(message=="- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - "){rows.add("-");return;}
  if(message.indexOf("Scenario loaded : ")!=0 && message.indexOf("trace-")!=0 && message.indexOf("macro : ")!=0)return;
  rows.add(message);
  if(message.indexOf(" : call stack depth before")>=0)rows.add("before:"+curLine+":"+curPos+":"+callStackDepth);
  if(message.indexOf(" : returned to : ")>=0)rows.add("restored:"+curLine+":"+curPos+":"+callStackDepth);
  if(message.indexOf("macro : ")==0)rows.add("register:"+held.tagname+":"+int(macros.badge===void));
 }
 function scene(){
  var row=getNextTag();
  if(row===void || row.tagname!="scene")throw new Exception("Missing scene");
  rows.add(row.place);
 }
 function run(){
  switch(mode){
   case "trace-cross-file":
    debugLevel=tkdlVerbose;loadScenario("trace-home.ks");scene();scene();break;
   case "trace-start":
    loadScenario("trace-start.ks");callLabel("*sub");scene();break;
   case "trace-direct":
    loadScenario("trace-direct.ks");callLabel("*sub");scene();break;
   case "trace-macro":
    debugLevel=tkdlVerbose;loadScenario("trace-macro.ks");held=getNextTag();scene();rows.add(macros.badge);break;
   case "trace-level":
    debugLevel=int("9007199254740993");rows.add(debugLevel);
    loadScenario("trace-start.ks");loadScenario("trace-start.ks");rows.add(debugLevel);scene();
    debugLevel=4294967295;rows.add(debugLevel);break;
   case "trace-reload":
    loadScenario("trace-direct.ks");scene();break;
   case "trace-label-cache":
    System.assignMessage("TVPKAGCannotOmmitFirstLabelName","missing-first");
    debugLevel=tkdlNone;loadScenario("trace-bad.ks");
    try{getNextTag();}catch(e){rows.add(e.message);}
    rows.add(curLine);rows.add(curPos);
    try{callLabel("*nowhere");}catch(e){rows.add(e.message);}
    rows.add(callStackDepth);break;
   case "trace-assignment":
    var source=new KAGParser();
    source.debugLevel=tkdlNone;source.ignoreCR=true;source.loadScenario("trace-home.ks");
    rows.add(source.getNextTag().place);
    assign(source incontextof %[]);
    rows.add(curStorage);rows.add(curLabel);rows.add(callStackDepth);rows.add(debugLevel);
    scene();rows.add(source.callStackDepth);rows.add(callStackDepth);invalidate source;break;
   case "trace-arguments":
    System.assignMessage("TJSBadParamCount","count");
    System.assignMessage("TJSVariantConvertErrorToObject","object");
    System.assignMessage("TVPKAGSpecifyKAGParser","parser");
    debugLevel=tkdlNone;loadScenario("trace-start.ks");rows.clear();
    try{loadScenario();}catch(e){rows.add(e.message);}
    try{goToLabel();}catch(e){rows.add(e.message);}
    try{callLabel();}catch(e){rows.add(e.message);}
    try{assign();}catch(e){rows.add(e.message);}
    try{restore();}catch(e){rows.add(e.message);}
    try{assign(42);}catch(e){rows.add(e.message);}
    try{restore("bad");}catch(e){rows.add(e.message);}
    try{assign(null);}catch(e){rows.add(e.message);}
    try{assign(%[]);}catch(e){rows.add(e.message);}
    rows.add(curLine);rows.add(curPos);rows.add(callStackDepth);break;
   default:throw new Exception("Unknown KAG trace");
  }
  return rows.join("|");
 }
}
function kagNoticeObserve(id){
 var p=new TraceReader(id),observer=p.observe,result;
 Debug.addLoggingHandler(observer);
 try{result=p.run();}catch(e){Debug.removeLoggingHandler(observer);invalidate p;throw e;}
 Debug.removeLoggingHandler(observer);invalidate p;return result;
}
`
