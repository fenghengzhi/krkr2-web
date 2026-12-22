import { isLegacyVideoFormat, type LegacyVideoFormat, type VideoConversion } from './format.ts'
import { checkLegacyInputSize, legacyMediaLimits, type LegacyFsNode, type LegacyMediaModule } from './module.ts'
import { videoCdPayload } from '../../../formats/video/video-cd.ts'

/** WORKERFS makes a synchronous FileReader call per read, including tiny
 * header probes and sector reads. Cache the physical file below both the
 * demuxer and the CDXA adapter. Keep one previous page for a seek back to
 * the stream after reading a distant index. Never retain a WASM heap view. */
export function cacheMovieReads(node: LegacyFsNode, size: number): void {
  const ops = node.stream_ops, pageBytes = legacyMediaLimits.readPageBytes
  type Page = { start: number; data: Uint8Array }
  let current: Page | undefined, previous: Page | undefined
  node.stream_ops = { ...ops,
    read(stream, buffer, offset, length, position) {
      if (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(length) || length < 0 ||
          !Number.isSafeInteger(offset) || offset < 0 || length > buffer.length - offset)
        throw new Error('Invalid legacy movie read')
      const count = Math.max(0, Math.min(length, size - position))
      for (let at = 0; at < count;) {
        const absolute = position + at, within = absolute % pageBytes, start = absolute - within
        if (!current || current.start !== start) {
          let page: Page | undefined = previous
          if (!page || page.start !== start) {
            const data = page?.data ?? new Uint8Array(Math.min(size, pageBytes))
            // Detach a reused page before filling it. A failed read must not
            // leave partially overwritten bytes accessible under the old key.
            previous = undefined
            const wanted = Math.min(pageBytes, size - start)
            if (ops.read(stream, data, 0, wanted, start) !== wanted)
              throw new Error('Incomplete legacy movie file read')
            page = { start, data }
          }
          previous = current
          current = page
        }
        const n = Math.min(count - at, pageBytes - within)
        buffer.set(current.data.subarray(within, within + n), offset + at)
        at += n
      }
      return count
    },
  }
}

/** Paged output avoids MEMFS's geometric growth plus old-buffer copy. MP4's
 * normal seeks and faststart reads use the same bounded random-access file. */
function outputFile(module: LegacyMediaModule) {
  const fs = module.FS, stream = fs.open('/output.mp4', 'w+'), node = stream.node,
    pageBytes = 64 * 1024, pages: Uint8Array<ArrayBuffer>[] = []
  fs.close(stream)
  let exceeded = false
  node.stream_ops = { ...node.stream_ops,
    read(_stream, buffer, offset, length, position) {
      const count = Math.max(0, Math.min(length, node.usedBytes - position))
      for (let at = 0; at < count;) {
        const absolute = position + at, index = Math.floor(absolute / pageBytes), within = absolute % pageBytes,
          size = Math.min(count - at, pageBytes - within)
        buffer.set(pages[index]!.subarray(within, within + size), offset + at); at += size
      }
      return count
    },
    write(_stream, buffer, offset, length, position) {
      const end = position + length
      if (!Number.isSafeInteger(position) || position < 0 || !Number.isSafeInteger(end) || end > legacyMediaLimits.outputBytes) {
        exceeded = true
        throw new fs.ErrnoError(28)
      }
      while (pages.length * pageBytes < end) pages.push(new Uint8Array(pageBytes))
      for (let at = 0; at < length;) {
        const absolute = position + at, index = Math.floor(absolute / pageBytes), within = absolute % pageBytes,
          size = Math.min(length - at, pageBytes - within)
        pages[index]!.set(buffer.subarray(offset + at, offset + at + size), within); at += size
      }
      node.usedBytes = Math.max(node.usedBytes, end)
      return length
    },
  }
  return {
    result() {
      if (exceeded) throw new Error('Legacy movie exceeds 128 MiB output budget')
      if (node.usedBytes < 8) throw new Error('Legacy movie decoder produced no MP4 output')
      return new Blob(pages.slice(0, Math.ceil(node.usedBytes / pageBytes))
        .map((page, index) => page.subarray(0, Math.min(pageBytes, node.usedBytes - index * pageBytes))), { type: 'video/mp4' })
    },
  }
}

/** Synchronous native work: product callers MUST run this in their dedicated
 * disposable Worker. Uint8Array input is for hosted Node decoder checks; the
 * application's immutable Blob uses read-only WORKERFS without a full copy. */
export function convertLegacyMovie(module: LegacyMediaModule, input: Blob | Uint8Array, format: LegacyVideoFormat, log: readonly string[],
  video: VideoConversion = 'encode'): Blob {
  const blob = input instanceof Blob, size = blob ? input.size : input.byteLength
  checkLegacyInputSize(size, blob)
  if (!isLegacyVideoFormat(format)) throw new Error('Invalid legacy movie conversion request')
  const fs = module.FS, sourcePath = '/input/source', vcdPath = '/vcd.mpg'
  let source: ReturnType<typeof fs.open> | undefined, decoderPath = sourcePath
  fs.mkdir('/input')
  try {
    if (blob) {
      fs.mount(module.WORKERFS, { blobs: [{ name: 'source', data: input }] }, '/input')
      cacheMovieReads(fs.lookupPath(sourcePath).node, size)
    } else fs.writeFile(sourcePath, input)
    if (format === 'mpeg') {
      const stream = fs.open(sourcePath, 'r')
      source = stream
      const payload = videoCdPayload(size, (buffer, offset, length, position) =>
        fs.read(stream, buffer, offset, length, position))
      if (payload) {
        const file = fs.open(vcdPath, 'w+')
        decoderPath = vcdPath
        try {
          // MEMFS stat and SEEK_END use usedBytes. The MPEG demuxer reads
          // this logical file while the original stays in WORKERFS or MEMFS.
          file.node.usedBytes = payload.size
          file.node.stream_ops = { ...file.node.stream_ops,
            read: (_stream, buffer, offset, length, position) => payload.read(buffer, offset, length, position) }
        } finally { fs.close(file) }
      } else {
        fs.close(stream)
        source = undefined
      }
    }
    const output = outputFile(module)
    const status = module.runLegacy([
      '-hide_banner', '-nostdin', '-loglevel', 'error', '-xerror', '-max_alloc', '67108864',
      '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1',
      // ASF can carry decode times without presentation times. Resolve those
      // from the packet order/durations, including the delayed final picture,
      // before the CLI's decoder-flush clock substitutes a nominal next DTS.
      ...(format === 'asf' ? ['-fflags', '+genpts'] : []),
      '-err_detect', 'explode', '-max_pixels', '16777216', '-max_streams', '16', '-f', format, '-i', decoderPath,
      // CLI applies one input-wide origin, not a separate zero for each track.
      '-map', '0:v', '-map', '0:a?', '-sn', '-dn', '-copyts', '-start_at_zero', '-map_metadata', '-1',
      ...(video === 'copy' ? ['-c:v', 'copy', '-copytb', '1'] : [
        '-c:v', 'libopenh264', '-threads:v', '1', '-profile:v', 'constrained_baseline', '-rc_mode', 'quality',
        '-b:v', '2000000', '-allow_skip_frames', '0', '-pix_fmt', 'yuv420p', '-vsync', '0', '-enc_time_base:v', '-1',
      ]),
      '-avoid_negative_ts', 'disabled',
      // Firefox played the delayed MPEG audio early when the delay lived in
      // an MP4 empty edit. Pad each track to the shared origin in PCM so the
      // sound also stays aligned when a browser ignores that edit.
      '-af', 'aresample=async=1:first_pts=0',
      // Some MP4 readers interpret the duration of a leading empty edit in
      // video ticks. Give movie and video the same clock. 720 kHz represents
      // both MPEG's 90 kHz timestamps and 24000/1001 frame intervals exactly.
      '-movie_timescale', '720000', ...(video === 'copy' ? [] : ['-video_track_timescale', '720000']),
      '-c:a', 'aac', '-threads:a', '1', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', '-y', '/output.mp4',
    ])
    if (status !== 0) throw new Error(`Legacy movie conversion failed (${status}): ${log.join('\n')}`)
    return output.result()
  } finally {
    // This independent native instance is retired after one call. Preserve
    // the primary codec result if best-effort filesystem cleanup fails.
    try { if (source) fs.close(source) } catch {}
    try { if (decoderPath === vcdPath) fs.unlink(vcdPath) } catch {}
    try { if (blob) fs.unmount('/input'); else fs.unlink(sourcePath) } catch {}
    try { module.FS.unlink('/output.mp4') } catch {}
  }
}
