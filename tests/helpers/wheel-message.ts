/** Shared script for an unmodified Windows player and the browser backends.
 * A later argument change must leave the first Window's options in force. */
export const wheelWindow = String.raw`
System.exitOnWindowClose=false;
System.setArgument("-wheel","message");
System.setArgument("-controlime","no");
var wheelRows=[],wheelText="";
var wheelWindow=new Window();wheelWindow.caption="Wheel message";wheelWindow.setPos(42,56);
wheelWindow.setInnerSize(320,180);
var wheelRoot=new Layer(wheelWindow,null);wheelWindow.add(wheelRoot);
wheelRoot.type=ltOpaque;wheelRoot.setSize(320,180);wheelRoot.holdAlpha=false;
wheelRoot.fillRect(0,0,320,180,0xff305070);
wheelRoot.focusable=true;wheelRoot.imeMode=imDisable;
wheelRoot.setAttentionPos(80,54);wheelRoot.useAttention=true;
wheelWindow.onMouseWheel=function(shift,delta,x,y){global.wheelRows.add(["window",shift,delta,x,y].join("|"));};
wheelRoot.onMouseWheel=function(shift,delta,x,y){global.wheelRows.add(["layer",shift,delta,x,y].join("|"));};
wheelRoot.onKeyPress=function(key,process){global.wheelText+=key;};
System.setArgument("-wheel","none");System.setArgument("-controlime","yes");
wheelWindow.visible=true;wheelRoot.focus();
`
