import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { waveMaskCases } from '../helpers/wave-speaker-mask.ts'

assert.equal(process.env.GITHUB_ACTIONS, 'true')
assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted')
const root = resolve('out/ci/wave-speaker-mask-reference')
const read = (file: string) => readFileSync(resolve(root, file))
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const inputs = JSON.parse(read('comparison.json').toString('utf8')) as {
  complete: boolean
  results: { name: string; matched: boolean; inputSha256: string; referenceSha256: string; channelLayout: string }[]
}
const results: { name: string; matched: boolean; error?: string; [key: string]: unknown }[] = []
const persist = (complete: boolean) => writeFileSync(resolve(root, 'disc-layout.json'), JSON.stringify({
  commit: process.env.GITHUB_SHA, run: process.env.GITHUB_RUN_ID, complete, results,
  scope: 'Each extent uses the FFmpeg stereo output of its own authored WAVE. The 75 Hz cuts are applied independently to those outputs.',
}, null, 2) + '\n')
function recording(name: string) {
  const row = inputs.results.find(item => item.name === name)
  assert(row?.matched, 'Missing verified WAVE recording ' + name)
  const bytes = read(name + '.wav'), reference = read(name + '.f32le')
  assert.equal(digest(bytes), row.inputSha256)
  assert.equal(digest(reference), row.referenceSha256)
  assert.equal(reference.length, 32000 * 8)
  return { bytes, reference, layout: row.channelLayout }
}

persist(false)
for (const [i, entry] of waveMaskCases.entries()) {
  const next = waveMaskCases[(i + 2) % waveMaskCases.length]!, name = entry.name + '-to-' + next.name
  try {
    const a = recording(entry.name), b = recording(next.name), source = Buffer.concat([a.bytes, b.bytes])
    // At 8 kHz, 60 CD sectors are exactly 6400 samples. Keep the first
    // file after that point and the recorded INDEX 00 of the second file.
    const expected = Buffer.concat([a.reference.subarray(6400 * 8), b.reference.subarray(0, 6400 * 8)])
    const track = await openCddaPcmSource({ size: source.length,
      async read(at, length) { return source.subarray(at, at + length) } }, { parts: [
      { kind: 'file', offset: 0, size: a.bytes.length, startFrame: 60, encoding: 'encoded' },
      { kind: 'file', offset: a.bytes.length, size: b.bytes.length, startFrame: 0, endFrame: 60, encoding: 'encoded' },
    ] }, {}, openPortablePcmSource)
    const output = Buffer.alloc(expected.length)
    try {
      assert.equal(track.info.sampleCount, 32000)
      assert.equal(track.info.channels, 2)
      assert.equal(track.info.speakerMask, undefined)
      for (const [at, count] of [[0, 8191], [8191, 16926], [25117, 6883]]) {
        const planes = await track.read(at, count)
        for (let frame = 0; frame < count; ++frame) for (let channel = 0; channel < 2; ++channel)
          output.writeFloatLE(planes[channel]![frame]!, (at + frame) * 8 + 4 * channel)
      }
    } finally { await track.close() }
    writeFileSync(resolve(root, 'disc-' + name + '.f32le'), output)
    let maximumError = 0, differences = 0
    for (let offset = 0; offset < expected.length; offset += 4) {
      const error = Math.abs(output.readFloatLE(offset) - expected.readFloatLE(offset))
      if (!(error <= 2 ** -23)) ++differences
      maximumError = Math.max(maximumError, error)
    }
    results.push({ name, layouts: [a.layout, b.layout], frames: 32000, boundary: 25600, channels: 2,
      outputSha256: digest(output), referenceSha256: digest(expected), differences, maximumError, matched: differences === 0 })
  } catch (error) { results.push({ name, matched: false, error: String(error) }) }
  persist(false)
}
const complete = inputs.complete && results.length === waveMaskCases.length && results.every(item => item.matched)
persist(complete)
assert(complete, 'Missing or differing CD speaker reference')
