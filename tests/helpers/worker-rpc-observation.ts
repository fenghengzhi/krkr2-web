import type { Page } from '@playwright/test'

export interface WorkerRpcObservation {
  workers: { name: string; url: string; calls: number; replies: number; duplicateReplies: number;
    terminated: number; pending: { id: string; method: string }[]; droppedPending: number;
    errors: { method: string; message: string; stack?: string }[] }[]
}
type ObservedWindow = Window & { observeSessionWorkerRpc(): WorkerRpcObservation }

/** Passive metadata only: preserve the real Worker, Comlink payload, transfer
 * list and timing. Duplicate replies distinguish multiple RPC listeners from
 * merely downloading the same module URL twice. No media/VM state is replaced. */
export async function installWorkerRpcObservation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const NativeWorker = Worker, observations: WorkerRpcObservation['workers'] = []
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        if (!options?.name?.startsWith('krkr2-session-')) return
        const record: WorkerRpcObservation['workers'][number] = {
          name: options.name, url: String(url), calls: 0, replies: 0, duplicateReplies: 0,
          terminated: 0, pending: [], droppedPending: 0, errors: [],
        }, calls = new Map<string, { method: string; replies: number }>(), post = this.postMessage
        observations.push(record)
        this.postMessage = function (this: Worker, message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
          const request = message as { id?: unknown; type?: unknown; argumentList?: { value?: unknown }[] }
          if (typeof request?.id === 'string' && request.type === 'APPLY') {
            record.calls++
            if (calls.size >= 2048) calls.delete(calls.keys().next().value!)
            const method = String(request.argumentList?.[0]?.value ?? 'unknown')
            calls.set(request.id, { method, replies: 0 })
            if (record.pending.length >= 2048) { record.pending.shift(); record.droppedPending++ }
            record.pending.push({ id: request.id, method })
          }
          Reflect.apply(post, this, transfer === undefined ? [message] : [message, transfer])
        } as Worker['postMessage']
        const terminate = this.terminate
        this.terminate = function (this: Worker) {
          const result = Reflect.apply(terminate, this, [])
          record.terminated++
          return result
        }
        this.addEventListener('message', ({ data }: MessageEvent) => {
          if (typeof data?.id !== 'string') return
          const pending = record.pending.findIndex((call) => call.id === data.id)
          if (pending !== -1) record.pending.splice(pending, 1)
          const call = calls.get(data.id)
          if (!call) return
          record.replies++
          if (++call.replies > 1) record.duplicateReplies++
          if (data.type === 'HANDLER' && data.name === 'throw') {
            const value = data.value?.value
            record.errors.push({ method: call.method,
              message: typeof value?.message === 'string' ? value.message : String(value),
              ...(typeof value?.stack === 'string' && { stack: value.stack.slice(0, 8192) }) })
            if (record.errors.length > 64) record.errors.shift()
          }
        })
      }
    }
    ;(window as unknown as ObservedWindow).observeSessionWorkerRpc = () => ({
      workers: observations.map((record) => ({ ...record,
        pending: record.pending.map((call) => ({ ...call })),
        errors: record.errors.map((error) => ({ ...error })) })),
    })
  })
}

export function observeWorkerRpc(page: Page): Promise<WorkerRpcObservation> {
  return page.evaluate(() => (window as unknown as ObservedWindow).observeSessionWorkerRpc())
}
