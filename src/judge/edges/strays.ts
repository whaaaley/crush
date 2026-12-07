// A forced site can leave a promise rejecting or a callback throwing outside any rerun, which would fail the whole file, so they are dropped while sites run.
// Node reports a rejection nobody awaited a turn after it happens, so the release waits a turn before the last stray goes unheard.
export const droppedStrays = (): AsyncDisposable => {
  const drop = (): void => {}
  process.on('unhandledRejection', drop)
  process.on('uncaughtException', drop)
  return {
    [Symbol.asyncDispose]: async (): Promise<void> => {
      await new Promise((resolve) => setImmediate(resolve))
      process.off('unhandledRejection', drop)
      process.off('uncaughtException', drop)
    },
  }
}
