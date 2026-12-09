/** G.711 codewords expand to exact signed 16-bit PCM. Both disc
 * containers use the same byte codebook irrespective of their byte order. */
export const aLawPcm = Float32Array.from({ length: 256 }, (_, byte) => {
  const code = byte ^ 0x55, segment = (code >> 4) & 7, midpoint = ((code & 15) << 4) + 8
  const magnitude = segment === 0 ? midpoint : (midpoint + 256) << (segment - 1)
  return (code & 128 ? magnitude : -magnitude) / 32768
})

export const muLawPcm = Float32Array.from({ length: 256 }, (_, byte) => {
  const code = byte ^ 0xff, segment = (code >> 4) & 7
  const biased = (132 + ((code & 15) << 3)) << segment
  return (code & 128 ? 132 - biased : biased - 132) / 32768
})
