import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { legacyNameDecoder } from '../../src/backends/files/text-decoder.ts'
import { FontCatalog } from '../../src/engine/graphics/font-catalog.ts'
import { FontService, type NamedFontFace } from '../../src/engine/graphics/fonts.ts'
import type { FontSpec } from '../../src/engine/ports/graphics.ts'
import { readFontMetadata } from '../../src/formats/font/metadata.ts'
import { fontCollectionFiles } from '../helpers/font-collection-game.ts'

const fixture = new URL('../fixtures/font-selection/collection.ttc', import.meta.url)
const font: FontSpec = { face: 'Selection Mono', height: 20, angle: 0,
  bold: false, italic: false, strikeout: false, underline: false }

test('localized family lookup follows its collection style group and a distinct primary family keeps its name', async () => {
  const altered = (await fontCollectionFiles('Selection Mono')).files['dialogue.ttc']
  const makeFile = (bytes: Buffer) => ({ name: 'Story.ttc', size: bytes.length, read: async () => bytes })
  let file = makeFile(altered), names = new Map<string, NamedFontFace[]>()
  const catalog = new FontCatalog({ nameDecoder: legacyNameDecoder, files: () => [file], resolve: () => file, bind: (map) => { names = map },
    check() {}, yield: async () => {}, warn: (message) => { throw new Error(message) }, wait: (work) => work })
  await catalog.prepare()
  assert.deepEqual(names.get('selection mono')!.map((f) => f.faceIndex), [1])
  assert.deepEqual(names.get('简体')!.map((f) => [f.faceIndex, f.bold]), [[0, false], [2, true]])
  assert.deepEqual(names.get('@物語等幅')!.map((f) => f.faceIndex), [1])
  assert.equal(catalog.displayFamily('@中文'), '@Selection Mono')
  assert.equal(catalog.charset({ ...font, face: '한글' }), 128)
  file = makeFile(await readFile(fixture)); await catalog.prepare()
  assert.equal(names.has('简体'), false)
  assert.equal(catalog.displayFamily('@中文'), '@中文')
  assert.equal(catalog.charset({ ...font, face: '한글' }), undefined)
})

test('a one-font embedding uses independent collection members across catalog refresh, direct filenames and cache release', async () => {
  const bytes = await readFile(fixture), file = { name: 'dialogue.otc', size: bytes.length, read: async () => bytes }
  const opened: string[] = [], released: string[] = []
  const fonts = new FontService(() => file, {
    decode: async () => { throw new Error('unexpected image') }, text: () => { throw new Error('unexpected raster') },
    async loadFont(bytes) {
      const { family } = await readFontMetadata({ size: bytes.length,
        read: async (at, size) => bytes.subarray(at, at + size) }, legacyNameDecoder)
      opened.push(family)
      return { face: family, dispose() { released.push(family) } }
    },
    measure: (_text, spec) => ({ width: spec.face === 'Selection Mono' ? 14 : 10, height: spec.height }),
  }, async (work) => {
    let step = work.next()
    while (!step.done) step = work.next()
    return step.value
  })
  const catalog = new FontCatalog({ nameDecoder: legacyNameDecoder, files: () => [file], resolve: () => file, bind: (names) => fonts.registerNamed(names),
    check() {}, yield: async () => {}, warn: (text) => { throw new Error(text) }, wait: (work) => work })
  try {
    await catalog.prepare()
    assert.deepEqual(catalog.list(8, font).map((face) => face.name), ['Selection Latin', 'Selection Mono', '@Selection Mono'])
    for (const [request, width] of [[font, 14], [{ ...font, face: file.name, faceIsFileName: true }, 10],
      [{ ...font, face: 'Selection Latin' }, 10], [{ ...font, face: '@Selection Mono' }, 14]] as const)
      assert.equal((await fonts.measure('A', request)).width, width)
    await catalog.prepare()
    assert.equal((await fonts.measure('A', font)).width, 14)
    assert.deepEqual(opened, ['Selection Mono', 'Selection Latin'])
    fonts.compact()
    assert.deepEqual(released.slice().sort(), opened.slice().sort())
    assert.equal((await fonts.measure('A', font)).width, 14)
  } finally { fonts.dispose() }
  assert.deepEqual(released.slice().sort(), opened.slice().sort())
})
