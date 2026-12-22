import type { Page } from '@playwright/test'

type ColorFault = 'InvalidStateError' | 'UnknownError' | 'SecurityError' | 'missing' | 'transparent'
interface PaletteFaultWindow extends Window {
  paletteFault?: { canvas?: HTMLCanvasElement; requestedSize?: number[]; reads: number; probes: HTMLElement[]; restore(): void }
}

/** Affect only the temporary color sampler on the page, never the game Worker. */
export async function losePaletteCanvas(page: Page, fault: ColorFault, at = 1, roles?: Record<string, string>) {
  await page.evaluate(({ fault, at, roles }) => {
    const prototype = fault === 'missing' ? HTMLCanvasElement.prototype : CanvasRenderingContext2D.prototype
    const method = fault === 'missing' ? 'getContext' : 'getImageData'
    const original = Object.getOwnPropertyDescriptor(prototype, method)!
    const style = CSSStyleDeclaration.prototype
    const setter = Object.getOwnPropertyDescriptor(style, 'setProperty')!
    const state: NonNullable<PaletteFaultWindow['paletteFault']> = {
      reads: 0,
      probes: [],
      restore() {
        Object.defineProperty(prototype, method, original)
        if (roles) Object.defineProperty(style, 'setProperty', setter)
      },
    }
    ;(window as PaletteFaultWindow).paletteFault = state
    // Supply explicit system-role inputs only on the transient probe.
    // The browser still resolves and serializes each actual CSS color.
    if (roles) Object.defineProperty(style, 'setProperty', {
      ...setter,
      value: new Proxy(setter.value, {
        apply(target, receiver: CSSStyleDeclaration, args: string[]) {
          if (args[0] === 'color' && args[2] === 'important' && receiver.visibility === 'hidden' &&
              receiver.pointerEvents === 'none' && Object.hasOwn(roles, args[1]!)) args[1] = roles[args[1]!]!
          return Reflect.apply(target, receiver, args)
        },
      }),
    })
    Object.defineProperty(prototype, method, {
      ...original,
      value: new Proxy(original.value, {
        apply(target, receiver: HTMLCanvasElement | CanvasRenderingContext2D, args: unknown[]) {
          const canvas = receiver instanceof HTMLCanvasElement ? receiver : receiver.canvas
          if (canvas.width === 1 && canvas.height === 1 && !canvas.isConnected) {
            const probes = Array.from(document.querySelectorAll<HTMLElement>('span')).filter(
              (element) => element.style.visibility === 'hidden' && element.style.pointerEvents === 'none' &&
                element.style.transitionProperty === 'none' && element.style.animationName === 'none',
            )
            if (probes.length && ++state.reads === at) {
              state.canvas = canvas
              state.requestedSize = [canvas.width, canvas.height]
              state.probes = probes
              if (fault === 'missing') return null
              if (fault === 'transparent') return new ImageData(1, 1)
              throw new DOMException('palette-startup-readback-failure', fault)
            }
          }
          return Reflect.apply(target, receiver, args)
        },
      }),
    })
  }, { fault, at, roles })
}

export async function restorePaletteCanvas(page: Page) {
  return page.evaluate(() => {
    const state = (window as PaletteFaultWindow).paletteFault!
    state.restore()
    delete (window as PaletteFaultWindow).paletteFault
    return {
      attempts: state.reads,
      injected: !!state.canvas,
      requestedSize: state.requestedSize,
      releasedSize: [state.canvas?.width, state.canvas?.height],
      probesConnected: state.probes.map((probe) => probe.isConnected),
    }
  })
}
