/** Stop waiting without detaching the underlying provider's cleanup.
 * Callers retain ownership of any resource produced after cancellation. */
export function waitForVideo<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let off = () => {}
  const cancelled = new Promise<never>((_resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    off = () => signal.removeEventListener('abort', abort)
  })
  return Promise.race([work, cancelled]).finally(() => off())
}
