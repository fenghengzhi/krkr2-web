/** Extended Rect API, using the same geometry rules as the checked-in
 * font-geometry vectors. The stock 2.32 SDK has a separate font suite. */
export const rectLayoutSource = String.raw`
class CaptionBox extends Rect {
 var __rectValues="chapter-7";
 function __rectCheck(){throw new Exception("intercepted rectangle access");}
 function CaptionBox(l,t,r,b){super.Rect(l,t,r,b);}
}
function boxText(box){return [box.left,box.top,box.right,box.bottom].join(",");}
function rectReceivers(){
 var a=new CaptionBox(2,3,13,17),b=new Rect(20,25,30,36),rows=[];
 var bound=a incontextof b,copy=new Rect(bound);
 (a.setOffset incontextof b)(1,7);
 rows.add(boxText(copy));rows.add(boxText(b));
 rows.add(int(b.clip(bound)));rows.add(boxText(b));
 (b.addOffset incontextof a)(4,-1);
 rows.add(boxText(a));rows.add(a.__rectValues);rows.add(typeof b.__rectValues);
 b.__rectValues=[0,0,0,0];b.setSize(10,11);rows.add(boxText(b));
 b.union(copy);rows.add(boxText(b));
 rows.add(b.__rectValues.join(","));
 rows.add(int(copy.equal(new Rect(2,3,13,17))));
 return rows.join("|");
}
var captionEdge;
function rectProperties(){
 var a=new Rect(1,2,3,4),b=new CaptionBox(12,13,26,28),rows=[];
 &global.captionEdge=(&a.width) incontextof b;
 rows.add(*(&global.captionEdge));
 *(&global.captionEdge)=-5;
 rows.add(boxText(a));rows.add(boxText(b));
 &global.captionEdge=(&a.bottom) incontextof b;
 *(&global.captionEdge)=4294967305;
 rows.add(*(&global.captionEdge));rows.add(b.height);
 &global.captionEdge=void;
 return rows.join("|");
}
function rectLimits(){
 var r=new Rect(int("9223372036854775807"),2147483647,2147483647,2147483648),rows=[];
 rows.add(boxText(r));rows.add(r.width);rows.add(r.height);
 r.setOffset(-2147483648,-1);rows.add(boxText(r));
 r.addOffset(-1,-2147483648);rows.add(boxText(r));
 r.width=4294967298;r.height=int("9007199254740995");rows.add(boxText(r));
 r.set(-2,-3,5,7);rows.add(r.clip(r));rows.add(r.union(r));
 r.setOffset(1,2);rows.add(boxText(r));
 rows.add(r.clip(new Rect(8,0,9,9)));rows.add(boxText(r));
 return rows.join("|");
}
function rectDispatch(mark){
 System.assignMessage("TJSNativeClassCrash",mark+"-receiver");
 System.assignMessage("TJSBadParamCount",mark+"-count");
 System.assignMessage("TJSInvalidParam",mark+"-rect");
 System.assignMessage("TJSVariantConvertErrorToObject",mark+"-object");
 System.assignMessage("TJSVariantConvertError",mark+"-value");
 var r=new Rect(1,2,3,4),fake=%[__rectValues:[1,2,3,4]],rows=[];
 var ops=["isEmpty","setSize","setOffset","addOffset","clear","set","clip","union","intersects","included","includedPos","equal"];
 for(var i=0;i<ops.count;i++){
  try{(r[ops[i]] incontextof fake)();rows.add("miss");}catch(e){rows.add(e.message);}
 }
 try{r.set(1,2,3);rows.add("miss");}catch(e){rows.add(e.message);}
 try{r.includedPos(1);rows.add("miss");}catch(e){rows.add(e.message);}
 try{new Rect(fake);rows.add("miss");}catch(e){rows.add(e.message);}
 try{r.clip(fake);rows.add("miss");}catch(e){rows.add(e.message);}
 try{r.equal(1);rows.add("miss");}catch(e){rows.add(e.message);}
 try{r.set(17,31,<%01%>,44);rows.add("miss");}catch(e){rows.add(e.message);}
 rows.add(boxText(r));
 return rows.join("|");
}
function glyphDispatch(layer){
 var f=layer.font,plain=new Layer(layer.window,layer),rows=[];
 plain.hasImage=false;
 System.assignMessage("TJSBadParamCount","font-count");
 System.assignMessage("TJSNativeClassCrash","font-receiver");
 System.assignMessage("TVPUnsupportedLayerType","font-bitmap:%1");
 try{(f.getGlyphDrawRect incontextof %[])();rows.add("miss");}catch(e){rows.add(e.message);}
 try{f.getGlyphDrawRect();rows.add("miss");}catch(e){rows.add(e.message);}
 // Discarding the result avoids converting the Octet or measuring glyphs,
 // including when the target Layer has no main image.
 f.getGlyphDrawRect(<%01%>);plain.font.getGlyphDrawRect("discarded");
 try{var invalid=(f.getGlyphDrawRect incontextof plain.font)("A");rows.add("miss");}catch(e){rows.add(e.message);}
 invalidate plain;
 return rows.join("|");
}
function makeCaption(layer){
 var original=global.Rect,bounds,copy;
 global.Rect=null;
 try{bounds=layer.font.getGlyphDrawRect("AV");}catch(e){global.Rect=original;throw e;}
 global.Rect=original;
 copy=new Rect(bounds);
 bounds.addOffset(12,12);
 var clip=new CaptionBox(16,6,28,54);
 if(!bounds.clip(clip))throw new Exception("caption is outside its frame");
 return %[area:bounds,original:copy,metadata:clip.__rectValues];
}
`

export const rectLayoutChecks = [
  { call: 'rectProperties()', expected: '14|1,2,3,4|12,13,7,28|9|-4' },
  { call: 'rectReceivers()', expected: '2,3,13,17|1,7,11,18|1|2,7,11,17|6,2,17,16|chapter-7|undefined|2,7,12,18|2,3,13,18|0,0,0,0|1' },
  { call: 'rectLimits()', expected: '-1,2147483647,2147483647,-2147483648|-2147483648|1|-2147483648,-1,0,0|2147483647,2147483647,-1,-2147483648|2147483647,2147483647,-2147483647,-2147483646|1|1|1,2,8,12|0|1,2,8,12' },
  ...['first', 'changed'].map(mark => ({ call: `rectDispatch("${mark}")`, expected:
    [...Array<string>(12).fill('receiver'), 'count', 'count', 'rect', 'rect', 'object', 'value']
      .map(error => mark + '-' + error).join('|') + '|1,2,3,4' })),
  { call: 'glyphDispatch(captionLayer)', expected: 'font-receiver|font-count|font-bitmap:getGlyphDrawRect' },
]
