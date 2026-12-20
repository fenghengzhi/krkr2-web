// These are the only two journal cases which deliberately cause VM errors.
// Other cases must retain their full ordered console messages, including spaces.
const errors: Record<string, { storage: string; calls: string[] }> = {
  'trace-label-cache': { storage: 'trace-bad.ks', calls: ['getNextTag()', 'callLabel("*nowhere")'] },
  'trace-arguments': { storage: 'trace-start.ks', calls: [
    'loadScenario()', 'goToLabel()', 'callLabel()', 'assign()', 'restore()',
    'assign(42)', 'restore("bad")', 'assign(null)', 'assign(%[])',
  ] },
}

// Object addresses have different widths, null spellings and values on Win32
// and Wasm. Keep nulls and identities within the frame, including ObjThis.
function frameText() {
  const addresses = new Map<string, number>()
  function pointer(raw: string) {
    if (raw === '(nil)' || /^0x0+$/.test(raw)) return 0
    if (!addresses.has(raw)) addresses.set(raw, addresses.size + 1)
    return addresses.get(raw)
  }
  return (text: string) => text.replace(
    /\(object\)\(object (0x[\da-fA-F]+|\(nil\)):(0x[\da-fA-F]+|\(nil\))\)/g,
    (_, object: string, context: string) => '(object)(' + pointer(object) + ':' + pointer(context) + ')',
  )
}

type Frame = { line: number; code: string[]; registers: string[] }

function frames(id: string, messages: string[], source: string, binary: boolean): Frame[] | undefined {
  const { storage, calls } = errors[id]
  if (messages[0] !== 'kag-callback:loaded:' + storage) return
  const lines = source.split(/\r?\n/), result: Frame[] = []
  let cursor = 1
  for (const operation of calls) {
    const header = messages[cursor++] ?? ''
    const location = /^==== An exception occured at kag-controls\.(tjs|cjs)\((\d+)\)\[\(function\) run\], VM ip = (\d+) ====$/.exec(header)
    if (!location || location[1] !== (binary ? 'cjs' : 'tjs')) return
    const line = Number(location[2]), ip = Number(location[3])
    if (messages[cursor++] !== '-- Disassembled VM code --') return
    const text = lines[line - 1]
    if (binary ? line !== 1 : text?.trim() !== 'try{' + operation + ';}catch(e){rows.add(e.message);}') return
    if (messages[cursor++] !== '#(' + line + ') ' + (binary ? 'Bytecode.' : text)) return
    const normalize = frameText(), code: string[] = []
    while (/^\d{8} /.test(messages[cursor] ?? '')) code.push(normalize(messages[cursor++]))
    const call = /^(\d{8}) calld %0, %-2\.\*(\d+)\((%2)?\)\t\/\/ \*\2 = \(string\)"(\w+)"$/.exec(code.at(-1) ?? '')
    const argument = operation.endsWith('()') ? undefined : '%2'
    if (!call || Number(call[1]) !== ip || call[4] !== operation.split('(')[0] || call[3] !== argument) return
    if (binary ? code.length !== 1 : !/^\d{8} entry \d{9}, %2$/.test(code[0])) return
    if (messages[cursor++] !== '-- Register dump --') return
    const registers: string[] = []
    while (messages[cursor]?.startsWith('%')) registers.push(...normalize(messages[cursor++]).split('  '))
    // The run() fixture has one local, two context registers and four temporaries.
    if (registers.length !== 8 || registers.some((slot, i) => !slot.startsWith('%' + (i - 3) + '=')) ||
        registers[3] !== '%0=(void)' || registers[4] !== '%1=(string)"' + id + '"') return
    if (messages[cursor++] !== '-'.repeat(header.length)) return
    result.push({ line, code, registers })
  }
  if (cursor === messages.length) return result
}

export function compareKagJournal(id: string, native: string[], web: string[], source: string, binary: boolean) {
  const rawMatched = JSON.stringify(native) === JSON.stringify(web)
  if (!Object.hasOwn(errors, id)) return { rawMatched, matched: rawMatched }
  const original = frames(id, native, source, false), observed = frames(id, web, source, binary)
  // A compiled block stores neither the source text nor the extent of its
  // line. Its fault address, opcode, operands and register dump still apply.
  const expected = binary ? original?.map(frame => ({ ...frame, line: 1, code: frame.code.slice(-1) })) : original
  return { rawMatched, expected, observed,
    matched: !!expected && !!observed && JSON.stringify(expected) === JSON.stringify(observed) }
}
