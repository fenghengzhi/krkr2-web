import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { readZipIndex } from '../../src/formats/zip/archive.ts'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { centralRecords, openZip, zipCodecs } from '../helpers/zip-fixtures.ts'

const indexZip = (bytes: Uint8Array) => readZipIndex({ size: bytes.length,
  read: async (offset, length) => bytes.slice(offset, offset + length) }, zipCodecs)

test('a normal Python ZIP directory writer includes ./ without blocking its game files', async () => {
  // The standard library writes the current directory's real metadata as
  // './'. It does not walk or copy the repository. File bodies are authored
  // here independently of the product ZIP reader and its fixture writer.
  const bytes = execFileSync('python3', ['-c', `import io, sys, zipfile
output = io.BytesIO()
with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
    archive.write('.', '.')
    archive.writestr('./startup.tjs', 'Scripts.evalStorage("Scenes/Chapter.tjs")')
    archive.writestr('./Scenes/', b'')
    archive.writestr('./Scenes/Chapter.tjs', '6 * 7')
    archive.writestr('./Empty.dat', b'')
sys.stdout.buffer.write(output.getvalue())
`], { maxBuffer: 1024 * 1024 })
  const originalNames = centralRecords(bytes).records.map(record => record.name)
  assert.deepEqual(originalNames, ['./', './startup.tjs', './Scenes/', './Scenes/Chapter.tjs', './Empty.dat'])
  const files = await openZip(bytes)
  assert.deepEqual(files.map(file => file.name), ['startup.tjs', 'Scenes/Chapter.tjs', 'Empty.dat'])
  assert.equal(Buffer.from(await files[0]!.read()).toString(), 'Scripts.evalStorage("Scenes/Chapter.tjs")')
  assert.equal(Buffer.from(await files[1]!.read()).toString(), '6 * 7')
  assert.equal((await files[2]!.read()).length, 0)
  const index = await indexZip(bytes)
  assert.deepEqual(index.directories, ['Scenes'])
  assert.deepEqual(index.entries.map(file => file.name), files.map(file => file.name))
})

test('ZIP indices preserve explicit empty slot directories independently of ordinary empty files and compatibility file arrays', async () => {
  const bytes = distributionZip([
    directoryMember('./'), directoryMember('./Release/Savedata/Slot01/'),
    directoryMember('Release\\Logs', false), directoryMember('Release/Savedata/Slot01/'),
    member('Release/startup.tjs', '42'), member('Release/empty.dat', ''),
    // A Unix link and a regular file with a separator are not actual folders.
    { ...directoryMember('Release/link/'), attributes: ((0xa1ff << 16) | 0x10) >>> 0 },
    { ...directoryMember('Release/not-a-directory/'), attributes: (0x81a4 << 16) >>> 0 },
  ]), index = await indexZip(bytes), files = await openZip(bytes)
  assert.deepEqual(index.directories, ['Release/Savedata/Slot01', 'Release/Logs'])
  assert.deepEqual(index.entries.map(file => file.name), ['Release/startup.tjs', 'Release/empty.dat'])
  assert.deepEqual(Object.keys(files), ['0', '1'], 'The existing readZip file-array API gains no metadata members')
  assert.equal(Buffer.from(await index.entries[0]!.read()).toString(), '42')
  assert.equal((await index.entries[1]!.read()).length, 0)
  assert.deepEqual((await indexZip(distributionZip([directoryMember('Only/Empty/')]))).entries, [])
})

test('relative root directories respect ZIP directory attributes without accepting empty file names', async () => {
  const body = member('./Release/startup.tjs', '42')
  for (const root of [
    directoryMember('./'), directoryMember('.', false),
    { ...directoryMember('.'), attributes: (0x41ed << 16) >>> 0 },
    { ...directoryMember('././'), attributes: 0, madeBy: 20 },
  ]) {
    const files = await openZip(distributionZip([root, directoryMember('./Release/'), body]))
    assert.deepEqual(files.map(file => file.name), ['Release/startup.tjs'])
    assert.equal(Buffer.from(await files[0]!.read()).toString(), '42')
  }
  // These names still have their existing meanings: absolute/parent paths
  // and ordinary files cannot identify the relative import-root directory.
  for (const root of [
    directoryMember('/'), directoryMember('../'), directoryMember('Release/../'),
    member('.', ''), member('./', 'ordinary text'),
    { ...directoryMember('./'), attributes: (0x81a4 << 16) >>> 0 },
    { ...directoryMember('.'), attributes: (0xa1ff << 16) >>> 0 },
  ]) await assert.rejects(openZip(distributionZip([root, body])), /path|root/)
})
