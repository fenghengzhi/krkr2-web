import { layerLimit, localLayerSettings } from '../scene/layers.ts'
import { layerTransfers } from './layer-transfers.ts'
import { DEFAULT_LAYER_FONT_FACE, DEFAULT_LAYER_FONT_HEIGHT } from '../graphics/font.ts'

// A script can shadow order or change its own __id. Hit testing and stacking
// must refer to the same bound Layer as getLayerAt and the pixel methods.
function layerReceiver(name: string): string {
  return localLayerSettings.has(name) || ['order', 'absolute', 'absoluteOrderMode', 'name'].includes(name)
    ? 'global.__host("Layer.identity",this)' : '__id'
}

function layerSetter(name: string): string {
  // KAG sets lineLayer.visible after each character. SetVisible and SetEnabled
  // return before any manager work when the converted flag has not changed.
  if (name === 'visible' || name === 'enabled')
    return `var id=__id,flag=int(!!value);
      if(__host("Layer.get",id,"${name}")!=flag)__host("Layer.set",id,"${name}",flag);`
  let converted = 'int(value)'
  if (name === 'cursor') converted = '(typeof value=="String"?value:int(value))'
  else if (name === 'name' || name === 'hint') converted = 'string(value)'
  else if (['useAttention', 'showParentHint', 'focusable', 'joinFocusChain', 'cached', 'callOnPaint',
    'hasImage', 'imageModified', 'absoluteOrderMode'].includes(name)) converted = 'int(!!value)'
  return `global.__host("Layer.set",${layerReceiver(name)},"${name}",${converted});`
}

export const layerClass = (nativeLayerPixels = false): string => String.raw`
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
  function Layer(window,parent) {
    var state=%[actionOwner:window,font:null,cache:null,clear:null,cacheRevision:-1,
      fontData:%[height:${DEFAULT_LAYER_FONT_HEIGHT},face:${JSON.stringify(DEFAULT_LAYER_FONT_FACE)},bold:false,italic:false,underline:false,strikeout:false,angle:0,faceIsFileName:false]];
    __id=__host("Layer.create",this,window,parent,state);
  }
  function finalize() {}
  function __syncTree() {}
  property __fontData {getter(){return global.__host("Layer.state",this).fontData;}}
  function __transitionTick(token){
    var clock=__host("Transition.callback",token);
    if(clock!==void)__host("Transition.tick",token,__host("Transition.clockValue",clock));
  }
  function beginTransition(args*){
    var destination=__host("Layer.identity",this);
    if(args.count<1)__host("Transition.missingArguments");
    var name=string(args[0]), children=args.count<2 || args[1]===void ? true : !!args[1];
    var source=args.count<3 || args[2]===void ? null : __host("Transition.closure",args[2]);
    var id=__host("Layer.transitionSource",source);
    var options=args.count<4 || args[3]===void ? null : __host("Transition.closure",args[3]);
    __host("Transition.check",destination,name,children,id);
    var selfupdate=__host("Transition.option",options,"selfupdate"), clock=__host("Transition.option",options,"callback");
    var geometry=__host("Transition.geometry",destination,name,children,id);
    var time=__host("Transition.option",options,"time"),vague,rule,from,stay;
    if(name=="universal"){
      vague=__host("Transition.option",options,"vague");
      rule=__host("Transition.option",options,"rule");
    }else if(name=="scroll"){
      from=__host("Transition.option",options,"from");
      stay=__host("Transition.option",options,"stay");
    }
    __host("Transition.begin",destination,name,children,id,time,vague,rule,from,stay,selfupdate,clock,
      %[destination:this,source:source,callback:clock],geometry[0],geometry[1],geometry[2]);
  }
  function stopTransition(){__host("Transition.stop",__id);}
  function onClick(x,y) {
    return __inputAction("onClick",%[x:x,y:y]);
  }
  function onPaint() { __inputAction("onPaint",%[]); }
  // Native onHitTest intentionally does not notify the action owner. An
  // override can still call this base method to accept/reject the hit.
  function onHitTest(args*){
    var id=global.__host("Layer.identity",this);
    if(args.count<3)return global.__host("Input.hitChoice",id);
    global.__host("Input.hitChoice",id,int(!!args[2]));
  }
  function focus(args*){return __host("Input.focus",__id,args.count?int(!!args[0]):1);}
  function focusNext(){return __host("Input.moveFocus",1,__id);}
  function focusPrev(){return __host("Input.moveFocus",0,__id);}
  function setAttentionPos(args*) {
    var id=__host("Layer.identity",this);
    if(args.count<2)throw new global.Exception("Missing attention position arguments");
    var left=int(args[0]),top=int(args[1]);
    __host("Layer.setAttentionPos",id,left,top);
  }
  function setCursorPos(args*) {
    var id=__host("Layer.identity",this);
    if(args.count<2)throw new global.Exception("Layer.setCursorPos requires at least two arguments");
    var x=int(args[0]),y=int(args[1]);
    __host("Layer.setCursorPos",id,x,y);
  }
  function setMode(){__host("Input.mode",__id,1);}
  function removeMode(){__host("Input.mode",__id,0);}
  function releaseCapture(){__host("Input.release",__id);}
  function releaseTouchCapture(id){__host("Input.release",__id,int(id));}
  function __inputAction(type,event){event.type=type;event.target=this;return __host("Layer.action",__host("Layer.state",__id).actionOwner,event);}
  ${[
    ['onMouseDown', 'x,y,button,shift'],
    ['onMouseUp', 'x,y,button,shift'],
    ['onMouseMove', 'x,y,shift'],
    ['onMouseEnter', ''],
    ['onMouseLeave', ''],
    ['onDoubleClick', 'x,y'],
    ['onMouseWheel', 'shift,delta,x,y'],
    ['onFocus', 'blurred,direction'],
    ['onBlur', 'focused'],
    ['onNodeEnabled', ''],
    ['onNodeDisabled', ''],
    ['onTouchDown', 'x,y,cx,cy,id'],
    ['onTouchMove', 'x,y,cx,cy,id'],
    ['onTouchUp', 'x,y,cx,cy,id'],
  ]
    .map(
      ([name, args]) =>
        `function ${name}(${args}){__inputAction("${name}",%[${
          args
            ? args
                .split(',')
                .map((arg) => arg + ':' + arg)
                .join(',')
            : ''
        }]);}`,
    )
    .join('\n')}
  function onBeforeFocus(layer,blurred,direction){__inputAction("onBeforeFocus",%[layer:layer,blurred:blurred,direction:direction]);__host("Input.choice",__id,layer===null?null:layer.__id);}
  function onSearchNextFocusable(layer){__inputAction("onSearchNextFocusable",%[layer:layer]);__host("Input.choice",__id,layer===null?null:layer.__id);}
  function onSearchPrevFocusable(layer){__inputAction("onSearchPrevFocusable",%[layer:layer]);__host("Input.choice",__id,layer===null?null:layer.__id);}
  function onKeyDown(key,shift,process=true){__inputAction("onKeyDown",%[key:key,shift:shift,process:process]);if(process)__host("Input.defaultKey",__id,"down",int(key),int(shift));}
  function onKeyUp(key,shift,process=true){__inputAction("onKeyUp",%[key:key,shift:shift,process:process]);if(process)__host("Input.defaultKey",__id,"up",int(key),int(shift));}
  function onKeyPress(key,process=true){__inputAction("onKeyPress",%[key:key,process:process]);if(process)__host("Input.defaultKey",__id,"text",string(key));}
  property nextFocusable {getter(){return __host("Input.search",__id,1);}}
  property prevFocusable {getter(){return __host("Input.search",__id,0);}}
  ${['focused', 'nodeFocusable', 'nodeEnabled'].map((name) => `property ${name}{getter(){return __host("Input.get",__id,"${name}");}}`).join('\n')}
  function onTransitionCompleted(dest,src) {__inputAction("onTransitionCompleted",%[dest:dest,src:src]);}
  function setSize(args*) {
    if(args.count<2)global.__host("Layer.missingArguments",this);
    global.__host("Layer.resize",__id,int(args[0]),int(args[1]));
  }
  function setImageSize(args*) {
    if(args.count<2)global.__host("Layer.missingArguments",this);
    global.__host("Layer.resizeImage",__id,int(args[0]),int(args[1]));
  }
  function setSizeToImageSize() { global.__host("Layer.resizeToImage",this); }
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
    if(args.count<2)global.__host("Layer.missingArguments",this);
    global.__host("Layer.imagePos",__id,int(args[0]),int(args[1]));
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
  ${layerTransfers}
  function saveLayerImage(name,type="bmp"){__host("Layer.saveImage",__id,string(name),string(type));}
  function independMainImage(copy=void) { __host("Layer.independImage",__id,"main",int(copy===void?true:!!copy)); }
  function independProvinceImage(copy=void) { __host("Layer.independImage",__id,"province",int(copy===void?true:!!copy)); }
  function loadImages(args*) {
    var id=global.__host(args.count<1?"Layer.missingArguments":"Layer.identity",this);
    return global.__host("Layer.image",id,string(args[0]),int(args[1]===void?clNone:args[1]));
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
    if(args.count==0)return;
    __host("Layer.gamma",__id,${[1, 0, 255, 1, 0, 255, 1, 0, 255].map((fallback, index) => `${index % 3 === 0 ? 'real' : 'int'}(args[${index}]===void?${fallback}:args[${index}])`).join(',')});
  }
  function bringToFront(){global.__host("Layer.set",global.__host("Layer.identity",this),"order",2147483647);}
  function bringToBack(){global.__host("Layer.set",global.__host("Layer.identity",this),"order",0);}
  function flipLR(){__host("Layer.flip",__id,1);}
  function flipUD(){__host("Layer.flip",__id,0);}
  function convertType(from){__host("Layer.convertType",__id,int(from));}
  function doGrayScale(){__host("Layer.grayscale",__id);}
  function doBoxBlur(xblur=1,yblur=1){__host("Layer.boxBlur",__id,int(xblur),int(yblur));}
  function update(args*){
    if(args.count==0)__host("Layer.update",__id);
    else{
      if(args.count<4)throw new global.Exception("Layer.update requires zero or at least four arguments");
      __host("Layer.update",__id,int(args[0]),int(args[1]),int(args[2]),int(args[3]));
    }
  }
  function dump() {
    // Logging handlers are synchronous. Read each child only after the
    // preceding handler returns. Keep numbers on the stack, not owners.
    var host=global.__host incontextof global, current=host("Layer.identity",this);
    var parents=[],counts=[],positions=[],depth=0,visited=0;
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
  function getLayerAt(args*) {
    var id=global.__host("Layer.identity",this);
    if(args.count<2)return global.__host("Input.hit",id);
    var excludeSelf=!!args[2],getDisabled=!!args[3];
    return global.__host("Input.hit",id,int(args[0]),int(args[1]),excludeSelf,getDisabled);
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
  property window { getter(){return __host("Layer.relation",__id,"window");} }
  property font { getter(){
    var state=global.__host("Layer.state",this);
    if(state.font===null){
      var builtin=global.__host("Layer.fontClass");
      state.font=new builtin(this);
    }
    return state.font;
  } }
  property parent {
    getter(){return __host("Layer.relation",__id,"parent");}
    setter(value){__host("Layer.parent",__id,value);}
  }
  property children { getter(){
    var state=__host("Layer.state",__id);
    if(state.cache===null){state.cache=[];state.clear=Array.clear incontextof null;}
    var revision=__host("Layer.childrenRevision",__id);
    if(state.cacheRevision!==revision){
      (state.clear incontextof state.cache)();
      if(isvalid state.cache){
        var items=__host("Layer.children",__id);
        for(var i=0;i<items.count;i++)state.cache[i]=items[i];
      }
      state.cacheRevision=__host("Layer.childrenRevision",__id);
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
    getter(){return global.__host("Layer.get",${layerReceiver(name)},"${name}");}
    setter(value){${layerSetter(name)}}
  }`)
    .join('\n')}
  ${['cursorX', 'cursorY'].map((name) => `property ${name} {
    getter(){return __host("Layer.get",__id,"${name}");}
    setter(value){__host("Layer.set",__id,"${name}",int(value));}
  }`).join('\n')}
  ${['isPrimary', 'nodeVisible'].map((name) => `property ${name} {getter(){return __host("Layer.get",__id,"${name}");}}`).join('\n')}
}
${nativeLayerPixels ? ['Main', 'Mask', 'Province'].flatMap(plane =>
  ['get', 'set'].map(action => {
    const name = action + plane + 'Pixel'
    return `Layer.${name}=__host("Layer.pixelMethod","${name}");`
  })).join('\n') : ''}
`
