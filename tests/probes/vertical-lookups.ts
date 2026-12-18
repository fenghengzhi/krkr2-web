import { mkdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { readVerticalSubstitutions } from '../../src/formats/font/vertical-substitutions.ts'
import { lookupCases, lookupFont } from '../helpers/vertical-lookups.ts'

const directory = 'out/ci/vertical-lookups'
mkdirSync(directory, { recursive: true })
const cases = lookupCases.map(kind => {
  const file = kind + '.ttf', data = lookupFont(kind), layout = readVerticalSubstitutions(data)
  if (!layout || layout.feature !== 'vert') throw new Error('Missing vertical feature in ' + file)
  writeFileSync(directory + '/' + file, data)
  // Native shaping will supply the nominal glyphs from the actual cmap.
  return { kind, file, sha256: createHash('sha256').update(data).digest('hex'),
    substitutions: Array.from({ length: 11 }, (_, glyph) => layout.substitute(glyph)) }
})
writeFileSync(directory + '/web.json', JSON.stringify({ commit: process.env.GITHUB_SHA, cases }, null, 2))
