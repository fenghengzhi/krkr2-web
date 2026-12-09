import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionArchiveReader } from '../../src/backends/files/archive-reader.ts'
import { decodePlainText } from '../../src/backends/files/blob-source.ts'
import type { ArchiveReader, Resource } from '../../src/engine/ports/storage.ts'
import { prepareProject } from '../../src/engine/storage/distribution.ts'
import { discBootInput } from '../helpers/disc-boot.ts'
import { headless } from '../helpers/headless.ts'
import { HeadlessAudioBackend } from '../../src/backends/audio/headless.ts'
import { aiffReference } from '../helpers/cdda-aiff.ts'
import { AudioClock, settleAudioPages } from '../helpers/audio.ts'

// A preceding audio track occupies exactly 150 physical sectors. The game
// image starts at TRACK 02 INDEX 01, and every Mode 1 sector has a 16-byte header.
function pressing(iso: Buffer, lengths: number[], text?: { cue: Buffer; name: string }): Resource[] {
  const stride = 2352, start = 150, size = (start + iso.length / 2048) * stride
  const raw = { size, async read(offset: number, length: number) {
    assert(offset >= start * stride && offset + length <= size)
    assert(length <= 65536)
    lengths.push(length)
    const bytes = Buffer.alloc(length)
    for (let at = 0; at < length;) {
      const address = offset + at, sector = Math.floor(address / stride), inside = address % stride
      const block = Buffer.alloc(stride)
      block.fill(255, 1, 11); block[15] = 1
      const data = (sector - start) * 2048
      iso.copy(block, 16, data, data + 2048)
      const n = Math.min(stride - inside, length - at)
      block.copy(bytes, at, inside, inside + n); at += n
    }
    return bytes
  } }
  const cue = text?.cue ?? Buffer.from('FILE "pressing.bin" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 MODE1/2352\nINDEX 01 00:02:00\n')
  return [{ name: 'media/CD.cue', size: cue.length, read: async () => cue },
    { name: 'media/' + (text?.name ?? 'pressing.bin'), size, source: raw, read: async () => { throw new Error('Unexpected full disc read') } }]
}

test('the VM opens a mixed-mode pressing at its data-track INDEX and writes progress outside the disc', async (t) => {
  const iso = discBootInput(false).files[0]!.buffer, lengths: number[] = [], files = pressing(iso, lengths)
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const mount = await prepareProject(files, { mode: 'collection' }, reader, async () => {})
  assert.equal(mount.project?.bootDisc, 'media/CD.cue'); assert(lengths.length > 0)
  const suffix = '.bin" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 MODE1/2352\nINDEX 01 00:02:00\n',
    text = 'FILE "表' + suffix,
    encoded = [Buffer.from(text), Buffer.from('\ufeff' + text, 'utf16le'),
      Buffer.from('\ufeff' + text, 'utf16le').swap16(),
      Buffer.concat([Buffer.from('FILE "'), Buffer.from([0x95, 0x5c]), Buffer.from(suffix)])]
  for (const cue of encoded) {
    const resources = pressing(iso, lengths, { cue, name: '表.bin' })
    // Old callers omit the new argument and keep the production reader's
    // complete BOM/UTF-8/Shift-JIS metadata decoding, including a DBCS trail 5C.
    assert.equal(decodePlainText(cue), text)
    const oldSignature = await prepareProject(resources, { mode: 'collection' }, reader, async () => {})
    assert.deepEqual(oldSignature.project, mount.project)
    const custom: ArchiveReader = { ...reader, decodeText: undefined }
    let decoded = 0
    const injected = await prepareProject(resources, { mode: 'collection' }, custom, async () => {}, 'startup.tjs', undefined,
      (bytes) => { decoded++; assert.deepEqual(bytes, cue); return decodePlainText(bytes) })
    assert.deepEqual(injected.project, mount.project)
    assert.equal(decoded, 1)
  }
  const { session } = await headless({}, { project: mount.project })
  session.mount(mount.resources)
  try {
    const result = await session.evaluate(`(function(){
     var drive=Storages.searchCD("KRKR_STORY"),scene=Scripts.evalStorage(drive+":/Routes/開幕.tjs");
     [scene].save(System.dataPath+"disc-slot.txt");
     var locked=0;try{["changed"].save(drive+":/Routes/開幕.tjs");}catch(e){locked++;}
     return [drive,System.exePath,Storages.getFullPath("./"),Storages.getPlacedPath("startup.tjs"),System.dataPath,
      [].load(System.dataPath+"disc-slot.txt")[0],locked,Scripts.evalStorage(drive+":/Routes/開幕.tjs")].join("|");})()`)
    assert.equal(result, 'D|file://./d/discgame/|file://./d/discgame/data.xp3>|file://./d/discgame/data.xp3>startup.tjs|game://./savedata/|42|1|42')
    assert(session.exportSaves().some((file) => file.path === 'savedata/disc-slot.txt'))
  } finally { await session.stop() }
})

test('a mixed-mode disc imported with an AIFF-C audio sidecar boots the game and plays its selected track', async (t) => {
  const iso = discBootInput(false).files[0]!.buffer
  const cue = Buffer.from('FILE "pressing.bin" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 MODE1/2352\nINDEX 01 00:02:00\n' +
    'FILE "Music.AIFC" AIFF\nTRACK 03 AUDIO\nINDEX 01 00:00:00\n')
  const resources = pressing(iso, [], { cue, name: 'pressing.bin' })
  const { files, decoded } = aiffReference(), music = files.get('disc-alaw.aifc')!
  resources.push({ name: 'media/Music.AIFC', size: music.length, read: async () => music })
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const mount = await prepareProject(resources, { mode: 'collection' }, reader, async () => {})
  assert.equal(mount.project?.bootDisc, 'media/CD.cue')
  const clock = new AudioClock(), samples: number[] = []
  const audio = new HeadlessAudioBackend({ now: () => clock.now, schedule: clock.schedule },
    (left) => samples.push(...left), 44100)
  const { session } = await headless({}, { audio, project: mount.project, now: () => clock.now, schedule: clock.schedule })
  try {
    session.mount(mount.resources)
    const result = await session.evaluate(`(function(){
      var drive=Storages.searchCD("KRKR_STORY"), route=Scripts.evalStorage(drive+":/Routes/開幕.tjs");
      global.score=new CDDASoundBuffer(null);score.open(drive+":3");score.play();
      return [route,score.status,score.totalTime,score.bits].join("|");})()`)
    assert.equal(result, '42|play|3000|16')
    await settleAudioPages(audio); clock.advance(20); await session.idle()
    const reference = decoded.get('disc-alaw.aifc')!
    assert.equal(samples.length, 882)
    for (const [index, sample] of samples.entries()) assert.equal(sample, reference.readInt16LE(index * 4) / 32768)
  } finally { await session.stop() }
})

test('CUE track names use the selected disc encoding during boot and inside a game that changes its script decoder', async (t) => {
  const iso = discBootInput(false).files[0]!.buffer
  const reader = createSessionArchiveReader(); t.after(() => reader.dispose())
  const name = 'Диск.bin', prefix = 'FILE "', suffix = '" BINARY\nTRACK 01 AUDIO\nINDEX 01 00:00:00\nTRACK 02 MODE1/2352\nINDEX 01 00:02:00\n'
  const text = prefix + name + suffix
  const legacy = Buffer.concat([Buffer.from(prefix), Buffer.from('c4e8f1ea', 'hex'), Buffer.from('.bin' + suffix)])
  for (const [cue, cueEncoding, trackName] of [[legacy, 'windows-1251', name],
    [Buffer.concat([Buffer.from(prefix), Buffer.from('a3f3649f', 'hex'), Buffer.from('.bin' + suffix)]), 'windows-1250', 'Łódź.bin'],
    [Buffer.concat([Buffer.from(prefix), Buffer.from('ddf064fd72', 'hex'), Buffer.from('.bin' + suffix)]), 'windows-1254', 'İğdır.bin'],
    [Buffer.from('\ufeff' + text), 'euc-kr', name], [Buffer.from('\ufeff' + text, 'utf16le'), 'gbk', name],
    [Buffer.from('\ufeff' + text, 'utf16le').swap16(), 'shift_jis', name]] as const) {
    const files = pressing(iso, [], { cue, name: trackName })
    const mount = await prepareProject(files, { mode: 'collection', cueEncoding, scriptEncoding: 'windows-1252' }, reader, async () => {})
    assert.equal(mount.project?.bootDisc, 'media/CD.cue')
    const { session } = await headless({}, { project: mount.project, cueEncoding, scriptEncoding: 'windows-1252' })
    session.mount(mount.resources)
    try {
      assert.equal(await session.evaluate('(Scripts.textEncoding="SJIS",Storages.searchCD("KRKR_STORY"))'), 'D')
      assert.equal(await session.evaluate('Scripts.evalStorage("D:/Routes/開幕.tjs")'), '42')
      assert.equal(session.snapshot().cueEncoding, cueEncoding)
    } finally { await session.stop() }
  }
  const wrong = pressing(iso, [], { cue: legacy, name })
  await assert.rejects(prepareProject(wrong, { mode: 'auto', executable: 'media/CD.cue', cueEncoding: 'utf-8' },
    reader, async () => {}), TypeError)
})
