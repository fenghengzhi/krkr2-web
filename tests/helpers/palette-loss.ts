import type { Page } from '@playwright/test'

type ColorFault = 'InvalidStateError' | 'UnknownError' | 'SecurityError' | 'missing' | 'transparent'
interface PaletteFaultWindow extends Window {
  paletteFault?: { canvas?: HTMLCanvasElement; requestedSize?: number[]; reads: number; probes: HTMLElement[]; restore(): void }
}

/** Affect only the temporary color sampler on the page, never the game Worker. */
export async function losePaletteCanvas(page: Page, fault: ColorFault, at = 1) {
  await page.evaluate(({ fault, at }) => {
    const prototype = fault === 'missing' ? HTMLCanvasElement.prototype : CanvasRenderingContext2D.prototype
    const method = fault === 'missing' ? 'getContext' : 'getImageData'
    const original = Object.getOwnPropertyDescriptor(prototype, method)!
    const state: NonNullable<PaletteFaultWindow['paletteFault']> = {
      reads: 0,
      probes: [],
      restore() { Object.defineProperty(prototype, method, original) },
    }
    ;(window as PaletteFaultWindow).paletteFault = state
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
  }, { fault, at })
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
