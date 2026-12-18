// Generate expectations without sending any 64-bit value through JS Number.
// Both the original Windows player and the Web player run these TJS expressions.
const min = -(1n << 63n), max = -min - 1n, mask = (1n << 64n) - 1n
const signed = (value: bigint) => BigInt.asIntN(64, value)
type Sample = { id: string; expression: string; value: bigint }
const samples: Sample[] = [], operators: string[] = []

function token(id: string, text: string, value: bigint) {
  samples.push({ id: id + '-literal', expression: text, value: signed(value) },
    { id: id + '-string', expression: `int("${text}")`, value: signed(value) })
}
for (const n of [min, min + 1n, -2147483649n, -2147483648n, -32769n, -32768n, -129n, -128n,
  -33n, -32n, -1n, 0n, 127n, 128n, 255n, 256n, 32767n, 32768n, 65535n, 65536n, 2147483647n,
  2147483648n, 4294967295n, 4294967296n, 9007199254740993n, max, max + 1n, mask, mask + 1n, mask + 38n])
  token('decimal-' + n, n.toString(), n)
for (const [base, prefix] of [[2, '0b'], [8, '0'], [16, '0x']] as const) {
  for (const n of [-min, mask, mask + 38n]) token('base-' + base + '-' + n, prefix + n.toString(base), n)
}

function operation(id: string, op: string, left: bigint, right: bigint, exact: bigint, assigned = exact) {
  const fn = 'routeOp' + operators.length, args = `(${left},${right})`, value = signed(exact)
  operators.push(`function ${fn}(a,b){return a ${op} b;}
function ${fn}Set(a,b){a ${op}= b;return a;}
function ${fn}Field(a,b){var state=%[flags:a];state.flags ${op}= b;return state.flags;}`)
  samples.push({ id: id + '-constant', expression: `((${left}) ${op} (${right}))`, value },
    { id: id + '-dynamic', expression: fn + args, value },
    { id: id + '-assign', expression: fn + 'Set' + args, value: signed(assigned) },
    { id: id + '-field', expression: fn + 'Field' + args, value: signed(assigned) })
}
operation('last-plus-one', '+', max, 1n, max + 1n)
operation('first-minus-one', '-', min, 1n, min - 1n)
operation('multiply', '*', max, 3n, max * 3n)
operation('multiply-large', '*', 4294967297n, 4294967297n, 4294967297n ** 2n)
operation('integer-divide', '\\', min, 3n, min / 3n)
operation('negative-remainder', '%', min, 3n, min % 3n)
operation('top-bit', '<<', 1n, 63n, min)
operation('lose-top-bit', '<<', min + 5n, 1n, 10n)
// 2.32r2 run 50177364363, integer/native.json. The last two
// columns in these rows are expression and compound-assignment results.
operation('keep-sign', '>>', min, 63n, -1n, 1n)
operation('read-sign', '>>>', min, 63n, 1n, -1n)
operation('read-mask', '>>>', -1n, 1n, max, -1n)
operation('route-mask', '|', min, 37n, min + 37n)
operation('clear-sign', '&', min + 37n, max, 37n)
operation('toggle-sign', '^', min + 37n, min, 37n)
samples.push(
  { id: 'negate', expression: 'routeNegate(-9223372036854775808)', value: min },
  { id: 'negate-string', expression: 'routeNegate("-9223372036854775808")', value: min },
  { id: 'increment', expression: 'routeInc("9223372036854775807")', value: min },
  { id: 'decrement', expression: 'routeDec("-9223372036854775808")', value: max },
  { id: 'multiply-string', expression: 'routeMul("9223372036854775807",3)', value: max - 2n },
  { id: 'subtract-string', expression: 'routeSub("-9223372036854775808","1")', value: max },
)
export const integerCases: readonly Sample[] = samples

export const directiveCases: readonly Sample[] = [
  { id: 'version', expression: 'version == 0x0204001c', value: 1n },
  { id: 'undefined', expression: 'missingSwitch', value: 0n },
  { id: 'high-flag', expression: 'edition < 0', value: 1n },
  { id: 'low-flag', expression: '(edition & 255) == 37', value: 1n },
  { id: 'inactive', expression: 'unselected', value: 0n },
  { id: 'sum', expression: '(2147483647 + 1) < 0', value: 1n },
  { id: 'difference', expression: '(0x80000000 - 1) > 0', value: 1n },
  { id: 'product', expression: '65536 * 65536', value: 0n },
  { id: 'negation', expression: '(-0x80000000) < 0', value: 1n },
  { id: 'division', expression: '(-17 / 3) == -5', value: 1n },
  { id: 'modulo', expression: '(-17 % 3) == -2', value: 1n },
  { id: 'wide-literal', expression: '4294967297 == 1', value: 1n },
]
export const directiveScript = `
@set(edition = (0x80000000 | 37))
@set(unselected = 0)
@if(edition == 0)
 @set(unselected = (1 + (2 * 3)))
 @if(1 % 0)
   @set(unselected = 2)
 @endif
@endif
function routeChoices(){
 var choices=[${directiveCases.map(() => 0).join(',')}];
 ${directiveCases.map(({ expression }, index) => `@if(${expression})\n choices[${index}]=1;\n @endif`).join('\n')}
 return choices;
}
`

// Separate these observations from ordinary route flags. In particular,
// compiler-specific shift counts must not hide the other saved numbers.
export const integerEdges: readonly Sample[] = [
  { id: 'negate-divisor', expression: 'routeDivide(n,-1)', value: min },
  { id: 'negate-divisor-set', expression: 'routeDivideSet(n,-1)', value: min },
  { id: 'negate-remainder', expression: 'routeMod(n,-1)', value: 0n },
  { id: 'negate-remainder-set', expression: 'routeModSet(n,-1)', value: 0n },
  { id: 'shift-64', expression: 'routeShift(37,64)', value: 0n },
  { id: 'shift-65', expression: 'routeShift(37,65)', value: 0n },
  { id: 'shift-negative', expression: 'routeShift(1,-1)', value: 2147483648n },
  { id: 'right-64', expression: 'routeRight(n,64)', value: -1n },
  { id: 'logical-65', expression: 'routeLogical(n,65)', value: 0n },
]

export const integerScript = String.raw`
${operators.join('\n')}
function routeNegate(a){return -a;}
function routeInc(a){a++;return a;}
function routeDec(a){a--;return a;}
function routeMul(a,b){return a*b;}
function routeSub(a,b){return a-b;}
function routeDivide(a,b){return a\b;}
function routeDivideSet(a,b){a\=b;return a;}
function routeMod(a,b){return a%b;}
function routeModSet(a,b){a%=b;return a;}
function routeShift(a,b){return a<<b;}
function routeRight(a,b){return a>>b;}
function routeLogical(a,b){return a>>>b;}
function routeNumbers(){return [${integerCases.map(row => row.expression).join(',\n')}];}
function routeLimits(n){return [${integerEdges.map(row => row.expression).join(',\n')}];}
function routeCheck(values){
 for(var i=0;i<values.count;i++)if(typeof values[i]!="Integer")throw new Exception("Non-integer element "+i);
 return values.join(",");
}
function routeWrite(prefix,values,binary){
 routeCheck(values);
 values.saveStruct(prefix+".tjs");
 var restored=Scripts.evalStorage(prefix+".tjs");
 routeCheck(restored);
 restored.saveStruct(prefix+"-restored.tjs");
 if(binary)values.saveStruct(prefix+".bin","b");
 return values.count;
}
`

export function integerStartup(bytecode: boolean, script: 'route' | 'conditions' | 'shift-forms' = 'route') {
  return 'System.exitOnNoWindowStartup=false;' + (bytecode
    ? `Scripts.compileStorage("${script}.tjs",System.dataPath+"${script}.cjs",false,true,false);Scripts.execStorage(System.dataPath+"${script}.cjs");`
    : `Scripts.execStorage("${script}.tjs");`)
}

export function integerSaveValues(source: string): string[] {
  const array = /^\s*\(const\)\s*\[([^\]]*)\]\s*$/.exec(source)
  if (!array) throw new Error('Expected a saved TJS integer array')
  return array[1].split(',').map(part => {
    const text = part.trim()
    if (!/^-?\d+$/.test(text)) throw new Error('Invalid saved integer ' + text)
    return text
  })
}
