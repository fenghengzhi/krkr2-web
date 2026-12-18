import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { decodePortableAudio } from '../../src/backends/audio/decode.ts'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { loadVorbisChain } from '../helpers/vorbis-chain.ts'
import { loadVorbisSpeakers, mixVorbisReference, vorbisSpeakerCases } from '../helpers/vorbis-speakers.ts'

function difference(actual: Float32Array[], start: number, expected: Float32Array[]) {
  let maximum = 0, squares = 0
  for (const [channel, plane] of expected.entries()) {
    for (const [offset, value] of plane.entries()) {
      const delta = Math.abs(value - actual[channel]![start + offset]!)
      if (!Number.isFinite(delta)) throw new Error(`Invalid sample in channel ${channel} at ${start + offset}`)
      maximum = Math.max(maximum, delta); squares += delta * delta
    }
  }
  const frames = expected[0]!.length
  return { start, frames, maximum, rms: Math.sqrt(squares / frames / expected.length) }
}

test('32 kHz mono, 44.1 kHz stereo and 48 kHz surround keep time, pitch and channel identity within one Ogg', { timeout: 120000 }, async () => {
  const { bytes, short, surround } = loadVorbisChain()
  const observations: unknown[] = [], directory = 'out/ci/vorbis-speakers'
  mkdirSync(directory, { recursive: true })
  const save = (complete: boolean) => writeFileSync(directory + '/chain-comparison.json',
    JSON.stringify({ complete, observations }, null, 2))
  save(false)
  const asset = await decodePortableAudio(bytes, 'wave')
  assert(asset?.kind === 'pcm')
  assert.deepEqual([asset.sampleRate, asset.sampleCount, asset.channels, asset.speakerMask], [48000, 192000, 2, undefined])
  assert.deepEqual(asset.data[0]!.subarray(0, 48000), asset.data[1]!.subarray(0, 48000))
  for (const link of short) {
    const result = difference(asset.data, link.position, link.stereo)
    observations.push(result); save(false)
    assert(result.maximum < .001 && result.rms < .0001, JSON.stringify(result))
  }
  const result = difference(asset.data, 96000 + surround.decodedStart, surround.stereo)
  observations.push(result); save(false)
  assert(result.maximum < .0001, JSON.stringify(result))
  const source = await openPortablePcmSource({ size: bytes.length, async read(at, size) {
    assert(size <= 65536 && at + size <= bytes.length)
    return bytes.subarray(at, at + size)
  } })
  assert(source)
  try {
    assert.deepEqual(source.info, { sampleRate: 48000, sampleCount: 192000, channels: 2, bits: 16, loops: { links: [], labels: [] } })
    for (let at = 0; at < asset.sampleCount; at += 4093)
      assert.deepEqual(await source.read(at, 4093), asset.data.map(plane => plane.slice(at, at + 4093)), `page ${at}`)
    const jobs = [[95501, 1137], [47999, 3], [39001, 65536], [191999, 7], [1, 101], [48000, 4003]] as const
    const results = await Promise.all(jobs.map(([at, count]) => source.read(at, count)))
    for (const [i, [at, count]] of jobs.entries())
      assert.deepEqual(results[i], asset.data.map(plane => plane.slice(at, at + count)), `seek ${at}`)
    results[1]![0]![0] = 123
    assert.deepEqual(await source.read(47999, 3), asset.data.map(plane => plane.slice(47999, 48002)))
  } finally { await source.close() }
  save(true)
})

test('matching 5.0 links keep five planes, switching to 6.1 uses each link’s own named speakers', { timeout: 120000 }, async () => {
  const a = vorbisSpeakerCases[0], b = vorbisSpeakerCases[1]
  const first = loadVorbisSpeakers(a).bytes, second = loadVorbisSpeakers(b).bytes
  const left = await decodePortableAudio(first, 'wave'), right = await decodePortableAudio(second, 'wave')
  assert(left?.kind === 'pcm' && right?.kind === 'pcm')
  for (const same of [true, false]) {
    const bytes = Buffer.concat([first, same ? first : second])
    const source = await openPortablePcmSource({ size: bytes.length, async read(at, size) { return bytes.subarray(at, at + size) } })
    assert(source)
    try {
      assert.equal(source.info.channels, same ? 5 : 2)
      assert.equal(source.info.speakerMask, same ? 0x37 : undefined)
      const before: Float32Array[] = same ? left.data : mixVorbisReference(a, left.data)
      const after: Float32Array[] = same ? left.data : mixVorbisReference(b, right.data)
      for (const [channel, plane] of (await source.read(95712, 969)).entries()) {
        assert.deepEqual(plane.slice(0, 288), before[channel]!.slice(-288))
        assert.deepEqual(plane.slice(288), after[channel]!.slice(0, 681))
      }
    } finally { await source.close() }
  }
})

test('later corruption and cancellation release the converted stream without touching the borrowed game file', { timeout: 60000 }, async () => {
  const { bytes, short } = loadVorbisChain()
  const tail = short[0]!.input.length + short[1]!.input.length - 1
  let entered!: () => void, release!: () => void, hold = false, closes = 0
  const gate = new Promise<void>(resolve => { release = resolve }), waiting = new Promise<void>(resolve => { entered = resolve })
  const file = { size: bytes.length, close() { closes++ }, async read(at: number, size: number) {
    if (hold && at <= tail && at + size > tail) { entered(); await gate }
    return bytes.subarray(at, at + size)
  } }
  const source = await openPortablePcmSource(file)
  assert(source)
  try {
    bytes[tail]! ^= 1
    await assert.rejects(source.read(95990, 24), /checksum mismatch/)
    bytes[tail]! ^= 1
    const crossing = await source.read(95990, 24)
    await source.read(11, 4)
    assert.deepEqual(await source.read(95990, 24), crossing)
    await source.read(11, 4); hold = true
    const pending = assert.rejects(source.read(95990, 24), /closed/)
    await waiting
    const queued = assert.rejects(source.read(0, 512), /closed/)
    await source.close(); await pending; await queued
    assert.equal(closes, 0)
    await assert.rejects(source.read(0, 1), /closed/)
  } finally { release(); await source.close() }
})
