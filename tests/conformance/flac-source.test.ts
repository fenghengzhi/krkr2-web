import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { openPortablePcmSource } from '../../src/backends/audio/pcm-source.ts'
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
