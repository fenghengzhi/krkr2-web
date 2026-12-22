// Capture listeners (menus, window movement) run before the editor sees a
// key. Some browsers omit isComposing on the key accepting a candidate.
// Scope that fallback to the actual editor, even across embedded games.
export const composingEditors = new WeakSet<EventTarget>()

export function isCompositionKey(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229 || event.key === 'Process' ||
    (event.target !== null && composingEditors.has(event.target))
}
