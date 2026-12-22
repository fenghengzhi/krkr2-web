import { actionMethod, pointerActions } from './action.ts'
import type { ScriptRuntime } from '../script/runtime.ts'

// WindowIntf takes variant bool for these properties. Other numeric setters,
// including focusable and fullScreen, convert through tjs_int.
const booleanWindowProperties = new Set(['visible', 'innerSunken', 'showScrollBars', 'stayOnTop', 'trapKey', 'useMouseKey'])

const windowPairs: readonly (readonly [name: string, operation: string, constraint?: 'min' | 'max'])[] = [
  ['setInnerSize', 'innerResize'], ['setSize', 'resize'], ['setPos', 'position'],
  ['setLayerPos', 'layerPosition'], ['setZoom', 'zoom'],
  ['setMinSize', 'constraints', 'min'], ['setMaxSize', 'constraints', 'max'],
]

const windowActions = [
  ...pointerActions,
  ['onResize', ''],
  ['onActivate', ''],
  ['onDeactivate', ''],
  ['onPopupHide', ''],
  ['onKeyDown', 'key,shift'],
  ['onKeyUp', 'key,shift'],
  ['onKeyPress', 'key'],
  ['onFileDrop', 'files'],
] as const

/** Optional native argument policy is fixed by the loaded kernel at bootstrap. */
export const windowClass = ({
  nativeWindowInput, nativeWindowRegistration: nativeRegistration, nativeWindowMethods, nativeWindowCandidates,
}: Pick<ScriptRuntime, 'nativeWindowInput' | 'nativeWindowRegistration' | 'nativeWindowMethods' | 'nativeWindowCandidates'> = {}): string => String.raw`
function __krkrWindowInvalidate(window,id,state) {
  try {
    ${nativeRegistration ? '' : 'state.closing=true;'}
    global.__host("Window.detachInput",id);
    ${nativeRegistration ? 'global.__host("Window.releaseRegistered",window);' : String.raw`
    var objects=state.objects;
    for(var i=0;i<objects.count;i++) {
      try { invalidate objects[i]; } catch(error) { Debug.message(error.message); }
    }
    objects.clear();
    state.keys.clear();`}
    if(state.menu!==null) invalidate state.menu;
    if(typeof state.device=="Object" && state.device!==null) invalidate state.device;
    state.device=void;
  } catch(error) {
    global.__host("Window.finish",id);
    throw error;
  }
  global.__host("Window.finish",id);
}
function __krkrWindowDevice(state,value) {
  // The old device is invalidated before the replacement interface is read.
  if(typeof state.device=="Object" && state.device!==null)invalidate state.device;
  state.device=value;
  global.__host("Window.drawDeviceClear",state.id);
  if(typeof value=="Object")global.__host("Window.drawDeviceSet",state.id,value,int(value.interface));
  global.__host("Input.synchronize");
}
class Window {
  // Kept for scripts that read an identifier. Built-in operations resolve
  // their actual receiver, even after a script writes this member.
  var __windowId;
  function Window() {
    if(!global.__host("Input.windowConfigured")) {
      var padMode=global.__host("System.getArgument","-joypad"),
          padDelay=global.__host("System.getArgument","-paddelay"),
          padInterval=global.__host("System.getArgument","-padinterval");
      global.__host("Input.configureWindow",int(padMode===void || padMode==="dinput"),
        int(padDelay===void ? 500 : padDelay),int(padInterval===void ? 30 : padInterval));
    }
    var state=global.__host("TVP.record",
      ${nativeRegistration ? '' : '"objects",global.__host("TVP.array"),"keys",global.__host("TVP.array"),"closing",false,'}
      "menu",null,"device",void,"canClose",false,"userClosing",false,"programClosing",false);
    state.id=global.__host("Window.create",this,global.__krkrWindowInvalidate,state);
    __windowId=state.id;
    // Native window construction creates its own class. The game may
    // have replaced Window or the public PassThroughDrawDevice member.
    var deviceClass=global.__host("DrawDevice.class");
    global.__krkrWindowDevice(state,new deviceClass());
  }
  function finalize() {}
  property __windowMenu {getter(){return global.__host("Window.state",this).menu;}}
  ${nativeRegistration ? 'property __windowObjects {getter(){return global.__host("Window.registered",this);}}' : String.raw`
  property __windowObjects {getter(){
    var copy=global.__host("TVP.array");copy.assign(global.__host("Window.state",this).objects);return copy;
  }}
  function add(args*) {
    var state=global.__host(args.count?"Window.state":"Window.missingArguments",this);
    var key=global.__host("Window.identity",args[0]);
    if(!state.closing && state.keys.find(key)<0){state.keys.add(key);state.objects.add(args[0]);}
  }
  function remove(args*) {
    var state=global.__host(args.count?"Window.state":"Window.missingArguments",this);
    var key=global.__host("Window.identity",args[0]);
    if(state.closing)return;
    var index=state.keys.find(key);
    if(index>=0){state.keys.erase(index);state.objects.erase(index);}
  }
  `}
  property menu { getter() {
    var state=global.__host("Window.state",this);
    if(state.menu===null){
      var menuClass=global.__host("Menu.class");
      state.menu=new menuClass(this,this);
    }
    return state.menu;
  } }
  property primaryLayer { getter() { return global.__host("Window.primary",global.__host("Window.state",this).id); } }
  property drawDevice {
    getter(){return global.__host("Window.state",this).device;}
    setter(value){global.__krkrWindowDevice(global.__host("Window.state",this),value);}
  }
  function __windowDispatch(name,args) { return this[name](args*); }
  ${nativeWindowMethods && nativeWindowCandidates ? '' : String.raw`
  function findFullScreenCandidates(args*) {
    if(args.count<5)global.__host("Window.findFullScreenCandidates");
    global.__host("Window.findFullScreenCandidates",int(&args[0]),int(&args[1]),int(&args[2]),int(&args[3]),int(&args[4]));
  }
  `}
  function showModal() {
    // Keep the attempt alive on the TJS stack. If native release fails before
    // the modal continuation starts, only this attempt may be rolled back.
    var id=global.__host("Window.state",this).id,request=global.__host("TVP.array");
    try { return global.__host("Window.showModal",id,request); }
    catch(error) {
      try { global.__host("Window.modalAbort",id,request); } catch(cleanupError) {}
      throw error;
    }
  }
  function close() {
    var state=global.__host("Window.state",this);
    if(state.userClosing)return;
    if(global.__host("Window.interceptClose",state.id))return;
    var window=this;
    state.canClose=true;
    state.programClosing=true;
    try {
      global.__host("Window.closeQuery",window);
      if((isvalid window) && state.canClose) {
        global.__host("Window.hideForClose",state.id,1);
        invalidate window;
      }
    } catch(error) {
      state.programClosing=false;
      if(isvalid window)global.__host("Window.closeFailed",state.id);
      throw error;
    }
    state.programClosing=false;
  }
  function __windowUserClose() {
    var state=global.__host("Window.state",this);
    if(state.userClosing)return;
    state.userClosing=true;
    onCloseQuery(true);
  }
  function beginMove() {
    var id=global.__host("Window.state",this).id,request=global.__host("TVP.array");
    try {
      var result=global.__host("Window.beginMove",id,request);
      if(typeof result=="String")throw new global.Exception(result);
    } catch(error) {
      try { global.__host("Window.moveAbort",id,request); } catch(cleanupError) {}
      throw error;
    }
  }
  function onCloseQuery(canClose) {
    var state=global.__host("Window.state",this);
    // Only a synchronous TForm::Close stores permission in CanCloseWork.
    // A separate base call acts on the window even after a prior reply.
    if(state.programClosing){state.canClose=!!canClose;return;}
    if(global.__host("Window.modalRespond",state.id,int(!!canClose))) {
      state.userClosing=false;
      if(canClose && global.__host("Window.isMain",state.id)) invalidate this;
      return;
    }
    state.userClosing=false;
    if(!canClose)return;
    var window=this;
    global.__host("Window.hideForClose",state.id,0);
    if((isvalid window) && global.__host("Window.isMain",state.id)) invalidate window;
  }
  ${nativeWindowMethods ? '' : String.raw`
  function bringToFront() { global.__host("Window.activate",global.__host("Window.state",this).id); }
  ${windowPairs.map(([name, operation, constraint]) => `function ${name}(args*) {
    var id=global.__host(args.count<2?"Window.missingArguments":"Window.state",this).id;
    global.__host("Window.${operation}",id,${constraint ? JSON.stringify(constraint) + ',' : ''}int(&args[0]),int(&args[1]));
  }`).join('\n')}
  function update(args*) {
    var id=global.__host("Window.state",this).id;
    // Fixed 2.32 Intf tests the second argument's presence before converting
    // the first. Form.UpdateWindow itself ignores the resulting update type.
    if(args.count>=2 && (&args[1])!==void)int(&args[0]);
    global.__host("Window.update",id);
  }
  function hideMouseCursor() { global.__host("Window.set",global.__host("Window.state",this).id,"mouseCursorState",1); }
  function setMaskRegion(threshold=void) { global.__host("Window.setMaskRegion",global.__host("Window.state",this).id,threshold===void?1:int(threshold)); }
  function removeMaskRegion() { global.__host("Window.removeMaskRegion",global.__host("Window.state",this).id); }
  ${windowActions.map(([name, fields]) => actionMethod('Window', name, fields)).join('\n')}
  `}
  ${nativeWindowMethods && nativeWindowInput ? '' : String.raw`
  function postInputEvent(args*) {
    var id=global.__host(args.count?"Window.state":"Window.missingArguments",this).id;
    ${nativeWindowInput ? String.raw`
    if(args.count>1)global.__host("Window.postInputNative",id,&args[0],&args[1]);
    else global.__host("Window.postInputNative",id,&args[0]);` : String.raw`
    // Explicit compatibility for an older kernel without the native argument
    // reader. Bootstrap selects this branch from the actual kernel capability.
    var name=&args[0],params=args.count<2?null:(&args[1]);
    if(name!="onKeyDown" && name!="onKeyUp" && name!="onKeyPress")throw new Exception("Unknown input event: "+name);
    if(params===null || params.key===void)throw new Exception("Input event requires key");
    global.__host("Window.postInput",id,string(name),name=="onKeyPress"?string(params.key):int(params.key),int(params.shift));
    `}
  }
  `}
  property focusedLayer {
    getter(){return global.__host("Input.get",0,"focusedLayer",global.__host("Window.state",this).id);}
    setter(layer){
      var id=global.__host("Window.state",this).id;
      global.__host("Input.focus",layer===null || layer===void ? 0 : global.__host("Layer.source",layer),1,id);
    }
  }
  property currentModalLayer {getter(){return global.__host("Input.get",0,"currentModalLayer",global.__host("Window.state",this).id);}}
  // TJS class properties are callable on the class and inherited by instances.
  // This query deliberately does not depend on an instance or __windowId.
  property mainWindow { getter() { return global.__host("Window.main"); } }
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
    getter() { return global.__host("Window.get",global.__host("Window.state",this).id,"${name}"); }
    setter(value) { global.__host("Window.set",global.__host("Window.state",this).id,"${name}",${argument}); }
  }`
    })
    .join('\n')}
}
${nativeRegistration ? String.raw`
Window.add=global.__host("Window.registrationMethod","add");
Window.remove=global.__host("Window.registrationMethod","remove");
` : ''}
${nativeWindowMethods ? [
  ...windowActions.map(([name]) => name), ...windowPairs.map(([name]) => name),
  ...(nativeWindowCandidates ? ['findFullScreenCandidates'] : []),
  'update', 'bringToFront', 'hideMouseCursor', 'setMaskRegion', 'removeMaskRegion',
  ...(nativeWindowInput ? ['postInputEvent'] : []),
].map(name => `Window.${name}=global.__host("Window.method","${name}");`).join('\n') : ''}
`
