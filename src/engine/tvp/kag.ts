// The native parser instance owns this state. Never store the parser itself
// here: callbacks use a borrowed receiver for the duration of one operation.
// The stock parser keeps references to Dictionary.assign and Dictionary.clear.
export const kagClass = String.raw`
var __krkrKagDictionary=%[assign:Dictionary.assign,clear:Dictionary.clear];
class __krkrKagState {
  var __kagId,__kagValue,__kagMacros=global.__host("KAG.packet"),__kagParams=global.__host("KAG.items"),
      __kagParamNames=global.__host("KAG.items"),__kagParamDepth=0,
      __kagTag=global.__host("KAG.packet"),__kagTagList=global.__host("KAG.items"),__legacyOrder=false,__dicAssign,__dicClear;
  function __krkrKagState(){
    __dicAssign=global.__krkrKagDictionary.assign;
    __dicClear=global.__krkrKagDictionary.clear;
  }
  function __kagResolveTag(value, references, bindings=void) {
    if(references===void || !references.count || bindings===void)return value;
    for(var i=0;i<bindings.count;i++){
      var binding=bindings[i],index=binding[1];
      if(index<0 || index>=references.count)throw new Exception("Invalid KAG parameter reference");
      value[binding[0]]=&references[index];
    }
    return value;
  }
  function __kagEncodeFields(references,dictionary,names,tag=false) {
    var fields=global.__host("KAG.items"),values=global.__host("KAG.packet"),bindings=global.__host("KAG.items");
    fields.assign(dictionary);
    for(var i=0;i<fields.count;i+=2){
      // Array.assign copies properties raw, but an ordinary array index
      // read would execute them. Keep the descriptor until actual PropGet.
      var value=&fields[i+1],kind=typeof value;
      if(tag && __legacyOrder && fields[i]=="taglist" && value===__kagTagList)continue;
      // Keep native Real variants as well: the host's parser-state numbers
      // represent integers, which must not erase a real's type or signed zero.
      if(kind=="Object" || kind=="Octet" || kind=="Real"){
        if(references.count>=100000)throw new Exception("KAG parameter reference budget exceeded");
        values[fields[i]]=void;bindings.add(global.__host("KAG.items",fields[i],references.count));references.add(value);
      }else values[fields[i]]=value;
    }
    return global.__host("KAG.packet","values",values,"names",names,"references",bindings);
  }
  function __kagEncodeParams(references) {
    if(!__kagParamDepth)return null;
    return __kagEncodeFields(references,__kagParams[__kagParamDepth-1],__kagParamNames[__kagParamDepth-1]);
  }
  function __kagEncodeValue(references,value) {
    var kind=typeof value;
    if(kind=="Object" || kind=="Octet" || kind=="Real"){
      if(references.count>=100000)throw new Exception("KAG parameter reference budget exceeded");
      var index=references.count;references.add(value);return global.__host("KAG.packet","reference",index);
    }
    return global.__host("KAG.packet","value",value);
  }
  function __kagReadParam(references,fields) {
    if(!__kagParamDepth)return null;
    // The last non-scalar value belongs to this parser, not the tag's
    // temporary reference table. Never invoke a stored property a second time.
    var prior=fields.count==1 ? &this.__kagValue : fields[1];
    var value=global.__host("KAG.readField",__kagParams[__kagParamDepth-1],fields[0],prior);
    var encoded=__kagEncodeValue(references,value);
    if(encoded.reference!==void){&this.__kagValue=value;}
    return encoded;
  }
  function __kagReadControl(references,fields) {
    var prior=__kagResolveTag(fields[1].value,references,fields[1].references);
    return __kagEncodeValue(references,global.__host("KAG.readField",__kagTag,fields[0],&prior.value));
  }
  function __kagFieldNames(values) {
    // Array.assign enumerates a Dictionary without invoking its properties.
    var names=global.__host("KAG.items"),fields=global.__host("KAG.items");fields.assign(values);
    for(var i=0;i<fields.count;i+=2)names.add(fields[i]);
    return names;
  }
  function __kagRestoreCount(value) {
    // Both native loops compare a signed tjs_int against zero. Keep the
    // original count variant as the input to the first indexed read.
    var n=int(value) & 0xffffffff;
    return n>0x7fffffff ? 0 : n;
  }
  function run(parser,method, argument=void, restoring=void) {
    // These are ordinary VM-owned variants scoped to this invocation. Nested
    // parser calls have separate tables; no reference becomes a host handle.
    // The callback may invalidate its receiver before cancellation runs.
    var parserId=__kagId,references=void,savedParams=void,savedNames=void,savedFrames=void,frameItem=void;
    var operation = method=="getNextTag" ? global.__host("KAG.step",parserId,0) :
      global.__host("KAG.begin", parserId, method, argument);
    if(typeof operation=="Integer") {
      // A literal is only a candidate until the preceding tag is released.
      // Destructors run here, on the original TJS stack. A changed cursor
      // can still return the full operation below, including an interrupt.
      var clearing = operation;
      try {
        (__dicClear incontextof __kagTag)();__kagTagList.clear();
        operation = global.__host("KAG.step",parserId,clearing);
        if(typeof operation=="Integer")
          return __kagAcceptTag(global.__host("KAG.packet","tagname","ch","text",$operation),
            global.__host("KAG.items","tagname","text"));
      } catch(error) {
        global.__host("KAG.cancel",parserId,clearing);
        throw error;
      }
    }
    while(!operation.done) {
      var token = operation.token, a = operation.args, result = void;
      try {
        switch(operation.kind) {
          case "log":
            global.__host("Debug.message",a[0]);
            if(a.count>1 && a[1])result=global.__host("KAG.hasLineFields",parserId,__kagTag);
            break;
          case "clearTag":
            // The preceding tag's temporary bridge copies are no longer
            // needed. Drop them before its real Dictionary releases fields.
            references=void;
            (__dicClear incontextof __kagTag)();__kagTagList.clear();break;
          case "publishTag":
            __kagPublish(a[0],references);break;
          case "lineTag":
            // Label, inline script and verbose log callbacks run between
            // DicClear and the first field write to this same Dictionary.
            // Only the following source tag contributes ordered names.
            references=global.__host("KAG.items");
            result=__kagEncodeFields(references,__kagTag,global.__host("KAG.items"),true);
            break;
          case "tag":
            var tagOperation=a[0],tagArgs=a[1],tagPacket=a[2];
            __kagPublish(tagPacket,references);
            if(references===void)references=global.__host("KAG.items");
            if(tagOperation=="eval")result=global.__host("KAG.evaluate",tagArgs[0],tagArgs[1]);
            else if(tagOperation=="log")global.__host("Debug.message",tagArgs[0]);
            else if(tagOperation=="params")result=__kagEncodeParams(references);
            else if(tagOperation=="param")result=__kagReadParam(references,tagArgs);
            else if(tagOperation=="previous")result=__kagEncodeValue(references,&this.__kagValue);
            else if(tagOperation=="releaseValue"){&this.__kagValue=void;}
            else if(tagOperation=="get")result=__kagReadControl(references,tagArgs);
            else if(tagOperation=="set"){
              var field=__kagResolveTag(tagArgs[1].value,references,tagArgs[1].references);
              if(!global.__host("KAG.writeTagProperty",__kagId,&__kagTag[tagArgs[0]],&field.value,__kagTag))
                __kagTag[tagArgs[0]]=&field.value;
            }
            else if(tagOperation=="setMacro"){
              if(!global.__host("KAG.writeTagProperty",__kagId,&__kagMacros[tagArgs[0]],tagArgs[1],__kagMacros))
                __kagMacros[tagArgs[0]]=tagArgs[1];
            }
            else if(tagOperation=="getMacro"){
              var body=&__kagMacros[tagArgs[0]];
              if(typeof body=="Object"){
                // The native property reader returns only a string or void.
                // Zero requests ordinary dispatch for other objects and old kernels.
                result=global.__host("KAG.readMacroProperty",__kagId,body,__kagMacros);
                if(result===0)result=__kagMacros[tagArgs[0]];
              }else result=body;
              body=void;
              if(result!==void)result=string(result);
            }else throw new Exception("Unknown KAG tag operation");
            result=global.__host("KAG.packet","value",result,"tag",__kagEncodeFields(references,__kagTag,__kagTagList,true));
            tagPacket=void;tagArgs=void;
            break;
          case "callback":
            if(a[0] == "onJump" || a[0] == "onCall" || a[0] == "onReturn") {
              a[1][0]=__kagPublish(a[1][0],references);
            }
            result = global.__host("KAG.callback",parser,a[0],a[1]*);
            if(a[0]=="onLabel" || a[0]=="onScript")
              result=global.__host("KAG.hasLineFields",parserId,__kagTag);
            break;
          case "string": result=string(&references[a[0]]);break;
          case "boolean": result = !!a[0]; break;
          case "eraseMacro":
            result = delete __kagMacros[a[0]]; break;
          case "pushParams": __kagPushParams(__kagResolveTag(a[0].value,references,a[0].references),a[0].order); break;
          case "popParams":
            if(a[0]>__kagParams.count)throw new Exception("Missing KAG macro argument slot");
            __kagParamDepth = a[0]; break;
          case "clearParams":
            __kagParamDepth=a[0];__kagClearParams();break;
          case "readRestoreParams":
            savedParams=global.__host("KAG.items");savedNames=global.__host("KAG.items");
            result=__kagReadRestoreParams(restoring,savedParams,savedNames);break;
          case "restoreParams":
            for(var i=0;i<a[0];i++) {
              __kagParams.add(savedParams[i]); __kagParamNames.add(savedNames[i]);
            }
            __kagParamDepth=a[0];result=__kagParams.count;
            savedParams=void;savedNames=void;
            break;
          case "restoreCallCount":
            savedFrames=global.__host("KAG.readBookmarkField",restoring,"callStack");
            if(savedFrames!==void){
              frameItem=global.__host("KAG.readBookmarkCount",savedFrames);
              result=__kagRestoreCount(frameItem);
            }
            break;
          case "restoreCallFrame":
            frameItem=global.__host("KAG.readBookmarkItem",savedFrames,a[0],frameItem);
            result=global.__host("KAG.readCallFrame",frameItem);
            break;
          case "restoreField":
            frameItem=void;savedFrames=void;
            var field=a[0],value=global.__host("KAG.readBookmarkField",restoring,field);
            if(value!==void)result=field=="ExcludeLevel" || field=="IfLevel" || field=="macroArgStackBase"
              ? int(value) : string(value);
            break;
          case "yield": break;
          default: throw new Exception("Unknown KAG effect: " + operation.kind);
        }
        operation = global.__host("KAG.resume", parserId, token, result);
      } catch(error) {
        global.__host("KAG.cancel", parserId, token);
        throw error;
      }
    }
    return method=="getNextTag" && operation.value!==void
      ? __kagPublish(operation,references) : operation.value;
  }
  function __kagClearParams() {
    // Array.clear removes all entries before releasing them. Stock KAG
    // releases outer slots first, with the inner caller still accessible.
    var count=__kagParams.count,failed=false,primary;
    for(var i=0;i<count && i<__kagParams.count;i++){
      try{
        if(!global.__host("KAG.releaseParam",__kagId,__kagParams,i))break;
      }catch(e){if(!failed){failed=true;primary=e;}}
    }
    __kagParamDepth=0;__kagParams.clear();__kagParamNames.clear();
    if(failed)throw primary;
  }
  function __kagPushParams(values,order) {
    var depth=__kagParamDepth++;
    __kagParamNames[depth]=order;
    if(depth==__kagParams.count) __kagParams.add(global.__host("KAG.packet"));
    (__dicAssign incontextof __kagParams[depth])(values);
  }
  function __kagPublish(packet,references) {
    return __kagAcceptTag(__kagResolveTag(packet.value,references,packet.references),packet.order,packet.hasTaglist);
  }
  function __kagAcceptTag(next,order,hasTaglist=false) {
    __kagTagList.assign(order);
    (__dicAssign incontextof __kagTag)(next);
    // Authored attributes always win. Only old kernels need to expose the
    // Web order as a normal member, filtered by identity on the return trip.
    __legacyOrder=!hasTaglist && !global.__host("KAG.publishOrder",__kagId,__kagTag,__kagTagList);
    if(__legacyOrder)__kagTag.taglist=__kagTagList;
    return __kagTag;
  }
  function store() {
    var params=global.__host("KAG.items"),names=global.__host("KAG.items"),macros=global.__host("KAG.packet");
    (__dicAssign incontextof macros)(__kagMacros);
    for(var i=0;i<__kagParamDepth;i++){
      var values=global.__host("KAG.packet");(__dicAssign incontextof values)(__kagParams[i]);
      var order=global.__host("KAG.items");order.assign(__kagParamNames[i]);
      params.add(values);names.add(order);
    }
    var result=global.__host("KAG.store",__kagId);
    result.macros=macros;result.macroArgs=params;
    if(names.count)result.macroArgNames=names;
    return result;
  }
  function restore(parser,data) {
    // Native applies optional macros before inspecting macroArgs, including
    // when a later malformed-save error is raised. Omitted macros keep them.
    var macros=global.__host("KAG.readBookmarkField",data,"macros");
    if(macros!==void)(__dicAssign incontextof __kagMacros)(macros);
    run(parser,"restore",void,data);
  }
  function __kagReadRestoreParams(data,savedParams,savedNames) {
    __kagParamDepth=0;
    // Only the fields consumed by KAG cross the host boundary. Games can
    // keep live callbacks and other private data beside their parser state.
    var depth=0;
    var args=global.__host("KAG.readBookmarkField",data,"macroArgs");
    if(args===void){
      if(__kagParams.count)global.__host("KAG.malformedSave",__kagId);
    }else{
      var item=global.__host("KAG.readBookmarkCount",args),count=__kagRestoreCount(item);
      if(count>4096)throw new Exception("Malformed KAG macro depth");
      __kagClearParams();
      depth=global.__host("KAG.readBookmarkField",data,"macroArgStackDepth");
      var orders=count ? global.__host("KAG.argumentOrder",__kagId,data,count) : void;
      for(var i=0;i<count;i++){
        item=global.__host("KAG.readBookmarkItem",args,i,item);
        // Dictionary.assign also accepts legacy alternating key/value arrays.
        var values=global.__host("KAG.packet");(__dicAssign incontextof values)(item);
        var order=orders===void ? void : orders[i];
        savedParams.add(values);savedNames.add(order===void ? __kagFieldNames(values) : order);
      }
    }
    return global.__host("KAG.packet","count",savedParams.count,"macroArgStackDepth",depth);
  }
  function copySlots(parser) {
    (__dicAssign incontextof __kagMacros)(parser.__kagMacros);
    __kagClearParams();
    for(var i=0;i<parser.__kagParamDepth;i++) {
      var values=global.__host("KAG.packet"),names=global.__host("KAG.items");
      (__dicAssign incontextof values)(parser.__kagParams[i]);
      names.assign(parser.__kagParamNames[i]);
      __kagParams.add(values); __kagParamNames.add(names);
    }
    __kagParamDepth=parser.__kagParamDepth;
  }
  function currentParams() { return __kagParamDepth ? __kagParams[__kagParamDepth-1] : null; }
}

class KAGParser {
  // Older scripts inspect this number. Control flow never reads it back.
  var __kagId;
  function KAGParser() {
    var state=new global.__krkrKagState();
    state.__kagId=global.__host("KAG.create",this,state);
    __kagId=state.__kagId;
  }
  function finalize() {}
  ${['loadScenario', 'goToLabel', 'callLabel'].map(name => `function ${name}(args*) {
    var state=global.__host(args.count?"KAG.state":"KAG.missingArguments",this);
    state.run(this,"${name}",string(&args[0]));
  }`).join('\n')}
  function getNextTag() {
    return global.__host("KAG.state",this).run(this,"getNextTag");
  }
  ${['clear', 'clearCallStack', 'popMacroArgs'].map(name => `function ${name}() {
    global.__host("KAG.state",this).run(this,"${name}");
  }`).join('\n')}
  function store() {return global.__host("KAG.state",this).store();}
  function restore(args*) {
    var state=global.__host(args.count?"KAG.state":"KAG.missingArguments",this);
    state.restore(this,&args[0]);
  }
  function assign(args*) {
    var state=global.__host(args.count?"KAG.state":"KAG.missingArguments",this);
    // Convert the source only after checking the target. Ignore its ObjThis.
    var parser=(&args[0]) incontextof null;
    state.copySlots(global.__host("KAG.source",parser));
    // Releasing old macro values can reenter the game. Native assignment
    // reads the caller stack and position after copying those dictionaries.
    global.__host("KAG.assign",this,parser);
  }
  function interrupt() {global.__host("KAG.interrupt",global.__host("KAG.state",this).__kagId);}
  function resetInterrupt() {global.__host("KAG.resetInterrupt",global.__host("KAG.state",this).__kagId);}
  property macros {getter(){return global.__host("KAG.state",this).__kagMacros;}}
  property macroParams {getter(){return global.__host("KAG.state",this).currentParams();}}
  property mp {getter(){return global.__host("KAG.state",this).currentParams();}}
  property curStorage {
    getter(){return global.__host("KAG.get",global.__host("KAG.state",this).__kagId,"curStorage");}
    // Setting storage bypasses a game override of loadScenario.
    setter(value){
      var state=global.__host("KAG.state",this);
      state.run(this,"loadScenario",string(value));
    }
  }
  ${['curLine', 'curPos', 'curLineStr', 'curLabel', 'callStackDepth'].map(name => `property ${name} {
    getter(){return global.__host("KAG.get",global.__host("KAG.state",this).__kagId,"${name}");}
  }`).join('\n')}
  ${['ignoreCR', 'processSpecialTags', 'debugLevel'].map(name => `property ${name} {
    getter(){return global.__host("KAG.get",global.__host("KAG.state",this).__kagId,"${name}");}
    setter(value){
      var state=global.__host("KAG.state",this);
      global.__host("KAG.set",state.__kagId,"${name}",${name === 'debugLevel' ? 'int(value)' : '!!value'});
    }
  }`).join('\n')}
}
`
