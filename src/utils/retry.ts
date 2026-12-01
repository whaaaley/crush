export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> }

export const systemClock: Clock = {
  now: () => Temporal.Now.instant().epochMilliseconds,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

type RetriedInput = { run: () => Error | null; isRetried: (error: Error) => boolean; waitMs: number; intervalMs: number; clock: Clock }

// Tries `run` until it answers no failure, waiting the interval between tries, answering a failure it never retries or the last once the wait has passed.
export const retried = async ({ run, isRetried, waitMs, intervalMs, clock }: RetriedInput): Promise<Error | null> => {
  const started = clock.now()
  for (;;) {
    const error = run()
    if (!error || !isRetried(error) || clock.now() - started > waitMs) return error
    // oxlint-disable-next-line no-await-in-loop -- each try waits out the interval after the one before it
    await clock.sleep(intervalMs)
  }
}
