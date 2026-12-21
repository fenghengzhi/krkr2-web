/** Font wrappers observe a Layer's native font state without retaining that Layer. */
export const fontMetricMethods = ['getTextWidth', 'getTextHeight', 'getEscWidthX', 'getEscWidthY', 'getEscHeightX', 'getEscHeightY'] as const
const selectionMethods = [...fontMetricMethods, 'getList', 'doUserSelect', 'mapPrerenderedFont', 'unmapPrerenderedFont'] as const
export const fontMethods = [...selectionMethods, 'getGlyphDrawRect'] as const

// __data remains available to existing scripts. Native operations use the
// receiver's own state even when a game shadows that member or __host.
function measurement(name: typeof fontMetricMethods[number], native: boolean) {
  const axis = name.includes('Width') ? 'width' : 'height'
  const measure = name.startsWith('getEsc')
    ? `global.__host("Font.escapement",text,data,this,"${name}")`
    : native && name === 'getTextWidth'
      ? 'global.__host("Font.width",text,data,this,"getTextWidth")'
      : `global.__host("Font.measure",text,data,this${native ? ',"' + name + '"' : ''}).${axis}`
  return `function ${name}(args*) {
    if(args.count<1)throw new global.Exception("Missing text for ${name}");
    var text=string(args[0]),data=global.__host("Font.state",this).fontData;
    return ${measure};
  }`
}

export function fontClass(version: 0 | 1 | 2 | 3 = 0): string {
  const methods = version === 3 ? fontMethods : version === 2 ? selectionMethods : version === 1 ? fontMetricMethods : []
  return String.raw`
class Font {
  function Font(args*) {
    if(args.count<1)global.__host("Font.bind",this);
    else global.__host("Font.bind",this,args[0]);
  }
  function finalize() {}
  property __data { getter(){return global.__host("Font.state",this).fontData;} }
  function mapPrerenderedFont(args*) {
    if(args.count<1)throw new global.Exception("Missing storage for mapPrerenderedFont");
    global.__host("Font.map",global.__host("Font.state",this).fontData,string(args[0]),this);
  }
  function unmapPrerenderedFont() {
    global.__host("Font.unmap",global.__host("Font.state",this).fontData,void,this);
  }
  ${fontMetricMethods.map(name => measurement(name, version > 0)).join('\n  ')}
  function getGlyphDrawRect(args*) {
    if(args.count<1)throw new global.Exception("Missing text for getGlyphDrawRect");
    var r=global.__host("Font.bounds",string(args[0]),global.__host("Font.state",this).fontData${version === 3 ? ',this' : ''});
    return ${version === 3 ? 'global.__host("Rect.fromBounds",r.left,r.top,r.right,r.bottom)' : 'new Rect(r.left,r.top,r.right,r.bottom)'};
  }
  function getList(args*) {
    if(args.count<1)throw new global.Exception("Missing flags for getList");
    return global.__host("Font.list",int(args[0])&0xffffffff,global.__host("Font.state",this).fontData,this);
  }
  function doUserSelect(args*) {
    if(args.count<4)throw new global.Exception("Missing font selection arguments");
    var data=global.__host("Font.state",this).fontData;
    var selected=global.__host("Font.select",int(args[0])&0xffffffff,string(args[1]),string(args[2]),string(args[3]),data,this);
    if(selected===null)return false;
    data.face=selected;data.faceIsFileName=false;
    global.__host("Font.attention",this,data,true);return true;
  }
  // Layer takes a signed tjs_int before normalizing either property.
  // Math.abs returns a Real, which also prevents the VM from packing
  // the otherwise integer-only font parameters for every character.
  property height {
    getter() { return global.__host("Font.state",this).fontData.height; }
    setter(value) {
      var data=global.__host("Font.state",this).fontData,n=(int(value)<<32)>>32;
      data.height=n<0 && n!=-2147483648 ? -n : n;
      global.__host("Font.attention",this,data);
    }
  }
  property angle {
    getter() { return global.__host("Font.state",this).fontData.angle; }
    setter(value) {
      var data=global.__host("Font.state",this).fontData,n=((int(value)<<32)>>32)%3600;
      data.angle=n<0 ? n+3600 : n;
      global.__host("Font.attention",this,data);
    }
  }
  ${['face', 'bold', 'italic', 'underline', 'strikeout', 'faceIsFileName']
    .map(
      (name) => `property ${name} {
    getter() { return global.__host("Font.state",this).fontData.${name}; }
    setter(value) {
      var data=global.__host("Font.state",this).fontData;
      data.${name}=${name === 'face' ? 'string(value)' : 'int(!!value)'};
      global.__host("Font.attention",this,data);
    }
  }`,
    )
    .join('\n')}
}
${methods.map((name) =>
  `Font.${name}=__host("Font.method","${name}",Font.${name} incontextof null);`).join('\n')}
`
}
