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

// Hold back samples from around the starts of the last two binary exponents,
// the start of decimal order 308, and interior regions far from DBL_MAX.
// Pick values between binary64 grid points where nearest and truncation
// disagree. Use only integer arithmetic to produce the decimal strings.
function frontierCases() {
  const rows: { group: string; token: string }[] = []
  function add(group: string, token: string) { rows.push({ group, token }) }
  for (const e of [1022, 1023]) {
    const step = 1n << BigInt(e - 52), top = (1n << 53n) - 1n
    const first = 1n << 52n
    const indices = [first, first + 1n, first + (1n << 48n), first + (1n << 49n),
      first + (1n << 50n), first + (1n << 51n), top - (1n << 45n), top - 65536n, top - 64n, top - 4n, top - 1n, top]
    if (e === 1023) indices.push(10n ** 308n / step - 1n, 10n ** 308n / step, 10n ** 308n / step + 1n)
    for (const index of indices) {
      for (const quarter of [0n, 1n, 2n, 3n]) {
        const integer = index * step + quarter * step / 4n, digits = integer.toString()
        const group = 'power-' + e + '/' + index + '/quarter-' + quarter
        add(group + '/exact', digits + '.0')
        add(group + '/19', digits[0] + '.' + digits.slice(1, 19) + 'e' + (digits.length - 1))
      }
    }
  }
  for (const normalized of ['1', '1.01', '1.2345678901234567', '1.45', '1.71', '1.75', '1.79']) {
    for (const exponent of [0, 22, 300, 306, 307, 308]) {
      const group = 'order-' + exponent + '/' + normalized
      add(group, normalized + 'e' + exponent)
      add(group, '-' + normalized + 'E+' + exponent)
    }
  }
  // The preceding sweep stops at a few neighbours of each integer
  // quotient. Vary the entire twentieth digit on either side of overflow.
  for (const prefix of ['1.797693134862315708', '1.797693134862315907']) {
    for (let digit = 0; digit <= 9; digit++) {
      add('tail/' + prefix, prefix + digit + 'e308')
      add('tail/' + prefix, prefix + digit + '99999999999e308')
    }
  }
  return rows
}

export const decimalFrontierCases = frontierCases()
export const decimalFrontierSource = `
function decimalFrontierObserve(prefix){
  return decimalSave(prefix+"frontier-",[${decimalFrontierCases.map(row => row.token).join(',')}],
    [${decimalFrontierCases.map(row => JSON.stringify(row.token)).join(',')}]);
}
`

// Independent inputs for the Windows player. Below the top exponent use
// midpoints with odd lower neighbours. At the top use the exact grid lines
// where a cast to nearest and a discarded fraction can give different bits.
function roundingCases() {
  const rows: { group: string; token: string }[] = []
  for (const [power, offset] of [[1020, 0n], [1022, 1n << 50n], [1023, 1n << 47n],
    [1023, (1n << 51n) + (1n << 48n)]] as const) {
    const step = 1n << BigInt(power - 52)
    for (const distance of [9n, 11n, 17n, 23n, 51n, 97n]) {
      const index = (1n << 52n) + offset + distance
      const target = index * step + (power === 1023 ? 0n : step / 2n)
      const order = target.toString().length - 1
      const base = target / 10n ** BigInt(order - 18)
      for (const delta of [-1n, 0n, 1n]) {
        const digits = (base + delta).toString(), group = `binary-${power}/${index}/${delta}`
        for (const token of [
          `${digits[0]}.${digits.slice(1)}e${order}`,
          `-${digits}.0E+${order - 18}`,
          `0.0${digits}0e${order + 2}`,
          `0.0${digits}9e${order + 2}`,
        ]) rows.push({ group, token })
      }
    }
  }
  return rows
}

export const decimalRoundingCases = roundingCases()
export const decimalRoundingSource = `
function decimalRoundingObserve(prefix){
  return decimalSave(prefix+"rounding-",[${decimalRoundingCases.map(row => row.token).join(',')}],
    [${decimalRoundingCases.map(row => JSON.stringify(row.token)).join(',')}]);
}
`
