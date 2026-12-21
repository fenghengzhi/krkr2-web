import assert from 'node:assert/strict'

/** A caught native error still writes one complete diagnostic before catch.
 * Only register addresses and line wrapping vary between WASM builds. */
export function checkStartupDiagnostics(logs: string[], errors: {
  line: number; source: string; opcode: 'spde' | 'calld'; member: string
}[], remaining: string[]) {
  let cursor = 0
  for (const { line, source, opcode, member } of errors) {
    const header = logs[cursor++]!, match =
      /^==== An exception occured at startup\.tjs\((\d+)\)\[\(top level script\) global\], VM ip = (\d+) ====$/.exec(header)
    assert(match, header)
    assert.equal(Number(match[1]), line)
    assert.equal(logs[cursor++], '-- Disassembled VM code --')
    assert.equal(logs[cursor++], '#(' + line + ') ' + source)
    const dump = logs.indexOf('-- Register dump --', cursor)
    assert(dump > cursor)
    const instruction = logs[dump - 1]!
    assert(instruction.startsWith(match[2]!.padStart(8, '0') + ' ' + opcode + ' '), instruction)
    assert(instruction.endsWith(' = (string)"' + member + '"'), instruction)
    for (const row of logs.slice(cursor, dump)) assert.match(row, /^\d{8} \w+ /)
    const end = logs.indexOf('-'.repeat(header.length), dump + 1)
    assert(end > dump + 1)
    const registers = logs.slice(dump + 1, end)
    for (const row of registers) assert.match(row, /^%-?\d+=/)
    assert.match(registers.join('  '), /%-2=\(object\).*%0=\(void\)/)
    cursor = end + 1
  }
  assert.deepEqual(logs.slice(cursor), remaining)
}
