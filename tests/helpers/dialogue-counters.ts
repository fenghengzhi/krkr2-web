import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import type { WasmManifest, WasmVariant } from '../../src/backends/script/tjs-wasm/module.ts'

// Interpose only at the verified module factory. Count calls without reading
// the VM, changing any script, or adding a timer to the game Worker. The
// control pass can omit the optional imports and packed snapshot export.
export async function observeCells(page: Page, backend: WasmVariant, enabled: () => boolean) {
  const metadata = JSON.parse(await readFile('.generated/wasm/manifest.json', 'utf8')) as WasmManifest
  const pin = metadata.variants[backend]!.mjs
  let original: Buffer | undefined
  await page.context().route(url => url.pathname === '/wasm/' + pin.file, async route => {
    const url = new URL(route.request().url())
    if (url.searchParams.has('cells-original')) {
      if (!original) throw new Error('Missing game module')
      return route.fulfill({ body: original, contentType: 'text/javascript' })
    }
    const response = await route.fetch(), body = await response.body()
    if (!response.ok() || body.length !== pin.bytes || createHash('sha256').update(body).digest('hex') !== pin.sha256)
      throw new Error('Game kernel differs from the build manifest')
    original = body
    url.searchParams.set('cells-original', '1')
    await route.fulfill({ contentType: 'text/javascript', body: `
import factory from ${JSON.stringify(url.href)};
export default async function(options){
 const read=options.immediateInteger, state=options.immediateState, width=options.immediateWidth, draw=options.immediateText,
       proof=self.__dialogue={enabled:${enabled()},units:0,layers:0,fonts:0,readers:0,widthRequests:0,widths:0,drawRequests:0,draws:0,
         timerRequests:0,timerZeros:0,snapshots:0,hostCalls:0,yields:0};
 const kernel=await factory({...options,
 hostCall:(...args)=>{proof.hostCalls++;return options.hostCall(...args)},
 onYield:(...args)=>{proof.yields++;return options.onYield(...args)},
 immediateInteger:proof.enabled?(...args)=>{
   const value=read(...args);
   if(!args[4] && args[5]>0 && Number.isSafeInteger(value))proof.units++;
   // Numeric zero is also used by KAG.step. Only Events.set has ten units.
   if(args[2]===10 && !args[4] && args[5]===0){
     proof.timerRequests++;
     if(value===1)proof.timerZeros++;
   }
   return value;
 }:undefined,immediateWidth:proof.enabled?(...args)=>{
   proof.widthRequests++;
   const value=width(...args);
   if(Number.isSafeInteger(value))proof.widths++;
   return value;
 }:undefined,immediateText:proof.enabled?(...args)=>{
   proof.drawRequests++;
   const hit=draw(...args);
   if(hit)proof.draws++;
   return hit;
 }:undefined,immediateState:proof.enabled?(vm,kind,id)=>{
   const token=state(vm,kind,id);
   if(token && (kind===1 || kind===2))proof[kind===1?'layers':'fonts']++;
   if(token && kind===5)proof.readers++;
   return token;
 }:undefined});
 const pack=kernel._krkr_data_scalar_words;
 kernel._krkr_data_scalar_words=proof.enabled?(...args)=>{
   const pointer=pack(...args);
   if(pointer)proof.snapshots++;
   return pointer;
 }:undefined;
 return kernel;
}` })
  })
}
