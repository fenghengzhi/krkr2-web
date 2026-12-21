// WindowIntf takes variant bool for these properties. Other numeric setters,
// including focusable and fullScreen, convert through tjs_int.
const booleanWindowProperties = new Set(['visible', 'innerSunken', 'showScrollBars', 'stayOnTop', 'trapKey', 'useMouseKey'])

/** Optional native argument policy is fixed by the loaded kernel at bootstrap. */
export const windowClass = (nativeWindowInput = false): string => String.raw`
function __krkrWindowInvalidate(window,id) {
  try {
    window.__windowClosing=true;
    __host("Window.detachInput",id);
    var objects=window.__windowObjects;
    if(objects!==void) {
      for(var i=0;i<objects.count;i++) {
        try { invalidate objects[i]; } catch(error) { Debug.message(error.message); }
      }
      objects.clear();
    }
    if(window.__windowMenu!==null && window.__windowMenu!==void) invalidate window.__windowMenu;
    if(typeof window.__windowDrawDevice=="Object" && window.__windowDrawDevice!==null) invalidate window.__windowDrawDevice;
    window.__windowDrawDevice=void;
  } catch(error) {
    __host("Window.finish",id);
    throw error;
  }
  __host("Window.finish",id);
}
class Window {
  var __windowId, __windowMenu=null, __windowObjects, __windowKeys, __windowDrawDevice, __windowClosing=false, __windowCanClose=false, __windowUserClosing=false;
  function Window() {
    if(!__host("Input.windowConfigured")) {
      var padMode=__host("System.getArgument","-joypad"),
          padDelay=__host("System.getArgument","-paddelay"),
          padInterval=__host("System.getArgument","-padinterval");
      __host("Input.configureWindow",int(padMode===void || padMode==="dinput"),
        int(padDelay===void ? 500 : padDelay),int(padInterval===void ? 30 : padInterval));
    }
    __windowObjects=[];__windowKeys=[];
    __windowId=__host("Window.create",this,__krkrWindowInvalidate);
    drawDevice=new global.Window.PassThroughDrawDevice();
  }
  function finalize() {}
  function add(object) {
    if(__windowClosing)return;
    var key=__host("Window.identity",object);
    if(__windowKeys.find(key)<0){__windowKeys.add(key);__windowObjects.add(object);}
  }
  function remove(object) {
    if(__windowClosing)return;
    var index=__windowKeys.find(__host("Window.identity",object));
    if(index>=0){__windowKeys.erase(index);__windowObjects.erase(index);}
  }
  property menu { getter() {
    if(__windowMenu===null) {
      __windowMenu=new MenuItem(this,this);
    }
    return __windowMenu;
  } }
  property primaryLayer { getter() { return __host("Window.primary",__windowId); } }
  property drawDevice {
    getter(){return __windowDrawDevice;}
    setter(value){
      // Native invalidates the previous device before assigning/extracting
      // the replacement interface. A bad replacement does not revive it.
      if(typeof __windowDrawDevice=="Object" && __windowDrawDevice!==null)invalidate __windowDrawDevice;
      __windowDrawDevice=value;
      __host("Window.drawDeviceClear",__windowId);
      if(typeof value=="Object")__host("Window.drawDeviceSet",__windowId,value,int(value.interface));
      __host("Input.synchronize");
    }
  }
  function __windowDispatch(name,args) { return this[name](args*); }
  function showModal() {
    // Keep the attempt alive on the TJS stack. If native release fails before
    // the modal continuation starts, only this attempt may be rolled back.
    var request=[];
    try { return __host("Window.showModal",__windowId,request); }
    catch(error) {
      try { __host("Window.modalAbort",__windowId,request); } catch(cleanupError) {}
      throw error;
    }
  }
  function close() {
    if(__windowUserClosing)return;
    if(__host("Window.modalClose",__windowId))return;
    var window=this;
    __windowCanClose=true;
    onCloseQuery(true);
    if((isvalid window) && window.__windowCanClose) invalidate window;
  }
  function __windowUserClose() {
    if(__windowUserClosing)return;
    __windowUserClosing=true;
    onCloseQuery(true);
  }
  function bringToFront() { __host("Window.activate",__windowId); }
  function beginMove() {
    var request=[];
    try {
      var result=__host("Window.beginMove",__windowId,request);
      if(typeof result=="String")throw new Exception(result);
    } catch(error) {
      try { __host("Window.moveAbort",__windowId,request); } catch(cleanupError) {}
      throw error;
    }
  }
  function onCloseQuery(canClose) {
    if(__host("Window.modalRespond",__windowId,int(!!canClose))) {
      __windowUserClosing=false;
      if(canClose && __host("Window.isMain",__windowId)) invalidate this;
      return;
    }
    if(!__windowUserClosing){__windowCanClose=!!canClose;return;}
    __windowUserClosing=false;
    if(!canClose)return;
    var window=this;
    if(__host("Window.isMain",__windowId)) invalidate window;
    else __host("Window.userHide",__windowId);
  }
  function setInnerSize(args*) {
    if(args.count<2)throw new Exception("Window.setInnerSize requires width and height");
    __host("Window.innerResize",__windowId,int(args[0]),int(args[1]));
  }
  function setSize(args*) {
    if(args.count<2)throw new Exception("Window.setSize requires width and height");
    __host("Window.resize",__windowId,int(args[0]),int(args[1]));
  }
  function setPos(args*) {
    if(args.count<2)throw new Exception("Window.setPos requires left and top");
    __host("Window.position",__windowId,int(args[0]),int(args[1]));
  }
  function setLayerPos(args*) {
    if(args.count<2)throw new Exception("Window.setLayerPos requires left and top");
    __host("Window.layerPosition",__windowId,int(args[0]),int(args[1]));
  }
  function setZoom(args*) {
    if(args.count<2)throw new Exception("Window.setZoom requires numerator and denominator");
    __host("Window.zoom",__windowId,int(args[0]),int(args[1]));
  }
  function setMinSize(args*) {
    if(args.count<2)throw new Exception("Window.setMinSize requires width and height");
    __host("Window.constraints",__windowId,"min",int(args[0]),int(args[1]));
  }
  function setMaxSize(args*) {
    if(args.count<2)throw new Exception("Window.setMaxSize requires width and height");
    __host("Window.constraints",__windowId,"max",int(args[0]),int(args[1]));
  }
  function update(args*) {
    // Fixed 2.32 Intf tests the second argument's presence before converting
    // the first. Form.UpdateWindow itself ignores the resulting update type.
    if(args.count>=2 && args[1]!==void)int(args[0]);
    __host("Window.update",__windowId);
  }
  function hideMouseCursor() { mouseCursorState=mcsTempHidden; }
  function onFileDrop(args*) {
    if(args.count<1)throw new Exception("Window.onFileDrop requires files");
    if(typeof this.action!="undefined")this.action(%[type:"onFileDrop",target:this,files:args[0]]);
  }
  function setMaskRegion(threshold=void) { __host("Window.setMaskRegion",__windowId,threshold===void?1:int(threshold)); }
  function removeMaskRegion() { __host("Window.removeMaskRegion",__windowId); }
  function postInputEvent(args*) {
    ${nativeWindowInput ? '__host("Window.postInputNative",__windowId,args*);' : String.raw`
    // Explicit compatibility for an older kernel without the native argument
    // reader. Bootstrap selects this branch from the actual kernel capability.
    var name=args[0],params=args.count<2?null:args[1];
    if(name!="onKeyDown" && name!="onKeyUp" && name!="onKeyPress")throw new Exception("Unknown input event: "+name);
    if(params===null || params.key===void)throw new Exception("Input event requires key");
    __host("Window.postInput",__windowId,string(name),name=="onKeyPress"?string(params.key):int(params.key),int(params.shift));
    `}
  }
  ${[
    ['onResize', ''],
    ['onActivate', ''],
    ['onDeactivate', ''],
    ['onPopupHide', ''],
    ['onClick', 'x,y'],
    ['onDoubleClick', 'x,y'],
    ['onMouseDown', 'x,y,button,shift'],
    ['onMouseUp', 'x,y,button,shift'],
    ['onMouseMove', 'x,y,shift'],
    ['onMouseEnter', ''],
    ['onMouseLeave', ''],
    ['onMouseWheel', 'shift,delta,x,y'],
    ['onKeyDown', 'key,shift'],
    ['onKeyUp', 'key,shift'],
    ['onKeyPress', 'key'],
    ['onTouchDown', 'x,y,cx,cy,id'],
    ['onTouchMove', 'x,y,cx,cy,id'],
    ['onTouchUp', 'x,y,cx,cy,id'],
  ]
    .map(
      ([name, args]) =>
        `function ${name}(${args}){if(typeof this.action!="undefined")this.action(%[type:"${name}",target:this${
          args
            ? ',' +
              args
                .split(',')
                .map((arg) => arg + ':' + arg)
                .join(',')
            : ''
        }]);}`,
    )
    .join('\n')}
  property focusedLayer {
    getter(){return global.__host("Input.get",0,"focusedLayer",__windowId);}
    setter(layer){global.__host("Input.focus",layer===null || layer===void ? 0 : global.__host("Layer.source",layer),1,__windowId);}
  }
  property currentModalLayer {getter(){return __host("Input.get",0,"currentModalLayer",__windowId);}}
  // TJS class properties are callable on the class and inherited by instances.
  // This query deliberately does not depend on an instance or __windowId.
  property mainWindow { getter() { return __host("Window.main"); } }
  ${[
    'caption',
    'visible',
    'width',
    'height',
    'innerWidth',
    'innerHeight',
    'left',
    'top',
    'borderStyle',
    'innerSunken',
    'showScrollBars',
    'layerLeft',
    'layerTop',
    'zoomNumer',
    'zoomDenom',
    'minWidth',
    'minHeight',
    'maxWidth',
    'maxHeight',
    'focusable',
    'fullScreen',
    'mouseCursorState',
    'imeMode',
    'trapKey',
    'useMouseKey',
    'stayOnTop',
  ]
    .map((name) => {
      const argument = name === 'caption' ? 'string(value)' : booleanWindowProperties.has(name) ? 'int(!!value)' : 'int(value)'
      return `property ${name} {
    getter() { return __host("Window.get",__windowId,"${name}"); }
    setter(value) { __host("Window.set",__windowId,"${name}",${argument}); }
  }`
    })
    .join('\n')}
}
`
