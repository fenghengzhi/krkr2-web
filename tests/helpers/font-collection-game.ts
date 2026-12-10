import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const members = [
  { file: 'latin.ttf', reference: 'latin-reference.bin', family: 'Selection Latin',
    sha256: 'e8c273fc26ebeea9be1d174322682aa32202aa58a4d663b8cd63f6f09436f88d' },
  { file: 'mono.ttf', reference: 'mono-reference.bin', family: 'Selection Mono',
    sha256: 'f56c6487666354e5f6345fa3b3850ffd58d00ed93660718326896aa8e6e2d48b' },
  { file: 'latin-bold.ttf', reference: 'bold-reference.bin', family: 'Selection Latin',
    sha256: '5552839cc0c7a88920a412eab00bcf50ed0c46e557749d0e7a7e3032c1be44d1' },
] as const
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const utf16be = (text: string) => Buffer.from(text, 'utf16le').swap16()
// A Windows typeface can have family names in several languages. Only the
// regular Latin member carries translations; its bold member is still part
// of the same family. Keep standalone reference fonts byte-for-byte intact.
const translations = [
  [[1, 0x411, utf16be('物語ゴシック')], [3, 0x804, Buffer.from('bcf2cce5', 'hex')]],
  [[2, 0x411, utf16be('物語等幅')], [4, 0x404, Buffer.from('a4a4a4e5', 'hex')],
    [5, 0x412, Buffer.from('c7d1b1db', 'hex')], [5, 0x412, Buffer.from('8141', 'hex')]],
  [],
] as const
function addFamilyNames(table: Buffer, additions: readonly (readonly [number, number, Buffer])[]) {
  if (table.readUInt16BE(0) !== 0) throw new Error('Expected version zero authored name table')
  const count = table.readUInt16BE(2), storage = table.readUInt16BE(4),
    records = Array.from({ length: count }, (_, i) => table.subarray(6 + 12 * i, 18 + 12 * i)),
    strings = [table.subarray(storage)]
  let offset = strings[0]!.length
  for (const [encoding, language, bytes] of additions) {
    const record = Buffer.alloc(12)
    for (const [i, value] of [3, encoding, language, 1, bytes.length, offset].entries()) record.writeUInt16BE(value, i * 2)
    records.push(record); strings.push(bytes); offset += bytes.length
  }
  records.sort((a, b) => a.compare(b, 0, 8, 0, 8))
  const header = Buffer.alloc(6)
  header.writeUInt16BE(records.length, 2); header.writeUInt16BE(6 + 12 * records.length, 4)
  return Buffer.concat([header, ...records, ...strings])
}

/** Independent TTC 1.0 assembly: copy the authored SFNTs without sharing
 * tables, relocate every table offset from its standalone origin to the
 * collection origin, and zero the collection head checksumAdjustment. */
export async function fontCollectionFiles(alternateLatinName?: string) {
  const fonts = await Promise.all(members.map(async (member) => {
    const bytes = await readFile(new URL('../fixtures/font-selection/' + member.file, import.meta.url))
    if (sha(bytes) !== member.sha256) throw new Error('Authored collection member changed: ' + member.file)
    return bytes
  }))
  let length = 12 + fonts.length * 4
  const offsets = fonts.map((bytes) => { const at = length; length += (bytes.length + 3) & ~3; return at }),
    prefix = Buffer.alloc(length), nameTables: Buffer[] = []
  prefix.write('ttcf'); prefix.writeUInt32BE(0x00010000, 4); prefix.writeUInt32BE(fonts.length, 8)
  for (const [index, bytes] of fonts.entries()) {
    const base = offsets[index]!
    if (bytes.length < 12 || bytes.readUInt32BE(0) !== 0x00010000) throw new Error('Expected authored TrueType SFNT')
    const count = bytes.readUInt16BE(4)
    if (12 + count * 16 > bytes.length) throw new Error('Truncated authored SFNT directory')
    prefix.writeUInt32BE(base, 12 + index * 4); bytes.copy(prefix, base)
    for (let i = 0; i < count; i++) {
      const entry = 12 + i * 16, offset = bytes.readUInt32BE(entry + 8), size = bytes.readUInt32BE(entry + 12)
      if (offset + size > bytes.length) throw new Error('Authored font table exceeds its SFNT')
      const tag = bytes.toString('ascii', entry, entry + 4)
      prefix.writeUInt32BE(base + offset, base + entry + 8)
      if (tag === 'name' && translations[index]!.length) {
        const additions: readonly (readonly [number, number, Buffer])[] = index === 0 && alternateLatinName ?
          [...translations[index]!, [1, 0x40c, utf16be(alternateLatinName)]] : translations[index]!
        const table = addFamilyNames(bytes.subarray(offset, offset + size), additions)
        const padded = Buffer.alloc((table.length + 3) & ~3)
        table.copy(padded)
        let checksum = 0
        for (let at = 0; at < padded.length; at += 4) checksum = (checksum + padded.readUInt32BE(at)) >>> 0
        prefix.writeUInt32BE(checksum, base + entry + 4)
        prefix.writeUInt32BE(length, base + entry + 8)
        prefix.writeUInt32BE(table.length, base + entry + 12)
        nameTables.push(padded); length += padded.length
      } else if (tag === 'head') {
        if (size < 12) throw new Error('Truncated authored font head')
        prefix.writeUInt32BE(0, base + offset + 8)
      }
    }
  }
  const collection = Buffer.concat([prefix, ...nameTables])
  return {
    files: { 'dialogue.ttc': collection, ...Object.fromEntries(members.map((member, i) => [member.reference, fonts[i]!])) },
    evidence: { collection: { bytes: collection.length, sha256: sha(collection), offsets },
      members: members.map((member, index) => ({ ...member, index, bytes: fonts[index]!.length })),
      scope: 'Project-authored SFNTs only. Reference .bin files are opened explicitly and are not catalog candidates.' },
  }
}

export const fontCollectionCases = [
  { face: 'Selection Latin', bold: false, file: false, width: 20, reference: 0 },
  { face: 'Selection Mono', bold: false, file: false, width: 28, reference: 1 },
  { face: 'Selection Latin', bold: true, file: false, width: 36, reference: 2 },
  { face: 'Selection Latin', bold: false, file: false, width: 20, reference: 0 },
  { face: 'dialogue.ttc', bold: false, file: true, width: 20, reference: 0 },
  { face: 'Selection Mono', bold: false, file: false, width: 28, reference: 1 },
  { face: '物語ゴシック,Selection Mono', bold: false, file: false, width: 20, reference: 0 },
  { face: '简体', bold: true, file: false, width: 36, reference: 2 },
  { face: '中文', bold: false, file: false, width: 28, reference: 1 },
  { face: '物語等幅', bold: false, file: false, width: 28, reference: 1 },
  { face: '갂', bold: false, file: false, width: 28, reference: 1 },
  { face: '한글', bold: false, file: false, width: 28, reference: 1 },
] as const
export const fontCollectionLists = {
  all: 'Selection Latin|Selection Mono|@Selection Mono',
  horizontal: 'Selection Latin|Selection Mono',
  fixed: 'Selection Mono|@Selection Mono',
  fileCharset: 'Selection Latin',
} as const

export const fontCollectionGameSource = '\ufeff' + String.raw`
System.exitOnWindowClose=false;
var collectionPhase=0,collectionWidths=[],collectionFaces=${JSON.stringify(fontCollectionCases.map((row) => row.face))},
 collectionBold=${JSON.stringify(fontCollectionCases.map((row) => row.bold))},collectionFiles=${JSON.stringify(fontCollectionCases.map((row) => row.file))};
var collectionWindow=new Window();collectionWindow.caption="Click below to change collection face";collectionWindow.setInnerSize(480,100);
var collectionRoot=new Layer(collectionWindow,null);collectionRoot.setSize(480,100);collectionRoot.cached=true;
collectionRoot.fillRect(0,0,480,100,0xff000000);collectionWindow.add(collectionRoot);
var collectionText=new Layer(collectionWindow,collectionRoot),collectionLatin=new Layer(collectionWindow,collectionRoot),
 collectionMono=new Layer(collectionWindow,collectionRoot),collectionHeavy=new Layer(collectionWindow,collectionRoot),
 collectionPanels=[collectionText,collectionLatin,collectionMono,collectionHeavy];
for(var i=0;i<4;i++){
 var panel=collectionPanels[i];collectionWindow.add(panel);panel.setPos(i*120,0,120,60);panel.type=ltOpaque;
 panel.font.height=20;panel.fillRect(0,0,120,60,0xff000000);panel.visible=true;
}
collectionText.font.face="Selection Latin";
var collectionAll=collectionText.font.getList(fsfTrueTypeOnly).join("|"),
 collectionHorizontal=collectionText.font.getList(fsfTrueTypeOnly|fsfNoVertical).join("|"),
 collectionFixed=collectionText.font.getList(fsfTrueTypeOnly|fsfFixedPitch).join("|");
Debug.message("collection-list:"+collectionAll+";"+collectionHorizontal+";"+collectionFixed);
var collectionReferences=["latin-reference.bin","mono-reference.bin","bold-reference.bin"];
for(var i=0;i<3;i++){
 var panel=collectionPanels[i+1];panel.font.face=collectionReferences[i];panel.font.faceIsFileName=true;
 // The bold reference already has the authored physical style; do not add
 // synthetic emboldening to the independent standalone reference.
 panel.font.bold=false;panel.drawText(8,8,"AA",0xffffff,255,false);
}
function collectionDraw(){
 collectionText.font.face=collectionFaces[collectionPhase];collectionText.font.faceIsFileName=collectionFiles[collectionPhase];
 collectionText.font.bold=collectionBold[collectionPhase];collectionText.fillRect(0,0,120,60,0xff000000);
 collectionText.drawText(8,8,"AA",0xffffff,255,false);
 var width=collectionText.font.getTextWidth("AA");collectionWidths.add(width);
 collectionRoot.fillRect(0,60,480,40,width==20?0xff207040:width==28?0xff405090:0xff804020);
 collectionRoot.update();collectionWindow.update();
 if(collectionFiles[collectionPhase])Debug.message("collection-file-charset:"+collectionText.font.getList(fsfTrueTypeOnly|fsfSameCharSet).join("|"));
 Debug.message("collection-face:"+collectionPhase+":"+width+":"+collectionText.font.face+":"+int(collectionText.font.bold)+":"+int(collectionText.font.faceIsFileName));
}
collectionRoot.onClick=function(){
 if(global.collectionPhase+1<global.collectionFaces.count){global.collectionPhase++;global.collectionDraw();}
 else {
  var font=global.collectionText.font;
  var filter=font.getList(fsfTrueTypeOnly|fsfSameCharSet).join("|");
  var chosen=font.doUserSelect(fsfTrueTypeOnly|fsfNoVertical,"Dialogue font","Select a family","AA");
  Debug.message("collection-choice:"+int(chosen)+":"+font.face+":"+filter);
 }
};
collectionDraw();collectionWindow.visible=true;collectionWindow.update();
`

export function fontCollectionFrameMismatch(data: Uint8Array, width: number, height: number, phase: number): unknown | null {
  if (width !== 480 || height !== 100 || data.length !== width * height * 4) return { width, height, bytes: data.length }
  const expected = fontCollectionCases[phase]!, offset = (expected.reference + 1) * 120, different = [false, false, false]
  let ink = 0
  for (let y = 0; y < 60; y++) for (let x = 0; x < 120; x++) for (let c = 0; c < 4; c++) {
    const at = (y * width + x) * 4 + c
    if (data[at] !== data[at + offset * 4]) return { x, y, channel: c, actual: data[at], expected: data[at + offset * 4] }
    if (c === 0 && data[at] === 255) ink++
    different[0] ||= data[at + 120 * 4] !== data[at + 240 * 4]
    different[1] ||= data[at + 120 * 4] !== data[at + 360 * 4]
    different[2] ||= data[at + 240 * 4] !== data[at + 360 * 4]
  }
  if (ink < 200 || different.some((value) => !value)) return { ink, different }
  const color = expected.reference === 0 ? [32, 112, 64, 255] : expected.reference === 1 ? [64, 80, 144, 255] : [128, 64, 32, 255]
  for (let y = 60; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 4; c++)
    if (data[(y * width + x) * 4 + c] !== color[c]) return { x, y, channel: c, actual: data[(y * width + x) * 4 + c], expected: color[c] }
  return null
}
