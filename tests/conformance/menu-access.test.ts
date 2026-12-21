import assert from 'node:assert/strict'
import test from 'node:test'
import { menuAccessKey, menuAccessMatch, menuShortcutMatch } from '../../src/app/menu-access.ts'
import { virtualKey } from '../../src/backends/input/browser.ts'
import { menuShortcutText, parseKeyShortcut } from '../../src/engine/input/system-shortcuts.ts'

test('script shortcut readback retains its virtual key and clears unsupported bindings', () => {
  for (const [source, label] of [
    ['sHiFt+f6', 'Shift+F6'], ['ctrl+s', 'Ctrl+S'], ['CTRL+ctrl+alt+Home', 'Ctrl+Alt+Home'],
    ['alt+page up', 'Alt+PgUp'], ['CTRL+Shift++', 'Shift+Ctrl++'], ['ctrl+;', 'Ctrl+;'],
    ['shift+num +', 'Shift+Num +'], ['Ctrl+delete', 'Ctrl+Del'], ['F24', 'F24'],
  ] as const) {
    assert.equal(menuShortcutText(source), label)
    assert.deepEqual(parseKeyShortcut(label), parseKeyShortcut(source))
  }
  for (const source of ['', 'Ctrl+', 'NoSuchKey', 'Shift+F0', 'Alt+F25']) assert.equal(menuShortcutText(source), '')
})

test('DOM punctuation reaches Win32 menu shortcuts while retaining media and keyboard layout keys', () => {
  for (const [code, keyCode, lower, upper, vk] of [
    ['Semicolon', 59, ';', ':', 186], ['Equal', 61, '=', '+', 187], ['Minus', 173, '-', '_', 189],
  ] as const) {
    for (const [key, mask] of [[lower, 4], [upper, 5]] as const) {
      const shortcut = (mask === 4 ? 'Ctrl+' : 'Ctrl+Shift+') + key
      for (const reported of [keyCode, vk, 0]) {
        const actual = virtualKey({ code, key, keyCode: reported })
        assert.equal(actual, vk)
        assert.equal(menuShortcutMatch(shortcut, actual, mask), true)
      }
    }
  }
  assert.equal(virtualKey({ code: 'AudioVolumeMute', key: 'AudioVolumeMute', keyCode: 173 }), 173)
  assert.equal(virtualKey({ code: 'NumpadSubtract', key: '-', keyCode: 109 }), 109)
  assert.equal(virtualKey({ code: 'Semicolon', key: ';', keyCode: 187 }), 187)
})

test('menu shortcuts match native virtual-key names without borrowing caption hints or accepting extra modifiers', () => {
  for (const [shortcut, key, shift] of [['Shift+Esc', 27, 1], ['Ctrl+Del', 46, 4], ['PgUp', 33, 0],
    ['Ctrl+Num +', 107, 4], ['Alt+Enter', 13, 2], ['T', 84, 0]] as const) {
    assert.equal(menuShortcutMatch(shortcut, key, shift), true, shortcut)
    assert.equal(menuShortcutMatch(shortcut, key, shift ^ 4), false, shortcut)
    assert.equal(menuShortcutMatch(shortcut, key, shift, true), false, shortcut)
  }
  assert.equal(menuShortcutMatch('', 118, 1), false)
  assert.equal(menuShortcutMatch('Shift+', 16, 1), false)
  assert.equal(menuShortcutMatch('Chapter\tShift+F7', 118, 1), false)
})

test('stock menu access keys preserve Japanese suffixes, literal ampersands and separate shortcut text', () => {
  assert.equal(menuAccessKey('System(&S)'), 's')
  assert.equal(menuAccessKey('履歴(&L)'), 'l')
  assert.equal(menuAccessKey('&Save\tCtrl+S'), 's')
  assert.equal(menuAccessKey('Rock && Roll(&R)'), 'r')
  assert.equal(menuAccessKey('Rock && Roll'), undefined)
  assert.equal(menuAccessKey('Save\t&Ctrl+S'), undefined)
  assert.equal(menuAccessKey('Ending &'), undefined)
})

test('menu access keys select unique commands and cycle duplicate siblings in their displayed order', () => {
  const names = ['&Load', 'Save(&S)', 'Speed(&S)', 'Rock && Roll', 'S&top']
  assert.deepEqual(menuAccessMatch(names, 'L'), { index: 0, unique: true })
  assert.deepEqual(menuAccessMatch(names, 's'), { index: 1, unique: false })
  assert.deepEqual(menuAccessMatch(names, 'S', 1), { index: 2, unique: false })
  assert.deepEqual(menuAccessMatch(names, 's', 2), { index: 1, unique: false })
  assert.deepEqual(menuAccessMatch(names, 't'), { index: 4, unique: true })
  assert.equal(menuAccessMatch(names, '&'), undefined)
  assert.equal(menuAccessMatch([], 's'), undefined)
})
