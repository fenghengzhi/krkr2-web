import { colorStrip, type ColorStrip } from '../../engine/graphics/drawing-threads.ts'

self.onmessage = ({ data }: MessageEvent<ColorStrip>) => {
  const bytes = colorStrip(data)
  if (!(bytes.buffer instanceof ArrayBuffer)) throw new Error('Expected a transferable color strip')
  self.postMessage(bytes, [bytes.buffer])
}
