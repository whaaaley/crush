import { describe, expect, it } from 'vite-plus/test'
import { type Clock, retried } from './retry.ts'

const clockOf = (): Clock & { slept: number[] } => {
  let at = 0
  const slept: number[] = []
  return {
    slept,
    now: () => at,
    sleep: async (ms): Promise<void> => {
      slept.push(ms)
      at += ms
    },
  }
}

describe('retried', () => {
  it('ends at the first try that succeeds, sleeping the interval before each retry', { meta: { steps: 10 } }, async () => {
    // Arrange
    const clock = clockOf()
    let tries = 0
    const run = (): Error | null => {
      tries += 1
      return tries < 3 ? new Error('busy') : null
    }

    // Act
    const error = await retried({ run, isRetried: () => true, waitMs: 1000, intervalMs: 50, clock })

    // Assert
    expect([error, tries, clock.slept]).toEqual([null, 3, [50, 50]])
  })

  it('answers an error it does not retry at once', { meta: { steps: 3 } }, async () => {
    // Arrange
    const clock = clockOf()
    const run = (): Error => new Error('broken')

    // Act
    const error = await retried({ run, isRetried: () => false, waitMs: 1000, intervalMs: 50, clock })

    // Assert
    expect([error?.message, clock.slept]).toEqual(['broken', []])
  })

  it('answers the last error once the wait has passed', { meta: { steps: 16 } }, async () => {
    // Arrange
    const clock = clockOf()
    const run = (): Error => new Error(`busy at ${clock.now()}`)

    // Act
    const error = await retried({ run, isRetried: () => true, waitMs: 100, intervalMs: 50, clock })

    // Assert
    expect(error?.message).toBe('busy at 150')
  })
})
