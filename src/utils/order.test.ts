import { describe, expect, it } from 'vite-plus/test'
import { eachInOrder, firstInOrder } from './order.ts'

describe('firstInOrder', () => {
  it('starts each item only once the one before it ends, and stops at the first answer', { meta: { steps: 3 } }, async () => {
    // Arrange
    const events: string[] = []
    const work = async (item: number): Promise<number | null> => {
      events.push(`start ${item}`)
      await Promise.resolve()
      events.push(`end ${item}`)
      return item === 2 ? item * 10 : null
    }

    // Act
    const answer = await firstInOrder([1, 2, 3], work)

    // Assert
    expect([answer, events]).toEqual([20, ['start 1', 'end 1', 'start 2', 'end 2']])
  })

  it('answers null once every item ran without an answer', { meta: { steps: 3 } }, async () => {
    expect(await firstInOrder([1, 2], async () => null)).toBeNull()
  })
})

describe('eachInOrder', () => {
  it('runs every item in turn', { meta: { steps: 3 } }, async () => {
    // Arrange
    const events: string[] = []

    // Act
    await eachInOrder(['a', 'b'], async (item) => {
      events.push(`start ${item}`)
      await Promise.resolve()
      events.push(`end ${item}`)
    })

    // Assert
    expect(events).toEqual(['start a', 'end a', 'start b', 'end b'])
  })
})
