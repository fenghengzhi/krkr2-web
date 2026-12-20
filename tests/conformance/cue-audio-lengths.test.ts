import assert from 'node:assert/strict'
import test from 'node:test'
import { encodedCdFrames } from '../../src/formats/audio/encoded-source.ts'
import { aiffReference } from '../helpers/cdda-aiff.ts'
import { flacReference } from '../helpers/cdda-flac.ts'
import { mp3Reference } from '../helpers/cdda-mp3.ts'
import { longVorbisBytes } from '../helpers/long-vorbis.ts'
import { interludeWave } from '../helpers/vcd-music.ts'
import { wave } from '../helpers/audio.ts'

async function duration(bytes: Uint8Array) {
  let checkpoints = 0, end = 0
  const frames = await encodedCdFrames({ size: bytes.length, async read(offset, length) {
    assert(length <= 65536 && offset >= 0 && offset + length <= bytes.length)
    end = Math.max(end, offset + length)
    return bytes.subarray(offset, offset + length)
  } }, async () => { checkpoints++ })
  assert(checkpoints > 0)
  return { frames, end }
}

test('encoded CD time uses valid samples including trimmed IMA blocks and partial sectors', async () => {
  assert.deepEqual(await duration(interludeWave()), { frames: 132, end: 60 })
  for (const [count, rate, expected] of [[588, 44100, 1], [589, 44100, 2], [640, 48000, 1],
    [641, 48000, 2], [32000, 32000, 75], [32001, 32000, 76]] as const) {
    assert.deepEqual(await duration(wave(new Array(count).fill(0), rate)), { frames: expected, end: 44 })
  }
  assert.equal((await duration(wave([], 44100))).frames, undefined)
  const damaged = interludeWave()
  damaged.writeUInt32LE(0x7fffffff, 48)
  await assert.rejects(duration(damaged), /fact exceeds/)
})

test('AIFF, AIFF-C and G.711 in the hosted three-second disc corpus occupy 225 sectors each', async () => {
  for (const [name, bytes] of aiffReference().files)
    assert.equal((await duration(bytes)).frames, 225, name)
})

test('CUE MP3 time follows the trimmed reference decode for both bit rate modes', async () => {
  const { files, manifest } = mp3Reference()
  for (const item of manifest.variants) {
    // The encoder input has 120 seconds and a further 137 samples.
    assert.equal(item.decodedFrames, 5292137)
    assert.equal((await duration(files.get(item.file)!)).frames, 9001, item.file)
  }
})

test('FLAC duration uses the independent frame count and skips encoded audio when STREAMINFO supplies it', async () => {
  const { files, manifest } = flacReference()
  for (const item of manifest.variants) {
    const { end, frames } = await duration(files.get(item.file)!)
    assert.equal(frames, Math.ceil(item.decodedFrames / 588), item.file)
    assert(end <= item.metadata.audioOffset)
  }
})

test('a 96-second Vorbis music file followed by an XA movie occupies 7200 sectors', async () => {
  assert.equal((await duration(longVorbisBytes())).frames, 7200)
})
