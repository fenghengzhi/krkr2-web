// The nested caller yields to storage inside a native diagnostic. It must
// leave the outer parser and the outer VM register frame intact.
export const consoleGame = String.raw`
var notices=[],caught=[],visits=0;
function recordError(line){
 if(line.indexOf("==== An exception occured at ")>=0){
  global.notices.add(line.substr(9));
  Scripts.execStorage("observe.tjs");
 }
}
class ConsoleReader extends KAGParser {
 function ConsoleReader(){super.KAGParser();debugLevel=tkdlNone;}
 function onScenarioLoaded(name){
  try{callLabel();}catch(e){global.caught.add(e.message);}
 }
 function readScene(){
  loadScenario("intro.ks");
  try{getNextTag();}catch(e){global.caught.add(e.message);}
  try{throw new Exception("script");}catch(e){global.caught.add(e.message);}
  try{assign(42);}catch(e){global.caught.add(e.message);}
 }
}
function playDiagnostic(){
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TVPKAGCannotOmmitFirstLabelName","label");
 System.assignMessage("TJSVariantConvertErrorToObject","object");
 Debug.startLogToFile(true);
 Debug.addLoggingHandler(recordError);
 var reader=new ConsoleReader();
 reader.readScene();
 invalidate reader;
 Debug.removeLoggingHandler(recordError);
 return [caught.join(","),notices.count,visits].join("|");
}
`

export function consoleFiles(binary: boolean) {
  return {
    'startup.tjs': binary
      ? 'Scripts.compileStorage("story.tjs","savedata/story.cjs",false,true,false);Scripts.execStorage("savedata/story.cjs");'
      : 'Scripts.execStorage("story.tjs");',
    'story.tjs': consoleGame,
    'observe.tjs': 'global.visits++;',
    'intro.ks': '*|Missing first label\r\n@scene place=EARLY\r\n',
  }
}

export const consoleAnswer = 'count,label,script,object|3|3'
