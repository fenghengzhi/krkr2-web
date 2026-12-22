import type { WasmManifest, WasmVariant } from '../backends/script/tjs-wasm/module.ts'
import type { BackendPreference } from '../protocol/session.ts'
import type { ExecutionControl } from '../engine/scheduler/control.ts'

type Assets = NonNullable<WasmManifest['variants'][WasmVariant]>

/** Signal a successful link before constructing the VM. No runtime
 * failure or script exception can restart a game in the same launch. */
export async function createScriptBackend<T>(
  preference: BackendPreference,
  variants: WasmManifest['variants'],
  supportsJspi: boolean,
  interruptedJspi: boolean,
  control: ExecutionControl,
  log: (message: string) => void,
  create: (variant: WasmVariant, assets: Assets, linked: () => void) => Promise<T>,
): Promise<T> {
  let linked = false
  const open = async (variant: WasmVariant) => {
    control.check()
    if (variant === 'jspi' && !supportsJspi)
      throw new Error('This browser does not support JSPI')
    const assets = variants[variant]
    if (!assets) throw new Error(`Build the ${variant} WASM variant first`)
    return create(variant, assets, () => {
      linked = true
      control.check()
    })
  }
  control.check()
  if (preference !== 'auto') return open(preference)
  if (!supportsJspi || !variants.jspi) return open('asyncify')
  if (!variants.asyncify) return open('jspi')
  if (interruptedJspi) {
    log('上次 JSPI 启动未完成，本次自动选择 Asyncify。')
    return open('asyncify')
  }
  try {
    return await open('jspi')
  } catch (error) {
    if (linked || !(error instanceof WebAssembly.CompileError || error instanceof WebAssembly.LinkError))
      throw error
    control.check()
    log(`JSPI 模块载入失败（${error.name}），本次自动选择 Asyncify。`)
    try { return await open('asyncify') }
    catch (second) {
      control.check()
      throw new AggregateError([error, second],
        `JSPI 载入失败（${error.message}），Asyncify 也未能启动（${String(second)}）`, { cause: error })
    }
  }
}
