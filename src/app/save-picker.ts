interface SavePick {
  input: HTMLInputElement
  controller: AbortController
  deliver?: (files: File[]) => void
}

/** A delayed file response belongs to one chooser invocation. A second
 * invocation on the same DOM node could otherwise consume the old response.
 * Keep a retired node connected until a new choice actually needs its slot. */
export function createSavePicker() {
  let pending: SavePick | undefined
  return {
    invalidate() {
      if (pending) pending.deliver = undefined
    },
    choose(input: HTMLInputElement, deliver: (files: File[]) => void) {
      if (pending) {
        const previous = pending.input, replacement = previous.cloneNode(false) as HTMLInputElement
        pending.controller.abort()
        previous.replaceWith(replacement)
        if (previous === input) input = replacement
      }
      const controller = new AbortController()
      const request: SavePick = { input, controller, deliver }
      pending = request
      const finish = (event: Event) => {
        controller.abort()
        if (request !== pending) return
        pending = undefined
        const files = Array.from(input.files ?? [])
        input.value = ''
        if (event.type === 'change' && files.length) request.deliver?.(files)
      }
      input.addEventListener('cancel', finish, { signal: controller.signal })
      input.addEventListener('change', finish, { signal: controller.signal })
      input.value = ''
      input.click()
    },
  }
}
