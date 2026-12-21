import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
import { openCddaPcmSource } from '../../src/formats/audio/cdda-source.ts'
import { AudioMixer } from '../../src/engine/media/mixer.ts'
import { defaultSoundSettings } from '../../src/engine/ports/audio.ts'
import { flacSpeakers, speakerFrames, speakerGap, speakerRate } from '../helpers/flac-speakers.ts'
import type { ByteSource } from '../../src/engine/ports/storage.ts'
import { flacReference } from '../helpers/cdda-flac.ts'

const deferred = <T>() => { let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done }); return { promise, resolve } }
const memory = (bytes: Uint8Array): ByteSource => ({ size: bytes.length,
  async read(at, length) { return bytes.subarray(at, at + length) } })

test('CUE FLAC 16/24-bit has exact independent PCM, with or without seek tables, for full songs and distant seeks', { timeout: 180000 }, async () => {
  const { manifest, files, windows } = flacReference(), directory = resolve('out/ci/cdda-flac'), observations: unknown[] = []
  mkdirSync(directory, { recursive: true })
  try {
    for (const variant of manifest.variants) {
      const bytes = files.get(variant.file)!, reads: { at: number; length: number }[] = [],
        input: ByteSource = { size: bytes.length, async read(at, length) {
          reads.push({ at, length }); return bytes.subarray(at, at + length)
        } }
      assert.equal(await openPortablePcmSource(input), undefined, 'ordinary stock Wave retains its previous format selection')
      reads.length = 0
      const source = await openPortablePcmSource(input, { cddaFile: true })
      assert(source)
      try {
        assert.deepEqual({ ...source.info, loops: undefined }, { sampleRate: 44100, channels: 2, bits: 32,
          pcmEncoding: 'f32', sampleCount: variant.frames, loops: undefined })
        assert(reads.every((read) => read.at + read.length <= variant.metadata.audioOffset), 'open reads metadata, not encoded audio')
        const opened = reads.length, far = variant.windows.find((window) => window.name === 'far88')
        if (far) {
          assert.deepEqual(await source.read(far.start + 37, 4096), windows.get(far.file)!.map((plane) => plane.slice(37, 4133)))
          const distantBytes = reads.slice(opened).reduce((sum, read) => sum + read.length, 0)
          assert(distantBytes < bytes.length / 4, `${variant.name}: distant seek reads ${distantBytes}/${bytes.length} bytes`)
        }
        const full = createHash('sha256')
        for (let start = 0; start < variant.frames; start += 4096) {
          const count = Math.min(4096, variant.frames - start)
          const actual: Float32Array[] = await source.read(start, count)
          const raw = Buffer.alloc(count * 8)
          assert.deepEqual(actual.map((plane) => plane.length), [count, count])
          for (let frame = 0; frame < count; frame++) for (let channel = 0; channel < 2; channel++) {
            const value = actual[channel]![frame]!
            assert(Number.isFinite(value)); raw.writeFloatLE(value, frame * 8 + channel * 4)
          }
          full.update(raw)
        }
        const fullPcmSha256 = full.digest('hex')
        assert.equal(fullPcmSha256, variant.fullPcmSha256, variant.name + ': every interleaved sample equals independent FFmpeg')
        for (const window of [...variant.windows].reverse()) for (const offset of new Set([0, 37, Math.max(0, window.frames - 4096)])) {
          const count = Math.min(4096, window.frames - offset)
          assert.deepEqual(await source.read(window.start + offset, count),
            windows.get(window.file)!.map((plane) => plane.slice(offset, offset + count)), `${variant.name}/${window.name}+${offset}`)
        }
        assert.deepEqual((await source.read(variant.frames, 64)).map((plane) => plane.length), [0, 0])
        assert(reads.every((read) => read.length <= 65536))
        observations.push({ file: variant.file, encodedSha256: variant.sha256, fullPcmSha256,
          info: source.info, openReads: opened, reads: reads.length, maximumReadBytes: Math.max(...reads.map((read) => read.length)) })
      } finally { await source.close() }
    }
    writeFileSync(resolve(directory, 'comparison.json'), JSON.stringify({ complete: true, observations }, null, 2))
  } catch (error) {
    writeFileSync(resolve(directory, 'comparison.json'), JSON.stringify({ complete: false, observations, error: String(error) }, null, 2)); throw error
  }
})

test('FLAC skips optional metadata and streams unspecified frame sizes without repeated song reads', { timeout: 180000 }, async () => {
  const { files, manifest, windows } = flacReference(), variant = manifest.variants.find((row) => row.name === 'first')!,
    encoded = files.get(variant.file)!, prefix = Uint8Array.from(encoded.subarray(0, 42)), ranges: { at: number; length: number }[] = [],
    padding = 0xffffff, blocks = 8, audioAt = 42 + blocks * (4 + padding), body = encoded.subarray(variant.metadata.audioOffset)
  prefix[4] = 0
  // Ordinary legal PADDING blocks. Their 128 MiB bodies are sparse immutable
  // source ranges, never allocated and never returned to the reader.
  const source: ByteSource = { size: audioAt + body.length, async read(at, length) {
    ranges.push({ at, length })
    if (at < prefix.length) return prefix.slice(at, at + length)
    if (at >= audioAt) return body.slice(at - audioAt, at - audioAt + length)
    const index = Math.floor((at - 42) / (4 + padding)), within = (at - 42) % (4 + padding)
    assert.equal(within, 0); assert.equal(length, 4, 'metadata bodies must be skipped by their extent')
    return Uint8Array.of(index === blocks - 1 ? 129 : 1, 255, 255, 255)
  } }, opened = await openPortablePcmSource(source, { cddaFile: true })
  assert(opened)
  try {
    assert.equal(opened.info.sampleCount, variant.frames)
    assert(ranges.reduce((sum, range) => sum + range.length, 0) < 128)
    const far = variant.windows.find((row) => row.name === 'far80')!
    assert.deepEqual(await opened.read(far.start, 4096), windows.get(far.file)!.map((plane) => plane.slice(0, 4096)))
  } finally { await opened.close() }
  // The hosted input is a Node Buffer. Buffer.slice() would alias the
  // original STREAMINFO across the independent metadata cases below.
  const unspecified = Uint8Array.from(encoded)
  unspecified[21]! &= 240; unspecified.fill(0, 22, 26)
  const unknown = await openPortablePcmSource(memory(unspecified), { cddaFile: true })
  assert(unknown)
  try {
    assert.equal(unknown.info.sampleCount, variant.frames)
    const tail = variant.windows.find((row) => row.name === 'tail')!
    assert.deepEqual(await unknown.read(tail.start, tail.frames), windows.get(tail.file))
  } finally { await unknown.close() }
  for (const knownLength of [true, false]) {
    const unknownSize = Uint8Array.from(knownLength ? encoded : unspecified), streamed: number[] = []
    unknownSize.fill(0, 15, 18) // STREAMINFO maximum frame byte count may be unknown.
    const sequential = await openPortablePcmSource({ size: unknownSize.length, async read(at, length) {
      streamed.push(length); return unknownSize.subarray(at, at + length)
    } }, { cddaFile: true })
    assert(sequential)
    try {
      assert.equal(sequential.info.sampleCount, variant.frames)
      const opened = streamed.reduce((sum, length) => sum + length, 0)
      assert(opened <= variant.metadata.audioOffset + (knownLength ? 16 : 65536), 'open reads only metadata and any required tail')
      const full = createHash('sha256')
      for (let at = 0; at < variant.frames; at += 4096) {
        const actual = await sequential.read(at, 4096), raw = Buffer.alloc(actual[0]!.length * 8)
        for (let i = 0; i < actual[0]!.length; i++) for (let channel = 0; channel < 2; channel++)
          raw.writeFloatLE(actual[channel]![i]!, i * 8 + channel * 4)
        full.update(raw)
      }
      assert.equal(full.digest('hex'), variant.fullPcmSha256)
      const transferred = streamed.reduce((sum, length) => sum + length, 0)
      assert(transferred <= encoded.length + 65536, `unknown frame size, known length=${knownLength}: read ${transferred}/${encoded.length}`)
      assert(streamed.every((length) => length <= 65536))
    } finally { await sequential.close() }
  }
  // A normally constructed empty 6.1 FLAC stream has WAVE-order channels
  // (FL, FR, FC, LFE, BC, SL, SR). Check the public AudioInfo field directly;
  // stereo playback cannot detect a misspelled multi-channel mask property.
  const surround = Uint8Array.from(encoded.subarray(0, 42))
  surround[4] = 128
  surround[20] = (surround[20]! & 240) | (6 << 1) | 1
  surround[21] = 0x70; surround.fill(0, 22, 42)
  const empty = await openPortablePcmSource(memory(surround), { cddaFile: true })
  assert(empty)
  try {
    assert.equal(empty.info.channels, 7); assert.equal(empty.info.speakerMask, 0x70f)
    assert.equal(empty.info.sampleCount, 0)
    assert.deepEqual((await empty.read(0, 1)).map((plane) => plane.length), [0, 0, 0, 0, 0, 0, 0])
  } finally { await empty.close() }
  assert.equal(createHash('sha256').update(encoded).digest('hex'), variant.sha256)
})

test('closing an ordinary pending FLAC seek cancels its range and leaves the borrowed audio usable', { timeout: 60000 }, async () => {
  const { files, windows, manifest } = flacReference(), variant = manifest.variants.find((row) => row.name === 'first')!,
    bytes = files.get(variant.file)!, held = deferred<Uint8Array>(), entered = deferred<void>()
  let hold = false, late: { at: number; length: number } | undefined
  const input: ByteSource = { size: bytes.length, async read(at, length) {
    if (hold) { late = { at, length }; entered.resolve(); return held.promise }
    return bytes.subarray(at, at + length)
  } }, source = await openPortablePcmSource(input, { cddaFile: true })
  assert(source); hold = true
  const pending = source.read(3880800, 4096), observed = pending.then((value) => ({ value }), (error: unknown) => ({ error }))
  try {
    await Promise.race([entered.promise, observed.then((result) => {
      throw 'error' in result ? result.error : new Error('FLAC seek did not reach the held range')
    })])
    await source.close()
    const cancelled = await observed
    assert('error' in cancelled); assert.match(String(cancelled.error), /closed/)
    assert(late); held.resolve(bytes.subarray(late.at, late.at + late.length)); hold = false
    const reopened = await openPortablePcmSource(input, { cddaFile: true })
    assert(reopened)
    try {
      const opening = variant.windows.find((row) => row.name === 'opening')!
      assert.deepEqual(await reopened.read(0, 128), windows.get(opening.file)!.map((plane) => plane.slice(0, 128)))
    } finally { await reopened.close() }
  } finally { hold = false; held.resolve(new Uint8Array()); await source.close(); await observed }
})

test('FLAC CD routing honors each file at INDEX 00 while leaving all four original planes intact', async () => {
  const { info, files, plane, sample } = flacSpeakers()
  for (const [index, layout] of info.layouts.entries()) {
    const decoder = await openPortablePcmSource(memory(files[layout.file]!), { cddaFile: true })
    assert(decoder)
    const mixer = new AudioMixer(speakerRate)
    try {
      assert.equal(decoder.info.speakerMask, layout.mask)
      assert.equal(decoder.info.channels, 4)
      for (const position of [speakerFrames - 505, 4093, 228719, 0]) {
        const data = await decoder.read(position, 1024), count = Math.min(1024, speakerFrames - position)
        for (let channel = 0; channel < 4; channel++)
          assert.deepEqual(data[channel], Float32Array.from({ length: count }, (_, i) => plane(channel, position + i)))
        mixer.command({ op: 'load', id: 2, kind: 'cdda', settings: defaultSoundSettings(),
          asset: { ...decoder.info, kind: 'pcm', sampleCount: count, data } })
        mixer.command({ op: 'play', id: 2 })
        const output = [new Float32Array(count), new Float32Array(count)]
        mixer.render(output[0]!, output[1]!)
        for (const [side, samples] of output.entries())
          assert.deepEqual(samples, Float32Array.from({ length: count }, (_, i) => sample(index + 1, side, position + i)),
            layout.file + ' at ' + position)
      }
    } finally { mixer.command({ op: 'shutdown' }); await decoder.close() }
  }
  const a = files['dialogue.flac']!, b = files['balcony.flac']!
  const track = await openCddaPcmSource(memory(Buffer.concat([a, b])), { parts: [
    { kind: 'file', encoding: 'encoded', offset: 0, size: a.length, startFrame: 0 },
    { kind: 'file', encoding: 'encoded', offset: a.length, size: b.length, startFrame: 0, endFrame: 450 },
  ] }, {}, openPortablePcmSource)
  try {
    assert.equal(track.info.channels, 2)
    assert.equal(track.info.sampleCount, speakerFrames + speakerGap)
    for (const position of [speakerFrames + 12345, speakerFrames - 439, speakerFrames - 4096, 0]) {
      const output = await track.read(position, 8192)
      for (const [side, samples] of output.entries())
        assert.deepEqual(samples, Float32Array.from({ length: 8192 }, (_, i) => sample(1, side, position + i)))
    }
  } finally { await track.close() }
})

function speakerTags(bytes: Buffer, offset: number, fields: string[], damage = false, duplicate = false) {
  const part = (text: string) => {
    const value = Buffer.from(text), length = Buffer.alloc(4)
    length.writeUInt32LE(value.length)
    return Buffer.concat([length, value])
  }
  const count = Buffer.alloc(4)
  count.writeUInt32LE(fields.length + Number(damage))
  const data = Buffer.concat([part('composer'), count, ...fields.map(part)]), header = Buffer.alloc(4)
  header.writeUIntBE(data.length, 1, 3)
  const info = Buffer.from(bytes.subarray(0, 42))
  info[4] = 0
  return Buffer.concat([info, ...(duplicate ? [Buffer.from([4, ...header.subarray(1)]), data] : []),
    Buffer.from([132, ...header.subarray(1)]), data, bytes.subarray(offset)])
}

test('optional FLAC comments distinguish absent, zero, padded, partial and conflicting layouts', async () => {
  const { info, files } = flacSpeakers(), bytes = files['dialogue.flac']!, offset = info.layouts[0]!.audioOffset
  const name = 'waVeFormatExtensible_CHANnel_Mask='
  for (const [values, mask, damage, duplicate] of [
    [[], 0x33], [['0x0'], 0], [['0x3'], 3], [['0X000000000000f'], 15], [['0x5003', '0X05003'], 0x5003],
    [['0x12104'], 0x12104], [['0xF', '0x3'], 0x33], [['0x'], 0x33], [['31'], 0x33],
    [['0xF;'], 0x33], [['0x40000'], 0x33], [['0x3'], 0x33, true], [['0x3'], 0x33, false, true],
  ] as const) {
    const input = speakerTags(bytes, offset, ['CUESHEET=invalid external index', 'X' + name + '0x55',
      ...values.map(value => name + value)], damage, duplicate)
    const source = await openPortablePcmSource(memory(input), { cddaFile: true })
    assert(source)
    try {
      assert.equal(source.info.speakerMask, mask, JSON.stringify(values))
      if (mask === 0) {
        const data = await source.read(0, 441), mixer = new AudioMixer(speakerRate)
        try {
          assert(data.every(plane => plane.some(value => value !== 0)))
          mixer.command({ op: 'load', id: 3, kind: 'cdda', settings: defaultSoundSettings(),
            asset: { ...source.info, kind: 'pcm', sampleCount: 441, data } })
          mixer.command({ op: 'play', id: 3 })
          const left = new Float32Array(128), right = new Float32Array(128)
          mixer.render(left, right)
          assert.equal(mixer.snapshot(3).position, 128)
          assert([...left, ...right].every(value => value === 0))
        } finally { mixer.command({ op: 'shutdown' }) }
      }
    } finally { await source.close() }
  }
})

test('FLAC speaker lookup skips large unrelated tags and preserves read failures and cancellation', async () => {
  const { info, files } = flacSpeakers()
  const input = speakerTags(files['dialogue.flac']!, info.layouts[0]!.audioOffset, [
    'METADATA_BLOCK_PICTURE=' + 'x'.repeat(1024 * 1024), 'TITLE=concert',
    'WAVEFORMATEXTENSIBLE_CHANNEL_MASK=0x' + '0'.repeat(65536) + '5003',
  ])
  const end = 46 + input.readUIntBE(43, 3), reads: [number, number][] = []
  const source = await openPortablePcmSource({ size: input.length, async read(at, count) {
    reads.push([at, count])
    return input.subarray(at, at + count)
  } }, { cddaFile: true })
  assert(source)
  try {
    assert.equal(source.info.speakerMask, 0x5003)
    assert(reads.every(([at, size]) => size <= 65536 && at + size <= end &&
      (at + size <= 8192 || at >= 1024 * 1024)))
    assert(reads.reduce((sum, [, size]) => sum + size, 0) < 80000)
  } finally { await source.close() }

  const failure = new Error('CD read failed'), controller = new AbortController()
  for (const cancel of [false, true]) {
    let reached = false
    await assert.rejects(openPortablePcmSource({ size: input.length, async read(at, size) {
      if (at >= 1024 * 1024) {
        reached = true
        if (!cancel) throw failure
        controller.abort()
      }
      return input.subarray(at, at + size)
    } }, { cddaFile: true, signal: controller.signal }), error =>
      cancel ? error instanceof Error && error.message.includes('closed') : error === failure)
    assert(reached)
  }
})
