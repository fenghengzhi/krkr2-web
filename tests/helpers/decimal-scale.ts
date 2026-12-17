// The midpoint above the largest finite binary64 is 2^1024 - 2^970.
// Generate decimal neighbours with integer division only. Neither a native
// floating conversion nor Web strtod determines which inputs are sampled.
function scaleCases() {
  const rows: { group: string; token: string }[] = []
  const add = (group: string, token: string) => rows.push({ group, token })
  for (const [name, value] of [
    ['last-midpoint', (1n << 1024n) - 3n * (1n << 970n)],
    ['largest-finite', (1n << 1024n) - (1n << 971n)],
    ['overflow-midpoint', (1n << 1024n) - (1n << 970n)],
  ] as const) {
    for (const digits of [16, 17, 18, 19, 20, 21, 24, 32]) {
      const scale = value.toString().length - digits, below = value / 10n ** BigInt(scale)
      for (const delta of [-1n, 0n, 1n, 2n]) {
        const significand = (below + delta).toString()
        add(`${name}/${digits}/${delta}`, significand[0] + '.' + significand.slice(1) + 'e308')
      }
    }
  }
  // Keep digits constant across decimal power boundaries. At the same
  // numerical value, also vary point placement, trailing zeros and sign.
  for (const exponent of [0, 22, 23, 63, 64, 127, 128, 255, 256, 291, 292, 293, 306, 307, 308]) {
    for (const ending of [1, 5, 7, 9]) {
      const digits = '1797693134862315' + ending, base = digits[0] + '.' + digits.slice(1),
        group = `scale/${exponent}/${ending}`
      add(group, base + 'e' + exponent)
      add(group, '-' + base + 'e' + exponent)
      add(group, '0.' + digits + 'e' + (exponent + 1))
      add(group, digits + '.0e' + (exponent - digits.length + 1))
      add(group, base + '0000000000e' + exponent)
    }
  }
  return rows
}

export const decimalScaleCases = scaleCases()
export const decimalScaleSource = `
function decimalScaleObserve(prefix){
  return decimalSave(prefix+"scale-",[${decimalScaleCases.map(row => row.token).join(',')}],
    [${decimalScaleCases.map(row => JSON.stringify(row.token)).join(',')}]);
}
`
