/** A Worker error permanently closes the single-worker RPC pool. Let its
 * own listener reject pending calls with the original failure and terminate
 * the Worker. Disposing RPC from our earlier listener would replace that
 * failure with "RPC client has been disposed". */
export function observeWorkerFailure(
  worker: Worker,
  retire: () => void,
  report?: (error: Error) => void,
): () => void {
  const failed = (event: ErrorEvent | MessageEvent) => {
    let error = event.type === 'messageerror'
      ? new Error('Failed to deserialize a message from the RPC worker.')
      : 'error' in event && event.error instanceof Error
        ? event.error
        : new Error(('message' in event && event.message) || 'RPC worker failed.')
    try {
      retire()
    } catch (cleanup) {
      error = new AggregateError([error, cleanup], error.message, { cause: error })
      if (!report) throw error
    }
    // Only take over the browser's default error report when the owner
    // handles it. The RPC listener must still receive the event.
    if (report) {
      report(error)
      event.preventDefault()
    }
  }
  worker.addEventListener('error', failed)
  worker.addEventListener('messageerror', failed)
  return () => {
    worker.removeEventListener('error', failed)
    worker.removeEventListener('messageerror', failed)
  }
}
