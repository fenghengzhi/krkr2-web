// Independently author the Windows bitmap stream and RIFF index. Native
// FFmpeg checks the resulting movie against the original RGB and PCM.
// https://learn.microsoft.com/windows/win32/gdi/bitmap-compression
// https://learn.microsoft.com/windows/win32/directshow/avi-riff-file-reference
function chunk(name, ...parts) {
  const payload = Buffer.concat(parts), result = Buffer.alloc(8 + payload.length + (payload.length & 1))
  result.write(name, 0, 4, 'ascii')
  result.writeUInt32LE(payload.length, 4)
  payload.copy(result, 8)
  return result
}
function list(type, ...parts) {
  return chunk('LIST', Buffer.from(type), ...parts)
}

function stream(type, handler, scale, rate, length, maximum, sampleSize, width = 0, height = 0, flags = 0) {
  const result = Buffer.alloc(56)
  result.write(type, 0, 4, 'ascii')
  if (handler) result.write(handler, 4, 4, 'ascii')
  result.writeUInt32LE(flags, 8)
  result.writeUInt32LE(scale, 20)
  result.writeUInt32LE(rate, 24)
  result.writeUInt32LE(length, 32)
  result.writeUInt32LE(maximum, 36)
  result.writeUInt32LE(0xffffffff, 40)
  result.writeUInt32LE(sampleSize, 44)
  result.writeUInt16LE(width, 52)
  result.writeUInt16LE(height, 54)
  return chunk('strh', result)
}

// The scene and upper white square persist between keys. Delta pictures
// replace only the band containing the seven independent picture markers.
// A missed palette, an upside-down raster or a lost previous frame changes
// the complete decoded RGB comparison even if the centre sample survives.
function bitmap(indices, depth, width, height, key) {
  const commands = [], first = key ? 0 : 40
  for (let y = height - 1; y >= first; y--) {
    const row = indices.subarray(y * width, (y + 1) * width)
    let x = 0
    if (!key) {
      commands.push(0, 2, 8, 0) // retain the left margin of the previous picture
      x = 8
    } else if (y === height - 1) {
      // End a run just before the marker at x=8. The first literal pair
      // crosses the color edge, exposing swapped RLE4 nibbles. Five
      // literals require an extra padding byte at both bit depths.
      commands.push(7, depth === 8 ? row[0] : row[0] * 17, 0, 5)
      if (depth === 8) commands.push(...row.subarray(7, 12))
      else for (let i = 7; i < 12; i += 2) commands.push((row[i] << 4) | (i === 11 ? 0 : row[i + 1]))
      commands.push(0)
      x = 12
    }
    while (x < width) {
      const start = x, color = row[x++]
      while (x < width && row[x] === color && x - start < 255) x++
      commands.push(x - start, depth === 8 ? color : color * 17)
    }
    if (y > first) commands.push(0, 0)
  }
  commands.push(0, 1)
  return Buffer.from(commands)
}

export function authorRleAvi({ depth, rgb, pcm, width, height, frames, fps, rate }) {
  if (process.env.GITHUB_ACTIONS !== 'true' || process.env.RUNNER_ENVIRONMENT !== 'github-hosted')
    throw new Error('RLE movie authoring requires GitHub-hosted Actions')
  if (![4, 8].includes(depth) || width !== 96 || height !== 64 || frames !== 100 || fps !== 25 ||
      rgb.length !== frames * width * height * 3 || rate !== 48000 || pcm.length !== frames * rate * 2 / fps)
    throw new Error('Unexpected RLE master dimensions')
  const count = 1 << depth, dib = Buffer.alloc(40 + count * 4), palette = new Map(),
    pictures = [], samples = rate / fps, audioBytes = samples * 2
  for (let frame = 0; frame < frames; frame++) {
    const indices = Buffer.alloc(width * height)
    // The 8-bit reel reuses the same background index across scene cuts.
    // The two 00pc records carry RGB PALETTEENTRY values. Only the initial
    // strf palette uses little-endian BGR RGBQUADs.
    let change
    if (depth === 8 && (frame === 40 || frame === 70)) {
      const at = frame * width * height * 3
      palette.set(rgb.readUIntBE(at, 3), 255)
      change = Buffer.from([255, 1, 0, 0, rgb[at], rgb[at + 1], rgb[at + 2], 0])
    }
    for (let pixel = 0; pixel < indices.length; pixel++) {
      const color = rgb.readUIntBE((frame * indices.length + pixel) * 3, 3)
      if (!palette.has(color)) {
        // Exercise high indices and nontrivial RGBQUAD byte ordering.
        const index = count - 1 - palette.size
        if (index < 0) throw new Error('RLE palette exhausted')
        palette.set(color, index)
        dib.writeUInt32LE(color, 40 + index * 4)
      }
      indices[pixel] = palette.get(color)
    }
    const key = frame % 12 === 0 || frame === 40 || frame === 70
    pictures.push({ key, change, data: bitmap(indices, depth, width, height, key) })
  }
  const maxPicture = Math.max(...pictures.map(picture => picture.data.length))
  dib.writeUInt32LE(40, 0)
  dib.writeInt32LE(width, 4)
  dib.writeInt32LE(height, 8)
  dib.writeUInt16LE(1, 12)
  dib.writeUInt16LE(depth, 14)
  dib.writeUInt32LE(depth === 8 ? 1 : 2, 16)
  dib.writeUInt32LE(maxPicture, 20)
  dib.writeUInt32LE(count, 32)
  const wave = Buffer.alloc(16)
  wave.writeUInt16LE(1, 0)
  wave.writeUInt16LE(1, 2)
  wave.writeUInt32LE(rate, 4)
  wave.writeUInt32LE(rate * 2, 8)
  wave.writeUInt16LE(2, 12)
  wave.writeUInt16LE(16, 14)
  const header = Buffer.alloc(56)
  header.writeUInt32LE(1000000 / fps, 0)
  header.writeUInt32LE((maxPicture + audioBytes + 16) * fps, 4)
  header.writeUInt32LE(0x110, 12) // AVIF_HASINDEX | AVIF_ISINTERLEAVED
  header.writeUInt32LE(frames, 16)
  header.writeUInt32LE(2, 24)
  header.writeUInt32LE(Math.max(maxPicture, audioBytes), 28)
  header.writeUInt32LE(width, 32)
  header.writeUInt32LE(height, 36)
  const hdrl = list('hdrl', chunk('avih', header),
    list('strl', stream('vids', 'mrle', 1, fps, frames, maxPicture, 0, width, height, depth === 8 ? 0x10000 : 0),
      chunk('strf', dib), chunk('JUNK', Buffer.alloc(1024))),
    list('strl', stream('auds', '', 2, rate * 2, samples * frames, audioBytes, 2), chunk('strf', wave)))
  const chunks = [], index = Buffer.alloc((frames * 2 + pictures.filter(p => p.change).length) * 16)
  let offset = 4 // relative to the movi fourcc
  const add = (name, data, key) => {
    const at = chunks.length * 16, part = chunk(name, data)
    index.write(name, at, 4, 'ascii')
    index.writeUInt32LE(name === '00pc' ? 0x100 : key ? 0x10 : 0, at + 4)
    index.writeUInt32LE(offset, at + 8)
    index.writeUInt32LE(data.length, at + 12)
    chunks.push(part)
    offset += part.length
  }
  for (const [frame, picture] of pictures.entries()) {
    if (picture.change) add('00pc', picture.change, false)
    add('00dc', picture.data, picture.key)
    add('01wb', pcm.subarray(frame * audioBytes, (frame + 1) * audioBytes), true)
  }
  return chunk('RIFF', Buffer.from('AVI '), hdrl, list('movi', ...chunks), chunk('idx1', index))
}
