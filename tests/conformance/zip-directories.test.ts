import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { directoryMember, distributionZip, member } from '../helpers/deflated-distribution.ts'
import { centralRecords, openZip } from '../helpers/zip-fixtures.ts'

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
