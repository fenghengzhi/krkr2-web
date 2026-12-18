export function transientStorageError(error: unknown): boolean {
  return error instanceof DOMException &&
    (error.name === 'UnknownError' || error.name === 'InvalidStateError')
}

/** Only use for opening a handle, or for an operation known to be safe to repeat. */
export async function retryStorageAccess<T>(
  access: () => Promise<T>,
  canRepeat: () => boolean = () => true,
): Promise<T> {
  try {
    return await access()
  } catch (error) {
    if (!transientStorageError(error) || !canRepeat()) throw error
    // Yield to storage teardown. A second failure is returned to the owner.
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    return access()
  }
}
