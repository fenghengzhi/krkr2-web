import assert from 'node:assert/strict'
import test from 'node:test'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import type { CddaPcmPart } from '../../src/engine/ports/cdda.ts'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings } from '../../src/engine/ports/audio.ts'
import { speakerWave } from '../helpers/wave-speakers.ts'
import { waveMaskCases } from '../helpers/wave-speaker-mask.ts'
import { wave } from '../helpers/audio.ts'

function track(files: readonly Uint8Array[], preEmphasis = false, gap = 0) {
  const joined = Buffer.concat(files), parts: CddaPcmPart[] = []
  let offset = 0
  const flags = preEmphasis ? { preEmphasis: true as const } : {}
  for (const file of files) {
    if (offset && gap) parts.push({ kind: 'silence', frames: gap, ...flags })
    parts.push({ kind: 'file', offset, size: file.length, encoding: 'encoded', startFrame: 0, ...flags })
    offset += file.length
  }
  return openCddaPcmSource({ size: joined.length, async read(at, bytes) {
    assert(at >= 0 && bytes <= 65536 && at + bytes <= joined.length)
    return joined.subarray(at, at + bytes)
  } }, { parts }, {}, openPortablePcmSource)
}

test('a uniform disc track keeps raw planes and declared speakers all the way into the mixer', async () => {
  for (const entry of waveMaskCases) {
    const wav = speakerWave([entry.row], { mask: entry.mask, frames: 36 })
    const source = await track([wav, wav]), mixer = new AudioMixer(1000)
    try {
      assert.equal(source.info.channels, entry.row.length, entry.name)
      assert.equal(source.info.speakerMask, entry.mask, entry.name)
      assert.equal(source.info.sampleCount, 72)
      const data = await source.read(0, 72)
      assert.deepEqual(data.map(plane => plane[36]), entry.row, entry.name)
      mixer.command({ op: 'load', id: 1, kind: 'cdda', settings: defaultSoundSettings(),
        asset: { ...source.info, kind: 'pcm', data } })
      mixer.command({ op: 'play', id: 1 })
      const left = new Float32Array(60), right = new Float32Array(60)
      mixer.render(left, right)
      assert.deepEqual([...left], Array(60).fill(Math.fround(entry.stereo[0])), entry.name)
      assert.deepEqual([...right], Array(60).fill(Math.fround(entry.stereo[1])), entry.name)
    } finally { mixer.command({ op: 'shutdown' }); await source.close() }
  }
})

test('a change of speaker identity alone switches the same four planes from center dialogue to quad', async () => {
  const frames = 8193, tone = [[0, 0, .5, 0]]
  for (const mask of [0x33, undefined]) {
    const source = await track([speakerWave(tone, { mask: 0x107, frames }), speakerWave(tone, { mask, frames })])
    try {
      assert.equal(source.info.channels, 2)
      assert.equal(source.info.speakerMask, undefined)
      const center = Math.fround(.35355339)
      for (const [start, count] of [[0, 2 * frames], [frames - 5, 20], [frames + 1, 50], [0, 3]]) {
        const [l, r] = await source.read(start, count)
        assert.deepEqual([...l], Array(count).fill(center))
        assert.deepEqual([...r], Array.from({ length: count }, (_, i) => start + i < frames ? center : 0))
      }
    } finally { await source.close() }
  }
})

test('mixed mono speaker tags and ordinary stereo are routed by extent with no neighboring samples', async () => {
  const source = await track([speakerWave([[.5]], { mask: 1, frames: 2 }),
    speakerWave([[.25]], { mask: 2, frames: 2 }), speakerWave([[.125]], { frames: 2 }),
    speakerWave([[-.5, -.25]], { frames: 2 })])
  try {
    assert.deepEqual((await source.read(0, 8)).map(plane => [...plane]),
      [[.5, .5, 0, 0, .125, .125, -.5, -.5], [0, 0, .25, .25, .125, .125, -.25, -.25]])
  } finally { await source.close() }
})

test('de-emphasis across a mixed-layout pregap agrees with a stereo master on continuous reads and cold seeks', async () => {
  const rate = 44100, frames = 37 * 588, gap = 588
  const input = [speakerWave([[0, 0, 0, .5]], { mask: 0x107, rate, frames }),
    speakerWave([[-.125, .375, .75]], { mask: 0xb, rate, frames })]
  const master = wave(Array.from({ length: 2 * (frames * 2 + gap) }, (_, i) => i < frames * 2
    ? .25 : i < (frames + gap) * 2 ? 0 : i % 2 ? .375 : -.125), rate, 2)
  const source = await track(input, true, 1), reference = await track([master], true)
  try {
    assert.equal(source.info.sampleCount, 2 * frames + gap)
    const expected = await reference.read(0, 2 * frames + gap)
    for (const [at, count] of [[0, 8192], [8192, frames - 8192 + 4], [frames + 4, frames + gap - 4],
      [frames + gap + 2, 60], [frames - 7, gap + 90], [0, 65536]]) {
      const actual = await source.read(at, count)
      assert.deepEqual(actual, expected.map(plane => plane.subarray(at, at + count)), 'at ' + at)
    }
  } finally { await Promise.all([source.close(), reference.close()]) }
})
