// The engine owns parse positions and control flow. TJS owns live dictionaries
// and runs callbacks with the actual subclass instance as context. Native KAG
// expression entities, conditions and embeddings use the global TJS context.
export const kagClass = String.raw`
class KAGParser {
  var __kagId, __kagMacros, __kagParams, __kagParamNames, __kagParamDepth=0, __kagTag, __kagTagList;
  function KAGParser() {
    if(__kagId!==void)return;
    __kagId = __host("KAG.create",this);
    __kagMacros = %[]; __kagParams = []; __kagParamNames = []; __kagTag = %[]; __kagTagList = [];
  }
  function finalize() {}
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
    var fields=[],values=%[],bindings=[];fields.assign(dictionary);
    for(var i=0;i<fields.count;i+=2){
      if(tag && fields[i]=="taglist")continue;
      // Array.assign copies properties raw, but an ordinary array index
      // read would execute them. Keep the descriptor until actual PropGet.
      var value=&fields[i+1],kind=typeof value;
      // Keep native Real variants as well: the host's parser-state numbers
      // represent integers, which must not erase a real's type or signed zero.
      if(kind=="Object" || kind=="Octet" || kind=="Real"){
        if(references.count>=100000)throw new Exception("KAG parameter reference budget exceeded");
        values[fields[i]]=void;bindings.add([fields[i],references.count]);references.add(value);
      }else values[fields[i]]=value;
    }
    return %[values:values,names:names,references:bindings];
  }
  function __kagEncodeParams(references) {
    if(!__kagParamDepth)return null;
    return __kagEncodeFields(references,__kagParams[__kagParamDepth-1],__kagParamNames[__kagParamDepth-1]);
  }
  function __kagEncodeValue(references,value) {
    var kind=typeof value;
    if(kind=="Object" || kind=="Octet" || kind=="Real"){
      if(references.count>=100000)throw new Exception("KAG parameter reference budget exceeded");
      var index=references.count;references.add(value);return %[reference:index];
    }
    return %[value:value];
  }
  function __kagReadParam(references,name) {
    if(!__kagParamDepth)return null;
    return __kagEncodeValue(references,__kagParams[__kagParamDepth-1][name]);
  }
  function __kagShape(values) {
    var result=%[],fields=[];fields.assign(values);
    for(var i=0;i<fields.count;i+=2)result[fields[i]]=void;
    return result;
  }
  function __kagRestoreCount(value) {
    // Both native loops compare a signed tjs_int against zero. Keep the
    // original count variant as the input to the first indexed read.
    var n=int(value) & 0xffffffff;
    return n>0x7fffffff ? 0 : n;
  }
  function __kagRun(method, argument=void, restoring=void) {
    // These are ordinary VM-owned variants scoped to this invocation. Nested
    // parser calls have separate tables; no reference becomes a host handle.
    // The callback may invalidate its receiver before cancellation runs.
    var parserId=__kagId,references=void,savedParams=void,savedFrames=void,frameItem=void;
    var operation = method=="getNextTag" ? __host("KAG.step",parserId,0) :
      __host("KAG.begin", parserId, method, argument);
    if(typeof operation=="Integer") {
      // A literal is only a candidate until the preceding tag is released.
      // Destructors run here, on the original TJS stack. A changed cursor
      // can still return the full operation below, including an interrupt.
      var clearing = operation;
      try {
        (Dictionary.clear incontextof __kagTag)();__kagTagList.clear();
        operation = global.__host("KAG.step",parserId,clearing);
        if(typeof operation=="Integer")
          return %[tagname:"ch",text:$operation,taglist:["tagname","text"]];
      } catch(error) {
        global.__host("KAG.cancel",parserId,clearing);
        throw error;
      }
    }
    while(!operation.done) {
      var token = operation.token, a = operation.args, result = void;
      try {
        switch(operation.kind) {
          case "log": global.__host("Debug.message",a[0]);break;
          case "clearTag":
            // The preceding tag's temporary bridge copies are no longer
            // needed. Drop them before its real Dictionary releases fields.
            references=void;
            (Dictionary.clear incontextof __kagTag)();__kagTagList.clear();break;
          case "publishTag":
            __kagAcceptTag(__kagResolveTag(a[0].value,references,a[0].references));break;
          case "tag":
            var tagOperation=a[0],tagArgs=a[1],tagPacket=a[2];
            __kagAcceptTag(__kagResolveTag(tagPacket.value,references,tagPacket.references));
            if(references===void)references=[];
            if(tagOperation=="eval"){
              result=Scripts.eval(tagArgs[0],tagArgs[2],tagArgs[3],global);
              if(tagArgs[1])result=!!result;else if(result!==void)result=string(result);
            }else if(tagOperation=="log")global.__host("Debug.message",tagArgs[0]);
            else if(tagOperation=="params")result=__kagEncodeParams(references);
            else if(tagOperation=="param")result=__kagReadParam(references,tagArgs[0]);
            else if(tagOperation=="get")result=__kagEncodeValue(references,__kagTag[tagArgs[0]]);
            else if(tagOperation=="set"){
              var field=__kagResolveTag(tagArgs[1].value,references,tagArgs[1].references);
              if(!__host("KAG.writeTagProperty",__kagId,&__kagTag[tagArgs[0]],&field.value,__kagTag))
                __kagTag[tagArgs[0]]=&field.value;
            }
            else if(tagOperation=="setMacro"){
              if(!__host("KAG.writeTagProperty",__kagId,&__kagMacros[tagArgs[0]],tagArgs[1],__kagMacros))
                __kagMacros[tagArgs[0]]=tagArgs[1];
            }
            else if(tagOperation=="getMacro"){
              var body=&__kagMacros[tagArgs[0]];
              if(typeof body=="Object"){
                // The native property reader returns only a string or void.
                // Zero requests ordinary dispatch for other objects and old kernels.
                result=__host("KAG.readMacroProperty",__kagId,body,__kagMacros);
                if(result===0)result=__kagMacros[tagArgs[0]];
              }else result=body;
              body=void;
              if(result!==void)result=string(result);
            }else throw new Exception("Unknown KAG tag operation");
            result=%[value:result,tag:__kagEncodeFields(references,__kagTag,__kagTagList,true)];
            tagPacket=void;tagArgs=void;
            break;
          case "callback":
            if(a[0] == "onJump" || a[0] == "onCall" || a[0] == "onReturn") {
              var packet=a[1][0];a[1][0]=__kagAcceptTag(__kagResolveTag(packet.value,references,packet.references));
              packet=void;
            }
            else if(a[0] == "onLabel" || a[0] == "onScript") { (Dictionary.clear incontextof __kagTag)(); __kagTagList.clear(); }
            result = this[a[0]](a[1]*);
            if(a[0] == "onJump" || a[0] == "onCall" || a[0] == "onReturn") result = !!result;
            else if(a[0] != "onScenarioLoad" || typeof result != "String") result = void;
            break;
          case "eval":
            result = Scripts.eval(a[0], a[2], a[3], global);
            if(a[1]) result = !!result;
            else if(result !== void) result = string(result);
            break;
          case "string": result=string(&references[a[0]]);break;
          case "boolean": result = !!a[0]; break;
          case "eraseMacro":
            result = delete __kagMacros[a[0]]; break;
          case "pushParams": __kagPushParams(__kagResolveTag(a[0].value,references,a[0].references)); break;
          case "popParams":
            if(a[0]>__kagParams.count)throw new Exception("Missing KAG macro argument slot");
            __kagParamDepth = a[0]; break;
          case "clearParams": __kagClearParams(); break;
          case "readRestoreParams":
            savedParams=[];result=__kagReadRestoreParams(restoring,savedParams);break;
          case "restoreParams":
            for(var i=0;i<a[0].count;i++) {
              __kagParams.add(savedParams[i]); __kagParamNames.add(a[0][i].names);
            }
            __kagParamDepth=a[0].count;result=__kagParams.count;
            break;
          case "restoreCallCount":
            savedFrames=__host("KAG.readBookmarkField",restoring,"callStack");
            if(savedFrames!==void){
              frameItem=__host("KAG.readBookmarkCount",savedFrames);
              result=__kagRestoreCount(frameItem);
            }
            break;
          case "restoreCallFrame":
            frameItem=__host("KAG.readBookmarkItem",savedFrames,a[0],frameItem);
            result=__host("KAG.readCallFrame",frameItem);
            break;
          case "restoreField":
            frameItem=void;savedFrames=void;
            var field=a[0],value=__host("KAG.readBookmarkField",restoring,field);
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
      ? __kagResolveTag(operation.value,references,operation.references) : operation.value;
  }
  function loadScenario(args*) {
    if(!args.count)__host("KAG.missingArguments",__kagId);
    __kagRun("loadScenario",string(&args[0]));
  }
  function goToLabel(args*) {
    if(!args.count)__host("KAG.missingArguments",__kagId);
    __kagRun("goToLabel",string(&args[0]));
  }
  function callLabel(args*) {
    if(!args.count)__host("KAG.missingArguments",__kagId);
    __kagRun("callLabel",string(&args[0]));
  }
  function __kagClearParams() {
    __kagParams.clear(); __kagParamNames.clear(); __kagParamDepth=0;
  }
  function __kagPushParams(values) {
    var depth=__kagParamDepth++;
    __kagParamNames[depth]=values.taglist; delete values.taglist;
    if(depth==__kagParams.count) __kagParams.add(%[]);
    (Dictionary.assign incontextof __kagParams[depth])(values);
  }
  function __kagAcceptTag(next) {
    __kagTagList.assign(next.taglist);
    (Dictionary.assign incontextof __kagTag)(next);
    __kagTag.taglist = __kagTagList;
    return __kagTag;
  }
  function getNextTag() {
    var next = __kagRun("getNextTag");
    return next === void ? void : __kagAcceptTag(next);
  }
  function clear() { __kagRun("clear"); }
  function clearCallStack() { __kagRun("clearCallStack"); }
  function popMacroArgs() { __kagRun("popMacroArgs"); }
  function store() {
    var params=[],shapes=[],names=[],macros=%[];
    (Dictionary.assign incontextof macros)(__kagMacros);
    for(var i=0;i<__kagParamDepth;i++){
      var values=%[];(Dictionary.assign incontextof values)(__kagParams[i]);
      params.add(values);shapes.add(__kagShape(values));names.add(__kagParamNames[i]);
    }
    var result=__host("KAG.store",__kagId,%[],shapes,names);
    result.macros=macros;result.macroArgs=params;
    return result;
  }
  function restore(args*) {
    if(!args.count)__host("KAG.missingArguments",__kagId);
    var data=&args[0];
    // Native applies optional macros before inspecting macroArgs, including
    // when a later malformed-save error is raised. Omitted macros keep them.
    var macros=__host("KAG.readBookmarkField",data,"macros");
    if(macros!==void)(Dictionary.assign incontextof __kagMacros)(macros);
    __kagRun("restore",void,data);
  }
  function __kagReadRestoreParams(data,savedParams) {
    __kagParamDepth=0;
    // Only the fields consumed by KAG cross the host boundary. Games can
    // keep live callbacks and other private data beside their parser state.
    var shape=%[],params=[];
    var args=__host("KAG.readBookmarkField",data,"macroArgs");
    if(args===void){
      if(__kagParams.count)__host("KAG.malformedSave",__kagId);
      shape.macroArgStackDepth=0;
    }else{
      var item=__host("KAG.readBookmarkCount",args),count=__kagRestoreCount(item);
      if(count>4096)throw new Exception("Malformed KAG macro depth");
      __kagClearParams();
      shape.macroArgStackDepth=__host("KAG.readBookmarkField",data,"macroArgStackDepth");
      if(data instanceof "Dictionary")shape.macroArgNames=data.macroArgNames;
      for(var i=0;i<count;i++){
        item=__host("KAG.readBookmarkItem",args,i,item);
        var values=%[];(Dictionary.assign incontextof values)(item);
        savedParams.add(values);params.add(__kagShape(values));
      }
    }
    shape.macroArgs=params;
    return shape;
  }
  function assign(args*) {
    if(!args.count)__host("KAG.missingArguments",__kagId);
    // Stock takes the closure's object, ignoring the bound receiver. This
    // also performs TJS's own object conversion before the class check.
    var parser=(&args[0]) incontextof null;
    __host("KAG.assign", this, parser);
    (Dictionary.assign incontextof __kagMacros)(parser.__kagMacros);
    __kagClearParams();
    for(var i=0;i<parser.__kagParamDepth;i++) {
      var values=%[],names=[];
      (Dictionary.assign incontextof values)(parser.__kagParams[i]);
      names.assign(parser.__kagParamNames[i]);
      __kagParams.add(values); __kagParamNames.add(names);
    }
    __kagParamDepth=parser.__kagParamDepth;
  }
  function interrupt() { __host("KAG.interrupt", __kagId); }
  function resetInterrupt() { __host("KAG.resetInterrupt", __kagId); }
  function onScenarioLoad(storage) {}
  function onScenarioLoaded(storage) {}
  function onLabel(label, page) {}
  function onScript(script, storage, line) {}
  function onJump(tag) { return true; }
  function onCall(tag) { return true; }
  function onReturn(tag) { return true; }
  function onAfterReturn() {}
  property macros { getter() { return __kagMacros; } }
  property macroParams { getter() { return __kagParamDepth ? __kagParams[__kagParamDepth-1] : null; } }
  property mp { getter() { return macroParams; } }
  property curStorage {
    getter() { return __host("KAG.get", __kagId, "curStorage"); }
    // The native setter invokes the parser directly. BaseConductor overrides
    // the public method to discard queued tags only on explicit method calls.
    setter(value) { __kagRun("loadScenario", string(value)); }
  }
  ${['curLine', 'curPos', 'curLineStr', 'curLabel', 'callStackDepth']
    .map(
      (name) => `property ${name} {
    getter() { return __host("KAG.get", __kagId, "${name}"); }
  }`,
    )
    .join('\n')}
  ${['ignoreCR', 'processSpecialTags', 'debugLevel']
    .map(
      (name) => `property ${name} {
    getter() { return __host("KAG.get", __kagId, "${name}"); }
    setter(value) { __host("KAG.set", __kagId, "${name}", ${name === 'debugLevel' ? 'int(value)' : '!!value'}); }
  }`,
    )
    .join('\n')}
}
`
