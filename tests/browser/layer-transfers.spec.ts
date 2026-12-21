import { test, expect } from '@playwright/test'
import { layerTransferCases, layerTransferSource } from '../helpers/layer-transfers.ts'
import { canvasPixels } from '../helpers/canvas-pixels.ts'
import { evaluate } from '../helpers/browser-expression.ts'
import { pointerPixel } from '../helpers/pointer-pixel.ts'
import { launchWindowAttention } from '../helpers/web-window-attention.ts'

const program = layerTransferSource + String.raw`
transferWindow.caption="Gallery cards";transferWindow.innerSunken=false;
transferWindow.setInnerSize(96,64);
transferWindow.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;
transferWindow.drawDevice.recreate();
var transferPage=0,transferCard=new Layer(transferWindow,transferRoot);
transferWindow.add(transferCard);
transferInput.visible=false;transferOutput.visible=false;transferCard.visible=false;
transferRoot.face=dfAlpha;transferRoot.holdAlpha=false;
function showTransferPage(){
 var src=global.transferInput,group=global.transferCard,dst=global.transferRoot,page=global.transferPage%3;
 var colors=[0xff247caa,0xffdc8842,0xff80bc58],types=[ltBinder,ltEffect,ltFilter];
 src.setImageSize(24,24);src.setSize(24,24);src.setClip();src.face=dfAlpha;
 src.fillRect(0,0,12,24,colors[page]);src.fillRect(12,0,12,24,colors[(page+1)%3]);
 group.type=types[page];
 if(global.transferPage<3)group.assignImages(src);
 else (dst.assignImages incontextof group)(src incontextof dst);
 src.fillRect(0,0,24,24,0xff00ff00);
 dst.setClip();dst.fillRect(0,0,96,64,0xff102030);
 dst.fillRect(32,48,32,12,0xffe0d8c0);
 dst.setClip(7,18,80,19);
 if(global.transferPage<3){
  dst.operateRect(4,16,group,0,0,24,24);
  dst.operateStretch(36,16,24,24,group,6,0,12,24);
  dst.operateAffine(group,0,0,24,24,true,0,1,-1,0,91,16);
 }else{
  // Repeat the same pages with borrowed methods, a different source
  // context, and both ways of describing the rotated pixel boundaries.
  var image=group incontextof src,rotate=src.operateAffine incontextof dst;
  (src.operateRect incontextof dst)(4,16,image,0,0,24,24);
  (src.operateStretch incontextof dst)(36,16,24,24,image,6,0,12,24);
  if(page==1)rotate(image,0,0,24,24,false,91.5,15.5,91.5,39.5,67.5,15.5);
  else rotate(image,0,0,24,24,&global.transferOperand,0,1,-1,0,91,16);
 }
 dst.setClip();dst.update();global.transferWindow.update();
 Debug.message("gallery-card:"+global.transferPage+":"+src.getMainPixel(0,0)+":"+global.transferReads);
}
transferRoot.onClick=function(x,y){
 if(x>=32 && x<64 && y>=48 && y<60){
  global.transferPage=(global.transferPage+1)%6;
  global.showTransferPage();
 }
};
transferWindow.visible=true;
`

// Compare all pixels including the cleared margins using independently
// positioned color bars, without the engine's clipping or raster functions.
function mismatch(frame: Awaited<ReturnType<typeof canvasPixels>>, phase: number) {
  if (frame.width !== 96 || frame.height !== 64) return [frame.width, frame.height]
  const colors = [0x247caa, 0xdc8842, 0x80bc58], first = colors[phase]!, last = colors[(phase + 1) % 3]!
  for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) {
    let rgb = x >= 32 && x < 64 && y >= 48 && y < 60 ? 0xe0d8c0 : 0x102030
    if (y >= 18 && y < 37) {
      if (x >= 7 && x < 28) rgb = x < 16 ? first : last
      if (x >= 36 && x < 60) rgb = x < 48 ? first : last
      if (x >= 68 && x < 87) rgb = y < 28 ? first : last
    }
    const at = 4 * (96 * y + x), data = frame.rgba
    if (data[at] !== rgb >>> 16 || data[at + 1] !== (rgb >>> 8 & 255) ||
        data[at + 2] !== (rgb & 255) || data[at + 3] !== 255)
      return [x, y, rgb, ...data.slice(at, at + 4)]
  }
  return null
}

const chapterScroll = String.raw`
var win=new Window();win.caption="Chapters";win.innerSunken=false;win.setInnerSize(96,64);
win.drawDevice.preferredDrawer=Window.PassThroughDrawDevice.dtDrawDib;win.drawDevice.recreate();
var root=new Layer(win,null);win.add(root);root.setSize(96,64);root.face=dfAlpha;root.fillRect(0,0,96,64,0xff102030);
var book=new Layer(win,root),slots=new Layer(win,root),turns=0;
win.add(book);win.add(slots);book.visible=false;slots.type=ltOpaque;
book.setImageSize(72,56);book.setClip();slots.setImageSize(72,56);slots.setPos(12,4,72,56);slots.setClip();
var inks=[0,0xff24688c,0xffc88644,0xff70b450,0xffb94c62,0xff6462ae,0xff39a09a];
function writeChapter(layer,y,id){
 layer.face=dfAlpha;layer.fillRect(0,y,72,14,global.inks[id]);
 layer.face=dfProvince;layer.fillRect(0,y,72,14,id);
}
for(var i=0;i<4;i++)writeChapter(book,i*14,i+1);
slots.face=dfAlpha;slots.copyRect(0,0,book,0,0,72,56);
slots.face=dfProvince;slots.copyRect(0,0,book,0,0,72,56);
slots.hitType=htProvince;slots.hitThreshold=0;
var bookmark=System.dataPath+"chapter-preview.bmp";
var preview=new Layer(win,root),badge=new Layer(win,slots);
win.add(preview);win.add(badge);preview.visible=badge.visible=false;
preview.type=ltOpaque;preview.setImageSize(72,14);preview.setPos(12,25,72,14);
badge.type=ltOpaque;badge.holdAlpha=false;badge.setSize(5,6);badge.fillRect(0,0,5,6,0xffffd867);
slots.onClick=function(x,y){
 var layer=global.slots,original=global.book,id=layer.getProvincePixel(x,y);
 var move=original.copyRect incontextof layer,down=global.turns==0;
 if(global.turns<2){
  var destY=down?14:0,srcY=down?0:14;
  layer.face=dfAlpha;move(0,destY,layer,0,srcY,72,42);
  layer.face=dfProvince;move(0,destY,layer,0,srcY,72,42);
  global.writeChapter(layer,down?0:42,down?5:6);
  global.win.update();
 }else{
  var row=int(y/14),picture=global.preview;
  global.badge.setPos(3,row*14+4);global.badge.visible=true;
  // Copy the composed scene immediately, before another window update.
  // The hidden preview is a sibling of the list.
  picture.face=dfProvince;picture.holdAlpha=true;
  picture.piledCopy(0,0,global.root,12,4+row*14,72,14);
  picture.saveLayerImage(global.bookmark,"bmp24");
 }
 global.turns++;
 global.Debug.message("selected:"+global.turns+":"+id+":"+original.getProvincePixel(x,y)+
  ":"+int(original.getMainPixel(x,y)==(global.inks[original.getProvincePixel(x,y)]&0xffffff)));
};
if(Storages.isExistentStorage(bookmark)){
 slots.visible=false;preview.loadImages(bookmark);preview.visible=true;
 Debug.message("chapter-preview:"+preview.imageWidth+"x"+preview.imageHeight);
}else slots.visible=true;
win.visible=true;win.update();
`

for (const backend of ['asyncify', 'jspi']) for (const binary of [false, true]) {
  test(`${backend}/${binary ? 'bytecode' : 'source'}: scrolling a chapter list moves its art and click targets together`, async ({ page }, info) => {
    test.setTimeout(60000)
    const game = await launchWindowAttention(page, backend, binary, chapterScroll)
    const canvas = game.surface('Chapters').locator('canvas[data-window-id]')
    const colors = [0, 0x24688c, 0xc88644, 0x70b450, 0xb94c62, 0x6462ae, 0x39a09a]
    const pages = [[1, 2, 3, 4], [5, 1, 2, 3], [1, 2, 3, 6]]
    const checkFrame = (color: (x: number, y: number) => number) => expect.poll(async () => {
      const { width, height, rgba } = await canvasPixels(canvas)
      if (width !== 96 || height !== 64) return [width, height]
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const rgb = color(x, y), offset = (y * width + x) * 4
        if (rgba[offset] !== rgb >>> 16 || rgba[offset + 1] !== (rgb >>> 8 & 255) ||
            rgba[offset + 2] !== (rgb & 255) || rgba[offset + 3] !== 255)
          return [x, y, rgb, ...rgba.slice(offset, offset + 4)]
      }
      return null
    }).toBeNull()
    try {
      for (const [index, rows] of pages.entries()) {
        await checkFrame((x, y) => x < 12 || x >= 84 || y < 4 || y >= 60
          ? 0x102030 : colors[rows[Math.floor((y - 4) / 14)]!]!)
        await info.attach('chapter-list-' + index, { body: await canvas.screenshot(), contentType: 'image/png' })
        const row = index === 2 ? 3 : 2, point = await pointerPixel(canvas, 48, 11 + 14 * row)
        await page.mouse.click(point.x, point.y)
        await expect(page.getByText(`selected:${index + 1}:${rows[row]}:${row + 1}:1`, { exact: true })).toBeVisible()
      }
      await expect(page.locator('#save-status')).toContainText(`${binary ? 2 : 1} 个存档文件，已保存`)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally { await game.stop() }
    await game.reopen()
    try {
      await expect(page.getByText('chapter-preview:72x14', { exact: true })).toBeVisible()
      await checkFrame((x, y) => {
        if (x < 12 || x >= 84 || y < 25 || y >= 39) return 0x102030
        return x >= 15 && x < 20 && y >= 29 && y < 35 ? 0xffd867 : 0x39a09a
      })
      await info.attach('chapter-preview', { body: await canvas.screenshot(), contentType: 'image/png' })
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally { await game.stop() }
  })

  test(`${backend}/${binary ? 'bytecode' : 'source'}: borrowed gallery art survives redraws, clipping and a quarter turn`, async ({ page }, info) => {
    test.setTimeout(90000)
    const game = await launchWindowAttention(page, backend, binary, program)
    const canvas = game.surface('Gallery cards').locator('canvas[data-window-id]')
    try {
      await expect(canvas).toBeVisible()
      // Draw the gallery independently of whether the SDK diagnostics agree.
      await evaluate(page, '(showTransferPage(),transferPage)', '0')
      for (let phase = 0; phase < 6; phase++) {
        if (phase) {
          const point = await pointerPixel(canvas, 48, 54)
          await page.mouse.click(point.x, point.y)
        }
        await expect(page.getByText('gallery-card:' + phase + ':65280:0', { exact: true })).toBeVisible()
        let captured: Awaited<ReturnType<typeof canvasPixels>> | undefined
        try {
          await expect.poll(async () => {
            captured = await canvasPixels(canvas)
            return mismatch(captured, phase % 3)
          }).toBeNull()
        } finally {
          if (captured) await info.attach('gallery-' + phase + '.rgba', {
            body: Buffer.from(captured.rgba), contentType: 'application/octet-stream',
          })
        }
        await info.attach('gallery-' + phase, { body: await canvas.screenshot(), contentType: 'image/png' })
      }
      for (const { id, expected } of layerTransferCases) await evaluate(page, `layerTransferRun("${id}")`, expected)
      await expect(page.locator('#logs .error')).toHaveCount(0)
    } finally {
      try {
        await info.attach('layer-transfer-log', { body: await page.locator('#logs').innerText(), contentType: 'text/plain' })
      } finally {
        await game.stop()
      }
    }
  })
}
