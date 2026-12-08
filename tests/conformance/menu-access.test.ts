import assert from 'node:assert/strict'
import test from 'node:test'
import { menuAccessKey, menuAccessMatch, menuShortcutMatch } from '../../src/app/menu-access.ts'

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
