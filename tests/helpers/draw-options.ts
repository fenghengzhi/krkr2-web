/** The SDK probe leaves every device unattached. This checks which option
 * generation each object owns independently of the Windows GPU and driver. */
export const drawOptionsSource = String.raw`
function drawOptionsReport(){
 var first=new Window.PassThroughDrawDevice(), values=[first.preferredDrawer,first.drawer];
 var choices=["gdi","ddraw","d3d","D3D","none","no","auto","other"];
 for(var i=0;i<choices.count;i++){
  System.setArgument("-dbstyle",choices[i]);
  var current=new Window.PassThroughDrawDevice();
  values.add(current.preferredDrawer);
  invalidate current;
 }
 first.recreate();
 values.add(first.preferredDrawer);
 first.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;
 System.setArgument("-dbstyle","ddraw");
 var last=new Window.PassThroughDrawDevice();
 values.add(first.preferredDrawer);values.add(last.preferredDrawer);
 invalidate first;invalidate last;
 return values.join(",");
}
`
export const drawOptionsExpected = '4,0,2,3,4,0,0,0,0,0,4,1,3'

/** A small chapter selector. The button lives inside a wider bitmap with
 * bright green pixels just outside its source clip. Filtering it separately
 * would leak green into the sky or give its edge the wrong coverage. */
export const zoomScene = String.raw`
System.exitOnWindowClose=false;
var skyWindow=new Window();skyWindow.caption="Night train";
skyWindow.innerSunken=false;skyWindow.showScrollBars=false;skyWindow.setInnerSize(192,120);
var sky=new Layer(skyWindow,null);skyWindow.add(sky);
sky.setSize(96,60);sky.setImageSize(96,60);sky.type=ltOpaque;sky.holdAlpha=false;
sky.fillRect(0,0,96,60,0xff1c2851);sky.fillRect(0,28,96,32,0xff814763);
sky.fillRect(0,33,96,27,0xffdb8063);sky.fillRect(0,44,96,16,0xff131d3b);
sky.fillRect(69,8,8,12,0xfffbd689);sky.fillRect(67,10,12,8,0xfffbd689);
for(var i=0;i<7;i++)sky.fillRect(7+i*7,6+(i*11)%17,1,1,0xffffe3bb);
var route=new Layer(skyWindow,sky);skyWindow.add(route);
route.type=ltAlpha;route.setSize(42,18);route.setImageSize(46,22);route.setImagePos(-2,-2);
route.setPos(27,32);route.holdAlpha=false;route.fillRect(0,0,46,22,0xff00ff00);
route.fillRect(2,2,42,18,0x90ffe4ba);route.fillRect(3,3,40,16,0xff273965);
route.fillRect(36,8,2,10,0xfffbd689);route.fillRect(38,10,2,6,0xfffbd689);
route.fillRect(40,12,2,2,0xfffbd689);route.visible=true;
var routeHit="";
route.onClick=function(x,y){
 global.routeHit=x+","+y;
 global.sky.fillRect(8,48,6,6,0xfffbd689);
 global.skyWindow.update();
 Debug.message("night-train:"+global.routeHit);
};
function zoomRoute(n,d,x,y){
 skyWindow.setZoom(n,d);skyWindow.setLayerPos(x,y);skyWindow.update();
 return skyWindow.zoomNumer+"/"+skyWindow.zoomDenom;
}
function zoomDevice(){
 return [skyWindow.drawDevice.preferredDrawer,skyWindow.drawDevice.drawer,
   skyWindow.innerWidth,skyWindow.innerHeight,sky.width,sky.height].join(",");
}
skyWindow.visible=true;skyWindow.update();
`
