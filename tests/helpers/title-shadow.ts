// A hand-drawn return sign on a large, mostly empty TFT cell. The tiny dot
// locates the mapped baseline independently of the selected system font.
const side = 1024, size = 120
function stamp(x: number, y: number): number {
  const edge = Math.min(x, y, size - 1 - x, size - 1 - y)
  if (edge === 0 || edge === 11) return 32
  if (edge < 11) return 64
  if (edge >= 34 && edge < 44) return edge === 34 ? 16 : 64
  return 0
}

export function titleFont(): Uint8Array {
  const header = new Uint8Array(81), view = new DataView(header.buffer)
  header.set(new TextEncoder().encode('TVP pre-rendered font\x1a'))
  header[22] = 1
  header[23] = 2
  view.setUint32(24, 2, true)
  view.setUint32(28, 36, true)
  view.setUint32(32, 40, true)
  for (const [i, width] of [1, side].entries()) {
    view.setUint16(36 + i * 2, i ? 82 : 46, true)
    const at = 40 + i * 20
    view.setUint32(at, 80 + i, true)
    for (const offset of [4, 6, 12, 16]) view.setUint16(at + offset, width, true)
  }
  header[80] = 64
  const bytes = [...header]
  for (let y = 0; y < side; y++) {
    if (y < size) for (let x = 0; x < size; x++) bytes.push(stamp(x, y))
    bytes.push(0)
    for (let n = side - 1 - (y < size ? size : 0); n > 0; n -= 191) bytes.push(64 + Math.min(n, 191))
  }
  return Uint8Array.from(bytes)
}

// Radius four has 69 offsets. The original integer distances across one
// quadrant give the following weights, with a total of 149 including mirrors.
// Compute each input pixel's contribution separately, in 0..64 units.
const quadrant = [
  [5, 4, 3, 2, 1],
  [4, 4, 3, 2, 1],
  [3, 3, 3, 2, 1],
  [2, 2, 2, 1, 0],
  [1, 1, 1, 0, 0],
]
export function titleFrame(phase: number): Uint8Array {
  const width = 192, area = width * 160, shadow = new Uint16Array(area), front = new Uint8Array(area)
  const dx = [8, -7, -3][phase]!, dy = [6, 5, -2][phase]!
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = (y + 20) * width + x + 36, ink = stamp(x, y)
    front[at] = ink
    if (!ink) continue
    for (let v = -4; v <= 4; v++) for (let u = -4; u <= 4; u++) {
      const weight = quadrant[Math.abs(v)]![Math.abs(u)]!
      shadow[at + (v + dy) * width + u + dx] += Math.floor(ink * 1759 * weight / 65536)
    }
  }
  const pixels = new Uint8Array(area * 4)
  const paint = (base: number, color: number, amount: number) => base + Math.floor((color - base) * amount / 64)
  const shade = [[24, 112, 176], [200, 72, 48], [48, 160, 112]][phase]!
  for (let i = 0; i < area; i++) {
    for (let c = 0; c < 3; c++) {
      const under = paint([16, 24, 40][c]!, shade[c]!, Math.min(64, shadow[i]!))
      pixels[i * 4 + c] = paint(under, [248, 216, 152][c]!, front[i]!)
    }
    pixels[i * 4 + 3] = 255
  }
  return pixels
}

export const titleSource = String.raw`
function titleSetup(a){
 a.font.height=12;a.font.mapPrerenderedFont("title.tft");
 a.face=dfAlpha;a.holdAlpha=false;a.fillRect(0,0,192,160,0xff000000);
 a.face=dfOpaque;a.holdAlpha=true;a.drawText(0,0,".",0xffffff);
 for(var y=0;y<80;y++)if((a.getMainPixel(0,y)&0xffffff)==0xffffff)return y;
 throw new Exception("title marker missing");
}
function titlePaint(a,baseline,phase){
 a.face=dfAlpha;a.holdAlpha=false;a.fillRect(0,0,192,160,0xff101828);
 a.face=dfOpaque;a.holdAlpha=true;
 a.drawText(36,20-baseline,"R",0xf8d898,255,true,1024,[0x1870b0,0xc84830,0x30a070][phase],
    phase==2?-4:4,[8,-7,-11][phase],[6,5,-10][phase]);
}
function titleObserve(phase){
 var win=new Window(),a=new Layer(win,null),values=[],primary,failed=false,cleanup=[];
 try{
  a.setImageSize(192,160);var baseline=titleSetup(a);titlePaint(a,baseline,phase);
  values.add(a.font.getTextWidth("R"));
  for(var x=20;x<66;x++){values.add(a.getMainPixel(x,68)&0xffffff);values.add(a.getMaskPixel(x,68));}
 }catch(e){failed=true;primary=e;}
 try{a.font.unmapPrerenderedFont();}catch(e){cleanup.add(e.message);}
 try{invalidate a;}catch(e){cleanup.add(e.message);}
 try{invalidate win;}catch(e){cleanup.add(e.message);}
 if(failed){if(cleanup.count)Debug.message("title-cleanup:"+cleanup.join("|"));throw primary;}
 if(cleanup.count)throw new Exception(cleanup.join("|"));
 return values.join(",");
}
`

export const titleCases = [0, 1, 2].map(phase => {
  const frame = titleFrame(phase), values = [side]
  for (let x = 20; x < 66; x++) {
    const i = (68 * 192 + x) * 4
    values.push(frame[i]! * 65536 + frame[i + 1]! * 256 + frame[i + 2]!, frame[i + 3]!)
  }
  return { id: 'title-shadow-' + phase, phase, expected: values.join(',') }
})

export const titleMenu = titleSource + String.raw`
var titleWin=new Window();titleWin.caption="Return sign";titleWin.setInnerSize(192,160);
var titleRoot=new Layer(titleWin,null);titleWin.add(titleRoot);
titleRoot.type=ltOpaque;titleRoot.setSize(192,160);
var titleBaseline=titleSetup(titleRoot),titlePhase=0;
function titleRefresh(){
 if(titlePhase==2)System.doCompact(clMinimize);
 titlePaint(titleRoot,titleBaseline,titlePhase);titleRoot.update();
 Debug.message("return-sign:"+titlePhase+":"+titleRoot.font.getTextWidth("R"));
}
titleRoot.onClick=function(){if(global.titlePhase<2){global.titlePhase++;global.titleRefresh();}};
titleRefresh();titleWin.visible=true;
`
