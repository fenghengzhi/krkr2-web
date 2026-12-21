// Same calls and expected values for the 2.32r2 player, both WASM kernels
// and the browser. Keep Web-only checks on private fields outside this file.
export const layerPixelCases = [
  { id: 'pixels-discard', expected: '9|0|0' },
  { id: 'pixels-arity', expected: Array(12).fill('count').join(',') },
  { id: 'pixels-owner', expected: Array(12).fill('receiver').join(',') },
  { id: 'pixels-conversion', expected: 'convert,convert,convert,convert,convert,convert|0' },
  { id: 'pixels-errors', expected: 'outside,outside,0|bare,bare,bare,bare,0|changed' },
  { id: 'pixels-bound', expected: '1,1,1|1122867,73,41|66051,255,35|0,0,0' },
  { id: 'pixels-clip', expected: '0|1122867,73,41|1|66051,255,35|1122867,73,35' },
  { id: 'pixels-province-size', expected: '8,8,8,5|9,9,9,9' },
  { id: 'pixels-province-split', expected: '17,17,0|17,23|29,31' },
  { id: 'pixels-pitch-alignment', expected: '0|-16/-16,-16/-16,-32/-16,-64/-16,-64/-16,-80/-32,-128/-32,-128/-32,-144/-48|0' },
  { id: 'pixels-pitch-release', expected: '-144/-48|0/0|bare,bare,bare,bare|0/-32|0/-32|-144/-48|0,0,7|-144/0|-144/-48' },
  { id: 'pixels-pitch-shared', expected: '-80/-32|2|0|19|-80/-32|-32/-16|23,19' },
  { id: 'pixels-fade-endpoints', expected: '191,127,63,-1|63,127,191,255,319|257,-1,-2147483648,-2,255' },
  { id: 'pixels-game-containers', expected: '1,2,1,1,2,1,1,-80/-32,1,1,1,1,1,1,1,1,1,1' },
] as const

export const layerPixelSource = String.raw`
var pixelArguments=0;
function pixelArgument(){global.pixelArguments++;return <%00%>;}
function pixelTriple(l,x,y){return [l.getMainPixel(x,y),l.getMaskPixel(x,y),l.getProvincePixel(x,y)].join(",");}
function pixelPitches(l){return l.mainImageBufferPitch+"/"+l.provinceImageBufferPitch;}
function pixelGameContainers(){
 var realArray=global.Array,realDictionary=global.Dictionary,gameArray=%[role:"files"],gameDictionary=%[role:"pages"];
 var rows=[],files=["chapter.ks"],win=null,failure,failed=false;
 try{
  global.Array=gameArray;global.Dictionary=gameDictionary;
  win=new Window();win.action=function(event){return event;};
  var root=new Layer(win,null),front=new Layer(win,root),back=new Layer(win,root);
  win.add(root);win.add(front);win.add(back);
  front.setImageSize(19,2);front.setProvincePixel(1,1,17);
  var children=root.children;
  rows.add(int(children instanceof "Array"));rows.add(children.count);rows.add(int(children[0]===front));
  children.add(win);front.bringToFront();
  rows.add(int(root.children===children));rows.add(children.count);rows.add(int(children[0]===back));rows.add(int(children[1]===front));
  rows.add(pixelPitches(front));
  var down=front.onMouseDown(7,8,1,16),wheel=(front.onMouseWheel incontextof back)(3,-120,4,5);
  rows.add(int(down instanceof "Dictionary"));rows.add(int(down.type=="onMouseDown" && down.target===front));
  rows.add(int(down.x==7 && down.y==8 && down.button==1 && down.shift==16));
  rows.add(int(wheel.target===back && wheel.type=="onMouseWheel" && wheel.shift==3 && wheel.delta==-120 && wheel.x==4 && wheel.y==5));
  var drop=win.onFileDrop(files),click=win.onClick(11,12);
  rows.add(int(drop.type=="onFileDrop" && drop.target===win && drop.files===files));
  rows.add(int(click.type=="onClick" && click.target===win && click.x==11 && click.y==12));
  rows.add(int(down!==wheel && down!==drop && drop!==click));
  rows.add(int(global.Array===gameArray && global.Dictionary===gameDictionary));
  invalidate win;rows.add(int(!(isvalid front)));rows.add(int(!(isvalid back)));
 }catch(e){failed=true;failure=e;}
 global.Array=realArray;global.Dictionary=realDictionary;
 if(win!==null && isvalid win)invalidate win;
 if(failed)throw failure;
 return rows.join(",");
}
function pixelAssign(l,x,y,rgb,mask,region){
 l.setMainPixel(x,y,rgb);l.setMaskPixel(x,y,mask);l.setProvincePixel(x,y,region);
}
function pixelObserveRun(id,a,b){
 System.assignMessage("TJSNativeClassCrash","receiver");
 System.assignMessage("TJSBadParamCount","count");
 System.assignMessage("TJSVariantConvertError","convert");
 System.assignMessage("TVPOutOfRectangle","outside");
 System.assignMessage("TVPNotDrawableLayerType","bare");
 var reads=["getMainPixel","getMaskPixel","getProvincePixel"];
 var writes=["setMainPixel","setMaskPixel","setProvincePixel"];
 var rows=[];
 a.imageModified=false;
 if(id=="pixels-game-containers")return pixelGameContainers();
 if(id=="pixels-pitch-alignment"){
  var absent=a.provinceImageBufferPitch,sizes=[1,4,5,15,16,17,31,32,33];
  a.setProvincePixel(0,0,3);
  for(var i=0;i<sizes.count;i++){
   a.setImageSize(sizes[i],2);a.setClip(0,0,1,1);a.imageModified=false;
   rows.add(pixelPitches(a));
  }
  return absent+"|"+rows.join(",")+"|"+int(a.imageModified);
 }
 if(id=="pixels-pitch-release"){
  a.setSize(17,2);a.setImageSize(35,4);a.setImagePos(-18,-2);a.setProvincePixel(0,0,6);
  var result=pixelPitches(a);a.hasImage=false;result+="|"+pixelPitches(a);
  var fields=["imageLeft","imageTop","imageWidth","imageHeight"];
  for(var i=0;i<fields.count;i++){
   try{rows.add(a[fields[i]]);}catch(e){rows.add(e.message);}
  }
  a.setProvincePixel(10,0,7);result+="|"+rows.join(",")+"|"+pixelPitches(a);
  a.setSize(33,3);result+="|"+pixelPitches(a);
  a.hasImage=true;result+="|"+pixelPitches(a)+"|"+[a.imageLeft,a.imageTop,a.getProvincePixel(10,0)].join(",");
  a.face=dfProvince;a.fillRect(0,0,33,3,0);result+="|"+pixelPitches(a);
  a.setProvincePixel(-1,0,0);return result+"|"+pixelPitches(a);
 }
 if(id=="pixels-pitch-shared"){
  a.setImageSize(19,2);a.setProvincePixel(0,0,3);b.assignImages(a);
  b.imageModified=false;
  var result=pixelPitches(b),denied=0;
  try{b.mainImageBufferPitch=0;}catch(e){denied++;}
  try{b.provinceImageBufferPitch=0;}catch(e){denied++;}
  a.setProvincePixel(0,0,19);
  result+="|"+denied+"|"+int(b.imageModified)+"|"+b.getProvincePixel(0,0);
  b.setImageSize(5,2);a.setProvincePixel(0,0,23);
  return result+"|"+pixelPitches(a)+"|"+pixelPitches(b)+"|"+a.getProvincePixel(0,0)+","+b.getProvincePixel(0,0);
 }
 if(id=="pixels-fade-endpoints"){
  // Bound each loop so an implementation that saturates the property
  // reports its stuck endpoint instead of blocking the remaining cases.
  for(var i=0;i<6 && a.opacity>=0;i++){a.opacity-=64;rows.add(a.opacity);}
  var out=rows.join(",");rows.clear();
  for(var i=0;i<6 && a.opacity<=255;i++){a.opacity+=64;rows.add(a.opacity);}
  out+="|"+rows.join(",");rows.clear();
  var values=[0x20000000000101,0xffffffff,0x80000000,-2.75];
  for(var i=0;i<values.count;i++){a.opacity=values[i];rows.add(a.opacity);}
  rows.add(b.opacity);a.opacity=255;
  return out+"|"+rows.join(",");
 }
 if(id=="pixels-discard"){
  global.pixelArguments=0;
  for(var i=0;i<3;i++)a[reads[i]](global.pixelArgument(),global.pixelArgument(),global.pixelArgument());
  a.getMainPixel(-1,0);a.getMaskPixel(9,0);a.getProvincePixel(0,-1);
  var before=int(a.imageModified);
  a.hasImage=false;a.imageModified=false;
  a.getMainPixel(0,0);a.getMaskPixel(0,0);
  return global.pixelArguments+"|"+before+"|"+int(a.imageModified);
 }
 if(id=="pixels-arity" || id=="pixels-owner"){
  var list=["getMainPixel","getMaskPixel","getProvincePixel","setMainPixel","setMaskPixel","setProvincePixel",
    "setClip","fillRect","colorRect","drawText","loadImages","loadProvinceImage"];
  var wrong=%[];
  for(var i=0;i<list.count;i++){
   var method=a[list[i]];
   try{
    if(id=="pixels-owner")(method incontextof wrong)();
    else if(i>=3 && i<6)method(<%00%>,0);
    else if(i>=10)method();
    else method(<%00%>);
    rows.add("unexpected");
   }catch(e){rows.add(e.message);}
  }
  return rows.join(",");
 }
 if(id=="pixels-conversion"){
  for(var i=0;i<3;i++){
   try{var used=a[reads[i]](0,<%00%>);rows.add("unexpected");}catch(e){rows.add(e.message);}
   try{a[writes[i]](0,0,<%00%>);rows.add("unexpected");}catch(e){rows.add(e.message);}
  }
  return rows.join(",")+"|"+int(a.imageModified);
 }
 if(id=="pixels-errors"){
  for(var i=0;i<3;i++){
   try{rows.add(a[reads[i]](-1,0));}catch(e){rows.add(e.message);}
  }
  var first=rows.join(",");rows.clear();a.hasImage=false;
  for(var i=0;i<2;i++){
   try{rows.add(a[reads[i]](0,0));}catch(e){rows.add(e.message);}
   try{a[writes[i]](0,0,1);rows.add("unexpected");}catch(e){rows.add(e.message);}
  }
  rows.add(a.getProvincePixel(0,0));
  System.assignMessage("TVPOutOfRectangle","changed");
  try{var ignored=b.getMaskPixel(0,-1);}catch(e){return first+"|"+rows.join(",")+"|"+e.message;}
  return "unexpected";
 }
 if(id=="pixels-province-size"){
  a.setProvincePixel(1,0,5);
  for(var i=0;i<4;i++){
   b.setSize(2+(i%2),2+(i>>1));b.assignImages(a);
   a.setProvincePixel(1,0,8);rows.add(b.getProvincePixel(1,0));
   a.setProvincePixel(1,0,5);
  }
  var before=rows.join(",");rows.clear();
  for(var i=0;i<4;i++){
   b.setSize(2+(i%2),2+(i>>1));b.assignImages(a);b.assignImages(a);
   b.setProvincePixel(1,0,9);rows.add(a.getProvincePixel(1,0));
   a.setProvincePixel(1,0,5);
  }
  return before+"|"+rows.join(",");
 }
 if(id=="pixels-province-split"){
  a.setProvincePixel(0,0,11);b.assignImages(a);a.imageModified=false;
  b.setProvincePixel(0,0,17);
  var first=[a.getProvincePixel(0,0),b.getProvincePixel(0,0),int(a.imageModified)].join(",");
  b.independProvinceImage();b.setProvincePixel(0,0,23);
  var second=a.getProvincePixel(0,0)+","+b.getProvincePixel(0,0);
  b.assignImages(a);b.face=dfProvince;b.fillRect(0,0,1,1,31);a.setProvincePixel(0,0,29);
  return first+"|"+second+"|"+a.getProvincePixel(0,0)+","+b.getProvincePixel(0,0);
 }
 pixelAssign(a,1,0,0x112233,73,41);
 pixelAssign(b,1,0,0,0,0);
 if(id=="pixels-bound"){
  var result=[],read=[];
  var values=[0x010203,-1,0x123],wide=0x20000000000001;
  for(var i=0;i<3;i++){
   var put=a[writes[i]] incontextof b,fetchPixel=a[reads[i]] incontextof b;
   result.add(int(put(wide,void,values[i],<%00%>)===void));
   read.add(fetchPixel("1",0.4,<%00%>));
  }
  return result.join(",")+"|"+pixelTriple(a,1,0)+"|"+read.join(",")+"|"+pixelTriple(b,0,0);
 }
 if(id=="pixels-clip"){
  b.assignImages(a);b.setClip(1,0,1,1);b.imageModified=false;
  pixelAssign(b,0,0,0x1234,98,37);
  var before=int(b.imageModified)+"|"+pixelTriple(b,1,0);
  pixelAssign(b,1,0,0x010203,-1,0x123);
  return before+"|"+int(b.imageModified)+"|"+pixelTriple(b,1,0)+"|"+pixelTriple(a,1,0);
 }
 throw new Exception("Unknown layer pixel case");
}
function pixelObserve(id){
 var w=new Window(),root=new Layer(w,null),a=new Layer(w,root),b=new Layer(w,root),result,failed=false,primary;
 try{
  for(var i=0;i<2;i++){
   var l=i?a:b;
   l.type=ltAlpha;l.face=dfAlpha;l.setSize(2,2);l.setImageSize(2,2);l.setClip();
   l.fillRect(0,0,2,2,0);
  }
  result=pixelObserveRun(id,a,b);
 }catch(e){failed=true;primary=e;}
 invalidate b;invalidate a;invalidate root;invalidate w;
 if(failed)throw primary;
 return result;
}
`
