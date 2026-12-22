import { actionMethod, pointerActions } from './action.ts'
import { layerLimit } from '../scene/layers.ts'
import { layerTransfers } from './layer-transfers.ts'
import { DEFAULT_LAYER_FONT_FACE, DEFAULT_LAYER_FONT_HEIGHT } from '../graphics/font.ts'
import { noColorKey } from '../graphics/loading.ts'
import type { ScriptRuntime } from '../script/runtime.ts'

// __id is compatibility data for scripts. Built-in operations always use
// the receiver's native slot, including when rebound with incontextof.
function layerSetter(name: string): string {
  // KAG sets lineLayer.visible after each character. SetVisible and SetEnabled
  // return before any manager work when the converted flag has not changed.
  if (name === 'visible' || name === 'enabled')
    return `var id=global.__host("Layer.identity",this),flag=int(!!value);
      if(global.__host("Layer.get",id,"${name}")!=flag)global.__host("Layer.set",id,"${name}",flag);`
  let converted = 'int(value)'
  if (name === 'cursor') converted = '(typeof value=="String"?value:int(value))'
  else if (name === 'name' || name === 'hint') converted = 'string(value)'
  else if (['useAttention', 'showParentHint', 'focusable', 'joinFocusChain', 'cached', 'callOnPaint',
    'hasImage', 'imageModified', 'absoluteOrderMode'].includes(name)) converted = 'int(!!value)'
  return `global.__host("Layer.set",global.__host("Layer.identity",this),"${name}",${converted});`
}

function focusChoice(name: string) {
  const fields = name === 'onBeforeFocus' ? 'layer,blurred,direction' : 'layer'
  return actionMethod('Layer', name, fields,
    'global.__host("Input.choice",id,layer===null || layer===void ? null : global.__host("Layer.source",layer));')
}

function keyHandler(name: string) {
  const fields = name === 'onKeyPress' ? 'key,process' : 'key,shift,process'
  const args = name === 'onKeyPress' ? '"text",string(key)'
    : `"${name === 'onKeyDown' ? 'down' : 'up'}",int(key),int(shift)`
  return actionMethod('Layer', name, fields, `if(process)global.__host("Input.defaultKey",id,${args});`)
}

const layerEvents = [
  ...pointerActions,
  ['onFocus', 'blurred,direction'],
  ['onBlur', 'focused'],
  ['onNodeEnabled', ''],
  ['onNodeDisabled', ''],
  ['onPaint', ''],
  ['onTransitionCompleted', 'dest,src'],
] as const
const focusEvents = ['onBeforeFocus', 'onSearchNextFocusable', 'onSearchPrevFocusable']
const keyEvents = ['onKeyDown', 'onKeyUp', 'onKeyPress']
const inputMethods = [
  'getLayerAt', 'onHitTest', 'focus', 'focusNext', 'focusPrev', 'setCursorPos', 'setAttentionPos',
  'setMode', 'removeMode', 'releaseCapture', 'releaseTouchCapture',
  ...layerEvents.map(([name]) => name), ...focusEvents, ...keyEvents,
]

const drawingMethods = [
  'setSize', 'setImageSize', 'setSizeToImageSize', 'setPos', 'setImagePos', 'setClip',
  'fillRect', 'colorRect', 'drawText', 'saveLayerImage', 'loadImages', 'loadProvinceImage',
  'independMainImage', 'independProvinceImage', 'adjustGamma', 'bringToFront', 'bringToBack',
  'flipLR', 'flipUD', 'convertType', 'doGrayScale', 'doBoxBlur', 'update',
] as const

const transferMethods = [
  'assignImages', 'moveBefore', 'moveBehind', 'copyRect', 'piledCopy', 'operateRect', 'pileRect', 'blendRect',
  'stretchCopy', 'operateStretch', 'stretchPile', 'stretchBlend',
  'affineCopy', 'operateAffine', 'affinePile', 'affineBlend',
] as const

export const layerClass = ({
  nativeLayerPixels, nativeLayerDrawing, nativeLayerTransfers, nativeLayerInput, nativeLayerTransitions,
}: Pick<ScriptRuntime, 'nativeLayerPixels' | 'nativeLayerDrawing' | 'nativeLayerTransfers' |
  'nativeLayerInput' | 'nativeLayerTransitions'> = {}): string => String.raw`
function __krkrLayerInvalidate(owner,id,state) {
  try {
    __host("Layer.stopTransitions",id);
    __host("Layer.detach",id);
    if(state.font!==null)invalidate state.font;
    state.font=null;
    __host("Layer.releaseImage",id);
    state.actionOwner=null;
    state.cache=null;
    state.clear=null;
  } catch(error) {
    __host("Layer.abort",id);
    throw error;
  }
  __host("Layer.finish",id);
}
__host("Layer.bindLifetime",__krkrLayerInvalidate,Font incontextof null);
class Layer {
  var __id;
  function Layer(args*) {
    if(args.count<2)global.__host("Layer.missingConstructorArguments");
    var state=global.__host("TVP.record","actionOwner",args[0],"font",null,"cache",null,"clear",null,"cacheRevision",-1,
      "fontData",global.__host("TVP.record","height",${DEFAULT_LAYER_FONT_HEIGHT},"face",${JSON.stringify(DEFAULT_LAYER_FONT_FACE)},
        "bold",false,"italic",false,"underline",false,"strikeout",false,"angle",0,"faceIsFileName",false));
    __id=global.__host("Layer.create",this,args[0],args[1],state);
  }
  function finalize() {}
  function __syncTree() {}
  property __fontData {getter(){return global.__host("Layer.state",this).fontData;}}
  function __transitionTick(token){
    var clock=global.__host("Transition.callback",token);
    if(clock!==void)global.__host("Transition.tick",token,global.__host("Transition.clockValue",clock));
  }
  ${nativeLayerTransitions ? '' : String.raw`
  function beginTransition(args*){
    var destination=global.__host("Layer.identity",this);
    if(args.count<1)global.__host("Transition.missingArguments");
    // Read the array slots without invoking a supplied property object.
    var name=string(&args[0]), children=args.count<2 || (&args[1])===void ? true : !!(&args[1]);
    var source=args.count<3 || (&args[2])===void ? null : global.__host("Transition.closure",&args[2]);
    var id=global.__host("Layer.transitionSource",source);
    var options=args.count<4 || (&args[3])===void ? null : global.__host("Transition.closure",&args[3]);
    global.__host("Transition.check",destination,name,children,id);
    var selfupdate=global.__host("Transition.option",options,"selfupdate"), clock=global.__host("Transition.option",options,"callback");
    var geometry=global.__host("Transition.geometry",destination,name,children,id);
    var time=global.__host("Transition.option",options,"time"),vague,rule,from,stay;
    if(name=="universal"){
      vague=global.__host("Transition.option",options,"vague");
      rule=global.__host("Transition.option",options,"rule");
    }else if(name=="scroll"){
      from=global.__host("Transition.option",options,"from");
      stay=global.__host("Transition.option",options,"stay");
    }
    global.__host("Transition.begin",destination,name,children,id,time,vague,rule,from,stay,selfupdate,clock,
      global.__host("TVP.record","destination",this,"source",source,"callback",clock),geometry[0],geometry[1],geometry[2]);
  }
  function stopTransition(){global.__host("Transition.stop",global.__host("Layer.identity",this));}
  `}
  ${nativeLayerInput ? '' : String.raw`
  function getLayerAt(args*) {
    var id=global.__host("Layer.identity",this);
    if(args.count<2)return global.__host("Input.hit",id);
    var excludeSelf=!!args[2],getDisabled=!!args[3];
    return global.__host("Input.hit",id,int(args[0]),int(args[1]),excludeSelf,getDisabled);
  }
  // Native onHitTest intentionally does not notify the action owner. An
  // override can still call this base method to accept/reject the hit.
  function onHitTest(args*){
    var id=global.__host("Layer.identity",this);
    if(args.count<3)return global.__host("Input.hitChoice",id);
    global.__host("Input.hitChoice",id,int(!!args[2]));
  }
  function focus(args*){return global.__host("Input.focus",global.__host("Layer.identity",this),args.count?int(!!args[0]):1);}
  function focusNext(){return global.__host("Input.moveFocus",1,global.__host("Layer.identity",this));}
  function focusPrev(){return global.__host("Input.moveFocus",0,global.__host("Layer.identity",this));}
  function setAttentionPos(args*) {
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    var left=int(args[0]),top=int(args[1]);
    global.__host("Layer.setAttentionPos",id,left,top);
  }
  function setCursorPos(args*) {
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    var x=int(args[0]),y=int(args[1]);
    global.__host("Layer.setCursorPos",id,x,y);
  }
  function setMode(){global.__host("Input.mode",global.__host("Layer.identity",this),1);}
  function removeMode(){global.__host("Input.mode",global.__host("Layer.identity",this),0);}
  function releaseCapture(){global.__host("Input.release",global.__host("Layer.identity",this));}
  function releaseTouchCapture(id){global.__host("Input.release",global.__host("Layer.identity",this),int(id));}
  ${layerEvents.map(([name, fields]) => actionMethod('Layer', name, fields)).join('\n')}
  ${focusEvents.map(focusChoice).join('\n')}
  ${keyEvents.map(keyHandler).join('\n')}
  `}
  property nextFocusable {getter(){return global.__host("Input.search",global.__host("Layer.identity",this),1);}}
  property prevFocusable {getter(){return global.__host("Input.search",global.__host("Layer.identity",this),0);}}
  ${['focused', 'nodeFocusable', 'nodeEnabled'].map((name) => `property ${name}{getter(){return global.__host("Input.get",global.__host("Layer.identity",this),"${name}");}}`).join('\n')}
  ${nativeLayerDrawing ? '' : String.raw`
  function setSize(args*) {
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.resize",id,int(args[0]),int(args[1]));
  }
  function setImageSize(args*) {
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.resizeImage",id,int(args[0]),int(args[1]));
  }
  function setSizeToImageSize() { global.__host("Layer.resizeToImage",global.__host("Layer.identity",this)); }
  function setPos(args*) {
    var id=global.__host("Layer.identity",this);
    if(args.count<2)global.__host("Layer.missingArguments",this);
    var left=int(args[0]),top=int(args[1]);
    // The fixed native overload requires exactly four arguments. Additional
    // arguments are evaluated by TJS but their sizes are not converted.
    if(args.count==4 && args[2]!==void && args[3]!==void) {
      var width=int(args[2]),height=int(args[3]);
      global.__host("Layer.bounds",id,left,top,width,height);
    } else global.__host("Layer.position",id,left,top);
  }
  function setImagePos(args*) {
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.imagePos",id,int(args[0]),int(args[1]));
  }
  function setClip(args*) {
    var id=global.__host(args.count && args.count<4?"Layer.missingArguments":"Layer.identity",this);
    if(args.count==0)global.__host("Layer.clip",id);
    else global.__host("Layer.clip",id,int(args[0]),int(args[1]),int(args[2]),int(args[3]));
  }
  function fillRect(args*) {
    var id=global.__host(args.count<5?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.fill",id,int(args[0]),int(args[1]),int(args[2]),int(args[3]),int(args[4]));
  }
  function colorRect(args*) {
    var id=global.__host(args.count<5?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.color",id,int(args[0]),int(args[1]),int(args[2]),int(args[3]),int(args[4]),int(args[5]===void?255:args[5]));
  }
  function saveLayerImage(args*){
    var id=global.__host(args.count<1?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.saveImage",id,string(args[0]),args[1]===void?"bmp":string(args[1]));
  }
  function independMainImage(copy=void) { global.__host("Layer.independImage",global.__host("Layer.identity",this),"main",int(copy===void?true:!!copy)); }
  function independProvinceImage(copy=void) { global.__host("Layer.independImage",global.__host("Layer.identity",this),"province",int(copy===void?true:!!copy)); }
  function loadImages(args*) {
    var id=global.__host(args.count<1?"Layer.missingArguments":"Layer.identity",this);
    // The native default is fixed even when the game defines this.clNone.
    var meta=global.__host("Layer.image",id,string(args[0]),int(args[1]===void?${noColorKey}:args[1]));
    return meta===null?null:(meta incontextof null);
  }
  function loadProvinceImage(args*) {
    var id=global.__host(args.count<1?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.provinceImage",id,string(args[0]));
  }
  function drawText(args*) {
    var id=global.__host(args.count<4?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.text",id,int(args[0]),int(args[1]),string(args[2]),int(args[3]),global.__host("Layer.state",id).fontData,
      int(args[4]===void?255:args[4]),int(!!(args[5]===void?true:args[5])),
      ${[6, 7, 8, 9, 10].map((index) => `int(args[${index}]===void?0:args[${index}])`).join(',')});
  }
  function adjustGamma(args*) {
    var id=global.__host("Layer.identity",this);
    if(args.count==0)return;
    global.__host("Layer.gamma",id,${[1, 0, 255, 1, 0, 255, 1, 0, 255].map((fallback, index) => `${index % 3 === 0 ? 'real' : 'int'}(args[${index}]===void?${fallback}:args[${index}])`).join(',')});
  }
  function bringToFront(){global.__host("Layer.set",global.__host("Layer.identity",this),"order",2147483647);}
  function bringToBack(){global.__host("Layer.set",global.__host("Layer.identity",this),"order",0);}
  function flipLR(){global.__host("Layer.flip",global.__host("Layer.identity",this),1);}
  function flipUD(){global.__host("Layer.flip",global.__host("Layer.identity",this),0);}
  function convertType(args*){
    var id=global.__host(args.count<1?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.convertType",id,int(args[0]));
  }
  function doGrayScale(){global.__host("Layer.grayscale",global.__host("Layer.identity",this));}
  function doBoxBlur(xblur=1,yblur=1){global.__host("Layer.boxBlur",global.__host("Layer.identity",this),int(xblur),int(yblur));}
  function update(args*){
    var id=global.__host(args.count && args.count<4?"Layer.missingArguments":"Layer.identity",this);
    if(args.count==0)global.__host("Layer.update",id);
    else global.__host("Layer.update",id,int(args[0]),int(args[1]),int(args[2]),int(args[3]));
  }
  `}
  ${nativeLayerTransfers ? '' : layerTransfers}
  function dump() {
    // Logging handlers are synchronous. Read each child only after the
    // preceding handler returns. Keep numbers on the stack, not owners.
    var host=global.__host incontextof global, current=host("Layer.identity",this);
    var parents=host("TVP.array"),counts=host("TVP.array"),positions=host("TVP.array"),depth=0,visited=0;
    while(true){
      if(++visited>${layerLimit})throw new global.Exception("Layer dump traversal exceeds the layer limit");
      host("Layer.dumpLine",current,depth);
      var count=host("Layer.dumpChildren",current);
      if(count){
        parents[depth]=current;counts[depth]=count;positions[depth]=0;depth++;
      }
      while(true){
        if(!depth)return;
        var i=depth-1;
        if(positions[i]>=counts[i]){depth--;continue;}
        current=host("Layer.dumpChildren",parents[i],positions[i]++);
        if(current)break;
      }
    }
  }
  ${nativeLayerPixels ? '' : ['Main', 'Mask', 'Province']
    .map(
      (plane) => `function get${plane}Pixel(args*){
    var id=global.__host(args.count<2?"Layer.missingArguments":"Layer.identity",this);
    return global.__host("Layer.pixelGet",id,int(args[0]),int(args[1]),"${plane.toLowerCase()}");
  }
  function set${plane}Pixel(args*){
    var id=global.__host(args.count<3?"Layer.missingArguments":"Layer.identity",this);
    global.__host("Layer.pixelSet",id,int(args[0]),int(args[1]),"${plane.toLowerCase()}",int(args[2]));
  }`,
    )
    .join('\n')}
  property window { getter(){return global.__host("Layer.relation",global.__host("Layer.identity",this),"window");} }
  property font { getter(){
    var state=global.__host("Layer.state",this);
    if(state.font===null){
      var builtin=global.__host("Layer.fontClass");
      state.font=new builtin(this);
    }
    return state.font;
  } }
  property parent {
    getter(){return global.__host("Layer.relation",global.__host("Layer.identity",this),"parent");}
    setter(value){global.__host("Layer.parent",global.__host("Layer.identity",this),value);}
  }
  property children { getter(){
    var id=global.__host("Layer.identity",this),state=global.__host("Layer.state",id);
    if(state.cache===null){
      state.cache=global.__host("TVP.array");
      // Capture the builtin method before the game can edit the returned list.
      state.clear=state.cache.clear incontextof null;
    }
    var revision=global.__host("Layer.childrenRevision",id);
    if(state.cacheRevision!==revision){
      (state.clear incontextof state.cache)();
      if(isvalid state.cache){
        var items=global.__host("Layer.children",id);
        for(var i=0;i<items.count;i++)state.cache[i]=items[i];
      }
      state.cacheRevision=global.__host("Layer.childrenRevision",id);
    }
    return state.cache;
  } }
  ${[
    'left',
    'top',
    'width',
    'height',
    'imageWidth',
    'imageHeight',
    'imageLeft',
    'imageTop',
    'visible',
    'opacity',
    'type',
    'face',
    'holdAlpha',
    'hasImage',
    'imageModified',
    'neutralColor',
    'enabled',
    'focusable',
    'joinFocusChain',
    'hitType',
    'hitThreshold',
    'cursor',
    'name',
    'hint',
    'showParentHint',
    'cached',
    'callOnPaint',
    'absoluteOrderMode',
    'absolute',
    'order',
    'clipLeft',
    'clipTop',
    'clipWidth',
    'clipHeight',
    'attentionLeft',
    'attentionTop',
    'useAttention',
    'imeMode',
  ]
    .map((name) => `property ${name} {
    getter(){return global.__host("Layer.get",global.__host("Layer.identity",this),"${name}");}
    setter(value){${layerSetter(name)}}
  }`)
    .join('\n')}
  ${['cursorX', 'cursorY'].map((name) => `property ${name} {
    getter(){return global.__host("Layer.get",global.__host("Layer.identity",this),"${name}");}
    setter(value){global.__host("Layer.set",global.__host("Layer.identity",this),"${name}",int(value));}
  }`).join('\n')}
  ${['isPrimary', 'nodeVisible', 'mainImageBufferPitch', 'provinceImageBufferPitch']
    .map((name) => `property ${name} {getter(){return global.__host("Layer.get",global.__host("Layer.identity",this),"${name}");}}`)
    .join('\n')}
}
${nativeLayerTransitions ? ['beginTransition', 'stopTransition'].map(name =>
  `Layer.${name}=global.__host("Layer.transitionMethod","${name}");`).join('\n') : ''}
${nativeLayerInput ? inputMethods.map(name =>
  `Layer.${name}=global.__host("Layer.inputMethod","${name}");`).join('\n') : ''}
${nativeLayerDrawing ? drawingMethods.map(name =>
  `Layer.${name}=global.__host("Layer.drawingMethod","${name}");`).join('\n') : ''}
${nativeLayerTransfers ? transferMethods.map(name =>
  `Layer.${name}=global.__host("Layer.transferMethod","${name}");`).join('\n') : ''}
${nativeLayerPixels ? ['Main', 'Mask', 'Province'].flatMap(plane =>
  ['get', 'set'].map(action => {
    const name = action + plane + 'Pixel'
    return `Layer.${name}=global.__host("Layer.pixelMethod","${name}");`
  })).join('\n') : ''}
`
