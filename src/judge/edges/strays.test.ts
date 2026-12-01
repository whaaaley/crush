import { describe, expect, it } from 'vite-plus/test'
import { safeAsync } from '../../utils/safe.ts'
import { droppedStrays } from './strays.ts'

const countsOf = (): number[] => [process.listenerCount('unhandledRejection'), process.listenerCount('uncaughtException')]

describe('droppedStrays', () => {
  it('listens for both strays while held and releases both once the work under it throws', { meta: { steps: 1 } }, async () => {
    // Arrange
    const before = countsOf()
    let during: number[] = []
    const work = async (): Promise<void> => {
      await using _strays = droppedStrays()
      during = countsOf()
      throw new Error('boom')
    }

    // Act
    const { error } = await safeAsync(work)

    // Assert
    expect({ message: error?.message, during, after: countsOf() }).toEqual({ message: 'boom', during: before.map((count) => count + 1), after: before })
  })

  it('keeps listening for a turn after its release starts, when Node reports a rejection nobody awaited', { meta: { steps: 0 } }, async () => {
    // Arrange
    const before = countsOf()
    const strays = droppedStrays()

    // Act
    const released = strays[Symbol.asyncDispose]()
    await Promise.resolve()
    const releasing = countsOf()
    await released

    // Assert
    expect({ releasing, after: countsOf() }).toEqual({ releasing: before.map((count) => count + 1), after: before })
  })
})
