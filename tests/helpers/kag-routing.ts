/** Independent authored inputs for the original SDK's callback reentry rules.
 * All native loops are bounded by their callback or terminate at [done]. */
export const kagRoutingFiles = {
  'routing-start.ks': '[jump]OLD[done]\\\n',
  'routing-next.ks': '*dest\nNEW[done]\\\n',
  'routing-label.ks': '[jump]OLD[done]\\\n*dest\nLABEL[done]\\\n',
  'routing-retry.ks': '*again\n[jump]R[done]\\\n',
  'routing-target.ks': '[jump target=*first]OLD[done]\\\n*first\nFIRST[done]\\\n*other\nWRONG[done]\\\n',
  'routing-call.ks': '[call target=*sub]OLD[done]\\\n',
  'routing-call-next.ks': 'ZDATA[done]\\\n*sub\nS[return]\\\n',
  'routing-contents.ks': '*contents|Choose chapter\nOLD[done]\n',
  'routing-script.ks': '@iscript\nglobal.routingChapterParser.openSelectedChapter();\n@endscript\nOLD[done]\n',
  'routing-book.ks': '2\n;chapter title\n.NOON[done]\n',
  'routing-caption.ks': '2\n.[emb exp="\'Noon\'"][done]\n',
  'routing-return.ks': '*title\n[emb exp="\'Dawn\'"][mark]\\\n@call storage=routing-notes.ks target=*notes\nHOME[done]\n',
  'routing-notes.ks': '*notes\n[chapter]\\\n[emb exp="\'Map\'"]\\\n[return]\n',
  'routing-anchor-notes.ks': '*notes\n@stamp\n@return\n',
  'routing-anchor-start.ks': '@call storage=routing-anchor-notes.ks\n*next\n@home\n',
  'routing-anchor-bare.ks': '*gate\n*\n@call storage=routing-anchor-notes.ks\n@home\n',
  'routing-anchor-shift.ks': '*gate|First\n*|Second\n@call storage=routing-anchor-notes.ks\n*gate|Third\n@home\n',
}
export const kagRoutingExpected: Readonly<Record<string, string>> = {
  'routing-reload': 'NEW|routing-next.ks|*dest|1|routing-start.ks,routing-next.ks',
  'routing-label': 'LABEL|*dest|1',
  'routing-retry': 'R|2',
  'routing-target-copy': 'FIRST|*first|*other',
  'routing-call-reload': 'SDATA|routing-call-next.ks|0|1|routing-call.ks,routing-call-next.ks,routing-call-next.ks',
  'routing-clear': '1||interrupt|NEW',
  'routing-page-choice': '2|NOON|routing-book.ks|2',
  'routing-script-choice': '2|N|1|Noon[done]|oon|routing-caption.ks',
  'routing-caption-bookmark': 'D|1|1|0|1|0|1|chapter|MapHOME|1|0|routing-return.ks',
  'routing-storage-property': '1|N|N|LABEL|1|routing-next.ks,routing-next.ks,routing-label.ks',
  'routing-anchor-start': 'stamp||1|*next|home|*next|3|0',
  'routing-anchor-bare': 'stamp||2|@home|lost-position|2|1',
  'routing-anchor-shift': 'stamp|*gate:2|2|*gate|Third|home|*gate:3|7|0',
}
export const kagRoutingSource = String.raw`
var routingChapterParser;
class RoutingParser extends KAGParser {
  var mode="",jumps=0,calls=0,changedTarget="",loaded=[],chapterNumber="",publicLoads=0;
  function RoutingParser(){super.KAGParser();debugLevel=tkdlNone;}
  function loadScenario(name){publicLoads++;super.loadScenario(name);}
  function onScenarioLoad(name){
    if(mode=="anchor-shift" && name=="routing-anchor-shift.ks" && loaded.count==2)
      return ";updated\n;edition\n*gate|First\n*|Second\n@call storage=routing-anchor-notes.ks\n*gate|Third\n@home\n";
  }
  function onScenarioLoaded(name){loaded.add(name);}
  function openSelectedChapter(){
    loadScenario(mode=="page-choice"?"routing-book.ks":"routing-caption.ks");
    chapterNumber=getNextTag().text;
  }
  function onLabel(name,page){if(mode=="page-choice" && name=="*contents")openSelectedChapter();}
  function onScript(source,name,line){
    if(mode!="script-choice")return;
    // Stock 2.32 executes an iscript body in the global context. Expose
    // this game's parser for the duration of the script, as KAG exposes kag.
    var previous=global.routingChapterParser;
    global.routingChapterParser=this;
    try{Scripts.exec(source,name,line);}
    catch(e){global.routingChapterParser=previous;throw e;}
    global.routingChapterParser=previous;
  }
  function onJump(t){
    jumps++;
    if(jumps>3)throw new Exception("Routing callback exceeded its finite input bound");
    if(mode=="reload"){loadScenario("routing-next.ks");return true;}
    if(mode=="label"){goToLabel("*dest");return true;}
    if(mode=="retry"){if(jumps<2){goToLabel("*again");return true;}return false;}
    if(mode=="target-copy"){t.target="*other";changedTarget=t.target;return true;}
    if(mode=="clear"){clear();interrupt();return true;}
    return true;
  }
  function onCall(t){
    calls++;
    if(calls>2)throw new Exception("Routing call exceeded its finite input bound");
    if(mode=="call-reload")loadScenario("routing-call-next.ks");
    return true;
  }
}
function kagRoutingDrain(p){
  var out="",t,n=0;
  while((t=p.getNextTag())!==void){
    if(++n>100)throw new Exception("Routing text exceeded its tag bound");
    if(t.tagname=="done")return out;
    if(t.tagname=="ch")out+=t.text;
    else out+="<"+t.tagname+">";
  }
  return out;
}
function kagRoutingRun(id,p){
  var result;
  p.mode=id.substr(8);
  switch(p.mode){
    case "anchor-start":
    case "anchor-bare":
    case "anchor-shift":
      System.assignMessage("TVPKAGReturnLostSync","lost-position");
      p.loadScenario(id+".ks");
      var stamp=p.getNextTag().tagname,frame=p.store().callStack[0];
      result=[stamp,frame.label,frame.offset,frame.orgLineStr];
      try{
        var home=p.getNextTag();result.add(home.tagname);result.add(p.curLabel);
      }catch(e){result.add(e.message);}
      result.add(p.curLine);result.add(p.callStackDepth);return result.join("|");
    case "storage-property":
      p.loadScenario("routing-next.ks");result=p.publicLoads+"|"+p.getNextTag().text;
      p.curStorage="routing-next.ks";result+="|"+p.getNextTag().text;
      p.curStorage="routing-label.ks";p.goToLabel("*dest");
      return result+"|"+kagRoutingDrain(p)+"|"+p.publicLoads+"|"+p.loaded.join(",");
    case "reload":
      p.loadScenario("routing-start.ks");result=kagRoutingDrain(p);
      return result+"|"+p.curStorage+"|"+p.curLabel+"|"+p.jumps+"|"+p.loaded.join(",");
    case "label":
      p.loadScenario("routing-label.ks");result=kagRoutingDrain(p);
      return result+"|"+p.curLabel+"|"+p.jumps;
    case "retry":
      p.loadScenario("routing-retry.ks");return kagRoutingDrain(p)+"|"+p.jumps;
    case "target-copy":
      p.loadScenario("routing-target.ks");result=kagRoutingDrain(p);
      return result+"|"+p.curLabel+"|"+p.changedTarget;
    case "call-reload":
      p.loadScenario("routing-call.ks");result=kagRoutingDrain(p);
      return result+"|"+p.curStorage+"|"+p.callStackDepth+"|"+p.calls+"|"+p.loaded.join(",");
    case "clear":
      p.loadScenario("routing-start.ks");result=int(p.getNextTag()===void)+"|"+p.curStorage;
      p.loadScenario("routing-next.ks");result+="|"+p.getNextTag().tagname;
      return result+"|"+kagRoutingDrain(p);
    case "page-choice":
      p.loadScenario("routing-contents.ks");result=kagRoutingDrain(p);
      return p.chapterNumber+"|"+result+"|"+p.curStorage+"|"+p.curLine;
    case "script-choice":
      p.loadScenario("routing-script.ks");result=p.getNextTag().text+"|"+p.curPos+"|"+p.curLineStr;
      if(global.routingChapterParser!==void)throw new Exception("Chapter script retained its parser");
      return p.chapterNumber+"|"+result+"|"+kagRoutingDrain(p)+"|"+p.curStorage;
    case "caption-bookmark":
      p.loadScenario("routing-return.ks");result=p.getNextTag().text;
      var first=p.store(),expanded="Dawn[mark]\\";
      result+="|"+int(first.lineBuffer==expanded && first.lineBufferUsing);
      for(var i=0;i<16;i++)if(p.getNextTag().tagname=="chapter")break;
      var saved=p.store(),caller=saved.callStack[0];
      result+="|"+int(saved.lineBuffer==expanded)+"|"+int(saved.lineBufferUsing)
        +"|"+int(caller.lineBuffer==expanded)+"|"+int(caller.lineBufferUsing);
      (Dictionary.saveStruct incontextof saved)("routing-caption-bookmark.tjs");
      p.clear();var cleared=p.store();
      result+="|"+int(p.curStorage=="" && p.curLine==saved.curLine && p.curPos==saved.curPos && cleared.lineBuffer==expanded);
      p.restore(Scripts.evalStorage("routing-caption-bookmark.tjs"));result+="|"+p.getNextTag().tagname;
      result+="|"+kagRoutingDrain(p);var returned=p.store();
      return result+"|"+int(returned.lineBuffer=="Map\\")+"|"+int(returned.lineBufferUsing)+"|"+p.curStorage;
  }
  throw new Exception("Unknown routing control");
}
function kagRoutingObserve(id){
  var p=void,result;
  try{p=new RoutingParser();result=kagRoutingRun(id,p);}
  catch(error){
    try{if(isvalid p)invalidate p;}
    catch(cleanup){throw new Exception(error.message+" | KAG routing cleanup: "+cleanup.message);}
    throw error;
  }
  if(isvalid p)invalidate p;
  return result;
}
`
