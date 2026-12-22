import assert from 'node:assert/strict'
import test from 'node:test'
import { Scenario } from '../../src/engine/kag/scenario.ts'

test('KAG call addresses distinguish an absent label, a bare marker, and a repeated page name', () => {
  const chapter = new Scenario('chapter.ks', ';intro\n\t*gate|First\n@read\n*\n@call\n*|Second\n*gate|Third\n@end\n')
  assert.equal(chapter.lines.length, 8)
  assert.deepEqual(chapter.returnAddress(0), { label: '', offset: 0 })
  assert.deepEqual(chapter.returnAddress(1), { label: '', offset: 1 })
  assert.deepEqual(chapter.returnAddress(3), { label: '*gate', offset: 2 })
  assert.deepEqual(chapter.returnAddress(4), { label: '', offset: 1 })
  assert.deepEqual(chapter.returnAddress(5), { label: '', offset: 2 })
  assert.deepEqual(chapter.returnAddress(6), { label: '*gate:2', offset: 1 })
  assert.deepEqual(chapter.returnAddress(8), { label: '*gate:3', offset: 2 })
  assert.equal(chapter.find('*gate:2'), 5)
  assert.equal(chapter.find('*gate:3'), 6)
  assert.throws(() => chapter.find('*'), { tvpMessage: { id: 'TVPKAGLabelNotFound', args: ['chapter.ks', '*'] } })
})

test('every return in a long chapter uses the strictly preceding marker, including after rewind', () => {
  const lines: string[] = [], addresses: { label: string; offset: number }[] = []
  let label = '', marker = 0
  // Build the expected positions forward while writing the story, then
  // visit them in both directions using the same cached scenario.
  for (let page = 0; page < 128; page++) {
    const name = '*page' + page
    for (let repeat = 0; repeat < 3; repeat++) {
      addresses.push({ label, offset: lines.length - marker })
      marker = lines.length
      label = repeat ? name + ':' + (repeat + 1) : name
      lines.push(repeat === 1 ? '*|another choice' : name)
      for (let line = 0; line < (page * 17 + repeat) % 131; line++) {
        addresses.push({ label, offset: lines.length - marker })
        lines.push(line % 2 ? 'Dialogue' : ';comment')
      }
    }
  }
  addresses.push({ label, offset: lines.length - marker })
  const chapter = new Scenario('long.ks', lines.join('\r\n'))
  for (let index = 0; index <= lines.length; index++) {
    const backwards = lines.length - index
    assert.deepEqual(chapter.returnAddress(index), addresses[index])
    assert.deepEqual(chapter.returnAddress(backwards), addresses[backwards])
  }
})

test('a bare marker cannot supply the name omitted by the first page, even on a second lookup', () => {
  const chapter = new Scenario('missing.ks', '*\n*|route\n@call\n')
  for (let attempt = 0; attempt < 2; attempt++)
    assert.throws(() => chapter.returnAddress(3), { tvpMessage: { id: 'TVPKAGCannotOmmitFirstLabelName', args: [] } })
})
