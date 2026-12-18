// Separate from the original 140 route observations so the 2.32r2 SDK
// still writes those saves if any of these additional expressions fail.
const rows: { id: string; expression: string; value: bigint }[] = []
const calls: string[] = [], methods: string[] = []
const counts = [0n, 1n, 30n, 31n, 32n, 33n, 62n, 63n, 64n, 65n, 127n, 255n, 256n,
  -1n, -2n, -31n, -32n, -33n, -64n, -65n, -2147483648n, 2147483647n, 4294967295n,
  4294967296n, 4294967329n, -4294967232n, 9007199254740993n,
  128n, 129n, 159n, 160n, 191n, 192n, 254n, 287n, 288n, 319n, 320n,
  -128n, -129n, -191n, -192n, -193n, -224n, -257n]
const operands = [0x123456789abcdefn, -0x123456789abcdefn]

// Use exact division for the right shifts and a product for the left.
// Division of a negative BigInt truncates, so take the floor explicitly.
function reference(x: bigint, count: bigint) {
  const n = BigInt.asUintN(8, count)
  const distance = n >= 128n ? n % 32n : n > 64n ? 64n : n
  const power = 2n ** distance
  return {
    '<<': BigInt.asIntN(64, x * power),
    '>>': x / power - (x % power < 0n ? 1n : 0n),
    '>>>': BigInt.asIntN(64, BigInt.asUintN(64, x) / power),
  }
}

for (const op of ['<<', '>>', '>>>'] as const) {
  const assign = op === '>>' ? '>>>' : op === '>>>' ? '>>' : op
  const fn = 'shiftForm' + methods.length
  methods.push(`function ${fn}(out,x,n,constantValue){
 var local=x,slot=%[bits:x],key="bits",accessor=&shiftProperty;
 out.add(constantValue);
 out.add(x ${op} n);
 local ${op}= n;out.add(local);
 slot.bits ${op}= n;out.add(slot.bits);
 slot[key]=x;slot[key] ${op}= n;out.add(slot[key]);
 global.shiftBacking=x;(*accessor) ${op}= n;out.add(global.shiftBacking);
}`)
  for (const x of operands) for (const n of counts) {
    const expected = reference(x, n), id = `${fn}-${x}-${n}`
    const constant = `((${x}) ${op} (${n}))`
    calls.push(`${fn}(out,${x},${n},${constant});`)
    rows.push({ id: id + '-constant', expression: constant, value: expected[op] },
      { id: id + '-dynamic', expression: `${fn}(${x},${n})`, value: expected[op] })
    for (const target of ['local', 'slot.bits', 'slot[key]', '(*accessor)'])
      rows.push({ id: id + '-' + target, expression: `${target}=${x};${target} ${op}= ${n}`, value: expected[assign] })
  }
}

export const shiftCases: Readonly<typeof rows> = rows
export const shiftScript = `
var shiftBacking=0;
property shiftProperty {getter(){return global.shiftBacking;}setter(v){global.shiftBacking=v;}}
${methods.join('\n')}
function shiftResults(){
 var out=[];
 ${calls.join('\n ')}
 return out;
}
`
