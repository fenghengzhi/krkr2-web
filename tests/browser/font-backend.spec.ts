import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { transformWithOxc } from 'vite'
import { runFontWorker } from '../helpers/font-worker.ts'
import { highAscentFont } from '../helpers/text-decoration.ts'

// Serve actual source modules to an isolated Worker, with the production font assets.
async function runWorker<T = unknown>(page: Page, testInfo: TestInfo, body: string, data: unknown): Promise<T> {
  const files = new Set([
    'src/backends/text/browser/graphics.ts',
    'src/backends/text/browser/families.ts',
    'src/backends/text/freetype/face.ts',
    'src/backends/text/freetype/module.ts',
    'src/engine/graphics/font.ts',
    'src/engine/graphics/font-family.ts',
    'src/engine/graphics/vertical.ts',
    'src/formats/font/vertical-data.ts',
    'src/formats/font/collection.ts',
    'src/formats/font/vertical-substitutions.ts',
    'src/engine/scheduler/control.ts',
    'src/formats/image/bmp.ts',
    'src/formats/image/selection.ts',
    'src/formats/image/read-error.ts',
  ])
  await page.route('**/__font-test/**', async (route) => {
    const path = new URL(route.request().url()).pathname.slice('/__font-test/'.length)
    if (!files.has(path)) return route.fulfill({ status: 404 })
    const compiled = await transformWithOxc(await readFile(path, 'utf8'), path)
    await route.fulfill({ contentType: 'text/javascript', body: compiled.code })
  })
  await page.goto('/')
  const origin = new URL(page.url()).origin
  const result = await runFontWorker<T | { error: string; stack?: string; observations?: unknown }>(page, testInfo, {
    name: 'font-backend', modulePrefix: '/__font-test/', data,
    source: `
import {BrowserGraphics} from '${origin}/__font-test/src/backends/text/browser/graphics.ts';
import {loadFontKernel} from '${origin}/__font-test/src/backends/text/freetype/module.ts';
import {ExecutionControl} from '${origin}/__font-test/src/engine/scheduler/control.ts';
const font={height:20,face:'',angle:0,bold:false,italic:false,underline:false,strikeout:false};
const load=()=>loadFontKernel('${origin}/fonts/manifest.json',new ExecutionControl());
const check=(condition,message)=>{if(!condition)throw new Error(message)};
self.onmessage=async({data})=>{const observations={phase:'start'};try{${body}}catch(e){postMessage({error:String(e),stack:e.stack,observations})}};`,
  })
  // A caught script assertion is a successful Worker message, not a successful
  // scenario. Preserve its partial observations before reporting its real error.
  await testInfo.attach('font-backend-result', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
  if (result !== null && typeof result === 'object' && 'error' in result && typeof result.error === 'string')
    throw new Error(result.error, { cause: result })
  return result as T
}

test('maximum-size resampled letters stay monochrome in both rasterizers without changing ordinary text limits', async ({ page }, info) => {
  const result = await runWorker<number[]>(page, info, `
const backend=new BrowserGraphics(load),loaded=await backend.loadFont(new Uint8Array(data)),counts=[];
try {
 const options={antialiased:false,shadowLevel:0,shadowColor:0,shadowWidth:0,shadowX:0,shadowY:0};
 for(const rasterScale of [4,8]){
  const height=256*rasterScale,large={...font,face:'serif',height,rasterScale};
  const pageGlyph=backend.text('V',height,0xffffff,large,options);
  const fileGlyph=backend.glyph('A',{...large,face:loaded.face},false);
  for(const glyph of [pageGlyph,fileGlyph]){
   check(glyph.width>256 && glyph.height>256 && glyph.width<=4096 && glyph.height<=4096,'invalid large glyph');
   let ink=0;
   for(let i=0;i<glyph.width*glyph.height;i++){
    const value=glyph.coverage?glyph.coverage[i]:glyph.data[4*i+3];
    check(value===0||value===255,'non-binary supersample');
    if(value)ink++;
   }
   counts.push(ink);
  }
  for(const [text,spec,aa] of [['V',{...large,rasterScale:undefined},false],['VV',large,false],['V',large,true]]){
   let rejected=false;
   try{backend.text(text,height,0xffffff,spec,{...options,antialiased:aa});}catch(e){rejected=String(e).includes('drawing budget');}
   check(rejected,'normal text raster exceeded its limit');
  }
 }
 check(backend.measure('AA',{...font,face:loaded.face}).width===20,'changed nominal advance');
} finally {loaded.dispose();backend.dispose();}
postMessage(counts);`, [...await readFile('tests/fixtures/font/narrow.ttf')])
  expect(result).toHaveLength(4)
  expect(result.every(value => value > 0)).toBe(true)
  expect(result[2]).toBeGreaterThan(result[0]!)
  expect(result[3]).toBeGreaterThan(result[1]!)
})

test('dialogue reuses Canvas cell widths and ascent only while the face and style still match', async ({ page }, info) => {
  const result = await runWorker<{ cold: number; warm: number; fileWidth: number; externalWidth: number;
    replacedWidth: number; fallback: number; restoredWidth: number }>(page, info, `
const backend=new BrowserGraphics(), reference=new BrowserGraphics(), spec={...font,face:'serif'};
let reads=0;
const prototype=Object.getPrototypeOf(backend.measurement), measure=prototype.measureText;
prototype.measureText=function(s){if(this===backend.measurement)reads++;return measure.call(this,s);};
const cold=(s,f)=>{
 const start=reads, value=backend.measure(s,f);
 check(reads>start,'Missing fresh measurement of '+s+' '+JSON.stringify(f));
 if(s==='A') (observations.selections??=[]).push({family:f.face,revision:backend.systemFontRevision,
   width:value.width,ascent:value.ascent,requested:backend.font(f),resolved:backend.measurement.font});
 return value;
};
try {
 observations.phase='warm';
 const samples=[['',spec],['V',spec],['V',{...spec,height:40}],['V',{...spec,bold:true}],
   ['V',{...spec,italic:true}],['V',{...spec,face:'sans-serif'}],['風',spec],['風',{...spec,verticalFace:true}]];
 const rows=samples.map(([s,f])=>{
   const expected=reference.measure(s,f), actual=cold(s,f);
   check(JSON.stringify(actual)===JSON.stringify(expected),'Cold metrics changed');
   actual.width=actual.ascent=-1;
   return expected;
 });
 observations.cold=reads;
 for(let i=0;i<128;i++)samples.forEach(([s,f],index)=>{
   const value=backend.measure(s,f);
   check(JSON.stringify(value)===JSON.stringify(rows[index]),'Warm metrics changed');
 });
 observations.warm=reads-observations.cold;
 observations.phase='lifetime';
 backend.compact();cold('V',spec);
 const originalFaces=new Set(fonts);
 const loaded=await backend.loadFont(new Uint8Array(data.narrow)), file={...spec,face:loaded.face};
 try{
   cold('V',spec);observations.fileWidth=cold('A',file).width;
   const start=reads;
   check(backend.measure('A',file).width===10 && start===reads,'Loaded face was not reused');
   const installed=[...fonts].find(face=>!originalFaces.has(face));
   check(installed,'Missing owned file font');
   const replacement=new FontFace(file.face,new Uint8Array(data.wide));await replacement.load();
   fonts.delete(installed);fonts.add(replacement);
   try{
     observations.replacement=cold('A',file).width;
     check(observations.replacement===18,'Equal count concealed a different font: '+observations.replacement);
     check(backend.cachedAdvance('A',file)===undefined,'Unowned handle populated width cache');
   }finally{fonts.delete(replacement);fonts.add(installed);}
   check(cold('A',file).width===10,'Original file face was not restored');
 }finally{loaded.dispose();}
 cold('V',spec);cold('A',file);
 const other={...spec,face:'added-dialogue-face'}, draw=graphics=>graphics.text('A',20,0xffffff,other);
 observations.fallback=cold('A',other).width;
 const fallback=draw(backend), match=(image,expected)=>{
   for(const key of ['left','top','width','height'])check(image[key]===expected[key],'Raster '+key);
   check(image.data.length===expected.data.length&&image.data.every((v,i)=>v===expected.data[i]),'Raster pixels');
 };
 const wide=new FontFace(other.face,new Uint8Array(data.wide)), narrow=new FontFace(other.face,new Uint8Array(data.narrow));
 await Promise.all([wide.load(),narrow.load()]);
 let revision=backend.glyphCacheRevision;
 const changed=()=>{
   const next=backend.glyphCacheRevision;
   check(next>revision,'Font set change missed');revision=next;
   check(backend.cachedAdvance('A',other)===undefined,'Stale cached advance');
   const width=cold('A',other).width;
   const fresh=new BrowserGraphics();
   try{match(draw(backend),draw(fresh));}finally{fresh.dispose();}
   check(backend.glyphCacheRevision===next,'Unchanged font set invalidated again');
   return width;
 };
 try{
   fonts.add(wide);observations.externalWidth=changed();
   fonts.delete(wide);fonts.add(narrow);observations.replacedWidth=changed();
 }finally{fonts.delete(wide);fonts.delete(narrow);}
 observations.restoredWidth=changed();
 match(draw(backend),fallback);
 observations.phase='capacity';
 backend.compact();cold('V',spec);
 for(let i=0;i<512;i++)backend.measure(String.fromCharCode(0x400+i),spec);
 cold('V',spec);
 observations.phase='complete';
} finally {prototype.measureText=measure;backend.dispose();reference.dispose();}
postMessage(observations);
`, { narrow: [...await readFile('tests/fixtures/font/narrow.ttf')], wide: [...await readFile('tests/fixtures/font/wide.ttf')] })
  expect(result.cold).toBeGreaterThanOrEqual(8)
  expect(result.warm).toBe(0)
  expect(result.fileWidth).toBe(10)
  expect(result.externalWidth).toBe(18)
  expect(result.replacedWidth).toBe(10)
  expect(result.restoredWidth).toBe(result.fallback)
})

test('simultaneous Canvas renderers keep separate file faces and observe added and removed family names', async ({ page }, info) => {
  const result = await runWorker<{ widths: number[][]; visible: boolean[]; remaining: number }>(page, info, `
const first=new BrowserGraphics(), second=new BrowserGraphics(), initial=fonts.size;
const visible=observations.visible=[], widths=observations.widths=[];
const name='krkr-live-dialogue-availability', external=new FontFace(name,new Uint8Array(data.wide));
const width=(backend,face)=>backend.measure('A',{...font,face}).width;
try {
 observations.phase='parallel-load';
 const [a,b]=await Promise.all([first.loadFont(new Uint8Array(data.narrow)),second.loadFont(new Uint8Array(data.wide))]);
 observations.families=[a.face,b.face];
 check(a.face!==b.face,'Conflicting Worker font handles');
 widths.push([width(first,a.face),width(second,b.face)]);
 first.dispose();a.dispose();
 check(fonts.size===initial+1,'Disposal removed a peer font');
 observations.phase='temporary-family';
 visible.push(await second.hasFont(name));
 await external.load();fonts.add(external);
 visible.push(await second.hasFont('@'+name.toUpperCase()));
 widths.push([width(second,b.face),width(second,name)]);
 const before=second.glyphCacheRevision;
 external.family=name+'-renamed';
 check(second.glyphCacheRevision>before,'In-place rename retained old glyphs');
 visible.push(await second.hasFont(name),await second.hasFont(name+'-renamed'));
 fonts.delete(external);
 visible.push(await second.hasFont(name+'-renamed'));
 observations.phase='reopen';
 const next=new BrowserGraphics();
 try {
  const c=await next.loadFont(new Uint8Array(data.narrow));
  widths.push([width(second,b.face),width(next,c.face)]);
  c.dispose();
 }finally{next.dispose();}
 b.dispose();
}finally{fonts.delete(external);first.dispose();second.dispose();}
observations.remaining=fonts.size-initial;
postMessage(observations);
`, { narrow: [...await readFile('tests/fixtures/font/narrow.ttf')], wide: [...await readFile('tests/fixtures/font/wide.ttf')] })
  expect(result.widths).toEqual([[10, 18], [18, 18], [18, 10]])
  expect(result.visible).toEqual([false, true, false, true, false])
  expect(result.remaining).toBe(0)
})

test('retiring the first dialogue font restores the next face in old and new Worker canvases', async ({ page }, info) => {
  const result = await runWorker<{ rows: { phase: string; widths: number[] }[]; left: number }>(page, info, `
const owner=new BrowserGraphics(), peer=new BrowserGraphics(), initial=fonts.size;
const primary='krkr-temporary-dialogue', next='krkr-steady-dialogue';
const a=new FontFace(primary,new Uint8Array(data.narrow)), b=new FontFace(next,new Uint8Array(data.wide));
const rows=observations.rows=[];
const sample=(backend,face)=>{
 const spec={...font,face}, metrics=backend.measure('A',spec), raster=backend.text('A',20,0xffffff,spec);
 return {metrics,box:[raster.left,raster.top,raster.width,raster.height],pixels:[...raster.data]};
};
const read=(phase,winner,retired)=>{
 observations.phase=phase;
 const fresh=new BrowserGraphics(), row={phase,widths:[],requested:[]};
 rows.push(row);
 try {
  const reference=sample(peer,winner);
  for(const backend of [peer,owner,fresh]){
   const face=primary.toUpperCase()+','+next, actual=sample(backend,face), css=backend.font({...font,face});
   row.widths.push(actual.metrics.width);row.requested.push(css);
   check(css.toLowerCase().includes('"'+primary+'"')!==retired,'Stale CSS family in '+phase);
   check(JSON.stringify(actual)===JSON.stringify(reference),'Stale dialogue glyph in '+phase);
  }
 } finally {fresh.dispose();}
};
try{
 await Promise.all([a.load(),b.load()]);
 fonts.add(b);fonts.add(a);
 read('first',primary,false);
 const revision=owner.glyphCacheRevision;
 fonts.delete(a);
 // The peer observes deletion first. A renderer with a warm cache and a new
 // renderer with no previous selection must see the very same fallback.
 read('unloaded',next,true);
 check(owner.glyphCacheRevision>revision,'Owner did not invalidate its glyphs');
 fonts.add(a);
 read('restored',primary,false);
 a.family=primary+'-renamed';
 read('renamed',next,true);
 fonts.delete(a);fonts.delete(b);
 const generic=sample(peer,'sans-serif'), final=sample(owner,primary+','+next);
 check(JSON.stringify(final)===JSON.stringify(generic),'Removed last font did not recover generic text');
} finally {fonts.delete(a);fonts.delete(b);peer.dispose();owner.dispose();}
observations.left=fonts.size-initial;
postMessage(observations);
`, { narrow: [...await readFile('tests/fixtures/font/narrow.ttf')], wide: [...await readFile('tests/fixtures/font/wide.ttf')] })
  expect(result.rows.map(row => [row.phase, ...row.widths])).toEqual([
    ['first', 10, 10, 10], ['unloaded', 18, 18, 18], ['restored', 10, 10, 10], ['renamed', 18, 18, 18],
  ])
  expect(result.left).toBe(0)
})

test('the Canvas font loader selects each collection member and releases its FontFace', async ({ page }, info) => {
  const bytes = await readFile('tests/fixtures/font-selection/collection.ttc')
  const widths = await runWorker<number[]>(page, info, `
const backend = new BrowserGraphics(), start = fonts.size, widths = [];
try {
  const collection = new Uint8Array(data);
  for (const i of [0, 1, 0]) {
    const loaded = i === 0 ? await backend.loadFont(collection) : await backend.loadFontFace(collection, i);
    try { widths.push(backend.measure('AA', { ...font, face: loaded.face }).width); }
    finally { loaded.dispose(); }
  }
  check(fonts.size === start, 'collection FontFace registration leaked');
} finally { backend.dispose(); }
postMessage(widths);`, [...bytes])
  expect(widths).toEqual([20, 28, 20])
})

test('missing proportional Mincho uses an available named serif while requested faces keep priority', async ({ page }, info) => {
  const result = await runWorker<{
    localFaces: { name: string; available: boolean; error?: string }[]
    selected: string
    measurements: { height: number; bold: boolean; text: string; expected: number; actual: number }[]
    rasterCompared: boolean
    rasterDiscrimination: unknown
    cssDeclarations: { requested: string; resolved: string }[]
    rasterReference: { kind: string; name: string }
    requestedWidths: number[]
  }>(page, info, `
const backend=new BrowserGraphics(), owned=[], localFaces=[], candidates=[];
const ref=new OffscreenCanvas(1,1).getContext('2d');
observations.localFaces=localFaces;observations.measurements=[];
try {
 observations.phase='resolve-local-faces';
 // local() actually resolves a font; FontFaceSet.check alone can return true
 // when a missing family merely falls back. Keep all availability outcomes.
 for(const name of ['MS PMincho','ＭＳ Ｐ明朝','Times New Roman','Liberation Serif','Times']){
  const alias='krkr-serifs-'+localFaces.length, face=new FontFace(alias,'local('+JSON.stringify(name)+')');
  try {await face.load();self.fonts.add(face);owned.push(face);candidates.push({name,alias});localFaces.push({name,available:true});}
  catch(error){localFaces.push({name,available:false,error:String(error)});}
 }
 check(candidates.length>0,'No requested or named serif font resolved: '+JSON.stringify(localFaces));
 const chosen=candidates[0], measurements=observations.measurements;
 observations.selected=chosen;observations.phase='measure-named-serif';
 for(const height of [24,40])for(const bold of [false,true])for(const text of ['AVATAR WAVE','ii WW 0123456789','Cafe Omega']){
  ref.font=height+'px '+JSON.stringify(chosen.alias);
  let expected=0;
  for(let i=0;i<text.length;i++){
   const m=ref.measureText(text[i]),box=m.fontBoundingBoxAscent+m.fontBoundingBoxDescent;
   expected+=Math.round(m.width)+(bold?Math.floor((Number.isFinite(box)&&box>0?Math.round(box):height)/50)+1:0);
  }
  const actual=backend.measure(text,{...font,face:'MS PMincho',height,bold}).width;
  measurements.push({height,bold,text,expected,actual});
  check(actual===expected,'Named serif advance '+JSON.stringify({chosen,localFaces,height,bold,text,expected,actual}));
 }
 // local() proves availability, but an installed FontFace alias can use a
 // different platform raster path from the ordinary CSS family. Compare
 // ordinary family pixels exactly and retain the independent alias evidence.
 // Equal platform pixels alone cannot identify the selected physical font.
 observations.phase='raster-named-serif';
 const cssDeclarations=[];observations.cssDeclarations=cssDeclarations;
 let fontOwner=Object.getPrototypeOf(ref);
 while(fontOwner&&!Object.hasOwn(fontOwner,'font'))fontOwner=Object.getPrototypeOf(fontOwner);
 const fontProperty=fontOwner&&Object.getOwnPropertyDescriptor(fontOwner,'font');
 check(fontProperty?.configurable&&fontProperty.get&&fontProperty.set,'Canvas font property cannot be observed');
 let actual;
 Object.defineProperty(fontOwner,'font',{...fontProperty,set(value){
  fontProperty.set.call(this,value);
  check(cssDeclarations.length<8,'Unexpected Canvas font assignment count');
  cssDeclarations.push({requested:String(value),resolved:fontProperty.get.call(this)});
 }});
 try {actual=backend.text('AVATAR WAVE',24,0xffffff,{...font,face:'MS PMincho',height:24});}
 finally {Object.defineProperty(fontOwner,'font',fontProperty);}
 const expectedCss='24px "MS PMincho","ＭＳ Ｐ明朝","Times New Roman","Liberation Serif","Times",serif';
 check(cssDeclarations.length>0&&cssDeclarations.every(row=>row.requested===expectedCss),'Requested CSS candidate order '+JSON.stringify(cssDeclarations));
 observations.raster={actual:{...actual,data:[...actual.data]}};
 observations.phase='raster-local-reference';
 const aliasReference=backend.text('AVATAR WAVE',24,0xffffff,{...font,face:chosen.alias,height:24});
 observations.raster.localAlias={...aliasReference,data:[...aliasReference.data]};
 observations.phase='raster-ordinary-reference';
 const expected=backend.text('AVATAR WAVE',24,0xffffff,{...font,face:chosen.name,height:24});
 const rasterReference={kind:'ordinary-family',name:chosen.name};observations.rasterReference=rasterReference;
 observations.raster.expected={...expected,data:[...expected.data]};
 // The ordinary CSS family and a local() FontFace alias can resolve through
 // different platform paths despite identical rounded advances. Observe the
 // actual first/second-word glyphs as well as the original string, without
 // replacing the strict raster assertions below or changing font selection.
 observations.phase='observe-named-serif-raster';
 observations.rasterDiscrimination={scope:'Passive single-family Canvas versus backend stack/local alias, common text origin',complete:false,cases:[]};
 try {
  const w=320,h=96,ox=16,oy=32;
  const place=(image)=>{
   const bytes=new Uint8Array(w*h*4),x=ox+(image.left??0),y=oy+(image.top??0);
   if(x<0||y<0||x+image.width>w||y+image.height>h)throw new Error('Font observation exceeds fixed canvas');
   for(let row=0;row<image.height;row++)bytes.set(image.data.subarray(row*image.width*4,(row+1)*image.width*4),((y+row)*w+x)*4);
   return bytes;
  };
  const summarize=async(bytes)=>{
   let x0=w,y0=h,x1=-1,y1=-1;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(bytes[(y*w+x)*4+3]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
   return {canvas:[w,h],origin:[ox,oy],ink:x1<0?null:{left:x0-ox,top:y0-oy,width:x1-x0+1,height:y1-y0+1},
    rgbaSha256:[...hash].map(v=>v.toString(16).padStart(2,'0')).join('')};
  };
  const families=[...['MS PMincho','ＭＳ Ｐ明朝','Times New Roman','Liberation Serif','Times','serif'].map(name=>({kind:'ordinary-family',name})),
   ...candidates.map(face=>({kind:'loaded-local-alias',name:face.alias,localName:face.name}))];
  for(const text of ['A','W','AVATAR WAVE']){
   const a=text==='AVATAR WAVE'?actual:backend.text(text,24,0xffffff,{...font,face:'MS PMincho',height:24}),
    b=text==='AVATAR WAVE'?expected:backend.text(text,24,0xffffff,{...font,face:chosen.name,height:24}),
    local=text==='AVATAR WAVE'?aliasReference:backend.text(text,24,0xffffff,{...font,face:chosen.alias,height:24}),
    aa=place(a),bb=place(b),ll=place(local),
    entry={text,actual:{raster:[a.left,a.top,a.width,a.height],...await summarize(aa)},
     reference:{raster:[b.left,b.top,b.width,b.height],...await summarize(bb)},
     localAlias:{raster:[local.left,local.top,local.width,local.height],...await summarize(ll)},families:[]};
   observations.rasterDiscrimination.cases.push(entry);
   for(const face of families){
    const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d'),requestedFont='24px '+(face.name==='serif'?'serif':JSON.stringify(face.name));
    ctx.font=requestedFont;const m=ctx.measureText(text),baseline=m.fontBoundingBoxAscent??24*.8;
    const metrics={};for(const key of ['width','actualBoundingBoxLeft','actualBoundingBoxRight','actualBoundingBoxAscent','actualBoundingBoxDescent',
     'fontBoundingBoxAscent','fontBoundingBoxDescent','emHeightAscent','emHeightDescent','hangingBaseline','alphabeticBaseline','ideographicBaseline'])
     if(typeof m[key]==='number')metrics[key]=m[key];
    if(ox-m.actualBoundingBoxLeft<1||ox+m.actualBoundingBoxRight>=w-1||oy+baseline-m.actualBoundingBoxAscent<1||oy+baseline+m.actualBoundingBoxDescent>=h-1)
     throw new Error('Single-family font observation exceeds fixed canvas');
    ctx.fillStyle='#ffffff';ctx.textBaseline='alphabetic';ctx.fillText(text,ox,oy+baseline);
    const pixels=new Uint8Array(ctx.getImageData(0,0,w,h).data.buffer),state={};
    for(const key of ['fontKerning','fontStretch','fontVariantCaps','textRendering','letterSpacing','wordSpacing','direction'])if(key in ctx)state[key]=ctx[key];
    entry.families.push({...face,requestedFont,resolvedFont:ctx.font,metrics,baseline,state,...await summarize(pixels),
     matchesActual:pixels.every((v,i)=>v===aa[i]),matchesReference:pixels.every((v,i)=>v===bb[i]),matchesLocalAlias:pixels.every((v,i)=>v===ll[i])});
   }
  }
  observations.rasterDiscrimination.complete=true;
 }catch(error){observations.rasterDiscrimination.error=String(error);}
 observations.phase='compare-named-serif-raster';
 check(JSON.stringify([actual.width,actual.height,actual.left,actual.top])===JSON.stringify([expected.width,expected.height,expected.left,expected.top]),'Named serif raster bounds');
 check(actual.data.length===expected.data.length&&actual.data.every((v,i)=>v===expected.data[i]),'Named serif raster bytes');
 // Authored font fixtures have 500/900-unit A advances, at 1000 units/em.
 // Loading an actual requested face must take precedence over every fallback.
 observations.phase='requested-face-priority';
 for(const [name,bytes] of [['MS PMincho',data.narrow],['Game Face',data.wide]]){
  const face=new FontFace(name,new Uint8Array(bytes));await face.load();self.fonts.add(face);owned.push(face);
 }
 const requestedWidths=['MS PMincho','MS PMincho,Game Face','Game Face,MS PMincho',
  'krkr-no-such-candidate-179,Game Face,MS PMincho'].map(face=>backend.measure('A',{...font,face}).width);
 observations.requestedWidths=requestedWidths;
 check(JSON.stringify(requestedWidths)==='[10,10,18,18]','Requested face priority '+JSON.stringify(requestedWidths));
 postMessage({localFaces,selected:chosen.name,measurements,rasterCompared:true,rasterReference,cssDeclarations,
  rasterDiscrimination:observations.rasterDiscrimination,requestedWidths});
} finally {for(const face of owned)self.fonts.delete(face);backend.dispose();}
`, { narrow: [...await readFile('tests/fixtures/font/narrow.ttf')], wide: [...await readFile('tests/fixtures/font/wide.ttf')] })
  await info.attach('system-serif-selection', { body: JSON.stringify(result, null, 2), contentType: 'application/json' })
  expect(result.localFaces).toHaveLength(5)
  expect(result.localFaces.some((face) => face.available && face.name === result.selected)).toBe(true)
  expect(result.measurements).toHaveLength(12)
  expect(result.measurements.every((row) => row.actual === row.expected)).toBe(true)
  expect(result.rasterCompared).toBe(true)
  expect(result.rasterReference).toEqual({ kind: 'ordinary-family', name: result.selected })
  expect(result.cssDeclarations.length).toBeGreaterThan(0)
  expect(result.cssDeclarations.every((row) => row.resolved.length > 0)).toBe(true)
  expect(result.requestedWidths).toEqual([10, 10, 18, 18])
})

test('localized Mincho names use the available family and keep an exact requested face ahead of its counterpart', async ({ page }, info) => {
  const result = await runWorker<{ availability: unknown[]; measurements: unknown[]; rasters: unknown[]; requestedWidths: number[] }>(page, info, `
const backend=new BrowserGraphics(), owned=[], availability=[], measurements=[], rasters=[];
observations.availability=availability;observations.measurements=measurements;observations.rasters=rasters;
try {
 const pairs=[['MS PMincho','ＭＳ Ｐ明朝'],['MS Mincho','ＭＳ 明朝']];
 for(const pair of pairs){
  const outcomes=[];
  for(const name of pair){
   try {await new FontFace('mincho-availability','local('+JSON.stringify(name)+')').load();outcomes.push({name,available:true});}
   catch(error){outcomes.push({name,available:false,error:String(error)});}
  }
  const available=outcomes.some(row=>row.available), actual=[];
  for(const name of pair)actual.push(await backend.hasFont(name));
  availability.push({names:pair,outcomes,available,actual});
  check(actual.every(value=>value===available),'A localized name must not claim a missing local font: '+JSON.stringify(availability));
  // Both ordinary CSS names must refer to the same available family or Web
  // substitute. No local() alias raster is used as the pixel oracle here.
  for(const height of [24,40])for(const text of ['AVATAR WAVE','明朝の物語']){
   const a=backend.measure(text,{...font,height,face:pair[0]}),b=backend.measure(text,{...font,height,face:pair[1]});
   measurements.push({names:pair,height,text,english:a,localized:b});
   check(a.width===b.width&&a.ascent===b.ascent,'Localized Mincho metrics '+JSON.stringify(measurements.at(-1)));
   const x=backend.text(text,height,0xffffff,{...font,height,face:pair[0]}),y=backend.text(text,height,0xffffff,{...font,height,face:pair[1]}),
    bounds=image=>[image.width,image.height,image.left,image.top],
    digest=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
   rasters.push({names:pair,height,text,english:{bounds:bounds(x),sha256:await digest(x.data)},localized:{bounds:bounds(y),sha256:await digest(y.data)}});
   check(JSON.stringify(bounds(x))===JSON.stringify(bounds(y))&&x.data.length===y.data.length&&x.data.every((v,i)=>v===y.data[i]),'Localized Mincho raster '+JSON.stringify(rasters.at(-1)));
  }
 }
 check(await backend.hasFont('krkr-no-such-local-mincho-167')===false,'Unknown font must remain unavailable');
 const install=async(name,bytes)=>{const face=new FontFace(name,new Uint8Array(bytes));await face.load();fonts.add(face);owned.push(face);};
 // Install distinct English/Japanese author faces together, so a real local
 // Japanese face cannot be mistaken for a missing one on this host. Exact
 // requested names win over their counterparts and later list candidates.
 // These controlled faces are not evidence of installed Microsoft fonts.
 await install('MS PMincho',data.narrow);await install('MS Mincho',data.narrow);await install('Game Face',data.wide);
 await install('ＭＳ Ｐ明朝',data.wide);await install('ＭＳ 明朝',data.wide);
 const width=face=>backend.measure('AA',{...font,face}).width,
  requestedWidths=['MS PMincho','MS Mincho','ＭＳ Ｐ明朝','ＭＳ 明朝','Game Face,ＭＳ Ｐ明朝','MS PMincho,Game Face','ＭＳ Ｐ明朝,Game Face'].map(width);
 observations.requestedWidths=requestedWidths;
 check(JSON.stringify(requestedWidths)==='[20,20,36,36,36,20,36]','Exact requested font priority '+JSON.stringify(requestedWidths));
 postMessage({availability,measurements,rasters,requestedWidths});
}finally{for(const face of owned)fonts.delete(face);backend.dispose();}
`, { narrow: [...await readFile('tests/fixtures/font/narrow.ttf')], wide: [...await readFile('tests/fixtures/font/wide.ttf')] })
  expect(result.availability).toHaveLength(2)
  expect(result.measurements).toHaveLength(8)
  expect(result.rasters).toHaveLength(8)
  expect(result.requestedWidths).toEqual([20, 20, 36, 36, 36, 20, 36])
})

test('system glyph decorations retain every pixel beyond the em box, including rotation and shadows', async ({ page }, info) => {
  const result = await runWorker<{
    cases: number
    formerlyClipped: number
    shadowReads: unknown[]
    checks: { size: number; angle: number; style: number; shadow: boolean; passed: boolean }[]
  }>(page, info, `
const backend=new BrowserGraphics(), face=new FontFace('krkr-decoration',new Uint8Array(data));
await face.load();self.fonts.add(face);
let cases=0,formerlyClipped=0;const rotationDifferences=[],shadowOriginDifferences=[],lineOriginDifferences=[];
observations.rotationDifferences=rotationDifferences;observations.shadowOriginDifferences=shadowOriginDifferences;
observations.lineOriginDifferences=lineOriginDifferences;
const shadowReads=observations.shadowReads=[],checks=observations.checks=[];
const inspect=(size,angle,style,shadow)=>{
  const current={size,angle,style,shadow};
  checks.push(current);
  try {
  const spec={...font,face:'krkr-decoration',height:size,angle,underline:!!(style&1),strikeout:!!(style&2)},
   options={antialiased:true,shadowLevel:shadow?255:0,shadowWidth:shadow?2:0,shadowX:shadow?3:0,shadowY:shadow?4:0,shadowColor:0x224466};
  // Independent, generously sized canvas: no allocation/bounds formula from
  // BrowserGraphics. Translate the complete returned bitmap into this domain.
  const measuring=new OffscreenCanvas(1,1).getContext('2d');
  measuring.font=size+'px "krkr-decoration",sans-serif';
  const metrics=measuring.measureText('AV'),baseline=metrics.fontBoundingBoxAscent,thickness=Math.max(1,size/16);
  check(baseline>=size,'Authored high ascent must expose decoration outside the em box');
  const reference=(axisRectangles,ox=256,oy=256,part='all',extent,retain)=>{
   const canvas=new OffscreenCanvas(extent?.width??512,extent?.height??512),ctx=canvas.getContext('2d');
   ctx.font=measuring.font;ctx.translate(ox,oy);ctx.rotate(-angle*Math.PI/1800);ctx.fillStyle='#ffffff';
   if(shadow){ctx.shadowColor='#224466';ctx.shadowBlur=2;ctx.shadowOffsetX=3;ctx.shadowOffsetY=4;}
   // Keep the browser's independent rotate path for every glyph. For right
   // angles, also build decorations directly from their transformed edges,
   // without any matrix or allocation calculation shared with production.
   if(part==='colors')ctx.fillStyle='#ff0000';
   if(part!=='line')ctx.fillText('AV',0,baseline);
   if(part==='colors')ctx.fillStyle='#0000ff';
   const line=(y)=>{
    if(!axisRectangles || angle%900){ctx.fillRect(0,y,metrics.width,thickness);return;}
    ctx.setTransform(1,0,0,1,ox,oy);
    if(angle===0)ctx.fillRect(0,y,metrics.width,thickness);
    else if(angle===900)ctx.fillRect(y,-metrics.width,thickness,metrics.width);
    else if(angle===1800)ctx.fillRect(-metrics.width,-y-thickness,metrics.width,thickness);
    else if(angle===2700)ctx.fillRect(-y-thickness,0,thickness,metrics.width);
   };
   if(part!=='glyph'){
    if(style&1)line(baseline+thickness);
    if(style&2)line(baseline-size*.3);
   }
   if(retain)retain.context=ctx;
   return extent?ctx.getImageData(0,0,extent.width,extent.height).data:ctx.getImageData(ox-256,oy-256,512,512).data;
  };
  const originalRotate=reference(false),centered=angle%900===0?reference(true):originalRotate,
   actual=backend.text('AV',size,0xffffff,spec,options),
   placed=new Uint8Array(centered.length),x0=256+actual.left,y0=256+actual.top;
  check(x0>=0&&y0>=0&&x0+actual.width<=512&&y0+actual.height<=512,'Reference canvas contains complete raster');
  for(let y=0;y<actual.height;y++)placed.set(actual.data.subarray(y*actual.width*4,(y+1)*actual.width*4),((y0+y)*512+x0)*4);
  current.bounds=[actual.left,actual.top,actual.width,actual.height];current.baseline=baseline;
  for(let i=0;i<centered.length;i++)if(centered[i]!==originalRotate[i]){
   rotationDifferences.push({size,angle,style,shadow,index:i,axisRectangle:centered[i],originalRotate:originalRotate[i]});break;
  }
  // The WebKit 284 trace shows that omitting fillText can itself change
  // the alpha of a later diagonal fillRect, even at a blank glyph pixel.
  // Preserve both isolated passes and independently identify the rule by
  // painting red text and blue rules in the original order at both origins.
  const diagonal=angle%900!==0 && style!==0,slopingRule=!shadow && diagonal;
  // Observe the physical origin independently from the returned crop.
  // All three diagonal styles must use the same origin and allocation.
  const raster=backend.raster,transform=raster.getContext('2d').getTransform(),
   ox=transform.e,oy=transform.f,w=actual.width,h=actual.height,
   dx=ox+actual.left,dy=oy+actual.top;
  current.surface=[ox,oy,raster.width,raster.height];
  check(Number.isInteger(dx)&&Number.isInteger(dy)&&dx>=0&&dy>=0&&dx+w<=raster.width&&dy+h<=raster.height,
   'Decorated crop must fit the physical raster');
  if(diagonal){
   const peer=checks.find(r=>r!==current&&r.size===size&&r.angle===angle&&r.shadow===shadow&&r.style!==0);
   if(peer)check(JSON.stringify(peer.surface)===JSON.stringify(current.surface),'Changing a diagonal rule moved the backing canvas');
  }
  if(!diagonal||style===3)check(dx===0&&dy===0&&w===raster.width&&h===raster.height,'Unexpected unused canvas area');
  const retained={};
  const shifted=shadow||slopingRule?reference(angle%900===0,ox,oy,'all',undefined,retained):centered;
  let expected=shifted;
  if(shadow||slopingRule){
   // Compare three independent renderings: centered, same translation in a
   // large canvas, and the exact physical device used by this draw. The full
   // device must have no omitted ink. Every returned byte must match a fresh
   // draw at that device size, including pixels where text and a rule overlap.
   const local={},independent=reference(angle%900===0,ox,oy,'all',raster,local),
    rect=retained.context.getImageData(dx,dy,w,h).data,crop=local.context.getImageData(dx,dy,w,h).data;
   const row={...current,readDifferences:0,alphaDifferences:0,allocationDifferences:0,examples:[]};
   if(shadow)shadowReads.push(row);
   else current.diagonalRead=row;
   expected=shifted.slice();
   let glyphLarge,glyphLocal,ruleLarge,ruleLocal;
   for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++){
    const full=(y*raster.width+x)*4;
    if(x<dx||y<dy||x>=dx+w||y>=dy+h){
     check(independent[full+3]===0,'Device ink lost outside the returned crop');
     continue;
    }
    const at=((y0+y-dy)*512+x0+x-dx)*4,src=((y-dy)*w+x-dx)*4;
    for(let c=0;c<4;c++){
     const padded=shifted[at+c],tight=rect[src+c],device=independent[full+c];
     if(padded!==tight)row.readDifferences++;
     if(c===3&&(padded!==tight||device!==crop[src+c]))row.alphaDifferences++;
     if(device!==tight){
      row.allocationDifferences++;
      // Repaint without either rule. A different glyph at this coordinate
      // cannot be excused as decoration coverage or shadow compositing.
      check(diagonal,'Axis-aligned raster changed with the allocation');
      if(!glyphLocal){
       glyphLarge=reference(false,ox,oy,'glyph');
       glyphLocal=reference(false,ox,oy,'glyph',raster);
       ruleLarge=reference(false,ox,oy,'line');
       ruleLocal=reference(false,ox,oy,'line',raster);
      }
      for(let j=0;j<4;j++)check(glyphLarge[at+j]===glyphLocal[full+j],'Glyph changed with the allocation');
      check(ruleLarge[at+3]>0||ruleLocal[full+3]>0,'No diagonal ink or shadow at the allocation difference');
     }
     if((padded!==tight||device!==tight||crop[src+c]!==placed[at+c])&&row.examples.length<16)
      row.examples.push([x0+x-dx,y0+y-dy,c,padded,tight,device,placed[at+c]]);
     expected[at+c]=crop[src+c];
    }
   }
   check(row.alphaDifferences===0,'Canvas read changed coverage '+JSON.stringify(row));
  }
  if(shadow||slopingRule){
   const differences=[];
   for(let at=0;at<centered.length;at+=4){
    const x=(at/4)%512,y=Math.floor(at/2048);
    if(centered[at+3]&&(x<x0||y<y0||x>=x0+actual.width||y>=y0+actual.height))
     throw new Error('Centered decoration or shadow outside raster '+JSON.stringify({...current,x,y}));
    for(let c=0;c<4;c++)if(centered[at+c]!==shifted[at+c])
     differences.push([x,y,c,centered[at+c],shifted[at+c],placed[at+c]]);
   }
   if(differences.length&&shadow)shadowOriginDifferences.push({...current,differences});
   if(differences.length&&slopingRule){
    const line=reference(false,256,256,'line'),shiftedLine=reference(false,ox,oy,'line'),
     glyph=reference(false,256,256,'glyph'),shiftedGlyph=reference(false,ox,oy,'glyph');
    const colors=reference(false,256,256,'colors'),shiftedColors=reference(false,ox,oy,'colors');
    const row={...current,differences,isolated:[],colored:[]};
    lineOriginDifferences.push(row);
    for(const [x,y,c,original,shifted] of differences){
     const i=(y*512+x)*4+3;
     row.isolated.push([x,y,line[i],shiftedLine[i],glyph[i],shiftedGlyph[i]]);
     row.colored.push([x,y,...colors.subarray(i-3,i+1),...shiftedColors.subarray(i-3,i+1)]);
     // On a strikeout, the rule can cross partially covered glyph ink.
     // Require identical isolated ink, plus blue rule coverage in both
     // colored passes and exact reconstruction of each composite alpha.
     const withRule=(rgba,alpha)=>rgba[i-2]===0&&rgba[i-1]>0&&rgba[i]===alpha&&
      (glyph[i]>0 ? rgba[i-3]>0 : rgba[i-3]===0&&rgba[i-1]===255);
     check(c===3&&glyph[i]===shiftedGlyph[i]&&withRule(colors,original)&&withRule(shiftedColors,shifted),
      'Unexpected translated glyph or decoration difference '+JSON.stringify({...current,x,y,c}));
    }
   }
  }
  let mismatch=-1;for(let i=0;i<expected.length;i++)if(expected[i]!==placed[i]){mismatch=i;break;}
  if(mismatch!==-1){
   current.mismatch={index:mismatch,expected:expected[mismatch],actual:placed[mismatch]};
   // Failure-only evidence distinguishes an insufficient bitmap boundary
   // from internal glyph/decoration/shadow blending. Keep the full comparison.
   const channels=[0,0,0,0],maxDelta=[0,0,0,0];
   let pixels=0,left=512,top=512,right=-1,bottom=-1,edgePixels=0,outsidePixels=0,
    expectedAlphaOutside=0,expectedAlphaAtEdge=0,actualAlphaAtEdge=0;
   for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const at=(y*512+x)*4,inside=x>=x0&&y>=y0&&x<x0+actual.width&&y<y0+actual.height,
     edge=inside&&(x===x0||y===y0||x===x0+actual.width-1||y===y0+actual.height-1);
    if(!inside&&expected[at+3])expectedAlphaOutside++;
    if(edge){if(expected[at+3])expectedAlphaAtEdge++;if(placed[at+3])actualAlphaAtEdge++;}
    let different=false;
    for(let c=0;c<4;c++)if(expected[at+c]!==placed[at+c]){
     channels[c]++;maxDelta[c]=Math.max(maxDelta[c],Math.abs(expected[at+c]-placed[at+c]));different=true;
    }
    if(different){
     pixels++;left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
     if(edge)edgePixels++;if(!inside)outsidePixels++;
    }
   }
   const firstPixel=Math.floor(mismatch/4),firstX=firstPixel%512,firstY=Math.floor(firstPixel/512),
    cropX=Math.max(0,firstX-8),cropY=Math.max(0,firstY-8),
    cropWidth=Math.min(512,cropX+17)-cropX,cropHeight=Math.min(512,cropY+17)-cropY,
    crop=(rgba)=>{
     const values=[];
     for(let y=0;y<cropHeight;y++)values.push(...rgba.subarray(((cropY+y)*512+cropX)*4,((cropY+y)*512+cropX+cropWidth)*4));
     return values;
    };
   current.rasterDifference={pixels,channelCount:channels.reduce((sum,count)=>sum+count,0),channelOrder:'RGBA',channels,maxDelta,
    bounds:{x:left,y:top,width:right-left+1,height:bottom-top+1},
    rasterBounds:{x:x0,y:y0,width:actual.width,height:actual.height},
    edgePixels,outsidePixels,expectedAlphaOutside,expectedAlphaAtEdge,actualAlphaAtEdge,
    first:{x:firstX,y:firstY,channel:mismatch%4},
    crop:{x:cropX,y:cropY,width:cropWidth,height:cropHeight,reference:crop(expected),actual:crop(placed)}};
  }
  check(mismatch===-1,'Complete decorated raster '+JSON.stringify({size,angle,style,shadow,bounds:current.bounds,baseline}));
  if(angle===0&&!shadow&&(style&1)){
   const oldBottom=Math.ceil(Math.max(size,baseline+metrics.actualBoundingBoxDescent)+1);
   for(let y=256+oldBottom;y<512;y++)for(let x=0;x<512;x++)if(expected[(y*512+x)*4+3])formerlyClipped++;
  }
  current.passed=true;cases++;
  }catch(error){
   current.passed=false;current.error=String(error);current.stack=error?.stack;
   // Preserve the original first-failure fields for comparison with older
   // hosted runs. Each subsequent combination still gets an independent read.
   if(!observations.case){
    observations.case={size,angle,style,shadow,bounds:current.bounds,baseline:current.baseline};
    observations.mismatch=current.mismatch;observations.rasterDifference=current.rasterDifference;
   }
  }
};
try {
 for(const size of [24,96])for(const angle of [0,450,900,1800,2700])for(const style of [0,1,2,3])for(const shadow of [false,true])
  inspect(size,angle,style,shadow);
}finally{self.fonts.delete(face);backend.dispose();}
observations.cases=cases;observations.formerlyClipped=formerlyClipped;
const failures=checks.filter(row=>!row.passed);
if(failures.length)throw new Error(failures.length+' of '+checks.length+' decorated rasters failed. First '+failures[0].error);
postMessage(observations);
`, [...highAscentFont(await readFile('tests/fixtures/font/narrow.ttf'))])
  expect(result.cases).toBe(80)
  expect(new Set(result.checks.map(row => [row.size, row.angle, row.style, row.shadow].join('/'))).size).toBe(80)
  expect(result.checks.every(row => row.passed)).toBe(true)
  expect(result.shadowReads).toHaveLength(40)
  expect(result.formerlyClipped).toBeGreaterThan(0)
})

test('vertical browser rules follow the writing axis through glyph rotation, substitutions and shadows', async ({ page }, info) => {
  const result = await runWorker<{ cases: number }>(page, info, `
const backend=new BrowserGraphics(), loaded=await backend.loadFont(new Uint8Array(data));
let cases=0;
try{
 const size=40, t=2.5, dim=160, origin=80, css='40px "'+loaded.face+'",sans-serif';
 const measure=new OffscreenCanvas(1,1).getContext('2d');measure.font=css;
 // The fixture's advance is 600 units for A, 1000 for the other cells.
 check(Math.round(measure.measureText('A').width)===24,'Missing fixture face');
 const column=measure.measureText('').fontBoundingBoxAscent||measure.measureText('A').fontBoundingBoxAscent||32;
 for(const [ch,glyph,upright,advance] of [['漢','漢',true,40],['A','A',false,24],['、','\ufe11',true,40],['（','\ufe35',true,40]])
 for(const angle of [0,900,1800,2700])for(const style of [1,2,3])for(const shadow of [false,true]){
   const spec={...font,face:'@'+loaded.face,height:size,angle,underline:!!(style&1),strikeout:!!(style&2)};
   const options={antialiased:true,shadowLevel:shadow?255:0,shadowWidth:shadow?2:0,shadowX:shadow?-3:0,shadowY:shadow?4:0,shadowColor:0x1670a0};
   const actual=backend.text(ch,size,0xffffff,spec,options), raster=new Uint8Array(dim*dim*4);
   observations.current={ch,glyph,angle,style,shadow,column,bounds:[actual.left,actual.top,actual.width,actual.height]};
   const x=origin+actual.left,y=origin+actual.top;
   check(x>=0 && y>=0 && x+actual.width<=dim && y+actual.height<=dim,'Escaped reference canvas');
   for(let row=0;row<actual.height;row++)
     raster.set(actual.data.subarray(row*actual.width*4,(row+1)*actual.width*4),((row+y)*dim+x)*4);
   const ref=new OffscreenCanvas(dim,dim).getContext('2d'),ox=shadow?-actual.left:origin,oy=shadow?-actual.top:origin;
   ref.font=css;ref.translate(ox,oy);ref.fillStyle='#ffffff';
   if(shadow){ref.shadowColor='#1670a0';ref.shadowBlur=2;ref.shadowOffsetX=-3;ref.shadowOffsetY=4;}
   ref.rotate(-((angle+(upright?900:0))%3600)*Math.PI/1800);
   ref.fillText(glyph,upright?-size:0,measure.measureText(glyph).fontBoundingBoxAscent??32);
   // Direct rectangles in the writing frame, independent of the glyph's
   // orientation or the production allocation and rotation formulas.
   ref.setTransform(1,0,0,1,ox,oy);
   const line=offset=>{
     if(angle===0)ref.fillRect(0,offset,advance,t);
     if(angle===900)ref.fillRect(offset,-advance,t,advance);
     if(angle===1800)ref.fillRect(-advance,-offset-t,advance,t);
     if(angle===2700)ref.fillRect(-offset-t,0,t,advance);
   };
   if(style&1)line(column+t);
   if(style&2)line(column-12);
   const expected=ref.getImageData(ox-origin,oy-origin,dim,dim).data;
   const different=expected.findIndex((v,i)=>raster[i]!==v);
   if(different>=0)throw new Error('Vertical raster '+JSON.stringify({...observations.current,different,
     actual:raster[different],expected:expected[different]}));
   const bounds=backend.measureGlyph(ch,spec);
   check(bounds.advance===advance && bounds.left<=0 && bounds.right>=advance,'Rule does not cover the cell');
   if(style&1)check(bounds.bottom>=Math.ceil(column+2*t),'Underline omitted from bounds');
   if(style&2)check(bounds.top<=Math.floor(column-12),'Strikeout omitted from bounds');
   cases++;
 }
}finally{loaded.dispose();backend.dispose();}
postMessage({cases});
`, [...await readFile('tests/fixtures/text-layout/vert.ttf')])
  expect(result.cases).toBe(96)
})

test('one Canvas cell draws a whole rule at the nominal pen width even through a file-font fallback', async ({ page }, info) => {
  const result = await runWorker<{ cells: unknown[]; substitutes: unknown[] }>(page, info, `
const canvas=new BrowserGraphics(),files=new BrowserGraphics(load),ref=new OffscreenCanvas(1,1).getContext('2d');
const cells=observations.cells=[],substitutes=observations.substitutes=[],size=32;
const options={antialiased:true,shadowLevel:0,shadowWidth:0,shadowX:0,shadowY:0,shadowColor:0};
const width=(ch,family,bold)=>{
 ref.font=size+'px '+family;
 const regular=Math.round(ref.measureText(ch).width);
 return regular+(bold?Math.floor(regular/50)+1:0);
};
try {
 const loaded=await canvas.loadFont(new Uint8Array(data.space)),native=await files.loadFont(new Uint8Array(data.outlines));
 const family='"'+loaded.face+'",sans-serif';
 for(const bold of [false,true])for(const scale of [1,4,8]) {
  const height=size*scale,scaled=scale===1?{}:{rasterScale:scale},aa={...options,antialiased:scale===1};
  const regular=width(' ',family,false),step=width(' ',family,bold);
  check(step>1,'The fixture needs a measurable space');
  for(const angle of [0,900,1800,2700])for(const style of [1,2,3]){
   const nominal={...font,face:loaded.face,height:size,bold,angle,underline:!!(style&1),strikeout:!!(style&2)};
   const bitmap=canvas.text(' ',height,0xffffff,{...nominal,...scaled,height},aa);
   const bounds=canvas.measureGlyph(' ',nominal),rows=new Map();
   const item={bold,scale,angle,style,step,regular,bounds,ink:[]};cells.push(item);
   check(bounds.left===0&&bounds.right===step&&bounds.advance===regular,'Decoration width and query stride '+JSON.stringify(item));
   // A space has no ink of its own. Undo just the integer quarter-turn
   // of each lit pixel and demand full, contiguous cells in every row.
   for(let y=0;y<bitmap.height;y++)for(let x=0;x<bitmap.width;x++){
    if(!bitmap.data[4*(y*bitmap.width+x)+3])continue;
    const a=x+bitmap.left,b=y+bitmap.top;
    const [along,across]=angle===0?[a,b]:angle===900?[-1-b,a]:angle===1800?[-1-a,-1-b]:[b,-1-a];
    if(!rows.has(across))rows.set(across,[]);
    rows.get(across).push(along);
   }
   const keys=[...rows.keys()].sort((a,b)=>a-b);
   let bands=0;
   for(let i=0;i<keys.length;i++){
    if(!i||keys[i]>keys[i-1]+1)bands++;
    const line=rows.get(keys[i]);
    item.ink.push([keys[i],Math.min(...line),Math.max(...line),line.length]);
    check(Math.min(...line)===0&&Math.max(...line)===step*scale-1&&line.length===step*scale,
      'Rule ends between cells '+JSON.stringify(item));
   }
   check(bands===(style===3?2:1),'Missing or joined rules '+JSON.stringify(item));
  }
  // Z is absent from the outline file. The fallback uses the browser
  // pen even though the file's public getTextWidth returns one em.
  const pen=width('Z','sans-serif',bold),spec={...font,face:native.face,bold,underline:true,...scaled,height};
  const z=files.glyph('Z',spec,aa.antialiased);
  ref.font=(bold?'bold ':'')+height+'px sans-serif';
  const base=(ref.measureText('').fontBoundingBoxAscent??height*.8)||ref.measureText('A').fontBoundingBoxAscent||height*.8;
  const row=Math.floor(base+height*1.5/16)-z.top,lit=[];
  for(let x=0;x<z.width;x++)if(z.coverage[row*z.width+x])lit.push(z.left+x);
  const item={bold,scale,row,pen,advance:z.advance,nominal:z.nominalAdvance,first:lit[0],last:lit.at(-1),length:lit.length};
  substitutes.push(item);
  check((z.nominalAdvance??z.advance)===pen&&lit[0]===0&&lit.at(-1)===pen*scale-1&&lit.length===pen*scale,
   'Fallback decoration '+JSON.stringify(item));
 }
} finally {canvas.dispose();files.dispose();}
postMessage(observations);
`, { space: [...await readFile('tests/fixtures/font/narrow.ttf')],
    outlines: [...await readFile('tests/fixtures/font-geometry/outlines.ttf')] })
  expect(result.cells).toHaveLength(72)
  expect(result.substitutes).toHaveLength(6)
})

test('diagonal Canvas rules end on the next pen for upright and sideways letters at every raster scale', async ({ page }, info) => {
  const result = await runWorker<{ cases: unknown[] }>(page, info, `
const graphics=new BrowserGraphics(),cases=observations.cases=[];
try{
 const face=(await graphics.loadFont(new Uint8Array(data))).face;
 // At 40px the authored Latin advance is 24. The upright ideograph
 // advances one em. Each bold pen adds one pixel at this nominal size.
 for(const [character,vertical,upright,regular] of [['A',false,false,24],['A',true,false,24],['漢',true,true,40]])
 for(const bold of [false,true])for(const scale of [1,4,8])for(const angle of [370,450,1350,2250,3150]){
  const size=40*scale,step=regular+Number(bold),radians=angle*Math.PI/1800;
  const dx=Math.trunc(Math.cos(radians)*step),dy=Math.trunc(-Math.sin(radians)*step);
  const spec={...font,face:(vertical?'@':'')+face,bold,angle,height:size,underline:true,strikeout:true,
   ...(scale===1?{}:{rasterScale:scale})};
  const result=graphics.text(character,size,0xffffff,spec,
   {antialiased:scale===1,shadowLevel:0,shadowWidth:0,shadowX:0,shadowY:0,shadowColor:0});
  const m=graphics.raster.getContext('2d').getTransform();
  const x=step*(upright?m.c:m.a),y=step*(upright?m.d:m.b);
  const item={character,vertical,bold,scale,angle,dx,dy,x,y,width:result.width,height:result.height};cases.push(item);
  check(Math.abs(x-dx)<.0001&&Math.abs(y-dy)<.0001,'Unexpected rule end '+JSON.stringify(item));
  // Compare the entire output to a fresh Canvas at the same origin.
  // Rotate only the letters, then use the authored step and projected
  // normal for both rules. No engine geometry or raster data is reused.
  const ctx=new OffscreenCanvas(result.width,result.height).getContext('2d'),ox=-result.left,oy=-result.top;
  ctx.font=(bold?'bold ':'')+size+'px "'+face+'",sans-serif';
  const base=(ctx.measureText('').fontBoundingBoxAscent??size*.8)||ctx.measureText('A').fontBoundingBoxAscent||size*.8;
  const glyphAngle=-(upright?(angle+900)%3600:angle)*Math.PI/1800;
  ctx.translate(ox,oy);ctx.rotate(glyphAngle);ctx.fillStyle='#ffffff';
  ctx.fillText(character,upright?-size:0,ctx.measureText(character).fontBoundingBoxAscent??size*.8);
  const c=Math.cos(glyphAngle),s=Math.sin(glyphAngle),thickness=size/16;
  if(upright)ctx.setTransform(c,s,dx/step,dy/step,ox,oy);
  else ctx.setTransform(dx/step,dy/step,-s,c,ox,oy);
  for(const offset of [base+thickness,base-size*.3]){
   if(upright)ctx.fillRect(-offset-thickness,0,thickness,step*scale);
   else ctx.fillRect(0,offset,step*scale,thickness);
  }
  const expected=ctx.getImageData(0,0,result.width,result.height).data;
  for(let i=3;i<expected.length;i+=4){
   const value=scale===1?expected[i]:expected[i]>=128?255:0;
   if(result.data[i]!==value)throw new Error('Diagonal coverage '+JSON.stringify({...item,i,value,got:result.data[i]}));
  }
 }
}finally{graphics.dispose();}
postMessage({cases});
`, [...await readFile('tests/fixtures/text-layout/vert.ttf')])
  expect(result.cases).toHaveLength(90)
})

test('system bold measures dialogue and places glyphs using distinct regular-face advances', async ({ page }, info) => {
  const result = await runWorker(page, info, `
const backend=new BrowserGraphics(), ref=new OffscreenCanvas(1,1).getContext('2d');
let cases=0, distinct=false;
try {
 for(const height of [24,40,96]){
  const spec={...font,face:'serif',height,bold:true};ref.font=height+'px serif';
  for(const text of ['Introduction to Kirikiri and','Exit','Wi Wi','A'+String.fromCharCode(0)+'B']){
   let width=0,pen=0;
   for(let i=0;i<text.length && text.charCodeAt(i);i++){
    const m=ref.measureText(text[i]), regular=Math.round(m.width), box=m.fontBoundingBoxAscent+m.fontBoundingBoxDescent;
    width+=regular+Math.floor((Number.isFinite(box)&&box>0?Math.round(box):height)/50)+1;
    pen+=regular+Math.floor(regular/50)+1;
   }
   const got=backend.measure(text,spec);
   check(got.width===width && got.drawAdvance===pen,'system advances '+[height,text,width,got.width,pen,got.drawAdvance]);
   distinct ||= width!==pen;
   cases++;
  }
  check(backend.measureGlyph('i',spec).advance===Math.round(ref.measureText('i').width),'glyph bounds use regular advance');
 }
} finally {backend.dispose();}
postMessage({cases,distinct});
`, {})
  expect(result).toEqual({ cases: 12, distinct: true })
})

test('Worker file glyphs match native coverage and missing glyphs use browser fallback only where allowed', async ({
  page,
}, testInfo) => {
  const reference = JSON.parse(await readFile('tests/fixtures/font-geometry/freetype.json', 'utf8'))
  const result = await runWorker(
    page,
    testInfo,
    `
const backend=new BrowserGraphics(load),loaded=await backend.loadFont(new Uint8Array(data.bytes)),spec={...font,face:loaded.face};
for(const row of data.cases){
 const f={...spec,height:row.height,bold:!!(row.flags&1),italic:!!(row.flags&2),underline:!!(row.flags&4),strikeout:!!(row.flags&8)},ch=String.fromCharCode(row.code),g=backend.glyph(ch,f,!(row.flags&16)),m=backend.measureGlyph(ch,f);
 check(JSON.stringify([m.left,m.top,m.right,m.bottom,m.advance])===JSON.stringify(row.metrics),'metrics '+JSON.stringify(row));
 check(JSON.stringify([g.width,g.height,g.left,g.top,g.advance])===JSON.stringify(row.glyph),'glyph dimensions');
 check(g.coverage.every((v,i)=>v===row.coverage[i])&&g.coverage.length===row.coverage.length,'glyph pixels '+[row.height,row.flags,row.code]);
}
const missing=backend.glyph('Z',spec,true),fallback=backend.text('Z',20,0xffffff,{...font,face:'sans-serif'},{antialiased:true,shadowLevel:0,shadowWidth:0,shadowX:0,shadowY:0,shadowColor:0});
check(missing.coverage.some(v=>v>0),'missing character has visible fallback');
check(missing.coverage.every((v,i)=>v===fallback.data[i*4+3]),'fallback alpha');
check(missing.advance===Math.round(backend.measure('Z',{...font,face:'sans-serif'}).width),'fallback advance');
check(backend.measure('Z',spec).width===20,'measurement keeps primary missing-character width');
for(const code of [9,32,0x85,0xa0,0x2003,0x3000,0xd800,0xfdd0,0xffff])check(!backend.glyph(String.fromCharCode(code),spec,true).coverage.some(v=>v),'blank fallback '+code);
loaded.dispose();backend.dispose();postMessage({cases:data.cases.length,fallback:true});
`,
    {
      bytes: [...(await readFile('tests/fixtures/font-geometry/outlines.ttf'))],
      cases: reference.cases,
    },
  )
  expect(result).toEqual({ cases: 512, fallback: true })
})

test('resampled file substitutes use the original pen in a horizontal line and a vertical column', async ({ page }, info) => {
  const rows = await runWorker<unknown[]>(page, info, `
const backend=new BrowserGraphics(load),loaded=await backend.loadFont(new Uint8Array(data)),rows=observations.rows=[];
try{
 for(const verticalFace of [false,true])for(const bold of [false,true])for(const rasterScale of [4,8]){
  const spec={...font,face:loaded.face,angle:verticalFace?2700:0,verticalFace,bold};
  for(const ch of ['Z','漢','　',String.fromCharCode(0xd800)]){
   const regular=backend.glyph(ch,spec,true);
   const enlarged=backend.glyph(ch,{...spec,rasterScale,height:20*rasterScale},false);
   const width=backend.measure(ch,spec).width;
   rows.push({verticalFace,bold,rasterScale,code:ch.charCodeAt(0),regular:regular.advance,
    physical:enlarged.advance,nominal:enlarged.nominalAdvance,width});
   check(width===20&&regular.advance===enlarged.nominalAdvance,'Fallback advance '+JSON.stringify(rows.at(-1)));
   if(ch==='Z')check(regular.advance!==width,'Expected a narrower substitute');
  }
 }
}finally{loaded.dispose();backend.dispose();}
postMessage(rows);
`, [...await readFile('tests/fixtures/font-geometry/outlines.ttf')])
  expect(rows).toHaveLength(32)
})

test('font backend retries failed loads, isolates families and releases pending or live kernels once', async ({
  page,
}, testInfo) => {
  const result = await runWorker(
    page,
    testInfo,
    `
const kernel=await load();let closes=0,done=0,attempts=0;
const close=kernel.module._krfont_close,finish=kernel.module._krfont_done;
kernel.module._krfont_close=(...args)=>{closes++;return close(...args)};
kernel.module._krfont_done=(...args)=>{done++;return finish(...args)};
const backend=new BrowserGraphics(async()=>{if(++attempts===1)throw new Error('transient');return kernel});
try{await backend.loadFont(new Uint8Array(data.narrow));throw new Error('failure swallowed')}catch(e){check(e.message==='transient','initial rejection')}
const a=await backend.loadFont(new Uint8Array(data.narrow)),b=await backend.loadFont(new Uint8Array(data.wide));
check(a.face!==b.face,'unique font identities');
check(backend.measure('A',{...font,face:a.face}).width===10,'narrow');
check(backend.measure('A',{...font,face:b.face}).width===18,'wide');
a.dispose();a.dispose();backend.dispose();b.dispose();await Promise.resolve();
check(closes===2&&done===1&&attempts===2,'release count '+[closes,done,attempts]);
let resolve;const lateKernel=await load(),lateFinish=lateKernel.module._krfont_done;let lateDone=0;
lateKernel.module._krfont_done=(...args)=>{lateDone++;return lateFinish(...args)};
const late=new BrowserGraphics(()=>new Promise(r=>resolve=r)),pending=late.loadFont(new Uint8Array(data.narrow));
const rejected=pending.then(()=>{throw new Error('late load accepted')},e=>check(e.message.includes('disposed'),'late rejection'));
late.dispose();late.dispose();resolve(lateKernel);await rejected;await Promise.resolve();
check(lateDone===1,'late kernel release');
// Standalone Canvas backend owns registrations too, including cancellation during FontFace.load.
const original=FontFace.prototype.load,gate=new Promise(r=>resolve=r);
FontFace.prototype.load=async function(){await gate;return original.call(this)};
const browserBackend=new BrowserGraphics(),cancelled=browserBackend.loadFont(new Uint8Array(data.narrow)),count=fonts.size;
const browserRejected=cancelled.then(()=>{throw new Error('cancelled browser font accepted')},e=>check(e.message.includes('disposed'),'browser rejection'));
browserBackend.dispose();resolve();await browserRejected;FontFace.prototype.load=original;
check(fonts.size===count,'late browser registration');
const live=new BrowserGraphics(),registration=await live.loadFont(new Uint8Array(data.narrow));
check(fonts.size===count+1,'browser registration');live.dispose();registration.dispose();
check(fonts.size===count,'browser release');postMessage({released:closes,done,lateDone,browserReleased:true});
`,
    {
      narrow: [...(await readFile('tests/fixtures/font/narrow.ttf'))],
      wide: [...(await readFile('tests/fixtures/font/wide.ttf'))],
    },
  )
  expect(result).toEqual({ released: 2, done: 1, lateDone: 1, browserReleased: true })
})

test('Worker local font lookup bounds fallback lists, accepts aliases and retires tardy results', async ({ page }, info) => {
  const result = await runWorker(page, info, `
const sources=[], stalled=[];
let retry=false, warnings=0;
Object.defineProperty(self, 'FontFace', { configurable:true, value:class {
  constructor(label, source) {
    check(label==='krkr-system-presence','unexpected registered font');
    this.source=source;
  }
  load(){
    sources.push(this.source);
    if(this.source.includes('ＭＳ 明朝') || retry && this.source.includes('Pending')) return Promise.resolve(this);
    if(this.source.includes('Absent')) return Promise.reject(new Error('unavailable'));
    return new Promise(resolve=>stalled.push(()=>resolve(this)));
  }
}});
const backend=new BrowserGraphics(undefined,()=>warnings++);
try {
  const start=backend.systemFontRevision, glyph=backend.glyphCacheRevision;
  check(await backend.hasFont('@MS Mincho'),'the Japanese alias should not wait for a hung English query');
  check(!await backend.hasFont('Absent'),'ordinary failure');
  check(warnings===0,'a failed or resolved query is not a timeout');
  const search={}, first=backend.hasFont('Pending',search), second=backend.hasFont('@Pending');
  check(first===second,'same family should share its pending result');
  check(!await first,'an unresolved family cannot become a positive match');
  observations.sources=sources;
  check(!await backend.hasFont('Next',search),'a slow list must not spend another second per name');
  check(await backend.hasFont('serif',search),'built-in fallbacks must survive an expired lookup');
  check(await backend.hasFont('MS Mincho',search),'previously confirmed names must remain available');
  check(sources.length===4 && !sources.some(s=>s.includes('Next')),'unexpected second lookup');
  stalled.forEach(finish=>finish());
  await Promise.resolve();
  check(!await backend.hasFont('Pending'),'late resolution changed the selected fallback');
  check(warnings===1 && start===backend.systemFontRevision,'a timeout should warn once and stay stable');
  backend.compact();
  check(start!==backend.systemFontRevision && glyph!==backend.glyphCacheRevision,'retry needs fresh widths and glyphs');
  retry=true;
  check(await backend.hasFont('Pending'),'retry should succeed after compact');
  check(!await backend.hasFont('Absent'),'retain a definitive negative result');
  check(sources.length===5,'only the unresolved family should be retried');
  const stopping=backend.hasFont('Stop');
  backend.dispose();
  const reason=await stopping.then(()=>'',String);
  check(reason.includes('disposed'),'stop must reject outstanding lookups');
  postMessage({warnings,attempts:sources.length});
} finally {backend.dispose()}
`, null)
  expect(result).toEqual({ warnings: 1, attempts: 6 })
})
