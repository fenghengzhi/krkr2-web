import assert from 'node:assert/strict'
import test from 'node:test'
import { compareKagJournal } from '../helpers/kag-journal.ts'

const id = 'trace-label-cache'
const calls = ['getNextTag()', 'callLabel("*nowhere")']
const source = calls.map(call => '    try{' + call + ';}catch(e){rows.add(e.message);}')
const compare = (messages: string[], binary = false, reference = transcript(false)) =>
  compareKagJournal(id, reference, messages, source.join('\n'), binary)

function transcript(web: boolean, binary = false) {
  const messages = ['kag-callback:loaded:trace-bad.ks']
  for (const [index, operation] of calls.entries()) {
    const ip = index ? 395 : 336, member = index ? 39 : 15
    const line = binary ? 1 : index + 1
    const header = '==== An exception occured at kag-controls.' + (binary ? 'cjs' : 'tjs') +
      '(' + line + ')[(function) run], VM ip = ' + ip + ' ===='
    messages.push(header, '-- Disassembled VM code --', '#(' + line + ') ' + (binary ? 'Bytecode.' : source[index]))
    if (!binary) {
      messages.push(index ? '00000389 entry 000000404, %2' : '00000333 entry 000000344, %2')
      if (index) messages.push('00000392 const %2, *38\t// *38 = (string)"*nowhere"')
    }
    messages.push('00000' + ip + ' calld %0, %-2.*' + member + (index ? '(%2)' : '()') +
      '\t// *' + member + ' = (string)"' + operation.split('(')[0] + '"', '-- Register dump --')
    if (web) {
      messages.push('%-3=(void)  %-2=(object)(object 0x5a:(nil))  %-1=(object)(object 0x76:0x76)', '%0=(void)')
    } else {
      messages.push('%-3=(void)  %-2=(object)(object 0x0019EFB8:0x00000000)',
        '%-1=(object)(object 0x03CBA9C4:0x03CBA9C4)  %0=(void)')
    }
    messages.push('%1=(string)"trace-label-cache"  %2=(string)"' + (index ? '*nowhere' : 'trace-bad.ks') +
      '"  %3=(void)  %4=(void)', '-'.repeat(header.length))
  }
  return messages
}

test('KAG diagnostic comparison retains raw messages, opcode addresses and object identity across engine runs', () => {
  for (const binary of [false, true]) {
    const actual = transcript(true, binary)
    assert.equal(compare(actual, binary).matched, true)
    assert.equal(compare(actual, binary).rawMatched, false)
    for (const [before, after] of [
      ['loaded:', 'ignored:'], ['kag-controls.', 'kag.'], ['(function) run', '(function) wrapper'],
      ['VM ip = 336', 'VM ip = 333'], ['00000336 calld', '00000336 calli'], ['*15 =', '*16 ='],
      ['0x76:0x76', '0x76:0x5a'], ['0x5a:(nil)', '0x5a:0x5a'], ['%2=(string)', '%2=(void)'],
      ['%0=(void)', '%0=()'], ['%4=(void)', '%4=(int)3'], ['-- Register dump --', '--'],
      [binary ? 'Bytecode.' : '00000333 entry', 'other'],
    ]) {
      const changed = actual.map(row => row.replace(before, after))
      assert.equal(compare(changed, binary).matched, false, before)
    }
    const next = actual.findIndex(row => row.includes('VM ip = 395'))
    for (const incomplete of [
      actual.slice(1), actual.slice(0, -1), actual.slice(0, next), [...actual, ...actual.slice(next)],
      [actual[0], ...actual.slice(next), ...actual.slice(1, next)], [...actual, 'unexpected message'],
    ]) assert.equal(compare(incomplete, binary).matched, false)
  }
  assert.equal(compare([], false, []).matched, false)
  assert.equal(compare(transcript(true), false, transcript(false).slice(0, -1)).matched, false)
})

test('all other KAG journal text keeps its exact spacing, order and even address-like strings', () => {
  const original = ['kag-callback:loaded:trace-home.ks', '(object)(object 0x1234:0x1234)', '- - ']
  for (const web of [[...original].reverse(), original.map(line => line.trimEnd()),
    original.map(line => line.replaceAll('1234', '5678'))]) {
    assert.equal(compareKagJournal('trace-cross-file', original, web, '', false).matched, false)
  }
})
