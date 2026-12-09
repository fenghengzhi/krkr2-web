// Win32 key messages use VK_SHIFT/CONTROL/MENU, while GetAsyncKeyState
// accepts those codes and the six corresponding left/right codes.
const pairs = [
  { key: 16, left: 0xa0, code: 'Shift' },
  { key: 17, left: 0xa2, code: 'Control' },
  { key: 18, left: 0xa4, code: 'Alt' },
]

export function physicalKey(event: Pick<KeyboardEvent, 'code' | 'location' | 'keyCode'>, key: number): number {
  const pair = pairs.find((entry) => entry.key === key)
  if (!pair) return key
  if (event.location === 1 || event.location === 2) return pair.left + event.location - 1
  if (event.code === pair.code + 'Left' || event.keyCode === pair.left) return pair.left
  if (event.code === pair.code + 'Right' || event.keyCode === pair.left + 1) return pair.left + 1
  return key
}

export function hasModifierSide(keys: ReadonlySet<number>, key: number): boolean {
  const pair = pairs.find((entry) => entry.key === key)
  return !!pair && (keys.has(pair.left) || keys.has(pair.left + 1))
}

export function keyboardState(keys: ReadonlySet<number>): Set<number> {
  const state = new Set(keys)
  for (const { key, left } of pairs) if (keys.has(left) || keys.has(left + 1)) state.add(key)
  return state
}
