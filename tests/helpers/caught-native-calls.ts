import assert from 'node:assert/strict'

/** A caught native dispatch error is still a console frame in TJS2. Consume
 * each complete frame so an extra error, game message or truncation fails. */
export function assertCaughtNativeCalls(log: readonly string[], file: string, binary: boolean,
  caller: string, source: string, calls: readonly (readonly [string, 'new' | 'call' | 'calld'])[]) {
  const lines = source.split(/\r?\n/)
  let at = 0
  for (const [needle, opcode] of calls) {
    const line = lines.findIndex(text => text.includes(needle))
    assert(line >= 0, needle)
    const row = binary ? 1 : line + 1, name = file + (binary ? '.cjs' : '.tjs')
    const header = log[at++]!
    const prefix = `==== An exception occured at ${name}(${row})[(function) ${caller}], VM ip = `
    assert(header?.startsWith(prefix), header ?? 'Missing native error at ' + needle)
    const offset = /^(\d+) ====$/.exec(header.slice(prefix.length))
    assert(offset, header)
    assert.equal(log[at++], '-- Disassembled VM code --')
    assert.equal(log[at++], binary ? '#(1) Bytecode.' : `#(${row}) ${lines[line]}`)
    const code = at
    while (/^\d{8} /.test(log[at] ?? '')) at++
    assert(at > code)
    if (binary) assert.equal(at, code + 1)
    assert(log[at - 1]!.startsWith(offset[1]!.padStart(8, '0') + ' ' + opcode + ' '), log[at - 1])
    assert.equal(log[at++], '-- Register dump --')
    const start = at
    while (log[at]?.startsWith('%')) at++
    assert(at > start)
    assert.match(log.slice(start, at).join('  '), /%-1=.*  %0=/)
    assert.equal(log[at++], '-'.repeat(header.length))
  }
  assert.deepEqual(log.slice(at), [])
}
