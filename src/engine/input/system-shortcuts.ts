import type { DebugPanel } from '../diagnostics/panels.ts'
import { TvpError } from '../system/tvp-error.ts'

const namedKeys: Readonly<Record<string, number>> = {
  bksp: 8, backspace: 8, tab: 9, enter: 13, esc: 27, escape: 27, space: 32,
  shift: 16, ctrl: 17, alt: 18, pause: 19, capslock: 20,
  pgup: 33, pageup: 33, 'page up': 33, pgdn: 34, pagedown: 34, 'page down': 34,
  end: 35, home: 36, left: 37, up: 38, right: 39, down: 40,
  ins: 45, insert: 45, del: 46, delete: 46,
  'num *': 106, 'num +': 107, 'num -': 109, 'num del': 110, 'num .': 110, 'num /': 111,
  numlock: 144, 'num lock': 144, scrolllock: 145, 'scroll lock': 145,
  ';': 186, ':': 186, '=': 187, '+': 187, ',': 188, '<': 188, '-': 189, '_': 189,
  '.': 190, '>': 190, '/': 191, '?': 191, '`': 192, '~': 192,
  '[': 219, '{': 219, '\\': 220, '|': 220, ']': 221, '}': 221, "'": 222, '"': 222,
}
export type KeyShortcut = { key: number; shift: number }
type Shortcut = KeyShortcut & { panel: DebugPanel }

/** Shared Win32 key names for script menus and built-in Window commands.
 * null denotes a missing/malformed key; undefined denotes empty or unknown
 * locale text. Script MenuItem shortcuts disable both, whereas startup
 * options retain their native invalid-parameter error for malformed syntax. */
export function parseKeyShortcut(value: string): KeyShortcut | null | undefined {
  if (!value) return
  let name = value.toLowerCase(), shift = 0, modifier: RegExpExecArray | null
  while ((modifier = /^(shift|ctrl|alt)\+/.exec(name))) {
    shift |= modifier[1] === 'shift' ? 1 : modifier[1] === 'alt' ? 2 : 4
    name = name.slice(modifier[0].length)
  }
  if (!name || name.startsWith('+') && name !== '+') return null
  const functionKey = /^f([1-9]|1[0-9]|2[0-4])$/.exec(name), numpad = /^num ([0-9])$/.exec(name),
    key = (Object.hasOwn(namedKeys, name) ? namedKeys[name] : undefined) ?? (functionKey ? 111 + Number(functionKey[1]) : numpad ? 96 + Number(numpad[1])
      : /^[a-z0-9]$/.test(name) ? name.toUpperCase().charCodeAt(0) : undefined)
  return key === undefined ? undefined : { key, shift }
}

const keyLabels: Readonly<Record<number, string>> = {
  8: 'BkSp', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Ctrl', 18: 'Alt', 19: 'Pause',
  20: 'CapsLock', 27: 'Esc', 32: 'Space', 33: 'PgUp', 34: 'PgDn', 35: 'End', 36: 'Home',
  37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 45: 'Ins', 46: 'Del',
  106: 'Num *', 107: 'Num +', 109: 'Num -', 110: 'Num Del', 111: 'Num /',
  144: 'Num Lock', 145: 'Scroll Lock',
}

/** MenuItemImpl stores TextToShortCut's code and reads ShortCutToText.
 * Keep the browser layout's original punctuation for OEM virtual keys. */
export function menuShortcutText(value: string): string {
  const parsed = parseKeyShortcut(value)
  if (!parsed) return ''
  const { key, shift } = parsed
  const label = keyLabels[key] ?? (key >= 112 && key <= 135 ? 'F' + (key - 111)
    : key >= 96 && key <= 105 ? 'Num ' + (key - 96)
    : key >= 186 ? value.slice(-1) : String.fromCharCode(key))
  return (shift & 1 ? 'Shift+' : '') + (shift & 4 ? 'Ctrl+' : '') + (shift & 2 ? 'Alt+' : '') + label
}

/** WindowForm's built-in popup commands are independent of script MenuItems.
 * MainForm freezes their configured keys at startup; empty options disable them. */
export class WindowSystemShortcuts {
  private readonly shortcuts: Shortcut[] = []
  private showable?: boolean
  constructor(private readonly arguments_: ReadonlyMap<string, string>, warn: (message: string) => void = () => {}) {
    for (const [panel, fallback] of [['controller', 'Shift+F1'], ['console', 'Shift+F4']] as const) {
      const option = '-hk' + panel, value = arguments_.get(option) ?? fallback
      if (!value) continue
      const shortcut = parseKeyShortcut(value)
      if (shortcut === null)
        throw new TvpError('TVPInvalidCommandLineParam', [option, value], `Invalid ${option} shortcut`)
      // VCL obtains additional names from the Windows keyboard locale. The
      // Web key codes above follow BrowserInput's existing Win32 mapping;
      // an unknown localized name must not prevent the game from starting.
      if (!shortcut) { warn(`Unsupported system shortcut ${option}=${value}; command key disabled`); continue }
      this.shortcuts.push({ panel, ...shortcut })
    }
  }
  match(key: number, shift: number): DebugPanel | undefined {
    return this.shortcuts.find((item) => item.key === key && item.shift === (shift & 7))?.panel
  }
  keys(): { key: number; shift: number }[] { return this.shortcuts.map(({ key, shift }) => ({ key, shift })) }
  /** Stock MainForm checks -debugwin once, when a support window is requested. */
  canShow(): boolean { return this.showable ??= this.arguments_.get('-debugwin') !== 'no' }
}
